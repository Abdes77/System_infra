// Who uses a connection (docs/design/part-40-changes.md, D17). Each module that names a connection
// registers one kind and a function that counts its uses; `connectionUses` answers kinds and
// numbers and nothing else: no name, id or text of what uses it. A test reads the catalog and
// fails for a tenant table with a `connection_id` that is neither registered with `tableUse` nor
// an exception. This module imports no workflow code of the server, which imports the connectors.
import {
  ConfigConflictError,
  ConfigFormatError,
  effectiveConfig,
  type ObjectKind,
} from '@erp/config';
import { loadConfigInput } from '@erp/config/server';
import type { TenantDb } from '@erp/db';
import { workflowBodySchema, workflowRefs } from '@erp/workflow';

/** One workspace: its handle, never a tenant id from the caller. */
export interface ConnectionUseContext {
  db: TenantDb;
}

export interface ConnectionUse {
  kind: string;
  /** How many things of this kind use the connection; its id is a UUID in lower case. */
  count(ctx: ConnectionUseContext, connectionId: string): Promise<number>;
  /** The tenant table whose `connection_id` this kind counts (`tableUse`). */
  table?: string;
}

export interface ConnectionUseCount {
  kind: string;
  count: number;
}

/** A connection as a configuration object may name it: by its id, or by its key here. */
export interface UsedConnection {
  id: string;
  /** The connection's key in this workspace; null when it has none. */
  key: string | null;
}

/** Tenant tables with a `connection_id` whose rows are no use: they go with the connection. */
export const CONNECTION_USE_EXCEPTIONS: readonly string[] = [
  'connector_calls',
  'integration_oauth',
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TABLE_NAME = /^[a-z_]+$/;

const uses = new Map<string, ConnectionUse>();

/** Registers a kind at module load; the same kind twice throws. */
export function defineConnectionUse(use: ConnectionUse): ConnectionUse {
  if (uses.has(use.kind)) throw new TypeError(`defineConnectionUse: duplicate kind ${use.kind}`);
  uses.set(use.kind, use);
  return use;
}

/** For tests only: takes a kind a test defined out again. */
export function removeConnectionUseForTests(kind: string): void {
  uses.delete(kind);
}

/** The tables of the registered kinds. */
export function connectionUseTables(): string[] {
  return [...uses.values()].flatMap((use) => (use.table === undefined ? [] : [use.table]));
}

/**
 * Of the tenant tables with a `connection_id`, those nobody registered and that are no
 * exception: their rows would be cut off without a word.
 */
export function unregisteredConnectionTables(tables: readonly string[]): string[] {
  const known = new Set([...connectionUseTables(), ...CONNECTION_USE_EXCEPTIONS]);
  return tables.filter((table) => !known.has(table));
}

/**
 * What uses the connection in this workspace, by kind: only counts above 0, sorted by kind.
 * A text that is no UUID names no connection. A count that fails throws: what cannot be read is
 * never answered as "no use".
 */
export async function connectionUses(
  ctx: ConnectionUseContext,
  connectionId: string,
): Promise<ConnectionUseCount[]> {
  if (!UUID.test(connectionId)) return [];
  const id = connectionId.toLowerCase();
  const found: ConnectionUseCount[] = [];
  for (const use of uses.values()) {
    const count = await use.count(ctx, id);
    if (count > 0) found.push({ kind: use.kind, count });
  }
  return found.sort((a, b) => (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0));
}

/** The rows of a tenant table with a `connection_id`, whatever their status. */
export function tableUse(kind: string, table: string): ConnectionUse {
  // The name goes into the query text: a constant in code, checked all the same.
  if (!TABLE_NAME.test(table)) throw new TypeError(`tableUse: invalid table name for ${kind}`);
  return {
    kind,
    table,
    count: (ctx, connectionId) =>
      ctx.db.read(async (tx) => {
        const [row] = await tx.query<{ n: number }>(
          `select count(*)::int as n from tenant.${table}
            where tenant_id = $1::uuid and connection_id = $2::uuid`,
          [tx.tenantId, connectionId],
        );
        return row?.n ?? 0;
      }),
  };
}

// ---------- configuration ----------

/** An object of the configuration as it is judged: its id and its body. */
interface Judged {
  id: string;
  body: unknown;
}

type Side = 'published' | 'draft';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The live objects of a kind as the loader reads them; none without a configuration. */
async function loadedObjects(db: TenantDb, side: Side, kind: ObjectKind): Promise<Judged[]> {
  try {
    const stack = await loadConfigInput(
      db.tenantId,
      side === 'draft' ? { preview: { stack: 'full', readOnly: true } } : {},
    );
    return effectiveConfig(stack).objects.filter((o) => o.kind === kind);
  } catch (error) {
    // The loader refuses a configuration with one broken body as a whole, and answers
    // `not_provisioned` for a published version without a row too: what is stored tells a
    // workspace without a configuration (none) from one that cannot be read (throws).
    const unprovisioned =
      error instanceof ConfigConflictError && error.reason === 'not_provisioned';
    if (unprovisioned || error instanceof ConfigFormatError) return storedObjects(db, side, kind);
    throw error;
  }
}

/** Stored entries by object id; a broken document may hold one id twice, and both are judged. */
type Entries = Map<string, unknown[]>;

/**
 * The entries of a stored document: its `objects`, or for the marker of storage 2
 * (`{ stored: 'rows' }`) what `rows` reads. Any other form is refused.
 */
async function entriesOfStored(
  stored: unknown,
  rows: () => Promise<{ id: string; entry: unknown }[]>,
): Promise<Entries> {
  const entries: Entries = new Map();
  if (isObject(stored) && Array.isArray(stored.objects)) {
    for (const entry of stored.objects) {
      const id = String(isObject(entry) ? entry.id : entry);
      entries.set(id, [...(entries.get(id) ?? []), entry]);
    }
  } else if (isObject(stored) && stored.stored === 'rows') {
    for (const row of await rows()) entries.set(row.id, [row.entry]);
  } else {
    throw new Error('a stored configuration document cannot be read');
  }
  return entries;
}

/**
 * The tenant's own entries of a kind as stored, without the loader: of the published version, or
 * of the open draft (its base version with the draft's entries over it; none without a draft).
 * Each with its body, or its patch.
 */
async function storedObjects(db: TenantDb, side: Side, kind: ObjectKind): Promise<Judged[]> {
  const entries = await db.read(async (tx) => {
    const [state] = await tx.query<{
      published_version: number;
      draft: unknown;
      draft_base_version: number | null;
    }>(
      `select published_version, draft, draft_base_version from tenant.config_state
        where tenant_id = $1::uuid`,
      [tx.tenantId],
    );
    const none: Entries = new Map();
    if (!state) return none;
    const versionEntries = async (version: number): Promise<Entries> => {
      const [row] = await tx.query<{ doc: unknown }>(
        `select doc from tenant.config_versions where tenant_id = $1::uuid and version = $2`,
        [tx.tenantId, version],
      );
      if (!row) throw new Error('a stored configuration version is missing');
      return entriesOfStored(row.doc, () =>
        tx.query<{ id: string; entry: unknown }>(
          `select distinct on (object_id) object_id::text as id, entry
             from tenant.config_object_revs
            where tenant_id = $1::uuid and from_version <= $2
            order by object_id, from_version desc`,
          [tx.tenantId, version],
        ),
      );
    };
    if (side === 'published') return versionEntries(state.published_version);
    if (state.draft === null || state.draft_base_version === null) return none;
    const draft = await entriesOfStored(state.draft, () =>
      tx.query<{ id: string; entry: unknown }>(
        `select object_id::text as id, entry from tenant.config_draft_entries
          where tenant_id = $1::uuid`,
        [tx.tenantId],
      ),
    );
    // A draft in the whole form holds every entry; one stored as rows only what differs.
    if (isObject(state.draft) && Array.isArray(state.draft.objects)) return draft;
    return new Map([...(await versionEntries(state.draft_base_version)), ...draft]);
  });
  const found: Judged[] = [];
  for (const [id, stored] of entries) {
    for (const entry of stored) {
      if (!isObject(entry) || entry.kind !== kind || entry.removed === true) continue;
      found.push({ id, body: entry.body ?? entry.patch ?? entry });
    }
  }
  return found;
}

/**
 * A kind of the configuration: counts the objects of `kind`, each once, over the published
 * version and the open draft whose body `names` the connection, and those `more` finds
 * elsewhere.
 */
export function configUse(
  kind: ObjectKind,
  names: (body: unknown, connection: UsedConnection) => boolean,
  more?: (ctx: ConnectionUseContext, connection: UsedConnection) => Promise<readonly string[]>,
): ConnectionUse {
  return {
    kind,
    async count(ctx, connectionId) {
      const key = await ctx.db.read(async (tx) => {
        const [row] = await tx.query<{ key: string }>(
          `select key from tenant.integration_connections
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, connectionId],
        );
        return row?.key ?? null;
      });
      const connection: UsedConnection = { id: connectionId, key };
      const ids = new Set<string>();
      for (const side of ['published', 'draft'] as const) {
        for (const object of await loadedObjects(ctx.db, side, kind)) {
          if (names(object.body, connection)) ids.add(object.id);
        }
      }
      for (const id of (await more?.(ctx, connection)) ?? []) ids.add(id);
      return ids.size;
    },
  };
}

// ---------- workflows ----------

/** Whether a workflow body uses the connection: by its references, or, broken, by its text. */
function workflowNames(body: unknown, { id }: UsedConnection): boolean {
  if (!workflowBodySchema.safeParse(body).success) {
    return (JSON.stringify(body) ?? '').toLowerCase().includes(id);
  }
  return workflowRefs(body).some((ref) => ref.kind === 'connection' && ref.id.toLowerCase() === id);
}

/**
 * The workflows with an open run that uses the connection: a run works from its own stored
 * definition, whatever the configuration says now, and fails when the connection is gone.
 */
async function openRunWorkflows(
  ctx: ConnectionUseContext,
  connection: UsedConnection,
): Promise<string[]> {
  const definitions = await ctx.db.read((tx) =>
    tx.query<{ id: string; body: unknown }>(
      `select d.workflow_id::text as id, d.body from tenant.workflow_definitions d
        where d.tenant_id = $1::uuid and exists (
          select 1 from tenant.workflow_runs r
           where r.tenant_id = $1::uuid and r.workflow_id = d.workflow_id and r.def_hash = d.hash
             and r.status in ('running', 'waiting', 'paused'))`,
      [tx.tenantId],
    ),
  );
  return definitions.filter((d) => workflowNames(d.body, connection)).map((d) => d.id);
}

// ---------- the registered kinds ----------

defineConnectionUse(configUse('workflow', workflowNames, openRunWorkflows));
defineConnectionUse(tableUse('schedule', 'schedule_calendly'));
defineConnectionUse(tableUse('inbox', 'inbox_channels'));
