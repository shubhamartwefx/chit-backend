import { randomUUID } from 'crypto';
import {
  DeleteObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { Types } from 'mongoose';
import { badRequest, notFound } from '../../common/errors';
import { formatChitDisplayId } from '../../common/display-id';
import { env } from '../../config/env';
import { JwtPayload } from '../../types/express';
import { getS3Client } from '../media/s3.client';
import { CHIT_STATUS, Chit, IChitDocument } from '../chits/chit.model';
import { Installment } from '../installments/installment.model';
import { User } from '../users/user.model';
import { buildSimplePdf, buildZipBuffer } from './agent-backup-export';
import {
  AGENT_BACKUP_STATUS,
  AgentBackup,
  AgentBackupSnapshot,
  IAgentBackupDocument,
} from './agent-backup.model';
import {
  CreateAgentBackupInput,
  ListAgentBackupsQueryInput,
} from './agent-backup.validation';

const S3_PREFIX = 'agent-backups/';

function endOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function addMonths(date: Date, months: number): Date {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d;
}

function installmentInRange(
  chitStart: Date,
  monthNumber: number,
  paidAt: Date | null | undefined,
  from: Date,
  to: Date
): boolean {
  if (paidAt) {
    const t = paidAt.getTime();
    if (t >= from.getTime() && t <= to.getTime()) return true;
  }
  const periodStart = addMonths(chitStart, Math.max(0, monthNumber - 1));
  return periodStart.getTime() >= from.getTime() && periodStart.getTime() <= to.getTime();
}

function toDto(doc: IAgentBackupDocument) {
  return {
    id: doc._id.toString(),
    chitId: doc.chitId.toString(),
    from: doc.from.toISOString(),
    to: doc.to.toISOString(),
    status: doc.status,
    createdAt: doc.createdAt.toISOString(),
    summary: {
      chitDisplayId: doc.summary?.chitDisplayId ?? null,
      memberCount: doc.summary?.memberCount ?? 0,
      installmentCount: doc.summary?.installmentCount ?? 0,
      type: doc.summary?.type ?? null,
      amountInLakhs: doc.summary?.amountInLakhs ?? null,
      status: doc.summary?.status ?? null,
    },
  };
}

export class AgentBackupService {
  private async getOwnedChit(agentId: string, chitId: string) {
    if (!Types.ObjectId.isValid(chitId)) {
      throw notFound('Chit not found');
    }
    const chit = await Chit.findById(chitId);
    if (!chit) throw notFound('Chit not found');
    if (!chit.agentId || chit.agentId.toString() !== agentId) {
      throw notFound('Chit not found');
    }
    return chit;
  }

  private async getOwnedBackup(agentId: string, backupId: string) {
    if (!Types.ObjectId.isValid(backupId)) {
      throw notFound('Backup not found');
    }
    const doc = await AgentBackup.findOne({
      _id: new Types.ObjectId(backupId),
      agentId: new Types.ObjectId(agentId),
      status: { $ne: AGENT_BACKUP_STATUS.DELETED },
    });
    if (!doc) throw notFound('Backup not found');
    return doc;
  }

  private async buildSnapshot(
    chit: IChitDocument,
    from: Date,
    to: Date
  ): Promise<AgentBackupSnapshot> {
    const memberIds = chit.members.map((m) => m.bidderId);
    const users = memberIds.length
      ? await User.find({ _id: { $in: memberIds } })
          .select('name phone countryCode')
          .lean()
      : [];
    const userMap = new Map(users.map((u) => [u._id.toString(), u]));

    const members = chit.members.map((m) => {
      const u = userMap.get(m.bidderId.toString());
      return {
        bidderId: m.bidderId.toString(),
        name: u?.name ?? null,
        phone: u?.phone ?? null,
        countryCode: u?.countryCode ?? null,
        numberOfTickets: m.numberOfTickets,
        joinedAt: m.joinedAt ? m.joinedAt.toISOString() : null,
      };
    });

    const installments = await Installment.find({ chitId: chit._id }).lean();
    const filtered = installments
      .filter((row) =>
        installmentInRange(
          chit.startDate,
          row.monthNumber,
          row.paidAt ?? null,
          from,
          to
        )
      )
      .map((row) => ({
        bidderId: row.bidderId ? row.bidderId.toString() : null,
        monthNumber: row.monthNumber,
        amount: row.amount,
        balanceAmount: row.balanceAmount,
        status: row.status,
        kind: row.kind,
        paidAt: row.paidAt ? row.paidAt.toISOString() : null,
        note: row.note ?? null,
        skipReason: row.skipReason ?? null,
      }));

    return {
      version: 1,
      createdAt: new Date().toISOString(),
      range: { from: from.toISOString(), to: to.toISOString() },
      chit: {
        id: chit._id.toString(),
        chitCode: chit.chitCode,
        type: chit.type,
        amountInLakhs: chit.amountInLakhs,
        govtBettingAmount: chit.govtBettingAmount,
        monthlyInstallment: chit.monthlyInstallment,
        maxBidders: chit.maxBidders,
        totalMonths: chit.totalMonths,
        govtBettingUnits: chit.govtBettingUnits,
        startDate: chit.startDate.toISOString(),
        endDate: chit.endDate.toISOString(),
        collectionDayOfMonth: chit.collectionDayOfMonth ?? null,
        collectionTime: chit.collectionTime ?? null,
        completedMonths: chit.completedMonths,
        status: chit.status,
        subscriptionId: chit.subscriptionId
          ? chit.subscriptionId.toString()
          : null,
        branchStoreId: chit.branchStoreId
          ? chit.branchStoreId.toString()
          : null,
      },
      members,
      installments: filtered,
    };
  }

  private async tryUploadSnapshot(
    agentId: string,
    chitId: string,
    snapshot: AgentBackupSnapshot
  ): Promise<string | null> {
    try {
      if (!env.S3_BUCKET) return null;
      const key = `${S3_PREFIX}${agentId}/${chitId}/${randomUUID()}.json`;
      await getS3Client().send(
        new PutObjectCommand({
          Bucket: env.S3_BUCKET,
          Key: key,
          Body: Buffer.from(JSON.stringify(snapshot), 'utf8'),
          ContentType: 'application/json',
        })
      );
      return key;
    } catch (err) {
      console.error('Agent backup S3 upload failed', {
        error: err instanceof Error ? err.message : String(err),
      });
      return null;
    }
  }

  async create(actor: JwtPayload, input: CreateAgentBackupInput) {
    const chit = await this.getOwnedChit(actor.sub, input.chitId);
    const from = startOfDay(input.from);
    const to = endOfDay(input.to);
    const snapshot = await this.buildSnapshot(chit, from, to);
    const storageKey = await this.tryUploadSnapshot(
      actor.sub,
      chit._id.toString(),
      snapshot
    );

    const doc = await AgentBackup.create({
      agentId: new Types.ObjectId(actor.sub),
      chitId: chit._id,
      from,
      to,
      status: AGENT_BACKUP_STATUS.READY,
      storageKey,
      snapshot,
      summary: {
        chitDisplayId: formatChitDisplayId(chit.chitCode, chit._id.toString()),
        memberCount: snapshot.members.length,
        installmentCount: snapshot.installments.length,
        type: chit.type,
        amountInLakhs: chit.amountInLakhs,
        status: chit.status,
      },
    });

    return toDto(doc);
  }

  async list(actor: JwtPayload, query: ListAgentBackupsQueryInput) {
    const filter: Record<string, unknown> = {
      agentId: new Types.ObjectId(actor.sub),
      status: { $ne: AGENT_BACKUP_STATUS.DELETED },
    };
    if (query.chitId) {
      filter.chitId = new Types.ObjectId(query.chitId);
    }
    const items = await AgentBackup.find(filter)
      .sort({ createdAt: -1 })
      .limit(500);
    return { items: items.map(toDto) };
  }

  async getById(actor: JwtPayload, id: string) {
    const doc = await this.getOwnedBackup(actor.sub, id);
    return toDto(doc);
  }

  async getZip(actor: JwtPayload, id: string) {
    const doc = await this.getOwnedBackup(actor.sub, id);
    if (doc.status !== AGENT_BACKUP_STATUS.READY) {
      throw badRequest('Backup is not ready for download');
    }
    const display =
      doc.summary?.chitDisplayId ||
      formatChitDisplayId(doc.snapshot.chit.chitCode, doc.chitId.toString());
    const jsonName = `${display || 'chit'}-backup.json`.replace(/\s+/g, '-');
    const zip = buildZipBuffer(
      jsonName,
      JSON.stringify(doc.snapshot, null, 2)
    );
    return {
      buffer: zip,
      fileName: `${display || 'chit'}-backup.zip`.replace(/\s+/g, '-'),
    };
  }

  async getPdf(actor: JwtPayload, id: string) {
    const doc = await this.getOwnedBackup(actor.sub, id);
    if (doc.status !== AGENT_BACKUP_STATUS.READY) {
      throw badRequest('Backup is not ready for download');
    }
    const s = doc.snapshot;
    const display =
      doc.summary?.chitDisplayId ||
      formatChitDisplayId(s.chit.chitCode, doc.chitId.toString());
    const lines = [
      'Chit Fund — Agent Backup Summary',
      `Chit: ${display}`,
      `Type: ${s.chit.type}`,
      `Amount (L): ${s.chit.amountInLakhs}`,
      `Status: ${s.chit.status}`,
      `Range: ${s.range.from.slice(0, 10)} to ${s.range.to.slice(0, 10)}`,
      `Created: ${doc.createdAt.toISOString()}`,
      `Members: ${s.members.length}`,
      `Installments in range: ${s.installments.length}`,
      '',
      'Members:',
      ...s.members.map(
        (m) =>
          `- ${m.name || '—'} | ${m.countryCode || ''} ${m.phone || ''} | tickets ${m.numberOfTickets}`
      ),
      '',
      'Installments (sample up to 30):',
      ...s.installments.slice(0, 30).map(
        (row) =>
          `- month ${row.monthNumber} | ${row.kind} | ${row.status} | ₹${row.amount} | bidder ${row.bidderId || '—'}`
      ),
    ];
    return {
      buffer: buildSimplePdf(lines),
      fileName: `${display || 'chit'}-backup.pdf`.replace(/\s+/g, '-'),
    };
  }

  async remove(actor: JwtPayload, id: string) {
    const doc = await this.getOwnedBackup(actor.sub, id);
    doc.status = AGENT_BACKUP_STATUS.DELETED;
    doc.deletedAt = new Date();
    await doc.save();

    if (doc.storageKey) {
      try {
        await getS3Client().send(
          new DeleteObjectCommand({
            Bucket: env.S3_BUCKET,
            Key: doc.storageKey,
          })
        );
      } catch (err) {
        console.error('Agent backup S3 delete failed', {
          key: doc.storageKey,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return { id: doc._id.toString(), deleted: true };
  }

  async restore(actor: JwtPayload, id: string) {
    const doc = await this.getOwnedBackup(actor.sub, id);
    if (doc.status !== AGENT_BACKUP_STATUS.READY) {
      throw badRequest('Backup is not ready to restore');
    }
    const snapshot = doc.snapshot;
    let chit = await Chit.findById(doc.chitId);
    let chitReactivated = false;

    if (!chit) {
      throw notFound('Original chit no longer exists and cannot be recreated safely');
    }
    if (chit.agentId?.toString() !== actor.sub) {
      throw notFound('Chit not found');
    }

    if (chit.status === CHIT_STATUS.DELETED) {
      const restoredStatus = snapshot.chit.status;
      chit.status =
        restoredStatus === CHIT_STATUS.DELETED || !restoredStatus
          ? CHIT_STATUS.ACTIVE
          : (restoredStatus as typeof CHIT_STATUS.ACTIVE);
      chitReactivated = true;
    }

    const existingMemberIds = new Set(
      chit.members.map((m) => m.bidderId.toString())
    );
    let membersAdded = 0;
    for (const member of snapshot.members) {
      if (existingMemberIds.has(member.bidderId)) continue;
      if (!Types.ObjectId.isValid(member.bidderId)) continue;
      chit.members.push({
        bidderId: new Types.ObjectId(member.bidderId),
        numberOfTickets: member.numberOfTickets || 1,
        joinedAt: member.joinedAt ? new Date(member.joinedAt) : new Date(),
        reports: [],
      });
      existingMemberIds.add(member.bidderId);
      membersAdded += 1;
    }
    await chit.save();

    const existingInstallments = await Installment.find({
      chitId: chit._id,
    }).select('bidderId monthNumber kind');
    const existingKeys = new Set(
      existingInstallments.map((row) => {
        const bidder = row.bidderId ? row.bidderId.toString() : 'none';
        return `${bidder}:${row.monthNumber}:${row.kind}`;
      })
    );

    let installmentsAdded = 0;
    for (const row of snapshot.installments) {
      const bidder = row.bidderId || 'none';
      const key = `${bidder}:${row.monthNumber}:${row.kind}`;
      if (existingKeys.has(key)) continue;

      try {
        await Installment.create({
          chitId: chit._id,
          bidderId: row.bidderId
            ? new Types.ObjectId(row.bidderId)
            : null,
          monthNumber: row.monthNumber,
          amount: row.amount,
          balanceAmount: row.balanceAmount,
          status: row.status,
          kind: row.kind,
          paidAt: row.paidAt ? new Date(row.paidAt) : null,
          note: row.note,
          skipReason: row.skipReason,
          recordedBy: new Types.ObjectId(actor.sub),
        });
        existingKeys.add(key);
        installmentsAdded += 1;
      } catch {
        // Unique index race / invalid row — skip
      }
    }

    return {
      id: doc._id.toString(),
      chitId: chit._id.toString(),
      restored: {
        chitReactivated,
        membersAdded,
        installmentsAdded,
      },
    };
  }
}

export const agentBackupService = new AgentBackupService();
