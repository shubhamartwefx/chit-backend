import { Types } from 'mongoose';
import { formatChitDisplayId } from '../../common/display-id';
import { badRequest, notFound } from '../../common/errors';
import { JwtPayload } from '../../types/express';
import { Chit, CHIT_STATUS, IChitDocument } from '../chits/chit.model';
import { buildScopedChitByIdFilter } from '../chits/chit.scope';
import {
  CALENDAR_EVENT_OWNER_TYPES,
  CALENDAR_EVENT_STATUS,
  CalendarEvent,
  ICalendarEventDocument,
} from './calendar-event.model';
import {
  CreateCalendarEventInput,
  ListCalendarEventsQueryInput,
  UpdateCalendarEventInput,
} from './calendar-event.validation';

type EventWithChit = ICalendarEventDocument & {
  chitId: Types.ObjectId | { _id: Types.ObjectId; chitCode?: string; amountInLakhs?: number };
};

/** Clamp to 1–28 to match chit collectionDayOfMonth validation. */
function clampCollectionDay(day: number): number {
  return Math.min(28, Math.max(1, day));
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Local HH:mm from a Date (uses the date's local wall clock). */
function toCollectionTime(start: Date): string {
  return `${pad2(start.getHours())}:${pad2(start.getMinutes())}`;
}

/** Same calendar day, end-of-slot (23:59:59.999 local). */
function endOfSlotSameDay(start: Date): Date {
  const end = new Date(start);
  end.setHours(23, 59, 59, 999);
  if (end.getTime() <= start.getTime()) {
    // Edge: start already at/after 23:59 — bump one second past start within same day if possible
    return new Date(start.getTime() + 1000);
  }
  return end;
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/**
 * Rebuild start in the same year/month as `base`, using schedule day + time from `template`.
 */
function applyScheduleToMonth(base: Date, template: Date, dayOfMonth: number): Date {
  const year = base.getFullYear();
  const month = base.getMonth();
  const maxDay = Math.min(dayOfMonth, daysInMonth(year, month));
  const next = new Date(base);
  next.setFullYear(year, month, maxDay);
  next.setHours(
    template.getHours(),
    template.getMinutes(),
    template.getSeconds(),
    0
  );
  return next;
}

function derivedEventTitle(
  chitCode: string | undefined,
  amountInLakhs: number | undefined,
  fallbackId: string
): string {
  const code = (chitCode || '').trim() || fallbackId.slice(-6);
  const amount =
    amountInLakhs != null && !Number.isNaN(amountInLakhs)
      ? `${amountInLakhs}L`
      : 'Chit';
  return `${code} — ${amount}`;
}

function toDto(doc: EventWithChit) {
  const chit =
    doc.chitId && typeof doc.chitId === 'object' && '_id' in doc.chitId
      ? (doc.chitId as {
          _id: Types.ObjectId;
          chitCode?: string;
          amountInLakhs?: number;
        })
      : null;
  const chitIdStr = chit
    ? chit._id.toString()
    : (doc.chitId as Types.ObjectId).toString();
  const chitCode = chit?.chitCode ?? '';

  return {
    id: doc._id.toString(),
    title: doc.title,
    chitId: chitIdStr,
    chitCode,
    chitDisplayId: formatChitDisplayId(chitCode, chitIdStr),
    start: doc.start.toISOString(),
    end: doc.end.toISOString(),
    color: doc.color,
    status: doc.status,
    ownerType: doc.ownerType,
    ownerId: doc.ownerId.toString(),
    createdBy: doc.createdBy.toString(),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

async function resolveOwnedChit(actor: JwtPayload, chitId: string) {
  if (!Types.ObjectId.isValid(chitId)) {
    throw badRequest('Invalid chitId');
  }
  const chit = await Chit.findOne(buildScopedChitByIdFilter(actor, chitId)).select(
    '_id chitCode amountInLakhs status agentId collectionDayOfMonth collectionTime'
  );
  if (!chit || chit.status === CHIT_STATUS.DELETED) {
    throw notFound('Chit not found');
  }
  return chit;
}

function ownerFilter(actor: JwtPayload) {
  return {
    ownerType: CALENDAR_EVENT_OWNER_TYPES.AGENT,
    ownerId: new Types.ObjectId(actor.sub),
    status: { $ne: CALENDAR_EVENT_STATUS.DELETED },
  };
}

async function loadOwnedActive(
  actor: JwtPayload,
  id: string
): Promise<ICalendarEventDocument> {
  if (!Types.ObjectId.isValid(id)) throw notFound('Calendar event not found');
  const doc = await CalendarEvent.findOne({
    _id: new Types.ObjectId(id),
    ...ownerFilter(actor),
  });
  if (!doc) throw notFound('Calendar event not found');
  return doc;
}

async function syncChitSchedule(chit: IChitDocument, start: Date) {
  chit.collectionDayOfMonth = clampCollectionDay(start.getDate());
  chit.collectionTime = toCollectionTime(start);
  await chit.save();
}

/**
 * Apply the new day-of-month + time to every active calendar event for this chit
 * (past and future months), and set end to same-day end-of-slot.
 */
async function syncAllEventsForChit(
  actor: JwtPayload,
  chitId: Types.ObjectId,
  templateStart: Date,
  title: string
) {
  const dayOfMonth = clampCollectionDay(templateStart.getDate());
  const events = await CalendarEvent.find({
    ...ownerFilter(actor),
    chitId,
  });

  for (const event of events) {
    const nextStart = applyScheduleToMonth(event.start, templateStart, dayOfMonth);
    event.start = nextStart;
    event.end = endOfSlotSameDay(nextStart);
    event.title = title;
    await event.save();
  }
}

export class CalendarEventService {
  async list(actor: JwtPayload, query: ListCalendarEventsQueryInput) {
    const filter: Record<string, unknown> = { ...ownerFilter(actor) };

    if (query.from || query.to) {
      // Overlap: event.start < to AND event.end > from
      if (query.from && query.to) {
        filter.start = { $lt: query.to };
        filter.end = { $gt: query.from };
      } else if (query.from) {
        filter.end = { $gt: query.from };
      } else if (query.to) {
        filter.start = { $lt: query.to };
      }
    }

    const rows = await CalendarEvent.find(filter)
      .populate('chitId', 'chitCode amountInLakhs')
      .sort({ start: 1 });

    return {
      items: rows.map((doc) => toDto(doc as EventWithChit)),
    };
  }

  async getById(actor: JwtPayload, id: string) {
    const doc = await loadOwnedActive(actor, id);
    await doc.populate('chitId', 'chitCode amountInLakhs');
    return toDto(doc as EventWithChit);
  }

  async create(actor: JwtPayload, input: CreateCalendarEventInput) {
    const chit = await resolveOwnedChit(actor, input.chitId);
    const start = input.start;
    const end = input.end ?? endOfSlotSameDay(start);
    if (end.getTime() <= start.getTime()) {
      throw badRequest('end must be after start');
    }

    const title =
      (input.title && input.title.trim()) ||
      derivedEventTitle(
        chit.chitCode,
        chit.amountInLakhs,
        chit._id.toString()
      );

    const doc = await CalendarEvent.create({
      ownerType: CALENDAR_EVENT_OWNER_TYPES.AGENT,
      ownerId: new Types.ObjectId(actor.sub),
      chitId: chit._id,
      title,
      start,
      end: endOfSlotSameDay(start),
      color: input.color,
      status: CALENDAR_EVENT_STATUS.ACTIVE,
      createdBy: new Types.ObjectId(actor.sub),
    });

    await syncChitSchedule(chit, start);
    await syncAllEventsForChit(actor, chit._id, start, title);

    const refreshed = await loadOwnedActive(actor, doc._id.toString());
    await refreshed.populate('chitId', 'chitCode amountInLakhs');
    return toDto(refreshed as EventWithChit);
  }

  async update(
    actor: JwtPayload,
    id: string,
    input: UpdateCalendarEventInput
  ) {
    const doc = await loadOwnedActive(actor, id);

    let chit = await resolveOwnedChit(actor, doc.chitId.toString());
    if (input.chitId !== undefined) {
      chit = await resolveOwnedChit(actor, input.chitId);
      doc.chitId = chit._id;
    }

    const nextStart = input.start ?? doc.start;
    const scheduleChanged =
      input.start !== undefined ||
      input.chitId !== undefined;

    if (input.color !== undefined) doc.color = input.color;

    const title =
      (input.title !== undefined ? input.title.trim() : '') ||
      derivedEventTitle(
        chit.chitCode,
        chit.amountInLakhs,
        chit._id.toString()
      );

    doc.start = nextStart;
    doc.end = endOfSlotSameDay(nextStart);
    doc.title = title;

    if (doc.end.getTime() <= doc.start.getTime()) {
      throw badRequest('end must be after start');
    }

    await doc.save();

    if (scheduleChanged || input.title !== undefined) {
      await syncChitSchedule(chit, nextStart);
      await syncAllEventsForChit(actor, chit._id, nextStart, title);
    }

    const refreshed = await loadOwnedActive(actor, id);
    await refreshed.populate('chitId', 'chitCode amountInLakhs');
    return toDto(refreshed as EventWithChit);
  }

  async remove(actor: JwtPayload, id: string) {
    const doc = await loadOwnedActive(actor, id);
    doc.status = CALENDAR_EVENT_STATUS.DELETED;
    await doc.save();
    return { id: doc._id.toString(), deleted: true };
  }
}

export const calendarEventService = new CalendarEventService();
