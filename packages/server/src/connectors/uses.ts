// Who uses a connection (docs/design/part-40-changes.md, D17). Each module that names a connection
// registers one kind and a function that counts its uses; `connectionUses` answers kinds and
// numbers and nothing else: no name, id or text of what uses it. A test reads the catalog and
// fails for a tenant table with a `connection_id` that is neither registered with `tableUse` nor
// an exception. This module imports no workflow code of the server, which imports the connectors.
import {
  CONFIG_SCHEMA_VERSION,
  ConfigConflictError,
  ConfigFormatError,
  type ConfigStack,
  dataSourceObjectBodySchema,
  effectiveConfig,
  isPatchEntry,
  migrateConfigDoc,
  OBJECT_KINDS,
  type ObjectKind,
  type Pin,
  parseConfigDoc,
  stackIssues,
} from '@erp/config';
import { getStoredDraft, layersOf, loadConfigInput } from '@erp/config/server';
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
  /** The tenant table whose `connection_id` this kind counts; without it the table is not registered. */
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

/**
 * Tenant tables with a `connection_id` whose rows are no use: `integration_oauth` goes with the
 * connection, `connector_calls` is the record of its calls and stays until the cleanup job. The
 * `connection_id` of the two `sso_` tables is one of `sso_connections` (company sign-on).
 */
export const CONNECTION_USE_EXCEPTIONS: readonly string[] = [
  'connector_calls',
  'integration_oauth',
  'sso_identities',
  'sso_link_codes',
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

/** For tests only, and not in `index.ts`: takes a kind a test defined out again. */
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
 * An id that is no UUID throws, and so does a count that fails or gives anything but a whole number
 * of 0 or more: what cannot be read is never answered as "no use". What it throws may name a
 * template version; it is for the log, not for an answer to a person.
 *
 * It judges no person: a procedure that answers this asks for the grant `config.edit.workflows`
 * first (D17).
 */
export async function connectionUses(
  ctx: ConnectionUseContext,
  connectionId: string,
): Promise<ConnectionUseCount[]> {
  if (!UUID.test(connectionId)) {
    throw new TypeError('connectionUses: the connection id is no UUID');
  }
  const id = connectionId.toLowerCase();
  const found: ConnectionUseCount[] = [];
  for (const use of uses.values()) {
    const count: unknown = await use.count(ctx, id);
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
      throw new Error(`connectionUses: the kind ${use.kind} gave no count`);
    }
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

/**
 * The patches of a kind that apply no more, each as its text: the loader leaves the object below
 * live without a word, and `getDraft` drops them, so the draft is read as it is stored.
 */
async function stalePatches(
  db: TenantDb,
  side: Side,
  kind: ObjectKind,
  { layers, doc }: ConfigStack,
): Promise<Judged[]> {
  const stored = side === 'draft' ? await getStoredDraft(db) : parseConfigDoc(doc);
  const entries: readonly unknown[] = stored?.objects ?? [];
  const patches = entries.filter(isPatchEntry).filter((entry) => entry.kind === kind);
  if (!stored || patches.length === 0) return [];
  const stale = new Set(
    stackIssues({ layers, doc: stored })
      .filter((issue) => issue.code === 'stale_patch' || issue.code === 'kind_changed')
      .map((issue) => issue.path),
  );
  return patches
    .filter((entry) => stale.has(`objects.${entry.id}`))
    .map((entry) => ({ id: entry.id, body: entry.patch }));
}

/**
 * The live objects of a kind as the loader reads them, and the patches it could not apply; none
 * without a configuration.
 */
async function loadedObjects(db: TenantDb, side: Side, kind: ObjectKind): Promise<Judged[]> {
  try {
    const stack = await loadConfigInput(
      db.tenantId,
      side === 'draft' ? { preview: { stack: 'full', readOnly: true } } : {},
    );
    const live = effectiveConfig(stack).objects.filter((o) => o.kind === kind);
    return [...live, ...(await stalePatches(db, side, kind, stack))];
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

/** A stored version or draft: its entries, and the templates it lies on. */
interface StoredConfig {
  entries: Entries;
  pins: Pin[];
}

/** An entry row of storage 2, in the format it was written in (null: the object is gone). */
interface EntryRow {
  id: string;
  format: number;
  entry: unknown;
}

/**
 * Throws `ConfigFormatError` for a format this build does not know: a later build may name a
 * connection in a way nobody here can see, so its text is not judged.
 */
function knownFormat(schemaVersion: unknown): void {
  migrateConfigDoc({ schemaVersion, objects: [] });
}

/**
 * The entries of a stored document: its `objects`, or for the marker of storage 2
 * (`{ stored: 'rows' }`) what `rows` reads. Any other form, and an unknown format, is refused.
 */
async function entriesOfStored(stored: unknown, rows: () => Promise<EntryRow[]>): Promise<Entries> {
  const entries: Entries = new Map();
  if (isObject(stored)) knownFormat(stored.schemaVersion);
  if (isObject(stored) && Array.isArray(stored.objects) && stored.stored === undefined) {
    for (const entry of stored.objects) {
      const id = String(isObject(entry) ? entry.id : entry);
      entries.set(id, [...(entries.get(id) ?? []), entry]);
    }
  } else if (isObject(stored) && stored.stored === 'rows' && stored.objects === undefined) {
    for (const row of await rows()) {
      if (row.entry !== null) knownFormat(row.format);
      entries.set(row.id, [row.entry]);
    }
  } else {
    throw new Error('a stored configuration document cannot be read');
  }
  return entries;
}

/**
 * The objects of a kind as stored, without the loader: of the published version, or of the open
 * draft (its base version with the draft's entries over it; none without a draft). The tenant's
 * own entries, each with its body, or its patch; an entry whose kind cannot be read may be of this
 * kind, so it is judged whole. And the objects of the pinned template, which names a connection by
 * its key, but for those an own entry removes or replaces with a body of its own. Under a patch
 * both are judged, so a patch to another connection counts for the old one too: the safe side.
 */
async function storedObjects(db: TenantDb, side: Side, kind: ObjectKind): Promise<Judged[]> {
  const { entries, pins } = await db.read(async (tx): Promise<StoredConfig> => {
    const [state] = await tx.query<{
      published_version: number;
      draft: unknown;
      draft_pins: Pin[] | null;
      draft_base_version: number | null;
    }>(
      `select published_version, draft, draft_pins, draft_base_version from tenant.config_state
        where tenant_id = $1::uuid`,
      [tx.tenantId],
    );
    const none = { entries: new Map(), pins: [] };
    if (!state) return none;
    const versionEntries = async (version: number): Promise<StoredConfig> => {
      const [row] = await tx.query<{ doc: unknown; pins: Pin[] }>(
        `select doc, pins from tenant.config_versions where tenant_id = $1::uuid and version = $2`,
        [tx.tenantId, version],
      );
      if (!row) throw new Error('a stored configuration version is missing');
      const entries = await entriesOfStored(row.doc, () =>
        tx.query<EntryRow & Record<string, unknown>>(
          `select distinct on (object_id) object_id::text as id, format, entry
             from tenant.config_object_revs
            where tenant_id = $1::uuid and from_version <= $2
            order by object_id, from_version desc`,
          [tx.tenantId, version],
        ),
      );
      return { entries, pins: row.pins };
    };
    if (side === 'published') return versionEntries(state.published_version);
    if (state.draft === null || state.draft_base_version === null) return none;
    const draftPins = state.draft_pins ?? [];
    const draft = await entriesOfStored(state.draft, () =>
      tx.query<EntryRow & Record<string, unknown>>(
        `select object_id::text as id, format, entry from tenant.config_draft_entries
          where tenant_id = $1::uuid`,
        [tx.tenantId],
      ),
    );
    // A draft in the whole form holds every entry; one stored as rows only what differs.
    if (isObject(state.draft) && Array.isArray(state.draft.objects)) {
      return { entries: draft, pins: draftPins };
    }
    const base = await versionEntries(state.draft_base_version);
    return { entries: new Map([...base.entries, ...draft]), pins: draftPins };
  });
  const found: Judged[] = [];
  /** The ids whose object of the template is not in force: removed, or with a body of its own. */
  const covered = new Set<string>();
  for (const [id, stored] of entries) {
    for (const entry of stored) {
      // A row without an entry: the version or the draft holds the object no more.
      if (entry === null) continue;
      if (isObject(entry) && (entry.removed === true || isObject(entry.body))) covered.add(id);
      if (!isObject(entry) || !OBJECT_KINDS.includes(entry.kind as ObjectKind)) {
        found.push({ id, body: entry });
      } else if (entry.kind === kind && entry.removed !== true) {
        found.push({ id, body: entry.body ?? entry.patch ?? entry });
      }
    }
  }
  const template: ConfigStack = {
    layers: await layersOf(pins),
    doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] },
  };
  for (const { id, kind: of, body } of effectiveConfig(template).objects) {
    if (of === kind && !covered.has(id)) found.push({ id, body });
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

// ---------- data sources ----------

/** Whether a member `connectionKey`, of the value or anywhere inside it, holds this key. */
function holdsConnectionKey(value: unknown, key: string): boolean {
  if (Array.isArray(value)) return value.some((item) => holdsConnectionKey(item, key));
  if (!isObject(value)) return false;
  return Object.entries(value).some(
    ([name, item]) =>
      // A stored patch writes the member as a path: `{ set: { '/connectionKey': … } }`.
      ((name === 'connectionKey' || name === '/connectionKey') && item === key) ||
      holdsConnectionKey(item, key),
  );
}

/**
 * Whether a data source uses the connection, which it names by its key: a valid body by its member
 * `connectionKey` alone (its `input` is the outside system's own), anything else, a patch or an
 * entry of no known kind, by that member wherever it stands. A connection without a key is named
 * by none.
 */
function dataSourceNames(body: unknown, { key }: UsedConnection): boolean {
  if (key === null) return false;
  const valid = dataSourceObjectBodySchema.safeParse(body);
  return valid.success ? valid.data.connectionKey === key : holdsConnectionKey(body, key);
}

// ---------- the registered kinds ----------

defineConnectionUse(configUse('workflow', workflowNames, openRunWorkflows));
defineConnectionUse(configUse('data_source', dataSourceNames));
defineConnectionUse(tableUse('import_schedule', 'import_schedules'));
defineConnectionUse(tableUse('schedule', 'schedule_calendly'));
defineConnectionUse(tableUse('schedule_calendar', 'schedule_calendars'));
defineConnectionUse(tableUse('inbox', 'inbox_channels'));
defineConnectionUse(tableUse('intake_project', 'intake_projects'));
// A removed channel is no use, so `tableUse`, which counts every row, does not fit.
defineConnectionUse({
  kind: 'post_channel',
  table: 'post_channels',
  count: (ctx, connectionId) =>
    ctx.db.read(async (tx) => {
      const [row] = await tx.query<{ n: number }>(
        `select count(*)::int as n from tenant.post_channels
          where tenant_id = $1::uuid and connection_id = $2::uuid and status <> 'removed'`,
        [tx.tenantId, connectionId],
      );
      return row?.n ?? 0;
    }),
});
