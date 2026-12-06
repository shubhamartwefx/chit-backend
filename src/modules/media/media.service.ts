import { randomUUID } from 'crypto';
import { DeleteObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { env } from '../../config/env';
import { badRequest } from '../../common/errors';
import { getS3Client } from './s3.client';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  AllowedImageMimeType,
  MediaPurpose,
  MIME_TO_EXT,
  PURPOSE_PREFIX,
  maxBytesForPurpose,
} from './media.validation';

function isAllowedMime(value: string): value is AllowedImageMimeType {
  return (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(value);
}

function buildPublicUrl(key: string): string {
  const base = env.S3_PUBLIC_BASE_URL.replace(/\/+$/, '');
  return `${base}/${key}`;
}

export class MediaService {
  async uploadBuffer(input: {
    purpose: MediaPurpose;
    buffer: Buffer;
    contentType: string;
    originalName?: string;
  }) {
    const { purpose, buffer, contentType } = input;

    if (!isAllowedMime(contentType)) {
      throw badRequest(
        `Unsupported content type. Allowed: ${ALLOWED_IMAGE_MIME_TYPES.join(', ')}`
      );
    }

    const maxBytes = maxBytesForPurpose(purpose);
    if (buffer.byteLength > maxBytes) {
      throw badRequest(
        `File too large for ${purpose}. Max ${Math.round(maxBytes / (1024 * 1024))}MB`
      );
    }

    if (!env.AWS_ACCESS_KEY_ID && env.NODE_ENV !== 'production') {
      // Allow IAM-role credentials in production; warn locally if keys missing
      // by still attempting PutObject (SDK may use default provider chain).
    }

    const ext = MIME_TO_EXT[contentType];
    const key = `${PURPOSE_PREFIX[purpose]}${randomUUID()}.${ext}`;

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
      publicUrl: buildPublicUrl(key),
      purpose,
      contentType,
      byteSize: buffer.byteLength,
    };
  }

  async deleteObject(key: string): Promise<void> {
    if (!key || key.includes('..')) {
      throw badRequest('Invalid S3 key');
    }
    await getS3Client().send(
      new DeleteObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: key,
      })
    );
  }
}

export const mediaService = new MediaService();
