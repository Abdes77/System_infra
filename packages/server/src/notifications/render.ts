// The text of a notification, built for one reader at the moment of reading (docs/design/
// part-07.md 2.4, 4.1). A notification stores identifiers only; its title and body come from the
// kind's catalog text or the row's author text, with `{record}` the label the reader's record
// store gives, `{actor}` the name of the people lookup, `{count}` from `subject.count` and `{day}`
// from `subject.day` (in the kinds' own texts only).
// Whether the reader may read the record is decided by the reader's store alone: `getMany`
// returns the row, or the record is not readable (a type unknown to the reader's schema
// included). Without a readable record, or with a readable one whose label is hidden for the
// reader, the title is the kind's `titleKey` + `.noRecord`, so no label ever reaches a reader
// who may not see it.
import type { LocalizedText } from '@erp/config';
import { GET_MANY_IDS_MAX, LABEL_IDS_MAX, NotFoundError, type RecordStore } from '@erp/records';
import { getKind } from './kinds.ts';
import { listPeople } from './people.ts';
import { hasNotificationText, type NotificationTextValues, notificationText } from './text.ts';

/** The stored columns of a notification that its text is built from. */
export interface RenderRow {
  id: string;
  kind: string;
  actorUserId: string | null;
  typeId: string | null;
  recordId: string | null;
  subject: unknown;
  /** Author text: `{ title, body? }` as language maps, or null. */
  text: unknown;
}

export interface RenderedNotification {
  title: string;
  body: string | null;
  /** True when the notification is about a record the reader may read. */
  hasRecord: boolean;
}

/** What the reader's store says of the record of a notification. */
export interface RecordAccess {
  readable: boolean;
  /** The label as the reader sees it; `''` when it is hidden for the reader. */
  label: string;
}

/** The title of a notification whose kind is no longer defined. */
export const UNKNOWN_KIND_TITLE = 'unknown.title';
/** The name of an actor the people lookup does not know (no longer a member, or no name). */
export const UNKNOWN_ACTOR = 'actor.unknown';
/** A kind's text names a day, and the notification has none. */
export const UNKNOWN_DAY = 'day.unknown';

const PLACEHOLDER = /\{(record|actor|count|day)\}/g;

const isText = (v: unknown): v is LocalizedText =>
  typeof v === 'object' &&
  v !== null &&
  !Array.isArray(v) &&
  Object.values(v).every((s) => typeof s === 'string');

/** The entry of a language map for `locale`: the locale, its base language, `en`, the first. */
export function pickText(text: LocalizedText, locale: string): string | undefined {
  const base = locale.toLowerCase().split('-')[0] ?? 'en';
  for (const lang of [locale, base, 'en']) {
    if (Object.hasOwn(text, lang) && typeof text[lang] === 'string') return text[lang];
  }
  return Object.values(text).find((v) => typeof v === 'string');
}

/**
 * `template` with each placeholder replaced by its value, or by nothing when it has none. The
 * template is read once: a value is data, so a label or a name that holds `{actor}` stays as it
 * is and is never filled in turn.
 */
const fill = (template: string, values: NotificationTextValues): string =>
  template.replace(PLACEHOLDER, (_whole, name: keyof NotificationTextValues) => {
    const value = values[name];
    return value === undefined ? '' : String(value);
  });

/**
 * A title: the placeholders without a value leave the template with the space around them,
 * before the values go in, so only the kind's or the author's text is tidied, never a value.
 */
const fillTitle = (template: string, values: NotificationTextValues): string =>
  fill(
    template
      .replace(PLACEHOLDER, (whole, name: keyof NotificationTextValues) =>
        values[name] === undefined ? '' : whole,
      )
      .replace(/\s{2,}/g, ' ')
      .trim(),
    values,
  );

/** Whether a text, before its values go in, asks for the label of the record. */
const needsRecord = (template: string): boolean => template.includes('{record}');

const countOf = (subject: unknown): number | undefined => {
  if (typeof subject !== 'object' || subject === null || Array.isArray(subject)) return undefined;
  const count = (subject as { count?: unknown }).count;
  return typeof count === 'number' && Number.isFinite(count) ? count : undefined;
};

/** `subject.day`: a UTC day, `2026-12-08`. */
const dayOf = (subject: unknown): string | undefined => {
  if (typeof subject !== 'object' || subject === null || Array.isArray(subject)) return undefined;
  const { day } = subject as { day?: unknown };
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : undefined;
};

const authorText = (row: RenderRow): { title?: LocalizedText; body?: LocalizedText } => {
  const t = row.text;
  if (typeof t !== 'object' || t === null || Array.isArray(t)) return {};
  const { title, body } = t as { title?: unknown; body?: unknown };
  return {
    ...(isText(title) ? { title } : {}),
    ...(isText(body) ? { body } : {}),
  };
};

/**
 * The text of `row` for a reader whose store gave `access` for the row's record (undefined for
 * a notification about no record), in `locale`, with actor names from `names`.
 */
export function renderWithAccess(
  row: RenderRow,
  access: RecordAccess | undefined,
  locale: string,
  names: ReadonlyMap<string, string>,
): RenderedNotification {
  const kind = getKind(row.kind);
  const aboutRecord = row.typeId !== null && row.recordId !== null;
  const readable = aboutRecord && access?.readable === true;
  const label = readable ? (access?.label ?? '') : '';
  // A record that is not readable, or whose label the reader may not see: the neutral title.
  const neutral = aboutRecord && label === '';
  const actorName = row.actorUserId ? (names.get(row.actorUserId) ?? '') : '';
  const count = countOf(row.subject);
  // A placeholder without a value (no `subject.count`; no label, because there is no record or
  // the label may not be shown) is left out of `values` and so out of the text.
  const values: NotificationTextValues = {
    actor: actorName !== '' ? actorName : notificationText(UNKNOWN_ACTOR, locale),
    ...(count === undefined ? {} : { count }),
    ...(label === '' ? {} : { record: label }),
  };
  if (!kind) {
    return { title: notificationText(UNKNOWN_KIND_TITLE, locale), body: null, hasRecord: readable };
  }
  const author = kind.authorText ? authorText(row) : {};
  // An author's text may hold `{day}` as letters of its own: there it stays as it is.
  const valuesFor = (template: string, authored: boolean): NotificationTextValues => {
    if (!template.includes('{day}')) return values;
    if (authored) return { ...values, day: '{day}' };
    return { ...values, day: dayOf(row.subject) ?? notificationText(UNKNOWN_DAY, locale) };
  };

  // Every text is taken unfilled (`notificationText` without values) and filled here, once.
  const ownTitle = neutral || !author.title ? undefined : pickText(author.title, locale);
  const titleKey = kind.titleKeyOf?.(row.subject) ?? kind.titleKey;
  const titleText =
    ownTitle ?? notificationText(neutral ? `${titleKey}.noRecord` : titleKey, locale);
  const title = fillTitle(titleText, valuesFor(titleText, ownTitle !== undefined));

  let bodyText = author.body ? pickText(author.body, locale) : undefined;
  const ownBody = bodyText !== undefined;
  const bodyKey = kind.bodyKeyOf?.(row.subject) ?? kind.bodyKey;
  if (bodyText === undefined && bodyKey) {
    const noRecordKey = `${bodyKey}.noRecord`;
    bodyText = notificationText(
      neutral && hasNotificationText(noRecordKey) ? noRecordKey : bodyKey,
      locale,
    );
  }
  // A body that asks for the label the reader may not see is left out.
  const body =
    bodyText === undefined || (neutral && needsRecord(bodyText))
      ? null
      : fill(bodyText, valuesFor(bodyText, ownBody));
  return { title, body, hasRecord: readable };
}

/**
 * `rendered` with the kind's `bodyDetail`: of a notification about no record, and of one whose record
 * the reader may read.
 */
async function withDetail(
  row: RenderRow,
  rendered: RenderedNotification,
  tenantId: string,
  store: RecordStore,
  locale: string,
): Promise<RenderedNotification> {
  const aboutNone = row.typeId === null && row.recordId === null;
  const detail =
    rendered.hasRecord || aboutNone
      ? await getKind(row.kind)?.bodyDetail?.(row.subject, tenantId, store, locale)
      : null;
  if (!detail) return rendered;
  return { ...rendered, body: rendered.body === null ? detail : `${rendered.body} ${detail}` };
}

/** Whether `error` says the reader's schema has no such record type. */
const unknownType = (error: unknown): boolean => error instanceof NotFoundError;

/** What the reader's store gives for the records `ids` of `typeId`: readable ids and labels. */
async function accessOf(
  store: RecordStore,
  typeId: string,
  ids: readonly string[],
): Promise<Map<string, RecordAccess>> {
  const out = new Map<string, RecordAccess>();
  const unique = [...new Set(ids)];
  const step = Math.min(GET_MANY_IDS_MAX, LABEL_IDS_MAX);
  for (let i = 0; i < unique.length; i += step) {
    const slice = unique.slice(i, i + step);
    let readable: string[];
    try {
      readable = (await store.getMany(typeId, slice)).map((r) => r.id);
    } catch (error) {
      // A type unknown to the reader's schema is not readable.
      if (unknownType(error)) return out;
      throw error;
    }
    if (readable.length === 0) continue;
    const labels = await store.labels(typeId, readable);
    for (const id of readable) out.set(id, { readable: true, label: labels[id] ?? '' });
  }
  return out;
}

/**
 * The text of one notification for the reader whose record store is `store`, in `locale`, with
 * actor names from `names` (user id to name, the people lookup). With `tenantId`, a kind's
 * `bodyDetail` is added.
 */
export async function renderNotification(
  row: RenderRow,
  store: RecordStore,
  locale: string,
  names: ReadonlyMap<string, string>,
  tenantId?: string,
): Promise<RenderedNotification> {
  let access: RecordAccess | undefined;
  if (row.typeId !== null && row.recordId !== null) {
    const found = await accessOf(store, row.typeId, [row.recordId]);
    access = found.get(row.recordId) ?? { readable: false, label: '' };
  }
  const rendered = renderWithAccess(row, access, locale, names);
  return tenantId === undefined ? rendered : withDetail(row, rendered, tenantId, store, locale);
}

export interface RenderedItem extends RenderedNotification {
  /** The actor with their name from the people lookup (`''` when unknown); null for the system. */
  actor: { id: string; name: string } | null;
}

/**
 * The text of many notifications for one reader: the records are read once per type through
 * the reader's store, and the actors' names once through `listPeople` of `tenantId`. The result
 * is in the order of `rows`.
 */
export async function renderMany(
  rows: readonly RenderRow[],
  store: RecordStore,
  locale: string,
  tenantId: string,
): Promise<RenderedItem[]> {
  const byType = new Map<string, string[]>();
  for (const row of rows) {
    if (row.typeId === null || row.recordId === null) continue;
    const ids = byType.get(row.typeId) ?? [];
    ids.push(row.recordId);
    byType.set(row.typeId, ids);
  }
  const access = new Map<string, Map<string, RecordAccess>>();
  for (const [typeId, ids] of byType) access.set(typeId, await accessOf(store, typeId, ids));

  const actorIds = [...new Set(rows.flatMap((r) => (r.actorUserId ? [r.actorUserId] : [])))];
  const names = new Map<string, string>();
  for (let i = 0; i < actorIds.length; i += 100) {
    const people = await listPeople(tenantId, { ids: actorIds.slice(i, i + 100) });
    for (const p of people) names.set(p.id, p.name);
  }

  const items = rows.map((row) => {
    const found =
      row.typeId !== null && row.recordId !== null
        ? (access.get(row.typeId)?.get(row.recordId) ?? { readable: false, label: '' })
        : undefined;
    const actor = row.actorUserId
      ? { id: row.actorUserId, name: names.get(row.actorUserId) ?? '' }
      : null;
    return { row, actor, rendered: renderWithAccess(row, found, locale, names) };
  });
  const out: RenderedItem[] = [];
  for (const { row, actor, rendered } of items) {
    out.push({ ...(await withDetail(row, rendered, tenantId, store, locale)), actor });
  }
  return out;
}
