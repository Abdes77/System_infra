// `audit.list` (docs/design/part-12.md 2.28, 4.3; autobuild/SPEC.md Q12.84): the workspace's own
// audit log, newest first, for members holding `manageMembers` (checked by the request path, as
// the feature `audit.log`). The page is read by the shared reader of `@erp/db` (`readAuditPage`,
// the one the staff `audit.list` uses) in the request's tenant database on the client role, so
// row-level security keeps it to the tenant; this file names no log table. Each staff row carries
// the staff member's display name (`auditStaffNames`: one statement for the page's staff ids), and
// the detail of a record's row goes through the record store's re-check (`auditDetailsFor` of
// `@erp/records`): fields hidden from the reader now are cut, a record or type the reader cannot
// read now gives `{}`. The hold of a booking (`schedule.book`) repeats times and source of the
// booking record, so it passes the same re-check (`auditDetails`, for every reader of a tenant).
// So do the rows that count records: with no read access to the record type they are about the
// detail is `{}`, and under a read rule their counts are cut (`aboutOf` names the type of the rows
// that do not name it themselves).
// The rows of legal entities and manual rates repeat what `money.entities.list` and
// `money.rates.list` answer only with the grant `customize` (tax numbers, addresses, notes):
// without it a reader sees the members every member reads elsewhere (`MONEY_SHOWN`). The rows of tax
// registrations and VAT number checks repeat what `finance.tax.registrations.list` and
// `finance.vat.history` answer only with that grant: without it their detail is `{}`. The values of
// module settings are read with that grant alone (`settings.module.*`), so they are cut as well, and
// so is the content of an offline working set: its stored filter may name a field hidden from the
// reader since, which `offline.policy` keeps from them.
// The rows of the payments of the workspace's customers and of its payment account say what
// `payments.*` answers with the grant `customize` alone (sums, refunds, what was paid for): without
// it their detail is `{}`.
// The row of a raised number counter says how many records were numbered: its values are for a reader
// who sees that counter in `money.numbering.list` (the grant, the field, a scope of its present
// pattern, the record it is kept for).
// What a colleague made of the app for themselves is not in the log for any reader of a tenant
// (`reader: 'tenant'`; autobuild/SPEC.md Q47.14), and a restore's row does not count it.
// The row of a posted invoice names the check of its buyer's VAT number (`invoicing/post.ts`): that
// there is one says that there is a number, so it is for a reader who sees the number there.
// The name of an uploaded file is shown by the file's own procedures only, after the check of its
// record and field: no reader of the log gets it.
import {
  type AuditCursor,
  type AuditLogRow,
  type AuditPageFilter,
  auditDateOf,
  auditStaffNames,
  decodeAuditCursor,
  type Json,
  readAuditPage,
} from '@erp/db';
import { type AuditDetailInput, auditDetailsFor, EVERY_TYPE } from '@erp/records';
import { type InboxBindings, type InboxTypeKey, readBinding } from '../inbox/binding.ts';
import { columns, invoicingTypes } from '../invoicing/context.ts';
import { POST_ACTION } from '../invoicing/post.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { COUNTER_AUDIT_KIND, visibleCounterObjects } from '../money/numbering.ts';
import { readScheduleBinding } from '../schedule/binding.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';

registerShellEntries({
  key: 'audit-log',
  place: 'settings',
  labelKey: 'access:audit.menu',
  icon: 'clipboard-list',
  opens: { route: '/settings/audit-log' },
  feature: 'audit.log',
  right: 'manageMembers',
  order: 24,
});

/** `limit` when the caller gives none (the contract allows 1 to 100). */
export const AUDIT_PAGE = 50;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The audit action of a booking's hold (`schedule/book.ts`, `schedule/calendly-events.ts`). */
const BOOK_ACTION = 'schedule.book';
/** The object kinds of the schedule's rows about bookings (`schedule/book.ts`, `sweep.ts`). */
const SCHEDULE_KINDS: ReadonlySet<string> = new Set(['schedule_booking', 'schedule_holds_sweep']);
/** The object kinds of the inbox's rows about records, and the inbox type of each. */
const INBOX_KINDS: ReadonlyMap<string, InboxTypeKey> = new Map([
  ['inbox_conversation', 'inbox_conversation'],
  ['inbox_message', 'inbox_message'],
  ['inbox_sweep', 'inbox_message'],
  ['lead', 'lead'],
]);
/**
 * The action of a delivery status (`inbox/signals.ts`): its row is about the channel, but one of a
 * read mark (Messenger, Instagram) counts the messages it changed (`changed`).
 */
const STATUS_ACTION = 'inbox.message.status';
/** The inbox's actions whose row repeats the author of the message (`inbox/outbound.ts`). */
const AUTHOR_ACTIONS: ReadonlySet<string> = new Set(['inbox.message.queue', 'inbox.message.send']);
/** The action whose row repeats the AI state of the conversation (`inbox/ai/drafts.ts`). */
const RELEASE_ACTION = 'inbox.conversation.release';
/** The object kind of the rows of a restore of the workspace (`restore/` of the staff app). */
const RESTORE_KIND = 'tenant_restore_run';
/**
 * By object kind, the members that count records of every type: the stages of the records' split
 * storage (`records-split.ts` of @erp/db), a restore of the workspace (`restore/` of the staff
 * app), whose totals are per table and per event topic and whose versions tell per table how often
 * a record was saved, an exchange with the assistant
 * (`ai/conversations.ts`), whose tools found records of any type for the member who asked, the
 * upkeep of stored totals (`jobs/totals-sync.ts`, `jobs/totals-check.ts`), whose types the row does
 * not name; its other members count stored totals. A load of another system's data
 * (`intake/settle.ts`, `jobs/intake-sweep.ts`) names no type either: its ledger holds a row, and its
 * project a link, for each record written; its other members count runs and rows of files.
 */
const COUNTS_OF_ALL: ReadonlyMap<string, readonly string[]> = new Map([
  ['tenant_storage', ['rows', 'removed', 'index_rows']],
  [RESTORE_KIND, ['tables', 'outbox', 'totals', 'versions']],
  ['ai_conversation', ['groundsCount']],
  ['totals', ['applied', 'built', 'deleted']],
  ['intake_run', ['written', 'refused', 'writes']],
  ['intake_project', ['links']],
]);
/**
 * The object kinds whose `before` and `after` only a reader with the grant `customize` sees: module
 * settings (`settings-module/store.ts`) and offline working sets (`offline/settings.ts`).
 */
const CUSTOMIZE_KINDS: ReadonlySet<string> = new Set(['module_setting', 'offline_working_set']);
/** The object kinds of tenant payments (`tenant-payments/`): `{}` without the grant `customize`. */
const PAYMENT_KINDS: ReadonlySet<string> = new Set(['payment', 'payments', 'payment_account']);
/** The object kind of the rows of uploads (`procedures/files.ts`, `jobs/file-jobs.ts`). */
const FILE_KIND = 'file';
/** The object kind of the rows of stored document files (`finance/renders.ts`). */
const DOCUMENT_FILE_KIND = 'document_render';

/**
 * By object kind of the money and tax settings: the members of `changes` a reader without the grant
 * `customize` sees. They are what every member reads anyway (`money.context`, `money.rates.table`);
 * any other member of such a row, a later one too, is cut for that reader.
 */
const MONEY_SHOWN: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  [
    'legal_entity',
    new Set([
      'id',
      'code',
      'name',
      'baseCurrency',
      'timeZone',
      'fiscalYearStartMonth',
      'isDefault',
      'archivedAt',
    ]),
  ],
  ['exchange_rate', new Set(['rate'])],
  // Listed only with the grant (`finance.tax.registrations.list`, `finance.vat.history`).
  ['tax_registration', new Set()],
  ['vat_check', new Set()],
]);

/** The detail of a money or tax settings row, its `changes` cut to `shown`. */
function shownChanges(detail: Json, shown: ReadonlySet<string>): Json {
  const changes = (detail as { changes?: unknown } | null)?.changes;
  if (typeof changes !== 'object' || changes === null || Array.isArray(changes)) return {};
  return {
    changes: Object.fromEntries(Object.entries(changes).filter(([key]) => shown.has(key))),
  };
}

/** `detail` without `members`. */
function without(detail: Json, members: readonly string[]): Json {
  if (typeof detail !== 'object' || detail === null || Array.isArray(detail)) return detail;
  return Object.fromEntries(Object.entries(detail).filter(([key]) => !members.includes(key)));
}

const isObject = (value: unknown): value is { [key: string]: Json } =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `counts` without its members named `prefix…`, and the sum of what went; null when it has none. */
function cutCounts(counts: Json | undefined, prefix: string) {
  if (!isObject(counts)) return null;
  const all = Object.entries(counts);
  const rest = all.filter(([key]) => !key.startsWith(prefix));
  if (rest.length === all.length) return null;
  const gone = all.reduce(
    (sum, [key, n]) => (key.startsWith(prefix) && typeof n === 'number' ? sum + n : sum),
    0,
  );
  return { rest: Object.fromEntries(rest), gone };
}

/**
 * The detail of a restore's row without what it counts of the members' own things: the tables
 * `personal_*`, with the versions the swap gave them (how often somebody saved), the event topics
 * `personal.*`, and these events in the total `setAside`, whose difference to the topics left would
 * give their number away. The total `reopened` (the events an undo sends after all) names no topics,
 * so nothing can be taken off it: it is left out whole, whatever it counts.
 */
function withoutPersonalCounts(detail: Json): Json {
  if (!isObject(detail)) return detail;
  const { outbox } = detail;
  const tables = cutCounts(detail.tables, 'personal_');
  const versions = cutCounts(detail.versions, 'personal_');
  const topics = isObject(outbox) ? cutCounts(outbox.byTopic, 'personal.') : null;
  const cut = { ...detail };
  if (tables) cut.tables = tables.rest;
  if (versions) cut.versions = versions.rest;
  if (isObject(outbox)) {
    const shown = Object.fromEntries(Object.entries(outbox).filter(([key]) => key !== 'reopened'));
    if (topics) {
      shown.byTopic = topics.rest;
      if (typeof outbox.setAside === 'number') shown.setAside = outbox.setAside - topics.gone;
    }
    cut.outbox = shown;
  }
  return cut;
}

type DetailReader = Pick<TenantContext, 'db' | 'schema' | 'policy' | 'store' | 'actor' | 'grants'>;
type DetailRow = Pick<AuditLogRow, 'action' | 'object_kind' | 'object_id' | 'detail'>;
/** What the masking must be told of a row beyond the row itself. */
type About = Pick<AuditDetailInput, 'typeId' | 'copies' | 'counts'> & { objectId?: string };

/** The record type `detail` names itself, if any. */
const typeIdIn = (detail: Json): unknown => (detail as { typeId?: unknown } | null)?.typeId;

/** The record types of the imports of `rows` that do not name it (rows written before T12GS06b). */
async function importTypes(
  t: DetailReader,
  rows: readonly DetailRow[],
): Promise<Map<string, string>> {
  const ids = rows
    .filter((r) => isImport(t, r) && typeof typeIdIn(r.detail) !== 'string')
    .map((r) => r.object_id);
  if (ids.length === 0) return new Map();
  const found = await t.db.read((tx) =>
    tx.query<{ id: string; type_id: string }>(
      `select id::text as id, type_id::text as type_id from tenant.imports
        where tenant_id = $1::uuid and id = any($2::uuid[])`,
      [tx.tenantId, ids],
    ),
  );
  return new Map(found.map((r) => [r.id, r.type_id]));
}

/** Whether `r` is about one import; the row of the daily sweep has the tenant as its object. */
const isImport = (t: DetailReader, r: DetailRow): boolean =>
  r.object_kind === 'import' && UUID.test(r.object_id) && r.object_id !== t.db.tenantId;

/**
 * For the rows of a page that repeat record values or count records without naming the type: the
 * type, the fields and the counts, from the stored bindings of the schedule and the inbox (each
 * read only when the page has a row of its kinds). A binding that is gone names no type, so such a
 * row shows nothing.
 */
async function aboutOf(
  t: DetailReader,
  rows: readonly DetailRow[],
): Promise<(row: DetailRow) => About> {
  const booking = rows.some((r) => SCHEDULE_KINDS.has(r.object_kind))
    ? (await readScheduleBinding(t.db, t.schema)).stored?.schedule_booking
    : undefined;
  // As stored, a binding may lack a type (`parseStored`): that one names no type then.
  const inbox: Partial<InboxBindings> | null = rows.some(
    (r) => INBOX_KINDS.has(r.object_kind) || r.action === STATUS_ACTION,
  )
    ? (await readBinding(t.db, t.schema)).stored
    : null;
  const imports = await importTypes(t, rows);

  return (r) => {
    if (r.object_kind === DOCUMENT_FILE_KIND) {
      // The row is about one document, which the reader must be able to read now. The size and the
      // hash are of a file that may show fields hidden from the reader (`renderDownloadAllowed`).
      const documentId = (r.detail as { documentId?: unknown } | null)?.documentId;
      return {
        objectId: typeof documentId === 'string' ? documentId : '',
        copies: { bytes: null, sha256: null },
      };
    }
    if (r.action === POST_ACTION) {
      const types = invoicingTypes(t.schema);
      return { copies: { vatCheck: (types && columns(types.invoice).buyer_vat_number) ?? null } };
    }
    if (r.object_kind === 'schedule_booking' && r.action === BOOK_ACTION) {
      const fields = booking?.typeId === typeIdIn(r.detail) ? booking?.fields : undefined;
      return {
        copies: {
          startsAt: fields?.starts_at ?? null,
          endsAt: fields?.ends_at ?? null,
          source: fields?.source ?? null,
        },
      };
    }
    if (SCHEDULE_KINDS.has(r.object_kind)) return { typeId: booking?.typeId ?? null };
    if (r.object_kind === 'inbox_channel' && r.action === STATUS_ACTION) {
      return { counts: { changed: inbox?.inbox_message?.typeId ?? null } };
    }
    const inboxType = INBOX_KINDS.get(r.object_kind);
    if (inboxType) {
      const about: About = { typeId: inbox?.[inboxType]?.typeId ?? null };
      if (AUTHOR_ACTIONS.has(r.action)) {
        about.copies = { author: inbox?.inbox_message?.fields.author ?? null };
      } else if (r.action === RELEASE_ACTION) {
        // The field is optional: without it no record holds the state.
        const field = inbox?.inbox_conversation?.fields.ai_state;
        about.copies = field ? { aiState: field } : {};
      } else if (r.object_kind === 'inbox_message') {
        // The assignment of an incoming message says how many leads its sender fits.
        const lead = inbox?.lead?.typeId ?? null;
        about.counts = { leadCandidates: lead, newLead: lead };
      }
      return about;
    }
    if (isImport(t, r) && typeof typeIdIn(r.detail) !== 'string') {
      return { typeId: imports.get(r.object_id) ?? null };
    }
    const all = COUNTS_OF_ALL.get(r.object_kind);
    return all ? { counts: Object.fromEntries(all.map((member) => [member, EVERY_TYPE])) } : {};
  };
}

/**
 * The details of `rows` as the member of `t` may see them now (`auditDetailsFor`). A
 * `schedule.book` row has the booking record's id as its object and repeats three of its values;
 * the stored schedule binding names their fields. When the binding is gone or names another type
 * now, those values are not shown. Rows that count records are cut to what the member may read
 * (`aboutOf`). The row of a stored document file is `{}` for a reader who cannot read the document.
 * The name of a file is never shown, nor the size and the hash of a document's file. A reader
 * without `customize` sees the rows of money and tax settings cut to `MONEY_SHOWN` and those of
 * `CUSTOMIZE_KINDS` without their values. The row
 * of a raised counter is `{}` for a reader who does not see that counter. No reader gets the counts
 * of the members' own things in the row of a restore.
 */
export async function auditDetails(t: DetailReader, rows: readonly DetailRow[]): Promise<Json[]> {
  const about = await aboutOf(t, rows);
  const details = await auditDetailsFor(
    { db: t.db, schema: t.schema, policy: t.policy, actor: t.actor },
    rows.map((r) => ({
      objectKind: r.object_kind,
      objectId: r.object_id,
      detail: r.detail,
      ...about(r),
    })),
  );
  const counters = t.grants.customize
    ? await visibleCounterObjects(
        t,
        rows.filter((r) => r.object_kind === COUNTER_AUDIT_KIND).map((r) => r.object_id),
      )
    : new Set<string>();
  return details.map((detail, i) => {
    const kind = rows[i]?.object_kind ?? '';
    if (kind === COUNTER_AUDIT_KIND) return counters.has(rows[i]?.object_id ?? '') ? detail : {};
    if (kind === RESTORE_KIND) return withoutPersonalCounts(detail);
    if (kind === FILE_KIND) return without(detail, ['name']);
    if (t.grants.customize) return detail;
    if (PAYMENT_KINDS.has(kind)) return {};
    if (CUSTOMIZE_KINDS.has(kind)) return without(detail, ['before', 'after']);
    const shown = MONEY_SHOWN.get(kind);
    return shown ? shownChanges(detail, shown) : detail;
  });
}

/** What a reader of the log may filter by, as the caller sent it (`audit.list`, the export). */
export type AuditFilterInput = Omit<AuditPageFilter, 'actor'>;

/** Why the filter values of `given` are refused; an empty list when they are fine. */
export function auditFilterIssues(
  given: AuditFilterInput & { cursor?: string | undefined },
): { path: string; code: string }[] {
  const issues: { path: string; code: string }[] = [];
  if (given.from !== undefined && auditDateOf(given.from) === null) {
    issues.push({ path: 'from', code: 'invalid_date' });
  }
  if (given.to !== undefined && auditDateOf(given.to) === null) {
    issues.push({ path: 'to', code: 'invalid_date' });
  }
  if (given.cursor !== undefined && decodeAuditCursor(given.cursor) === null) {
    issues.push({ path: 'cursor', code: 'invalid_cursor' });
  }
  if (given.actorUserId !== undefined && !UUID.test(given.actorUserId)) {
    issues.push({ path: 'actorUserId', code: 'invalid_id' });
  }
  // PostgreSQL refuses a NUL character in a parameter; no row's text holds one.
  for (const path of ['action', 'objectKind'] as const) {
    if (given[path]?.includes('\0')) issues.push({ path, code: 'invalid_value' });
  }
  return issues;
}

/** The reader's filter of `given` (checked by `auditFilterIssues`), without what is not set. */
export function auditFilterOf(given: AuditFilterInput): AuditPageFilter {
  return {
    ...(given.from !== undefined ? { from: given.from } : {}),
    ...(given.to !== undefined ? { to: given.to } : {}),
    ...(given.actorUserId !== undefined ? { actorUserId: given.actorUserId } : {}),
    ...(given.action !== undefined ? { action: given.action } : {}),
    ...(given.objectKind !== undefined ? { objectKind: given.objectKind } : {}),
    ...(given.staffOnly === true ? { staffOnly: true } : {}),
  };
}

/**
 * One page of the log as the member of `t` may see it: the rows of the shared reader with the
 * staff names and the masked details. `audit.list` and the export (`routes/audit-export.ts`) both
 * answer with it, in a support session too, which reads as the member.
 */
export async function auditItems(
  t: DetailReader,
  filter: AuditPageFilter,
  cursor: AuditCursor | null,
  limit: number,
) {
  const { page, names } = await t.db.read(async (tx) => {
    const page = await readAuditPage(tx, filter, cursor, limit, { reader: 'tenant' });
    const staffIds = page.rows.flatMap((r) => (r.actor_staff_id ? [r.actor_staff_id] : []));
    return { page, names: await auditStaffNames(tx, staffIds) };
  });
  const details = await auditDetails(t, page.rows);
  return {
    items: page.rows.map((r, i) => ({
      id: r.id,
      at: new Date(r.at).toISOString(),
      actorUserId: r.actor_user_id,
      actorStaffId: r.actor_staff_id,
      staffName: r.actor_staff_id ? (names.get(r.actor_staff_id.toLowerCase()) ?? null) : null,
      action: r.action,
      objectKind: r.object_kind,
      objectId: r.object_id,
      detail: details[i] ?? {},
      requestId: r.request_id,
    })),
    nextCursor: page.nextCursor,
  };
}

/** One row of the log as `audit.list` answers it. */
export type AuditItem = Awaited<ReturnType<typeof auditItems>>['items'][number];

export const audit = {
  list: impl.audit.list.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    const given = input ?? {};
    const issues = auditFilterIssues(given);
    if (issues.length > 0) throw errors.VALIDATION({ data: { issues } });
    const cursor = given.cursor === undefined ? null : decodeAuditCursor(given.cursor);
    return auditItems(t, auditFilterOf(given), cursor, given.limit ?? AUDIT_PAGE);
  }),
};
