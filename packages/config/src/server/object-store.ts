// The tenant configuration store in storage 2 (docs/design/part-04.md 3.1, 4.1): the same eight
// functions as `tenant-store.ts`, with the same inputs, results, refusals, audit details and
// events (docs/contracts/configuration.md §7.3 to §7.16), on rows per object. A version written
// here has the marker `ROWS_MARKER` as its `doc` and its entries in `tenant.config_object_revs`
// (a row: from version `from_version` on, the document holds `entry` under `object_id`; null:
// none); an open draft has the marker in `config_state.draft` and holds in
// `tenant.config_draft_entries` only the entries in which it differs from its base version.
// Every write is one `commitChange` that locks the state row first and refuses a tenant that is
// not in storage 2 with `ConfigStorageMoved` before writing anything. Every query runs on the
// tenant handle it is given and names the tenant; rows of `config_object_revs` are only ever
// inserted. Server only; callers use the dispatcher (`store.ts`).
//
// Patches (T04S15, configuration.md §6.2, §7.8): the draft operations run with `patches`, so an
// edit of a template object is stored as a patch entry. What leaves this store for the API is the
// materialized document (`wholeDoc`): every override with its whole body. Whenever the pins
// change, the patch entries the open draft touched are rebased onto the object below at the new
// pins, in the same locked `commitChange` that writes the version (`rebaseDraftPatches` of
// `../diff.ts`, which `planUpgrade` shares, so a plan's draft is what this store will hold).
import {
  type Actor,
  type Change,
  commitChange,
  type Json,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { rebaseDraftPatches } from '../diff.ts';
import { patchedObject } from '../format/stack.ts';
import {
  applyOps,
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigLayer,
  type ConfigObject,
  changeIssues,
  isPatchEntry,
  type PatchEntry,
  type Pin,
  parseConfigDoc,
  rebaseDraft,
  stackIssues,
  type VersionSource,
} from '../index.ts';
import { liveBelow, same } from '../ops.ts';
import type {
  ApplyDraftOpsInput,
  CommitVersionInput,
  CommitVersionOptions,
  DiscardDraftInput,
  DraftOpsCheck,
  DraftView,
  PublishCheck,
  PublishedConfig,
  PublishInput,
  RollbackInput,
  VersionInfo,
} from './contract.ts';
import { type DataLook, refuseHiddenData, withDataLook } from './layer-data.ts';
import {
  checkNote,
  configObject,
  conflict,
  draftChanged,
  infoOf,
  invalid,
  issuesOf,
  type Locked,
  lastHeldIn,
  layersOf,
  layersToPin,
  loadVersion,
  noAuthorize,
  noteOf,
  publishedEvents,
  runPublishCheck,
  type Shown,
  STATE_COLUMNS,
  type State,
  shownOf,
  stateOf,
  VERSION_COLUMNS,
  versionsOf,
  viewOf,
} from './tenant-store.ts';
import { takeConfigTurn } from './turn.ts';
import {
  ConfigStorageMoved,
  entriesOf,
  isRowsMarker,
  isRowsVersion,
  ROWS_MARKER,
  readVersionDoc,
  rowsDoc,
  type StoredEntry,
  type TenantTx,
} from './version-doc.ts';

export { ROWS_MARKER, readVersionDoc } from './version-doc.ts';

type Entries = Map<string, ConfigObject | null>;

const json = (value: unknown): unknown => (typeof value === 'string' ? JSON.parse(value) : value);
const index = (doc: ConfigDoc): Map<string, ConfigObject> =>
  new Map(doc.objects.map((o) => [o.id, o]));
/** Whether two entries are the same; null and absent both mean "no entry". */
const sameEntry = (a: ConfigObject | null | undefined, b: ConfigObject | null | undefined) =>
  same(a ?? null, b ?? null);
const EMPTY: ConfigDoc = { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] };
const MARKER = JSON.stringify(ROWS_MARKER);

/** `base` with the draft's entries laid over it (null: no entry), objects in id order. */
function overlay(base: ConfigDoc, entries: Entries): ConfigDoc {
  const objects = index(base);
  for (const [id, entry] of entries) {
    if (entry === null) objects.delete(id);
    else objects.set(id, entry);
  }
  return {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    objects: [...objects.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  };
}

/** The ids whose entries differ between two documents. */
function changedIds(from: ConfigDoc, to: ConfigDoc): Set<string> {
  const a = index(from);
  const b = index(to);
  const ids = new Set<string>();
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    if (!sameEntry(a.get(id), b.get(id))) ids.add(id);
  }
  return ids;
}

// ---------- the state row ----------

/**
 * The state row of the tenant and, in storage 2 with an open draft, the draft's entries: read in
 * one statement, so the state and the entries are of the same moment.
 */
export interface Head {
  state: State;
  entries: StoredEntry[] | null;
}

const HEAD = `select ${STATE_COLUMNS},
  case when $2::boolean and storage = 2 and draft is not null then
    (select coalesce(jsonb_agg(jsonb_build_object(
       'id', e.object_id, 'format', e.format, 'entry', e.entry)), '[]'::jsonb)
       from tenant.config_draft_entries e where e.tenant_id = s.tenant_id)
  end as draft_entries
  from tenant.config_state s where s.tenant_id = $1::uuid`;

/**
 * The state row with its form (`storage`) and the draft's entries, in one statement. A reader
 * that shows nothing of a draft (`getPublished`, `listVersions`) passes `false` and gets
 * the state row alone, so it never fetches an open draft it does not answer from.
 */
export async function readHead(tx: TenantTx, entries = true): Promise<Head | null> {
  const rows = await tx.query(HEAD, [tx.tenantId, entries]);
  const row = rows[0];
  if (!row) return null;
  const raw = row.draft_entries;
  return { state: stateOf(row), entries: raw == null ? null : (json(raw) as StoredEntry[]) };
}

/** A storage-2 state as the shared view code takes it: the draft as a whole document. */
interface RowsLocked extends Locked {
  /** The draft's entries over its base (none without an open draft). */
  entries: Entries;
}

/** The published version and the draft as a document, from a storage-2 head. */
async function loadedOf(tx: TenantTx, head: Head): Promise<RowsLocked> {
  const { state } = head;
  const published = await loadVersion(tx, state.publishedVersion);
  if (!published) throw new Error(`config version ${state.publishedVersion} is missing`);
  if (state.draft === null || state.draftBaseVersion === null) {
    return { state: { ...state, draft: null }, published, entries: new Map() };
  }
  // A storage-2 draft is always the marker; anything else is refused, never read as rows.
  if (!isRowsMarker(state.draft)) throw new Error('the open draft is not stored as rows');
  // A head read without the entries (`readHead(tx, false)`) cannot answer for an open draft.
  if (head.entries === null) throw new Error('the entries of the open draft were not read');
  const base =
    state.draftBaseVersion === published.version
      ? published.doc
      : await readVersionDoc(tx, state.draftBaseVersion);
  if (!base) throw new Error(`config version ${state.draftBaseVersion} is missing`);
  const entries = entriesOf(head.entries);
  return { state: { ...state, draft: overlay(base, entries) }, published, entries };
}

/**
 * A stored document with whole bodies (design part 4, 2.3): every patch entry as the override
 * `materialize` makes of it. A patch entry that does not apply (`stale_patch`, §3.2) shows what
 * the overlay makes live, never a half-applied body and never a patch: over an object of its
 * kind, the override with that object's body unpatched; otherwise a tombstone, which hides
 * nothing that the patch entry did not hide either (an update writes it again, a restore drops
 * it). So nothing of a stored patch reaches the API or storage 1.
 */
export function wholeDoc(layers: readonly ConfigLayer[], stored: ConfigDoc): ConfigDoc {
  const below = liveBelow(layers);
  const objects = (stored.objects as (ConfigObject | PatchEntry)[]).map((entry): ConfigObject => {
    if (!isPatchEntry(entry)) return entry;
    const l = below.get(entry.id)?.object;
    const made = patchedObject(entry, l);
    if (made) return made;
    const { id, kind, key, rev, base } = entry;
    if (l && l.kind === kind) return { id, kind, key, rev, base, body: l.body } as ConfigObject;
    return { id, kind, key, rev, base, removed: true };
  });
  return { schemaVersion: stored.schemaVersion, objects };
}

/**
 * §7.11 in storage 2: the view of the state with the draft (or the published document) with
 * whole bodies (`wholeDoc`, which is `materialize` for every patch that applies); `issues` are
 * those of the document as stored, so a patch that does not apply shows as `stale_patch`. The
 * only form of a storage-2 draft that leaves the store for the API.
 */
export async function rowsViewOf(state: State, published: PublishedConfig): Promise<DraftView> {
  return withWholeDoc(await viewOf(state, published));
}

/** What is shown of a storage-2 state, without its issues (`rowsViewOf`). */
export async function rowsShownOf(state: State, published: PublishedConfig): Promise<Shown> {
  return withWholeDoc(shownOf(state, published));
}

const withWholeDoc = async <T extends Shown>(shown: T): Promise<T> => ({
  ...shown,
  doc: wholeDoc(await layersOf(shown.pins), shown.doc),
});

/** For the dispatcher: the state and the published version of a storage-2 head (§7.11). */
export async function draftOf(
  tx: TenantTx,
  head: Head,
): Promise<{ state: State; published: PublishedConfig }> {
  const { state, published } = await loadedOf(tx, head);
  return { state, published };
}

function storage2(head: Head): Head {
  if (head.state.storage !== 2) throw new ConfigStorageMoved(head.state.storage);
  return head;
}

// ---------- reads ----------

/** configuration.md §7.10 in storage 2. */
export function getPublished(db: TenantDb): Promise<PublishedConfig | null> {
  return db.read(async (tx) => {
    const head = await readHead(tx, false);
    return head ? loadVersion(tx, storage2(head).state.publishedVersion) : null;
  });
}

/** configuration.md §7.10 in storage 2: `tenant.config_versions` stays the list of versions. */
export function listVersions(db: TenantDb): Promise<VersionInfo[]> {
  return db.read(async (tx) => {
    const head = await readHead(tx, false);
    if (head) storage2(head);
    return versionsOf(tx);
  });
}

/** configuration.md §7.11 in storage 2. */
export async function getDraft(db: TenantDb): Promise<DraftView | null> {
  const loaded = await db.read(async (tx) => {
    const head = await readHead(tx);
    return head ? draftOf(tx, storage2(head)) : null;
  });
  return loaded ? rowsViewOf(loaded.state, loaded.published) : null;
}

// ---------- writes ----------

/** Locks the state row (storage 2 only) and reads the published version and the draft. */
async function lock(tx: TenantWriteTx): Promise<RowsLocked | null> {
  await takeConfigTurn(tx);
  const rows = await tx.query(
    `select ${STATE_COLUMNS} from tenant.config_state where tenant_id = $1::uuid for update`,
    [tx.tenantId],
  );
  const row = rows[0];
  if (!row) return null;
  const state = stateOf(row);
  if (state.storage !== 2) throw new ConfigStorageMoved(state.storage);
  const entries =
    state.draft === null
      ? null
      : ((await tx.query(
          `select object_id::text as id, format, entry from tenant.config_draft_entries
            where tenant_id = $1::uuid`,
          [tx.tenantId],
        )) as unknown as StoredEntry[]);
  return loadedOf(tx, { state, entries });
}

async function locked(tx: TenantWriteTx): Promise<RowsLocked> {
  const found = await lock(tx);
  if (!found) throw conflict('not_provisioned');
  return found;
}

/** Inserts a version whose document is the marker; its entries are rows. */
async function insertVersion(
  tx: TenantWriteTx,
  actor: Actor,
  version: number,
  source: VersionSource,
  pins: readonly Pin[],
  note: string | undefined,
): Promise<VersionInfo> {
  const rows = await tx.query(
    `insert into tenant.config_versions (tenant_id, version, doc, pins, source, note, created_by)
     values ($1::uuid, $2, $3::jsonb, $4::jsonb, $5, $6, $7::uuid)
     returning ${VERSION_COLUMNS}`,
    [tx.tenantId, version, MARKER, JSON.stringify(pins), source, noteOf(note), actor.userId],
  );
  return infoOf(rows[0] as Record<string, unknown>);
}

/**
 * The document the rows give as of the published version, which the rows of the next version
 * are written against: the published document itself when it is stored as rows, otherwise what
 * rows there are (none for a version written as a whole document).
 */
async function rowsBase(tx: TenantWriteTx, published: PublishedConfig): Promise<ConfigDoc> {
  return (await isRowsVersion(tx, published.version))
    ? published.doc
    : rowsDoc(tx, published.version);
}

/** Inserts, as rows of `version`, the entries in which `to` differs from `from`. */
async function insertRevs(
  tx: TenantWriteTx,
  version: number,
  from: ConfigDoc,
  to: ConfigDoc,
): Promise<void> {
  const target = index(to);
  const rows = [...changedIds(from, to)].map((id) => ({ id, entry: target.get(id) ?? null }));
  if (rows.length === 0) return;
  await tx.query(
    `insert into tenant.config_object_revs (tenant_id, object_id, from_version, format, entry)
     select $1::uuid, (x->>'id')::uuid, $2, $3, nullif(x->'entry', 'null'::jsonb)
       from jsonb_array_elements($4::jsonb) x`,
    [tx.tenantId, version, CONFIG_SCHEMA_VERSION, JSON.stringify(rows)],
  );
}

/**
 * Makes the draft's rows say `next` over `base` for the ids given: an entry equal to the base's
 * is deleted, any other is written; an id whose row already holds what it should is left alone.
 */
async function writeDraftEntries(
  tx: TenantWriteTx,
  base: ConfigDoc,
  next: ConfigDoc,
  ids: Iterable<string>,
  existing: Entries,
): Promise<void> {
  const before = index(base);
  const after = index(next);
  const upserts: { id: string; entry: ConfigObject | null }[] = [];
  const deletes: string[] = [];
  for (const id of ids) {
    const want = after.get(id) ?? null;
    if (sameEntry(want, before.get(id))) {
      if (existing.has(id)) deletes.push(id);
    } else if (!existing.has(id) || !sameEntry(existing.get(id), want)) {
      upserts.push({ id, entry: want });
    }
  }
  if (deletes.length > 0) {
    await tx.query(
      `delete from tenant.config_draft_entries
        where tenant_id = $1::uuid
          and object_id in (select jsonb_array_elements_text($2::jsonb)::uuid)`,
      [tx.tenantId, JSON.stringify(deletes)],
    );
  }
  if (upserts.length > 0) {
    await tx.query(
      `insert into tenant.config_draft_entries (tenant_id, object_id, format, entry)
       select $1::uuid, (x->>'id')::uuid, $2, nullif(x->'entry', 'null'::jsonb)
         from jsonb_array_elements($3::jsonb) x
       on conflict (tenant_id, object_id)
         do update set format = excluded.format, entry = excluded.entry`,
      [tx.tenantId, CONFIG_SCHEMA_VERSION, JSON.stringify(upserts)],
    );
  }
}

const deleteDraftEntries = (tx: TenantWriteTx) =>
  tx.query(`delete from tenant.config_draft_entries where tenant_id = $1::uuid`, [tx.tenantId]);

/** §7.7: the new version is published and an open draft is rebased onto it; it stays open. */
async function moveTo(tx: TenantWriteTx, from: RowsLocked, to: VersionInfo, doc: ConfigDoc) {
  const { state } = from;
  if (!state.draft) {
    await tx.query(
      `update tenant.config_state set published_version = $2 where tenant_id = $1::uuid`,
      [tx.tenantId, to.version],
    );
    return;
  }
  let rebased = rebaseDraft(from.published.doc, doc, state.draft);
  // The draft is based on the published version, so its pins are the published ones.
  const oldPins = state.draftPins ?? from.published.pins;
  if (!same(oldPins, to.pins)) {
    rebased = rebaseDraftPatches(
      from.published.doc,
      state.draft,
      rebased,
      await layersOf(oldPins),
      await layersOf(to.pins),
      doc,
    );
  }
  const ids = new Set([...from.entries.keys(), ...index(doc).keys(), ...index(rebased).keys()]);
  await writeDraftEntries(tx, doc, rebased, ids, from.entries);
  await tx.query(
    `update tenant.config_state set published_version = $2, draft = $3::jsonb,
       draft_pins = $4::jsonb, draft_base_version = $2, draft_rev = draft_rev + 1
     where tenant_id = $1::uuid`,
    [tx.tenantId, to.version, MARKER, JSON.stringify(to.pins)],
  );
}

/** configuration.md §7.12 in storage 2: only the entries the operations touched are written. */
export function applyDraftOps(
  db: TenantDb,
  actor: Actor,
  input: ApplyDraftOpsInput,
  check?: DraftOpsCheck,
): Promise<DraftView> {
  let next: { before: ConfigDoc; doc: ConfigDoc; pins: Pin[] } | undefined;
  let current: RowsLocked | undefined;
  const change: Change<DraftView> = {
    actor,
    action: 'config.draft.apply',
    object: configObject(db),
    authorize: noAuthorize,
    async validate(tx) {
      current = await locked(tx);
      const { state } = current;
      if (input.expectedRev !== state.draftRev) throw conflict('draft_rev');
      const shown = shownOf(state, current.published);
      const layers = await layersOf(shown.pins);
      // The check reads whole bodies and the true kind of every entry, never a stored patch.
      const whole = wholeDoc(layers, shown.doc);
      const head = current.published;
      // Without an open draft the document shown is the published one. The published document is
      // made whole only when the check reads it.
      const headLayers =
        state.draft === null || same(shown.pins, head.pins) ? layers : await layersOf(head.pins);
      let published = state.draft === null ? whole : undefined;
      await check?.(
        {
          doc: whole,
          layers,
          get published() {
            published ??= wholeDoc(headLayers, head.doc);
            return published;
          },
          lastHeld: lastHeldIn(tx),
        },
        input.ops,
      );
      try {
        const doc = applyOps(
          {
            owner: 'tenant',
            layers,
            base: current.published.doc,
            doc: shown.doc,
            patches: true,
            ...(input.limits !== undefined ? { limits: input.limits } : {}),
          },
          input.ops,
        );
        next = { before: shown.doc, doc, pins: shown.pins };
      } catch (error) {
        if (error instanceof ConfigFormatError) throw new ValidationError(error.issues);
        throw error;
      }
    },
    async apply(tx) {
      if (!next || !current) throw new Error('apply before validate');
      const { state, published } = current;
      const baseVersion = state.publishedVersion;
      // The entries are kept against the published version, which an open draft is based on
      // (§7.7); were it based on another, every entry is written again against this one.
      const rebase = state.draft !== null && state.draftBaseVersion !== baseVersion;
      // A draft that opens here starts from no rows (a closed draft has none).
      if (state.draft === null) await deleteDraftEntries(tx);
      const ids = rebase
        ? new Set([...current.entries.keys(), ...changedIds(published.doc, next.doc)])
        : changedIds(next.before, next.doc);
      await writeDraftEntries(tx, published.doc, next.doc, ids, current.entries);
      const rows = await tx.query(
        `update tenant.config_state set draft = $2::jsonb, draft_pins = $3::jsonb,
           draft_base_version = $4, draft_rev = draft_rev + 1, draft_updated_by = $5::uuid,
           draft_updated_at = now() where tenant_id = $1::uuid returning ${STATE_COLUMNS}`,
        [tx.tenantId, MARKER, JSON.stringify(next.pins), baseVersion, actor.userId],
      );
      const after = stateOf(rows[0] as Record<string, unknown>);
      return rowsViewOf({ ...after, draft: next.doc }, published);
    },
    audit: (view) => ({
      baseVersion: view.baseVersion,
      rev: view.rev,
      ops: input.ops.map((op) => ({ op: op.op, id: op.op === 'add' ? op.object.id : op.id })),
    }),
    events: (view) => draftChanged(view.rev),
  };
  return commitChange(db, change);
}

/** configuration.md §7.13 in storage 2: the draft's rows are deleted. */
export function discardDraft(
  db: TenantDb,
  actor: Actor,
  input: DiscardDraftInput,
): Promise<DraftView> {
  let current: RowsLocked | undefined;
  const change: Change<DraftView> = {
    actor,
    action: 'config.draft.discard',
    object: configObject(db),
    authorize: noAuthorize,
    async validate(tx) {
      current = await locked(tx);
      if (current.state.draft === null) throw conflict('no_draft');
      if (input.expectedRev !== current.state.draftRev) throw conflict('draft_rev');
    },
    async apply(tx) {
      if (!current) throw new Error('apply before validate');
      await deleteDraftEntries(tx);
      const rows = await tx.query(
        `update tenant.config_state set draft = null, draft_pins = null, draft_base_version = null,
           draft_rev = draft_rev + 1, draft_updated_by = null, draft_updated_at = null
         where tenant_id = $1::uuid returning ${STATE_COLUMNS}`,
        [tx.tenantId],
      );
      return rowsViewOf(stateOf(rows[0] as Record<string, unknown>), current.published);
    },
    audit: (view) => ({ baseVersion: view.baseVersion, rev: view.rev }),
    events: (view) => draftChanged(view.rev),
  };
  return commitChange(db, change);
}

/**
 * configuration.md §7.14 in storage 2: the draft's entries become rows of the new version.
 * `check` runs last, under the lock (§7.3).
 */
export function publish(
  db: TenantDb,
  actor: Actor,
  input: PublishInput,
  check?: PublishCheck,
): Promise<VersionInfo> {
  let current: RowsLocked | undefined;
  const change: Change<VersionInfo> = {
    actor,
    action: 'config.publish',
    object: configObject(db),
    authorize: noAuthorize,
    async validate(tx) {
      current = await locked(tx);
      const { state, published: head } = current;
      if (!state.draft || !state.draftPins) throw conflict('no_draft');
      if (
        input.baseVersion !== state.publishedVersion ||
        state.draftBaseVersion !== state.publishedVersion
      ) {
        throw conflict('stale_base');
      }
      if (input.expectedRev !== state.draftRev) throw conflict('draft_rev');
      checkNote(input.note);
      const draft = parseConfigDoc(state.draft);
      const issues = await issuesOf(state.draftPins, draft, head);
      if (issues.length > 0) throw new ValidationError(issues);
      await runPublishCheck(tx, check, head, { pins: state.draftPins, doc: draft });
    },
    async apply(tx) {
      const state = current?.state;
      if (!current || !state?.draft || !state.draftPins) throw new Error('apply before validate');
      const version = state.publishedVersion + 1;
      const info = await insertVersion(tx, actor, version, 'publish', state.draftPins, input.note);
      // Against a published version stored as rows these are exactly the draft's entries.
      await insertRevs(tx, version, await rowsBase(tx, current.published), state.draft);
      await deleteDraftEntries(tx);
      await tx.query(
        `update tenant.config_state set published_version = $2, draft = null, draft_pins = null,
           draft_base_version = null, draft_rev = draft_rev + 1, draft_updated_by = null,
           draft_updated_at = null where tenant_id = $1::uuid`,
        [tx.tenantId, info.version],
      );
      return info;
    },
    audit: (info) => ({
      version: info.version,
      baseVersion: input.baseVersion,
      note: noteOf(input.note),
    }),
    events: (info) => publishedEvents(info.version, 'publish'),
  };
  return commitChange(db, change);
}

/**
 * configuration.md §7.15 in storage 2: only the entries that differ are inserted. `check` runs
 * last, under the lock (§7.3).
 */
export function rollback(
  db: TenantDb,
  actor: Actor,
  input: RollbackInput,
  check?: PublishCheck,
): Promise<VersionInfo> {
  return withDataLook(db, (look) => rollbackOnce(db, actor, input, check, look));
}

/** One try of `rollback`; `look` is what is known of the data of the layers before it opens. */
function rollbackOnce(
  db: TenantDb,
  actor: Actor,
  input: RollbackInput,
  check: PublishCheck | undefined,
  look: DataLook | undefined,
): Promise<VersionInfo> {
  let current: RowsLocked | undefined;
  let target: PublishedConfig | null = null;
  const change: Change<VersionInfo> = {
    actor,
    action: 'config.rollback',
    object: configObject(db),
    authorize: noAuthorize,
    async validate(tx) {
      current = await locked(tx);
      const { toVersion, expectedVersion } = input;
      if (expectedVersion !== undefined && expectedVersion !== current.state.publishedVersion) {
        throw conflict('stale_base');
      }
      if (
        !Number.isInteger(toVersion) ||
        toVersion < 1 ||
        toVersion >= current.state.publishedVersion
      ) {
        throw invalid('toVersion', 'unknown_version');
      }
      target = await loadVersion(tx, toVersion);
      if (!target) throw invalid('toVersion', 'unknown_version');
      checkNote(input.note);
      await refuseHiddenData(tx, db, current.published, target.pins, look);
      await runPublishCheck(tx, check, current.published, target);
    },
    async apply(tx) {
      if (!current || !target) throw new Error('apply before validate');
      const version = current.state.publishedVersion + 1;
      const info = await insertVersion(tx, actor, version, 'rollback', target.pins, input.note);
      await insertRevs(tx, version, await rowsBase(tx, current.published), target.doc);
      await moveTo(tx, current, info, target.doc);
      return info;
    },
    audit: (info) => ({
      version: info.version,
      toVersion: input.toVersion,
      note: noteOf(input.note),
    }),
    events: (info) => publishedEvents(info.version, 'rollback'),
  };
  return commitChange(db, change);
}

/**
 * configuration.md §7.16 in storage 2: provision writes every entry as a row of version 1 and the
 * state row with `storage` 2; an upgrade inserts only the entries that differ.
 */
export function commitVersion(
  db: TenantDb,
  actor: Actor,
  input: CommitVersionInput,
  options: CommitVersionOptions = {},
): Promise<VersionInfo> {
  const { source, expectedVersion } = input;
  let current: RowsLocked | null = null;
  let next: { doc: ConfigDoc; pins: Pin[] } | undefined;
  const write = async (tx: TenantWriteTx): Promise<VersionInfo> => {
    if (!next) throw new Error('apply before validate');
    if (!current) {
      try {
        const info = await insertVersion(tx, actor, 1, 'provision', next.pins, input.note);
        await insertRevs(tx, 1, EMPTY, next.doc);
        await tx.query(
          `insert into tenant.config_state (tenant_id, published_version, storage)
           values ($1::uuid, 1, 2)`,
          [tx.tenantId],
        );
        return info;
      } catch (error) {
        // A second writer provisioned the tenant first.
        if ((error as { code?: string }).code === '23505') throw conflict('stale_base');
        throw error;
      }
    }
    const version = current.state.publishedVersion + 1;
    const info = await insertVersion(tx, actor, version, 'upgrade', next.pins, input.note);
    await insertRevs(tx, version, await rowsBase(tx, current.published), next.doc);
    await moveTo(tx, current, info, next.doc);
    return info;
  };
  const change: Change<VersionInfo> = {
    actor,
    action: source === 'provision' ? 'config.provision' : 'config.upgrade',
    object: configObject(db),
    authorize: noAuthorize,
    async validate(tx) {
      const paired =
        (source === 'provision' && expectedVersion === null) ||
        (source === 'upgrade' && typeof expectedVersion === 'number');
      if (!paired) throw invalid('source', 'invalid_shape');
      current = await lock(tx);
      if ((current?.state.publishedVersion ?? null) !== expectedVersion)
        throw conflict('stale_base');
      const pins = Array.isArray(input.pins) ? [...input.pins] : [];
      const layers = await layersToPin(pins, current?.published.pins ?? null);
      checkNote(input.note);
      let doc: ConfigDoc;
      try {
        const parsed = parseConfigDoc(input.doc);
        doc = { ...parsed, objects: [...parsed.objects].sort((a, b) => (a.id < b.id ? -1 : 1)) };
        const after = { layers, doc };
        const issues = stackIssues(after);
        if (current) {
          const before = {
            layers: await layersOf(current.published.pins),
            doc: current.published.doc,
          };
          issues.push(...changeIssues(before, after));
        }
        if (issues.length > 0) throw new ValidationError(issues);
      } catch (error) {
        if (error instanceof ConfigFormatError) throw new ValidationError(error.issues);
        throw error;
      }
      next = { doc, pins: pins.map((p) => ({ templateId: p.templateId, version: p.version })) };
    },
    async apply(tx) {
      const info = await write(tx);
      await options.alongside?.(tx, info);
      return info;
    },
    audit: (info): Json => ({
      version: info.version,
      pins: info.pins as unknown as Json,
      note: noteOf(input.note),
    }),
    events: (info) => publishedEvents(info.version, source),
  };
  return commitChange(db, change);
}
