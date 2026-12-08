// The move of one tenant's configuration between the two storages (docs/design/part-04.md 3.1,
// 3.5): `toRows` from storage 1 (whole documents) to storage 2 (rows per object), the work of
// online step 0400; `toDocuments` the way back. Each is one `commitChange` on the tenant handle
// it is given, which locks the state row first, so a tenant is always wholly in one form: a
// failure, or a stop at any point, rolls the whole tenant back. No statement here updates or
// deletes a row of `tenant.config_versions` or `tenant.config_object_revs`; rows are only
// inserted, and every query names the tenant of the handle. Server only; called by
// `tools/config/online.ts` and `tools/config/storage.ts`.
import { type Actor, type Change, commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  type ConfigObject,
  parseConfigDoc,
} from '../index.ts';
import { same } from '../ops.ts';
import { draftOf, readHead, wholeDoc } from './object-store.ts';
import {
  configObject,
  layersOf,
  noAuthorize,
  publishedEvents,
  STATE_COLUMNS,
  type State,
  stateOf,
} from './tenant-store.ts';
import {
  entriesOf,
  isRowsMarker,
  ROWS_MARKER,
  readVersionDoc,
  rowsDoc,
  type StoredEntry,
} from './version-doc.ts';

/** Who moves a tenant when no one in particular does: the online step and the tool. */
export const STORAGE_ACTOR: Actor = { userId: null, staffId: null, requestId: 'config-storage' };

/** What a move did to one tenant. */
export interface StorageMove {
  /** The form of the tenant afterwards; null when it has no configuration. */
  storage: 1 | 2 | null;
  /** Whether this call moved it; false when it was left alone. */
  moved: boolean;
  /** `toRows`: the versions read back equal from the rows. */
  versions: number;
  /** `toRows`: the rows inserted into `tenant.config_object_revs`. */
  rows: number;
  /** `toDocuments`: the version that holds the full document. */
  version: number | null;
}

/**
 * The storage the tenant's configuration is in (`tenant.config_state.storage`), or null when it
 * has none. Changes nothing; `--check rows` of `tools/config/storage.ts` reads it here, so no
 * tool queries the configuration tables itself.
 */
export async function storageOf(db: TenantDb): Promise<number | null> {
  const rows = await db.read((tx) =>
    tx.query(`select storage from tenant.config_state where tenant_id = $1::uuid`, [tx.tenantId]),
  );
  return rows[0] ? Number(rows[0].storage) : null;
}

/** A difference the read-back proof found, or a stored form the move cannot read. */
export class ConfigConversionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigConversionError';
  }
}

/** Thrown under the lock when there is nothing to move; nothing was written. */
class LeftAlone extends Error {
  constructor(readonly storage: 1 | 2 | null) {
    super('left alone');
  }
}

type Entries = Map<string, ConfigObject>;
interface RevRow {
  id: string;
  v: number;
  f: number;
  entry: unknown;
}

const json = (value: unknown): unknown => (typeof value === 'string' ? JSON.parse(value) : value);
const MARKER = JSON.stringify(ROWS_MARKER);
const CHUNK = 500;
const NOTE_BACK = 'storage 1: full document';
const storageChanged = (storage: 1 | 2) => ({
  topic: 'config.storage.changed',
  payload: { storage },
});

const entriesOfDoc = (doc: ConfigDoc): Entries => new Map(doc.objects.map((o) => [o.id, o]));

/** The first entry in which `actual` differs from `expected`, deep-equal; null when none. */
function firstDifference(expected: Entries, actual: Entries): string | null {
  for (const id of new Set([...expected.keys(), ...actual.keys()])) {
    if (!same(expected.get(id) ?? null, actual.get(id) ?? null)) return id;
  }
  return null;
}

/** The state row, locked for the rest of the transaction; null without a configuration. */
async function lockState(tx: TenantWriteTx): Promise<State | null> {
  const rows = await tx.query(
    `select ${STATE_COLUMNS} from tenant.config_state where tenant_id = $1::uuid for update`,
    [tx.tenantId],
  );
  return rows[0] ? stateOf(rows[0]) : null;
}

/** The stored `doc` of a version as it is in the row (not parsed, not brought forward). */
async function storedDoc(tx: TenantWriteTx, version: number): Promise<Record<string, unknown>> {
  const rows = await tx.query(
    `select doc from tenant.config_versions where tenant_id = $1::uuid and version = $2`,
    [tx.tenantId, version],
  );
  if (!rows[0]) throw new ConfigConversionError(`config version ${version} is missing`);
  return json(rows[0].doc) as Record<string, unknown>;
}

/** Inserts rows of `config_object_revs`; a row that is there already stays as it is. */
async function insertRevs(tx: TenantWriteTx, rows: RevRow[]): Promise<number> {
  let inserted = 0;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const found = await tx.query(
      `with added as (
         insert into tenant.config_object_revs (tenant_id, object_id, from_version, format, entry)
         select $1::uuid, (x->>'id')::uuid, (x->>'v')::int, (x->>'f')::smallint,
                nullif(x->'entry', 'null'::jsonb)
           from jsonb_array_elements($2::jsonb) x
         on conflict (tenant_id, object_id, from_version) do nothing
         returning 1)
       select count(*)::int as n from added`,
      [tx.tenantId, JSON.stringify(rows.slice(i, i + CHUNK))],
    );
    inserted += Number(found[0]?.n ?? 0);
  }
  return inserted;
}

/** The rows that are there, by `from_version`, in the current format. */
async function existingRevs(
  tx: TenantWriteTx,
): Promise<Map<number, Map<string, ConfigObject | null>>> {
  const rows = await tx.query(
    `select object_id::text as id, from_version, format, entry from tenant.config_object_revs
      where tenant_id = $1::uuid order by from_version, object_id`,
    [tx.tenantId],
  );
  const byVersion = new Map<number, StoredEntry[]>();
  for (const row of rows) {
    const v = Number(row.from_version);
    const group = byVersion.get(v) ?? [];
    group.push({ id: String(row.id), format: Number(row.format), entry: row.entry });
    byVersion.set(v, group);
  }
  return new Map([...byVersion].map(([v, group]) => [v, entriesOf(group)]));
}

/**
 * Every version as it reads now (`readVersionDoc`: its `doc`, or its rows for a marker), oldest
 * first. An entry equal to the one of the version before is kept as that same object, so a long
 * history holds each distinct entry once.
 */
async function versionsBefore(
  tx: TenantWriteTx,
): Promise<{ versions: number[]; docs: Map<number, Entries>; markers: Set<number> }> {
  const rows = await tx.query(
    `select version, doc = $2::jsonb as marker from tenant.config_versions
      where tenant_id = $1::uuid order by version`,
    [tx.tenantId, MARKER],
  );
  const versions: number[] = [];
  const docs = new Map<number, Entries>();
  const markers = new Set<number>();
  let previous: Entries = new Map();
  for (const row of rows) {
    const version = Number(row.version);
    let doc: ConfigDoc | null;
    try {
      doc = await readVersionDoc(tx, version);
    } catch (error) {
      throw new ConfigConversionError(
        `config version ${version} cannot be read: ${(error as Error).message}`,
      );
    }
    if (!doc) throw new ConfigConversionError(`config version ${version} is missing`);
    const entries: Entries = new Map();
    for (const object of doc.objects) {
      const before = previous.get(object.id);
      entries.set(object.id, before && same(before, object) ? before : object);
    }
    versions.push(version);
    docs.set(version, entries);
    if (row.marker === true) markers.add(version);
    previous = entries;
  }
  return { versions, docs, markers };
}

/** Storage 1 to storage 2, under the lock, for a tenant in storage 1. */
async function moveToRows(
  tx: TenantWriteTx,
  state: State,
): Promise<{ versions: number; rows: number }> {
  const { versions, docs, markers } = await versionsBefore(tx);
  if (!versions.includes(state.publishedVersion)) {
    throw new ConfigConversionError(`config version ${state.publishedVersion} is missing`);
  }
  // The rows: for every version, the entries in which the rows as of it would differ from what
  // it reads as. A marker version has its rows already and normally gets none.
  const existing = await existingRevs(tx);
  const pending = [...existing.keys()].sort((a, b) => a - b);
  const running = new Map<string, ConfigObject | null>();
  let inserted = 0;
  for (const version of versions) {
    while (pending.length > 0 && (pending[0] as number) <= version) {
      for (const [id, entry] of existing.get(pending.shift() as number) ?? [])
        running.set(id, entry);
    }
    const target = docs.get(version) as Entries;
    const changed: string[] = [];
    for (const id of new Set([...running.keys(), ...target.keys()])) {
      if (!same(running.get(id) ?? null, target.get(id) ?? null)) changed.push(id);
    }
    if (changed.length === 0) continue;
    // The entry as stored, in the format of the version's document; a marker version (rows it
    // lacks) gets the entry as it reads, in the current format.
    let format = CONFIG_SCHEMA_VERSION;
    let stored: Map<string, unknown> | null = null;
    if (!markers.has(version)) {
      const raw = await storedDoc(tx, version);
      format = Number(raw.schemaVersion);
      stored = new Map((raw.objects as { id: string }[]).map((o) => [o.id, o as unknown]));
    }
    const rows: RevRow[] = changed.map((id) => ({
      id,
      v: version,
      f: format,
      entry: target.has(id) ? ((stored ? stored.get(id) : target.get(id)) ?? null) : null,
    }));
    inserted += await insertRevs(tx, rows);
    for (const id of changed) running.set(id, target.get(id) ?? null);
  }

  // The open draft: its entries against the version it is based on, then the marker.
  let draft: { base: Entries; doc: Entries } | null = null;
  if (state.draft !== null) {
    if (isRowsMarker(state.draft)) {
      throw new ConfigConversionError('the open draft of a storage-1 tenant is the marker');
    }
    const base = state.draftBaseVersion === null ? undefined : docs.get(state.draftBaseVersion);
    if (!base)
      throw new ConfigConversionError(`config version ${state.draftBaseVersion} is missing`);
    let parsed: ConfigDoc;
    try {
      parsed = parseConfigDoc(state.draft);
    } catch (error) {
      throw new ConfigConversionError(`the open draft cannot be read: ${(error as Error).message}`);
    }
    const doc = entriesOfDoc(parsed);
    const raw = state.draft as unknown as { schemaVersion: number; objects: { id: string }[] };
    const stored = new Map(raw.objects.map((o) => [o.id, o as unknown]));
    const rows: { id: string; entry: unknown }[] = [];
    for (const id of new Set([...base.keys(), ...doc.keys()])) {
      if (!same(base.get(id) ?? null, doc.get(id) ?? null)) {
        rows.push({ id, entry: doc.has(id) ? stored.get(id) : null });
      }
    }
    await tx.query(`delete from tenant.config_draft_entries where tenant_id = $1::uuid`, [
      tx.tenantId,
    ]);
    for (let i = 0; i < rows.length; i += CHUNK) {
      await tx.query(
        `insert into tenant.config_draft_entries (tenant_id, object_id, format, entry)
         select $1::uuid, (x->>'id')::uuid, $2, nullif(x->'entry', 'null'::jsonb)
           from jsonb_array_elements($3::jsonb) x`,
        [tx.tenantId, Number(raw.schemaVersion), JSON.stringify(rows.slice(i, i + CHUNK))],
      );
    }
    draft = { base, doc };
  }

  // The proof: every version, marker versions included, read back from the rows alone.
  for (const version of versions) {
    const back = entriesOfDoc(await rowsDoc(tx, version));
    const differs = firstDifference(docs.get(version) as Entries, back);
    if (differs !== null) {
      throw new ConfigConversionError(
        `config version ${version} reads back different from the rows (entry ${differs})`,
      );
    }
  }
  if (draft) {
    const stored = await tx.query(
      `select object_id::text as id, format, entry from tenant.config_draft_entries
        where tenant_id = $1::uuid`,
      [tx.tenantId],
    );
    const back = new Map(draft.base);
    for (const [id, entry] of entriesOf(stored as unknown as StoredEntry[])) {
      if (entry === null) back.delete(id);
      else back.set(id, entry);
    }
    const differs = firstDifference(draft.doc, back);
    if (differs !== null) {
      throw new ConfigConversionError(`the open draft reads back different (entry ${differs})`);
    }
  }

  // Only now, still under the lock: the form. The published version and the draft's revision stay.
  await tx.query(
    `update tenant.config_state set storage = 2,
       draft = case when draft is null then null else $2::jsonb end
     where tenant_id = $1::uuid`,
    [tx.tenantId, MARKER],
  );
  return { versions: versions.length, rows: inserted };
}

/**
 * Moves a tenant from storage 1 to storage 2 (online step 0400): inserts the rows its versions
 * and its open draft lack, proves that every version and the draft read back equal from them,
 * then sets `storage = 2`. A tenant already in storage 2, or without a configuration, is left
 * alone; any difference or unreadable version rolls the tenant back and is thrown.
 */
export async function toRows(db: TenantDb, actor: Actor = STORAGE_ACTOR): Promise<StorageMove> {
  let state: State | null = null;
  const change: Change<{ versions: number; rows: number }> = {
    actor,
    action: 'config.storage',
    object: configObject(db),
    authorize: noAuthorize,
    async validate(tx) {
      state = await lockState(tx);
      if (!state) throw new LeftAlone(null);
      if (state.storage === 2) throw new LeftAlone(2);
      if (state.storage !== 1) {
        throw new ConfigConversionError(`the tenant is in an unknown storage ${state.storage}`);
      }
    },
    apply(tx) {
      if (!state) throw new Error('apply before validate');
      return moveToRows(tx, state);
    },
    audit: (result) => ({ storage: 2, versions: result.versions, rows: result.rows }),
    events: () => [storageChanged(2)],
  };
  try {
    const result = await commitChange(db, change);
    return { storage: 2, moved: true, ...result, version: null };
  } catch (error) {
    if (error instanceof LeftAlone) {
      return { storage: error.storage, moved: false, versions: 0, rows: 0, version: null };
    }
    throw error;
  }
}

/**
 * The way back: one new version (source `upgrade`, the same pins) whose `doc` holds the full
 * published document, the open draft back in `config_state.draft` (same pins, revision and
 * author; based on the new version when it was based on the published one), `storage = 1`. The
 * older versions keep their marker and rows and stay readable (`readVersionDoc`). A tenant in
 * storage 1, or without a configuration, is left alone. Storage 1 never holds a patch: every
 * patch entry of the version and of the draft is written as the whole body it makes on its pins
 * (`wholeDoc`, which is `materialize` for every patch that applies; T04S15).
 */
export async function toDocuments(
  db: TenantDb,
  actor: Actor = STORAGE_ACTOR,
): Promise<StorageMove> {
  let loaded: Awaited<ReturnType<typeof draftOf>> | null = null;
  /** The published document and the draft with whole bodies, as storage 1 holds them. */
  let whole: { published: ConfigDoc; draft: ConfigDoc | null } | null = null;
  const change: Change<number> = {
    actor,
    action: 'config.storage',
    object: configObject(db),
    authorize: noAuthorize,
    async validate(tx) {
      const state = await lockState(tx);
      if (!state) throw new LeftAlone(null);
      if (state.storage === 1) throw new LeftAlone(1);
      if (state.storage !== 2) {
        throw new ConfigConversionError(`the tenant is in an unknown storage ${state.storage}`);
      }
      // Read under the lock just taken: the state, the draft's entries and the published version.
      const head = await readHead(tx, true);
      if (!head) throw new LeftAlone(null);
      loaded = await draftOf(tx, head);
      const { state: read, published } = loaded;
      whole = {
        published: wholeDoc(await layersOf(published.pins), published.doc),
        draft:
          read.draft === null
            ? null
            : wholeDoc(await layersOf(read.draftPins ?? published.pins), read.draft),
      };
    },
    async apply(tx) {
      if (!loaded || !whole) throw new Error('apply before validate');
      const { state } = loaded;
      const { published: publishedDoc, draft } = whole;
      const version = state.publishedVersion + 1;
      // The pins are copied from the tenant's own published version row by a statement that
      // names the tenant, so what is written never depends on a read that leaves the tenant to
      // row-level security alone (`loadVersion` of tenant-store.ts, behind `draftOf`).
      const written = await tx.query(
        `insert into tenant.config_versions (tenant_id, version, doc, pins, source, note, created_by)
         select $1::uuid, $2::int, $3::jsonb, v.pins, 'upgrade', $4, $5::uuid
           from tenant.config_versions v
          where v.tenant_id = $1::uuid and v.version = $6::int
         returning version`,
        [
          tx.tenantId,
          version,
          JSON.stringify(publishedDoc),
          NOTE_BACK,
          actor.userId,
          state.publishedVersion,
        ],
      );
      if (written.length !== 1) {
        throw new ConfigConversionError(`config version ${state.publishedVersion} is missing`);
      }
      await tx.query(`delete from tenant.config_draft_entries where tenant_id = $1::uuid`, [
        tx.tenantId,
      ]);
      await tx.query(
        `update tenant.config_state set published_version = $2, storage = 1, draft = $3::jsonb,
           draft_base_version = case when draft_base_version = $4 then $2
                                     else draft_base_version end
         where tenant_id = $1::uuid`,
        [
          tx.tenantId,
          version,
          draft === null ? null : JSON.stringify(draft),
          state.publishedVersion,
        ],
      );
      // The proof: the new version and the draft read back as they read before.
      const back = await readVersionDoc(tx, version);
      const differs = back && firstDifference(entriesOfDoc(publishedDoc), entriesOfDoc(back));
      if (!back || differs !== null) {
        throw new ConfigConversionError(`config version ${version} reads back different`);
      }
      const after = await lockState(tx);
      const draftBack = after?.draft == null ? null : parseConfigDoc(after.draft);
      const draftDiffers =
        draft === null || draftBack === null
          ? draft !== draftBack
          : firstDifference(entriesOfDoc(draft), entriesOfDoc(draftBack)) !== null;
      if (draftDiffers || after?.storage !== 1) {
        throw new ConfigConversionError('the open draft reads back different');
      }
      return version;
    },
    audit: (version) => ({ storage: 1, version }),
    events: (version) => [storageChanged(1), ...publishedEvents(version, 'upgrade')],
  };
  try {
    const version = await commitChange(db, change);
    return { storage: 1, moved: true, versions: 0, rows: 0, version };
  } catch (error) {
    if (error instanceof LeftAlone) {
      return { storage: error.storage, moved: false, versions: 0, rows: 0, version: null };
    }
    throw error;
  }
}
