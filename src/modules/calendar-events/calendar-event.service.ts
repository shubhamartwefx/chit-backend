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
  const displayId = formatChitDisplayId(chitCode, fallbackId);
  const amount =
    amountInLakhs != null && !Number.isNaN(amountInLakhs)
      ? `${amountInLakhs}L`
      : 'Chit';
  return `${displayId} · ${amount}`;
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
    '_id chitCode amountInLakhs status agentId collectionDayOfMonth collectionTime startDate endDate totalMonths'
  );
  if (!chit || chit.status === CHIT_STATUS.DELETED) {
    throw notFound('Chit not found');
  }
  return chit;
}

function monthKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}`;
}

/** Inclusive month iterator from `from` through `to` (year/month only). */
function* eachMonth(
  from: Date,
  to: Date
): Generator<{ year: number; month: number }> {
  let year = from.getFullYear();
  let month = from.getMonth();
  const endYear = to.getFullYear();
  const endMonth = to.getMonth();
  while (year < endYear || (year === endYear && month <= endMonth)) {
    yield { year, month };
    month += 1;
    if (month > 11) {
      month = 0;
      year += 1;
    }
  }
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

type EnsureMonthlyOptions = {
  /**
   * When true (list backfill), do not recreate months the user already soft-deleted.
   * Create/update rematerialize with this false so a new schedule can replace an old one.
   */
  skipDeletedMonths?: boolean;
};

/**
 * Materialize one collection event per month from the chit's start month through
 * its end month, using the template day-of-month + time. Updates existing rows,
 * creates missing months, and soft-deletes duplicates / out-of-range events.
 */
async function ensureMonthlyEventsForChit(
  actor: JwtPayload,
  chit: IChitDocument,
  templateStart: Date,
  title: string,
  color?: string,
  opts?: EnsureMonthlyOptions
): Promise<ICalendarEventDocument | null> {
  const dayOfMonth = clampCollectionDay(templateStart.getDate());
  const chitStart = new Date(chit.startDate);
  const chitEnd = new Date(chit.endDate);
  if (Number.isNaN(chitStart.getTime()) || Number.isNaN(chitEnd.getTime())) {
    throw badRequest('Chit start/end dates are invalid');
  }
  if (chitEnd.getTime() < chitStart.getTime()) {
    throw badRequest('Chit end date must be after start date');
  }

  const rangeFrom = new Date(chitStart.getFullYear(), chitStart.getMonth(), 1);
  const rangeTo = new Date(chitEnd.getFullYear(), chitEnd.getMonth(), 1);

  const existing = await CalendarEvent.find({
    ...ownerFilter(actor),
    chitId: chit._id,
  });

  const byMonth = new Map<string, ICalendarEventDocument[]>();
  for (const event of existing) {
    const key = monthKey(event.start);
    const list = byMonth.get(key) ?? [];
    list.push(event);
    byMonth.set(key, list);
  }

  const deletedMonthKeys = new Set<string>();
  if (opts?.skipDeletedMonths) {
    const deleted = await CalendarEvent.find({
      ownerType: CALENDAR_EVENT_OWNER_TYPES.AGENT,
      ownerId: new Types.ObjectId(actor.sub),
      chitId: chit._id,
      status: CALENDAR_EVENT_STATUS.DELETED,
    }).select('start');
    for (const row of deleted) {
      deletedMonthKeys.add(monthKey(row.start));
    }
  }

  const desiredKeys = new Set<string>();
  let templateMonthEvent: ICalendarEventDocument | null = null;
  const templateKey = monthKey(templateStart);
  const ownerId = new Types.ObjectId(actor.sub);

  for (const { year, month } of eachMonth(rangeFrom, rangeTo)) {
    const key = `${year}-${month}`;
    desiredKeys.add(key);
    const base = new Date(year, month, 1);
    const nextStart = applyScheduleToMonth(base, templateStart, dayOfMonth);

    // Skip slots after the chit deadline (e.g. day 25 when endDate is day 10).
    if (nextStart.getTime() > chitEnd.getTime()) {
      const leftovers = byMonth.get(key) ?? [];
      for (const event of leftovers) {
        event.status = CALENDAR_EVENT_STATUS.DELETED;
        await event.save();
      }
      continue;
    }

    const list = byMonth.get(key) ?? [];

    // Honour intentional deletes during list backfill.
    if (
      opts?.skipDeletedMonths &&
      list.length === 0 &&
      deletedMonthKeys.has(key)
    ) {
      continue;
    }

    let primary: ICalendarEventDocument;

    if (list.length === 0) {
      primary = await CalendarEvent.create({
        ownerType: CALENDAR_EVENT_OWNER_TYPES.AGENT,
        ownerId,
        chitId: chit._id,
        title,
        start: nextStart,
        end: endOfSlotSameDay(nextStart),
        color: color ?? '#60a5fa',
        status: CALENDAR_EVENT_STATUS.ACTIVE,
        createdBy: ownerId,
      });
    } else {
      const [first, ...dupes] = list;
      primary = first;
      primary.start = nextStart;
      primary.end = endOfSlotSameDay(nextStart);
      primary.title = title;
      if (color) primary.color = color;
      await primary.save();
      for (const dupe of dupes) {
        dupe.status = CALENDAR_EVENT_STATUS.DELETED;
        await dupe.save();
      }
    }

    if (key === templateKey) {
      templateMonthEvent = primary;
    }
  }

  // Soft-delete any leftover events outside the chit month range.
  for (const [key, list] of byMonth) {
    if (desiredKeys.has(key)) continue;
    for (const event of list) {
      event.status = CALENDAR_EVENT_STATUS.DELETED;
      await event.save();
    }
  }

  if (templateMonthEvent) return templateMonthEvent;

  // Template month was outside the chit window — return the earliest slot.
  return CalendarEvent.findOne({
    ...ownerFilter(actor),
    chitId: chit._id,
  }).sort({ start: 1 });
}

export class CalendarEventService {
  /**
   * If a chit already has calendar events but fewer than its month span,
   * expand them through the chit end date (covers older single-month rows).
   */
  private async backfillIncompleteSchedules(actor: JwtPayload): Promise<void> {
    const chitIds = await CalendarEvent.distinct('chitId', ownerFilter(actor));
    for (const chitId of chitIds) {
      const chit = await Chit.findById(chitId).select(
        '_id chitCode amountInLakhs status startDate endDate totalMonths collectionDayOfMonth collectionTime'
      );
      if (!chit || chit.status === CHIT_STATUS.DELETED) continue;
      const chitStart = new Date(chit.startDate);
      const chitEnd = new Date(chit.endDate);
      if (Number.isNaN(chitStart.getTime()) || Number.isNaN(chitEnd.getTime())) {
        continue;
      }

      const sample = await CalendarEvent.findOne({
        ...ownerFilter(actor),
        chitId: chit._id,
      }).sort({ start: 1 });
      if (!sample) continue;

      const dayOfMonth = clampCollectionDay(sample.start.getDate());
      const rangeFrom = new Date(chitStart.getFullYear(), chitStart.getMonth(), 1);
      const rangeTo = new Date(chitEnd.getFullYear(), chitEnd.getMonth(), 1);
      let expectedSlots = 0;
      for (const { year, month } of eachMonth(rangeFrom, rangeTo)) {
        const nextStart = applyScheduleToMonth(
          new Date(year, month, 1),
          sample.start,
          dayOfMonth
        );
        if (nextStart.getTime() <= chitEnd.getTime()) expectedSlots += 1;
      }

      const activeCount = await CalendarEvent.countDocuments({
        ...ownerFilter(actor),
        chitId: chit._id,
      });
      if (activeCount >= expectedSlots) continue;

      await ensureMonthlyEventsForChit(
        actor,
        chit,
        sample.start,
        sample.title,
        sample.color,
        { skipDeletedMonths: true }
      );
    }
  }

  async list(actor: JwtPayload, query: ListCalendarEventsQueryInput) {
    await this.backfillIncompleteSchedules(actor);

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

    await syncChitSchedule(chit, start);
    const created = await ensureMonthlyEventsForChit(
      actor,
      chit,
      start,
      title,
      input.color
    );
    if (!created) {
      throw badRequest(
        'Could not place a collection event within this chit date range'
      );
    }

    await created.populate('chitId', 'chitCode amountInLakhs');
    return toDto(created as EventWithChit);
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

    const title =
      (input.title !== undefined ? input.title.trim() : '') ||
      derivedEventTitle(
        chit.chitCode,
        chit.amountInLakhs,
        chit._id.toString()
      );

    const color =
      input.color !== undefined ? input.color : doc.color;

    if (endOfSlotSameDay(nextStart).getTime() <= nextStart.getTime()) {
      throw badRequest('end must be after start');
    }

    // Re-materialize every month through chit completion whenever schedule,
    // title, color, or linked chit changes — so next months stay in sync.
    if (scheduleChanged || input.title !== undefined || input.color !== undefined) {
      await syncChitSchedule(chit, nextStart);
      const primary = await ensureMonthlyEventsForChit(
        actor,
        chit,
        nextStart,
        title,
        color
      );
      const returnId = primary?._id.toString() ?? id;
      const refreshed = await loadOwnedActive(actor, returnId);
      await refreshed.populate('chitId', 'chitCode amountInLakhs');
      return toDto(refreshed as EventWithChit);
    }

    doc.title = title;
    await doc.save();

    const refreshed = await loadOwnedActive(actor, id);
    await refreshed.populate('chitId', 'chitCode amountInLakhs');
    return toDto(refreshed as EventWithChit);
  }

  async remove(actor: JwtPayload, id: string) {
    const doc = await loadOwnedActive(actor, id);
    const chitId = doc.chitId;

    // Soft-delete the whole monthly series for this chit. Deleting one month
    // alone was undone by list backfill recreating missing slots.
    await CalendarEvent.updateMany(
      {
        ...ownerFilter(actor),
        chitId,
      },
      { $set: { status: CALENDAR_EVENT_STATUS.DELETED } }
    );

    // Clear SIP schedule on the chit so it no longer looks "scheduled".
    await Chit.updateOne(
      { _id: chitId },
      { $set: { collectionDayOfMonth: null, collectionTime: null } }
    );

    return { id: doc._id.toString(), deleted: true };
  }
}

export const calendarEventService = new CalendarEventService();
