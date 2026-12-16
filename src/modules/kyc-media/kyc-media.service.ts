import { randomUUID } from 'crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { badRequest } from '../../common/errors';
import { env } from '../../config/env';
import { getS3Client } from '../media/s3.client';
import {
  ALLOWED_PDF_MIME_TYPES,
  ALLOWED_XML_MIME_TYPES,
  KYC_S3_PREFIX,
  kycMaxBytesForKind,
  KycDocKind,
  KycSignupRole,
} from './kyc-media.validation';

const SIGNED_URL_EXPIRES_SECONDS = 5 * 60;

function sanitizeSessionSegment(sessionId: string): string {
  return sessionId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

export class KycMediaService {
  buildKey(input: {
    kind: KycDocKind;
    role: KycSignupRole;
    sessionId: string;
  }): string {
    const ext = input.kind === 'pdf' ? 'pdf' : 'xml';
    const sessionPart = sanitizeSessionSegment(input.sessionId) || 'session';
    return `${KYC_S3_PREFIX[input.kind]}${input.role}_${sessionPart}_${randomUUID()}.${ext}`;
  }

  async uploadBuffer(input: {
    kind: KycDocKind;
    role: KycSignupRole;
    sessionId: string;
    buffer: Buffer;
    contentType: string;
    originalName?: string;
  }) {
    const { kind, role, sessionId, buffer, contentType } = input;

    if (kind === 'pdf') {
      if (!(ALLOWED_PDF_MIME_TYPES as readonly string[]).includes(contentType)) {
        throw badRequest('Unsupported content type. Allowed: application/pdf');
      }
    } else if (
      !(ALLOWED_XML_MIME_TYPES as readonly string[]).includes(contentType)
    ) {
      throw badRequest(
        'Unsupported content type. Allowed: application/xml, text/xml'
      );
    }

    const maxBytes = kycMaxBytesForKind(kind);
    if (buffer.byteLength > maxBytes) {
      const maxMb = maxBytes / (1024 * 1024);
      throw badRequest(
        `File too large. Max ${Number.isInteger(maxMb) ? maxMb : maxMb.toFixed(1)}MB for ${kind.toUpperCase()}`
      );
    }

    if (buffer.byteLength === 0) {
      throw badRequest('File is empty');
    }

    const key = this.buildKey({ kind, role, sessionId });

    await getS3Client().send(
      new PutObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: key,
        Body: buffer,
        ContentType: contentType,
      })
    );

    return {
      key,
      contentType,
      byteSize: buffer.byteLength,
      fileName: input.originalName?.trim() || key.split('/').pop() || key,
    };
  }

  assertKycKey(key: string): void {
    if (
      !key ||
      key.includes('..') ||
      !(
        key.startsWith(KYC_S3_PREFIX.pdf) || key.startsWith(KYC_S3_PREFIX.xml)
      )
    ) {
      throw badRequest('Invalid KYC document key');
    }
  }

  async getSignedDownloadUrl(key: string): Promise<string> {
    this.assertKycKey(key);

    const command = new GetObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: key,
    });

    return getSignedUrl(getS3Client(), command, {
      expiresIn: SIGNED_URL_EXPIRES_SECONDS,
    });
  }

  /** Server-side read for previews (avoids browser CORS on S3). */
  async getObjectUtf8(key: string): Promise<string> {
    this.assertKycKey(key);
    const result = await getS3Client().send(
      new GetObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: key,
      })
    );
    const body = result.Body;
    if (!body) {
      throw badRequest('KYC document is empty');
    }
    return body.transformToString('utf-8');
  }

  async deleteObject(key: string): Promise<void> {
    this.assertKycKey(key);
    await getS3Client().send(
      new DeleteObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: key,
      })
    );
  }

  /** Best-effort delete; never throws to caller for cleanup paths. */
  async deleteObjectQuiet(key: string | null | undefined): Promise<void> {
    if (!key) return;
    try {
      await this.deleteObject(key);
    } catch (err) {
      console.error('Failed to delete KYC S3 object', {
        key,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}

export const kycMediaService = new KycMediaService();
