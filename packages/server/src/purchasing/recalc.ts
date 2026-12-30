// The job `purchasing.recalc` (design part 17, 4.3): the stored nets and the total of a draft order
// follow its lines within a moment. It takes every `record.*` event, so the type is judged first,
// before any read of the event's record. Of the order everything is read under its lock, as the
// system, in the one change that writes it, and only what differs is written: its own writes change
// no field of a person, which starts no computation, so its events end the loop. A placed or
// cancelled order is never touched, and a placing never reads what stands here.
//
// `../invoicing/recalc.ts` reads a customer, products and rates before its change, so it has to
// start again when the draft moved meanwhile. An order rests on its own rows only: nothing is read
// before the lock but which order the event is about, so there is nothing to start again for.
//
// LOCKS: the order, then its lines (`@erp/records/system`, the head of `store/documents.ts`). A
// member's save of a line locks its order first too, so the two never deadlock.
import type { Actor, OutboxEvent, TenantDb, TenantReadTx, TenantWriteTx } from '@erp/db';
import type { JobContext } from '@erp/jobs';
import type { Money, RecordRow, RecordTypeDef, SchemaView } from '@erp/records';
import { isSystemField } from '@erp/records/model';
import {
  lockDocument,
  readChildren,
  type SystemCtx,
  systemPolicy,
  writeSystemColumns,
  writeSystemRows,
} from '@erp/records/system';
import { registerRecordReaction } from '../assistant/reactions.ts';
import { columns } from '../invoicing/context.ts';
import { recordDetail, rowEvents } from '../invoicing/events.ts';
import { everyRow, holds, type ReadAs, storeOn, valuesByField } from '../invoicing/rows.ts';
import { publishedSchemaIn } from '../packs/index.ts';
import { defaultSchemaOf } from '../usage-sweep.ts';
import { type PurchasingTypes, purchasingTypes } from './context.ts';
import { countLines, draftFigures, MAX_LINES } from './orders.ts';
import { purchasingReact } from './reaction.ts';

registerRecordReaction('purchasing.recalc', purchasingReact);

export const PURCHASING_RECALC_JOB = 'purchasing.recalc';

export interface RecalcOptions {
  /** The published schema of a tenant, to judge the event's type; default `defaultSchemaOf`. */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

/** Ends the change with nothing written: no draft any more, or nothing to change. */
class Settled extends Error {}

// ---------- which order an event is about ----------

/** A type whose saves move the figures of an order; `parent`: the column that names the order. */
interface Source {
  type: RecordTypeDef;
  parent: string | null;
}
/** The one list of those types. Any other event ends the job before a query. */
const sourcesOf = ({ order, orderLine }: PurchasingTypes): Source[] => [
  { type: order, parent: null },
  { type: orderLine, parent: 'order_id' },
];

interface Written {
  typeId: string;
  id: string;
  /** The version the event tells of; null in an event that is none of a record's own. */
  version: number | null;
}

/** The record an event names, or null; the ids are looked up in the run's own tenant only. */
function writtenOf(event: JobContext['event']): Written | null {
  const { typeId, id, version } = Object(event?.payload) as Record<string, unknown>;
  if (!isId(typeId) || !isId(id)) return null;
  return { typeId, id, version: typeof version === 'number' ? version : null };
}

/**
 * The order whose figures the write may have changed, from the history of the record: the version the
 * event tells of, and the last one up to it that set the line's order, which a removed line has too.
 * That is the order the line was made on: the store would let a line go to another draft, but the
 * guard of its table refuses it (`document_line_guard_op`, migration 1700: `document_parent`), so
 * there is no old order to bring up to date. An invoice line has the milder guard and does move.
 * Null when that version is a write of the system, this job's included: it changed a system field and
 * beside it only formulas over the row, which follow in the same write. A formula a figure rests on
 * may read the figure (a discount from `net_amount`): counted as a change, the job would start itself
 * without end. No person writes a system field, so no save of theirs is taken for one of the system.
 */
async function orderOf(
  db: TenantDb,
  { type, parent }: Source,
  { id, version }: Written,
): Promise<string | null> {
  if (version === null) return parent === null ? id : null;
  const parentField = parent === null ? null : (columns(type)[parent] ?? null);
  const rows = await db.read((tx) =>
    tx.query<{ version: number; fields: string[]; parent: [unknown, unknown] | null }>(
      `select v.version, array(select jsonb_object_keys(v.changes)) as fields,
              v.changes -> $5::text as parent
         from tenant.record_versions v
        where v.tenant_id = $1::uuid and v.type_id = $2::uuid and v.record_id = $3::uuid
          and v.version <= $4::int and (v.version = $4::int or v.changes ? $5::text)
        order by v.version desc
        limit 2`,
      [tx.tenantId, type.id, id, version, parentField ?? ''],
    ),
  );
  const own = rows.find((row) => Number(row.version) === version);
  const system = new Set(type.fields.filter((f) => isSystemField(type, f)).map((f) => f.id));
  const computed = new Set(type.fields.filter((f) => f.computed !== undefined).map((f) => f.id));
  if (
    own?.fields.some((field) => system.has(field)) &&
    own.fields.every((field) => system.has(field) || computed.has(field))
  ) {
    return null;
  }
  if (parent === null) return id;
  const order = rows.find((row) => row.parent !== null)?.parent?.[1];
  return isId(order) ? order : null;
}

// ---------- the figures of one draft ----------

interface Outcome {
  before: RecordRow;
  after: RecordRow;
  events: OutboxEvent[];
}

/** `rows` in parts of `MAX_LINES`, the most one system write takes and one computation judges. */
function* parts(rows: readonly RecordRow[]): Generator<RecordRow[]> {
  for (let at = 0; at < rows.length; at += MAX_LINES) yield rows.slice(at, at + MAX_LINES);
}

/**
 * The lines of the draft `header`, by id, whose net goes while it has more than `MAX_LINES` lines.
 * No net is given above that number, so one that is stored was right when the order was last within
 * it. Whatever the event, each is held against its line and the header as they stand: a changed line
 * loses its own, another currency takes all of them. The job writes nets only within the limit, and
 * a line made later has none, so by every way of the product these are `MAX_LINES` at most; rows
 * written past it may be more. A net that goes comes back with the first event that finds the order
 * within the limit again.
 */
async function untrueNets(
  tx: TenantReadTx,
  as: ReadAs,
  types: PurchasingTypes,
  header: RecordRow,
): Promise<RecordRow[]> {
  const { orderLine } = types;
  const { order_id, net_amount } = columns(orderLine) as Record<string, string>;
  const rows = await everyRow(storeOn(tx, as), orderLine, {
    v: 1,
    root: {
      op: 'and',
      args: [
        { op: 'eq', left: { field: order_id as string }, right: { value: header.id } },
        { op: 'not', arg: { op: 'empty', arg: { field: net_amount as string } } },
      ],
    },
  });
  return [...parts(rows)].flatMap((some) => {
    const { lines } = draftFigures(as.schema, types, header, some);
    const nets = new Map(lines.map(({ id, net }) => [id, net]));
    return some.filter(
      (row) => !holds(row, valuesByField(orderLine, { net_amount: nets.get(row.id) ?? null })),
    );
  });
}

/** Writes the figures of the order `id` as it stands under its lock, or throws `Settled`. */
async function write(tx: TenantWriteTx, actor: Actor, id: string): Promise<Outcome> {
  const schema = await publishedSchemaIn(tx);
  const types = purchasingTypes(schema);
  if (types === null) throw new Settled();
  const { order, orderLine } = types;
  const c: SystemCtx = { tx, schema, actor };
  const before = await lockDocument(c, order.id, id);
  if (before?.status !== 'draft') throw new Settled();

  // Above the most an order may have there is no total, and no net that is known to be wrong.
  let lines: RecordRow[];
  let nets = new Map<string, Money | null>();
  let netTotal: Money | null = null;
  // Counted first: `readChildren` throws above that number.
  const as = { schema, policy: systemPolicy(), actor };
  if ((await countLines(tx, as, types, id)) <= MAX_LINES) {
    lines = await readChildren(c, orderLine.id, columns(orderLine).order_id as string, id);
    const figures = draftFigures(schema, types, before, lines);
    nets = new Map(figures.lines.map((l) => [l.id, l.net]));
    netTotal = figures.netTotal;
  } else {
    lines = await untrueNets(tx, as, types, before);
  }
  // One call for all lines of an order within the limit: a row that already holds its net is not
  // written.
  const written: RecordRow[] = [];
  for (const some of parts(lines)) {
    const rows = some.map((row) => ({
      id: row.id,
      values: valuesByField(orderLine, { net_amount: nets.get(row.id) ?? null }),
    }));
    written.push(...(await writeSystemRows(c, orderLine.id, rows)));
  }
  const total = valuesByField(order, { net_total: netTotal });
  const after = holds(before, total) ? before : await writeSystemColumns(c, order.id, id, total);
  const events = [...rowEvents(lines, written), ...rowEvents([before], [after])];
  if (events.length === 0) throw new Settled();
  return { before, after, events };
}

// ---------- the job ----------

/** The handler of `purchasing.recalc`. */
export async function recalcOrders(ctx: JobContext, options: RecalcOptions = {}): Promise<void> {
  const written = writtenOf(ctx.event);
  if (written === null) return;
  const types = purchasingTypes(await (options.schemaOf ?? defaultSchemaOf)(ctx.tenantId));
  if (types === null) return;
  const source = sourcesOf(types).find(({ type }) => type.id === written.typeId);
  if (source === undefined) return;
  const id = await orderOf(ctx.db, source, written);
  if (id === null) return;
  const actor = { userId: null, staffId: null, requestId: ctx.idempotencyKey };
  try {
    await ctx.commit<Outcome>({
      actor,
      action: PURCHASING_RECALC_JOB,
      object: { kind: 'record', id },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => write(tx, actor, id),
      audit: ({ before, after }) => recordDetail(before, after),
      events: ({ events }) => events,
    });
  } catch (error) {
    if (!(error instanceof Settled)) throw error;
  }
}
