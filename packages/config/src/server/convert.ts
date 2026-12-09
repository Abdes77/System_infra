// The move of one tenant's configuration between the two storages (docs/design/part-04.md 3.1,
// 3.5): `toRows` from storage 1 (whole documents) to storage 2 (rows per object), the work of
// online step 0400; `toDocuments` the way back; `toPatches`, the work of online step 0401, which
// turns the whole-body overrides of a tenant in storage 2 into patch entries after proving that
// nothing anyone sees changes. Each is one `commitChange` on the tenant handle
// it is given, which locks the state row first, so a tenant is always wholly in one form: a
// failure, or a stop at any point, rolls the whole tenant back. No statement here updates or
// deletes a row of `tenant.config_versions` or `tenant.config_object_revs`; rows are only
// inserted, and every query names the tenant of the handle. Server only; called by
// `tools/config/online.ts` and `tools/config/storage.ts`.
import { type Actor, type Change, commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigLayer,
  type ConfigObject,
  diffBody,
  effectiveConfig,
  isPatchEntry,
  type LiveObject,
  type PatchEntry,
  parseConfigDoc,
  stackIssues,
} from '../index.ts';
import { liveBelow, same } from '../ops.ts';
import { draftOf, readHead, wholeDoc } from './object-store.ts';
import {
  configObject,
  draftChanged,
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

// ---------- toPatches (online step 0401) ----------

/** The note of the version `toPatches` writes. */
export const NOTE_PATCHES = 'format 2: tenant changes stored as changes';

/** What `toPatches` did to one tenant. */
export interface PatchConversion {
  /** The form of the tenant; 1 means it was skipped (only a storage-2 tenant is converted). */
  storage: 1 | 2 | null;
  /** Whether this call wrote anything; false when it was left alone or skipped. */
  converted: boolean;
  /** The new published version; null when the published document had nothing to convert. */
  version: number | null;
  /** Overrides of the published document stored as patch entries now. */
  overrides: number;
  /** Overrides of the published document removed: their body was the body below. */
  removed: number;
  /** The open draft, when its entries were converted or moved onto the new version. */
  draft: { overrides: number; removed: number; rev: number } | null;
}

type Below = ReturnType<typeof liveBelow>;
type Stored = ConfigObject | PatchEntry;

/**
 * Whether an entry is a whole-body override of an object live below it: an entry with `base` and
 * `body` (not a tombstone, not a patch entry) whose id the layers make live. An orphan (nothing
 * live below) and a tombstone are not; they stay as they are.
 */
function isLegacyOverride(entry: Stored, below: Below): entry is ConfigObject & LiveObject {
  return (
    !isPatchEntry(entry) &&
    entry.removed !== true &&
    entry.base !== undefined &&
    (entry as { body?: unknown }).body !== undefined &&
    below.has(entry.id)
  );
}

/** The ids of the whole-body overrides of objects live below, in a document on its layers. */
export function legacyOverrides(layers: readonly ConfigLayer[], doc: ConfigDoc): string[] {
  const below = liveBelow(layers);
  return (doc.objects as Stored[]).filter((e) => isLegacyOverride(e, below)).map((e) => e.id);
}

interface ConvertedDoc {
  doc: ConfigDoc;
  /** Ids now stored as patch entries. */
  overrides: string[];
  /** Ids whose entry was removed (its body was the body below). */
  removed: string[];
}

/**
 * The document with its whole-body overrides as patch entries
 * taken against the object live below **now**: `{ id, kind, key, rev + 1, base: { layer,
 * rev: l.rev }, patch }`; an entry whose body is the body below is removed. Pure; what it makes
 * is only written after `proveSame`.
 */
function convertDoc(layers: readonly ConfigLayer[], doc: ConfigDoc): ConvertedDoc {
  const below = liveBelow(layers);
  const overrides: string[] = [];
  const removed: string[] = [];
  const objects: ConfigObject[] = [];
  for (const entry of doc.objects as Stored[]) {
    if (!isLegacyOverride(entry, below)) {
      objects.push(entry as ConfigObject);
      continue;
    }
    const l = (below.get(entry.id) as { object: LiveObject }).object;
    const patch = diffBody(entry.kind, l.body as never, entry.body as never);
    if (patch === null) {
      removed.push(entry.id);
      continue;
    }
    const converted: PatchEntry = {
      id: entry.id,
      kind: entry.kind,
      key: entry.key,
      rev: entry.rev + 1,
      // The layer the entry names stays: an entry that named the wrong one keeps its issue.
      base: { layer: (entry.base as { layer: string }).layer, rev: l.rev },
      patch,
    };
    overrides.push(entry.id);
    objects.push(converted as unknown as ConfigObject);
  }
  return { doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects }, overrides, removed };
}

const changedAny = (c: ConvertedDoc): boolean => c.overrides.length + c.removed.length > 0;

/**
 * The live objects of a stack whose id, `kind`, `key` or `body` differ between two documents on
 * the same layers (deep-equal; `rev` and `base` say where an entry came from and may differ).
 */
export function liveDifferences(
  layers: readonly ConfigLayer[],
  before: ConfigDoc,
  after: ConfigDoc,
): string[] {
  const live = (doc: ConfigDoc) =>
    new Map(effectiveConfig({ layers, doc }).objects.map((o) => [o.id, o]));
  const [a, b] = [live(before), live(after)];
  const differs: string[] = [];
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(id);
    const y = b.get(id);
    if (!x || !y || x.kind !== y.kind || x.key !== y.key || !same(x.body, y.body)) {
      differs.push(id);
    }
  }
  return differs.sort();
}

/**
 * The proof of step 0401, before anything is written: on the real stack, the live objects
 * before and after have the same ids and deep-equal `kind`, `key` and `body`, and `stackIssues`
 * gives the same list. Throws `ConfigConversionError` naming the first difference otherwise.
 */
function proveSame(
  what: string,
  layers: readonly ConfigLayer[],
  before: ConfigDoc,
  after: ConfigDoc,
): void {
  let differs: string[];
  try {
    differs = liveDifferences(layers, before, after);
  } catch (error) {
    // The patch entries made are no valid document on these layers.
    throw new ConfigConversionError(
      `${what} cannot be stored as patches (${reasonOfFormat(error)}); nothing was written`,
    );
  }
  if (differs.length > 0) {
    throw new ConfigConversionError(
      `${what} would show ${differs.length} object(s) differently as patches (object ${differs[0]}); nothing was written`,
    );
  }
  if (!same(stackIssues({ layers, doc: before }), stackIssues({ layers, doc: after }))) {
    throw new ConfigConversionError(
      `${what} would report other issues as patches; nothing was written`,
    );
  }
}

/** The first issue of a format error, or the message of another error. */
function reasonOfFormat(error: unknown): string {
  if (error instanceof ConfigFormatError) {
    const [first] = error.issues;
    return first ? `${first.code} at ${first.path}` : error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

/** `base` with `entries` laid over it (null: no entry), objects in id order. */
function overlayOf(base: ConfigDoc, entries: ReadonlyMap<string, ConfigObject | null>): ConfigDoc {
  const objects = entriesOfDoc(base);
  for (const [id, entry] of entries) {
    if (entry === null) objects.delete(id);
    else objects.set(id, entry);
  }
  return {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    objects: [...objects.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  };
}

/** The ids in which two documents' entries differ, with the entry `to` holds (null: none). */
function entriesBetween(from: ConfigDoc, to: ConfigDoc): RevRow[] {
  const [a, b] = [entriesOfDoc(from), entriesOfDoc(to)];
  const rows: RevRow[] = [];
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    if (!same(a.get(id) ?? null, b.get(id) ?? null)) {
      rows.push({ id, v: 0, f: CONFIG_SCHEMA_VERSION, entry: b.get(id) ?? null });
    }
  }
  return rows;
}

interface PatchPlan {
  state: State;
  published: { version: number; doc: ConfigDoc };
  convertedPublished: ConvertedDoc;
  draft: {
    baseVersion: number;
    base: ConfigDoc;
    doc: ConfigDoc;
    overrides: number;
    removed: number;
  } | null;
}

/**
 * Reads under the lock and plans the conversion: the published document and the open draft's
 * touched entries, each proved equal on its own stack. Throws `LeftAlone` when there is nothing
 * to convert (or the tenant is not in storage 2), `ConfigConversionError` when a proof fails.
 */
async function planPatches(tx: TenantWriteTx): Promise<PatchPlan> {
  const locked = await lockState(tx);
  if (!locked) throw new LeftAlone(null);
  if (locked.storage === 1) throw new LeftAlone(1);
  if (locked.storage !== 2) {
    throw new ConfigConversionError(`the tenant is in an unknown storage ${locked.storage}`);
  }
  // Read under the lock just taken: the state, the draft's entries and the published version.
  const head = await readHead(tx, true);
  if (!head) throw new LeftAlone(null);
  const { state, published } = await draftOf(tx, head);
  const layers = await layersOf(published.pins);
  const convertedPublished = convertDoc(layers, published.doc);
  if (changedAny(convertedPublished)) {
    proveSame(`config version ${published.version}`, layers, published.doc, convertedPublished.doc);
  }

  let draft: PatchPlan['draft'] = null;
  if (state.draft !== null && state.draftBaseVersion !== null) {
    // Every whole-body override the draft shows is converted on the draft's own pins, the ones
    // it did not touch too: on pins other than the published version's (an upgrade in the
    // draft) or on an older base, the base's entry converted on the published pins would not
    // show the same in the draft. The base moves to the new version when that is its base; only
    // the entries that differ from it are written as the draft's rows.
    const touched = entriesOf(head.entries ?? []);
    const draftLayers = await layersOf(state.draftPins ?? published.pins);
    const mine = convertDoc(draftLayers, state.draft);
    const moves = changedAny(convertedPublished) && state.draftBaseVersion === published.version;
    if (moves || changedAny(mine)) {
      let base: ConfigDoc;
      if (moves) base = convertedPublished.doc;
      else if (state.draftBaseVersion === published.version) base = published.doc;
      else {
        const found = await readVersionDoc(tx, state.draftBaseVersion);
        if (!found) {
          throw new ConfigConversionError(`config version ${state.draftBaseVersion} is missing`);
        }
        base = found;
      }
      const doc = overlayOf(mine.doc, new Map());
      proveSame('the open draft', draftLayers, state.draft, doc);
      // Counted: the converted entries the draft holds as its own (touched, or now differing
      // from its base); the others are the base's, counted with the published version.
      const own = new Set([...touched.keys(), ...entriesBetween(base, doc).map((r) => r.id)]);
      draft = {
        baseVersion: moves ? published.version + 1 : state.draftBaseVersion,
        base,
        doc,
        overrides: mine.overrides.filter((id) => own.has(id)).length,
        removed: mine.removed.filter((id) => own.has(id)).length,
      };
    }
  }
  if (!changedAny(convertedPublished) && draft === null) throw new LeftAlone(2);
  return { state, published, convertedPublished, draft };
}

interface PatchWrite {
  version: number | null;
  draftRev: number | null;
}

/** Writes what `planPatches` proved: the new version as rows, then the draft's rows. */
async function writePatches(tx: TenantWriteTx, plan: PatchPlan, actor: Actor): Promise<PatchWrite> {
  const { published, convertedPublished } = plan;
  let version: number | null = null;
  if (changedAny(convertedPublished)) {
    version = published.version + 1;
    // The pins are copied from the tenant's own published version row (as `toDocuments`).
    const written = await tx.query(
      `insert into tenant.config_versions (tenant_id, version, doc, pins, source, note, created_by)
       select $1::uuid, $2::int, $3::jsonb, v.pins, 'upgrade', $4, $5::uuid
         from tenant.config_versions v
        where v.tenant_id = $1::uuid and v.version = $6::int
       returning version`,
      [tx.tenantId, version, MARKER, NOTE_PATCHES, actor.userId, published.version],
    );
    if (written.length !== 1) {
      throw new ConfigConversionError(`config version ${published.version} is missing`);
    }
    // Rows only for the entries that differ from what the rows give as of the published version.
    const rows = entriesBetween(await rowsDoc(tx, published.version), convertedPublished.doc);
    await insertRevs(
      tx,
      rows.map((r) => ({ ...r, v: version as number })),
    );
    await tx.query(
      `update tenant.config_state set published_version = $2 where tenant_id = $1::uuid`,
      [tx.tenantId, version],
    );
    const back = await readVersionDoc(tx, version);
    const differs =
      back && firstDifference(entriesOfDoc(convertedPublished.doc), entriesOfDoc(back));
    if (!back || differs !== null) {
      throw new ConfigConversionError(`config version ${version} reads back different`);
    }
  }
  let draftRev: number | null = null;
  if (plan.draft) {
    const { base, doc, baseVersion } = plan.draft;
    const rows = entriesBetween(base, doc);
    await tx.query(`delete from tenant.config_draft_entries where tenant_id = $1::uuid`, [
      tx.tenantId,
    ]);
    for (let i = 0; i < rows.length; i += CHUNK) {
      await tx.query(
        `insert into tenant.config_draft_entries (tenant_id, object_id, format, entry)
         select $1::uuid, (x->>'id')::uuid, $2, nullif(x->'entry', 'null'::jsonb)
           from jsonb_array_elements($3::jsonb) x`,
        [tx.tenantId, CONFIG_SCHEMA_VERSION, JSON.stringify(rows.slice(i, i + CHUNK))],
      );
    }
    const updated = await tx.query(
      `update tenant.config_state set draft_base_version = $2, draft_rev = draft_rev + 1
        where tenant_id = $1::uuid returning draft_rev`,
      [tx.tenantId, baseVersion],
    );
    draftRev = Number(updated[0]?.draft_rev);
    // The draft reads back as planned.
    const head = await readHead(tx, true);
    const read = head ? (await draftOf(tx, head)).state.draft : null;
    const differs = read && firstDifference(entriesOfDoc(doc), entriesOfDoc(read));
    if (!read || differs !== null) {
      throw new ConfigConversionError('the open draft reads back different');
    }
  }
  return { version, draftRev };
}

/**
 * Online step 0401 for one tenant: every whole-body override of the published document (and of
 * the open draft's touched entries) whose object is live below becomes a patch entry taken
 * against that object as it is now; an override equal to the object below is removed; orphans
 * and tombstones stay. Under the state row's lock and before anything is written, the live
 * objects and the issues of the stack are proved unchanged; a difference writes nothing and is
 * thrown. Then one new version (source `upgrade`, the same pins, note `NOTE_PATCHES`), the
 * draft moved onto it (`draft_rev` rises); audit `{ version, converted, removed }` (with `draft`
 * when the draft changed), event `config.published`. A tenant in storage 1 is skipped
 * (`storage: 1`), one with nothing to convert or without a configuration is left alone; neither
 * gets a version or an audit row. The rows of earlier versions are never touched, so `rollback`
 * to the version before brings the old entries back exactly.
 */
export async function toPatches(
  db: TenantDb,
  actor: Actor = STORAGE_ACTOR,
): Promise<PatchConversion> {
  let plan: PatchPlan | null = null;
  const change: Change<PatchWrite> = {
    actor,
    action: 'config.convert',
    object: configObject(db),
    authorize: noAuthorize,
    async validate(tx) {
      plan = await planPatches(tx);
    },
    apply(tx) {
      if (!plan) throw new Error('apply before validate');
      return writePatches(tx, plan, actor);
    },
    audit: (written) => {
      const p = plan as unknown as PatchPlan;
      return {
        version: written.version,
        converted: written.version === null ? 0 : p.convertedPublished.overrides.length,
        removed: written.version === null ? 0 : p.convertedPublished.removed.length,
        ...(p.draft
          ? {
              draft: {
                rev: written.draftRev,
                converted: p.draft.overrides,
                removed: p.draft.removed,
              },
            }
          : {}),
      };
    },
    events: (written) =>
      written.version !== null
        ? publishedEvents(written.version, 'upgrade')
        : draftChanged(written.draftRev ?? 0),
  };
  try {
    const written = await commitChange(db, change);
    const p = plan as unknown as PatchPlan;
    const pub = written.version === null ? null : p.convertedPublished;
    return {
      storage: 2,
      converted: true,
      version: written.version,
      overrides: pub?.overrides.length ?? 0,
      removed: pub?.removed.length ?? 0,
      draft: p.draft
        ? { overrides: p.draft.overrides, removed: p.draft.removed, rev: written.draftRev ?? 0 }
        : null,
    };
  } catch (error) {
    if (error instanceof LeftAlone) {
      return {
        storage: error.storage,
        converted: false,
        version: null,
        overrides: 0,
        removed: 0,
        draft: null,
      };
    }
    throw error;
  }
}

/** What `--check patches` reads of a tenant: the whole-body overrides it still holds. */
export interface LegacyOverrides {
  storage: number;
  /** Ids in the published document. */
  published: string[];
  /** Ids in the open draft (none without one). */
  draft: string[];
}

/**
 * The whole-body overrides of objects live below that the tenant's published document and open
 * draft still hold, or null without a configuration. Changes nothing. For a storage-1 tenant the
 * lists are empty: its overrides are whole bodies by its form, which `--check rows` reports.
 */
export async function legacyOverridesOf(db: TenantDb): Promise<LegacyOverrides | null> {
  const read = await db.read(async (tx) => {
    const head = await readHead(tx, true);
    if (!head) return null;
    if (head.state.storage !== 2) return { storage: head.state.storage, loaded: null };
    return { storage: 2, loaded: await draftOf(tx, head) };
  });
  if (!read) return null;
  if (!read.loaded) return { storage: read.storage, published: [], draft: [] };
  const { state, published } = read.loaded;
  return {
    storage: 2,
    published: legacyOverrides(await layersOf(published.pins), published.doc),
    draft:
      state.draft === null
        ? []
        : legacyOverrides(await layersOf(state.draftPins ?? published.pins), state.draft),
  };
}
