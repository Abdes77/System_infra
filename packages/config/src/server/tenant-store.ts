// The tenant configuration store (docs/contracts/configuration.md §7): immutable versions, one
// draft, publish, rollback and the writing of a version with new pins. Every write is one
// `commitChange` that first locks the state row of the tenant. Server only.
import {
  type Actor,
  type Change,
  commitChange,
  type Json,
  type SqlRunner,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { patchedObject } from '../format/stack.ts';
import {
  applyOps,
  ConfigConflictError,
  type ConfigConflictReason,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigIssue,
  type ConfigLayer,
  type ConfigObject,
  type ConfigStack,
  changeIssues,
  ID_PATTERN,
  isPatchEntry,
  type LayerRef,
  type LiveObject,
  NOTE_MAX,
  type PatchEntry,
  PINS_MAX,
  type Pin,
  parseConfigDoc,
  pinIssues,
  rebaseDraft,
  stackIssues,
  type VersionSource,
} from '../index.ts';
import { liveBelow } from '../ops.ts';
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
import { lastFieldsIn } from './last-fields.ts';
import { type DataLook, refuseHiddenData, withDataLook } from './layer-data.ts';
import { layerRefsOf, layersOf, MissingLayerError } from './layers.ts';
import { takeConfigTurn } from './turn.ts';
import { ConfigStorageMoved, ROWS_MARKER, readVersionDoc, type TenantTx } from './version-doc.ts';

// ---------- rows ----------

const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;
const STATE_COLUMNS = `published_version, storage, draft, draft_pins, draft_base_version, draft_rev,
  draft_updated_by::text as draft_updated_by,
  to_char(draft_updated_at at time zone 'UTC', ${ISO}) as draft_updated_at`;
const VERSION_COLUMNS = `version, source, note, pins, created_by::text as created_by,
  to_char(created_at at time zone 'UTC', ${ISO}) as created_at`;

interface State {
  publishedVersion: number;
  /** `config_state.storage`: 1 documents (this store), 2 rows (`object-store.ts`). */
  storage: number;
  draft: ConfigDoc | null;
  draftPins: Pin[] | null;
  draftBaseVersion: number | null;
  draftRev: number;
  draftUpdatedBy: string | null;
  draftUpdatedAt: string | null;
}

const json = <T>(value: unknown): T => (typeof value === 'string' ? JSON.parse(value) : value) as T;
const jsonOrNull = <T>(value: unknown): T | null => (value == null ? null : json<T>(value));

function stateOf(row: Record<string, unknown>): State {
  return {
    publishedVersion: Number(row.published_version),
    storage: Number(row.storage),
    draft: jsonOrNull<ConfigDoc>(row.draft),
    draftPins: jsonOrNull<Pin[]>(row.draft_pins),
    draftBaseVersion: row.draft_base_version == null ? null : Number(row.draft_base_version),
    draftRev: Number(row.draft_rev),
    draftUpdatedBy: (row.draft_updated_by as string | null) ?? null,
    draftUpdatedAt: (row.draft_updated_at as string | null) ?? null,
  };
}

function infoOf(row: Record<string, unknown>): VersionInfo {
  return {
    version: Number(row.version),
    source: row.source as VersionSource,
    note: (row.note as string | null) ?? null,
    pins: json<Pin[]>(row.pins),
    createdBy: (row.created_by as string | null) ?? null,
    createdAt: String(row.created_at),
  };
}

async function loadState(q: SqlRunner, lock = false): Promise<State | null> {
  const rows = await q.query(
    `select ${STATE_COLUMNS} from tenant.config_state${lock ? ' for update' : ''}`,
  );
  return rows[0] ? stateOf(rows[0]) : null;
}

/** A version with its document, read through `readVersionDoc` (either form, per version). */
async function loadVersion(q: TenantTx, version: number): Promise<PublishedConfig | null> {
  const rows = await q.query(
    `select ${VERSION_COLUMNS} from tenant.config_versions where version = $1`,
    [version],
  );
  const row = rows[0];
  if (!row) return null;
  const doc = await readVersionDoc(q, version);
  if (!doc) return null;
  return { ...infoOf(row), doc };
}

// ---------- template layers ----------

/**
 * The layers of the pins a version is written with, once nothing is wrong with the list (§7.16).
 * `published` are the pins of the version it takes the place of, read under the lock of the state
 * row; null for a first version.
 */
export async function layersToPin(
  pins: readonly Pin[],
  published: readonly Pin[] | null,
): Promise<ConfigLayer[]> {
  // `pinIssues` says this too, but a list that is too long is not even looked up.
  if (pins.length > PINS_MAX) throw invalid('pins', 'out_of_range');
  let next: LayerRef[];
  try {
    next = await layerRefsOf(pins);
  } catch (error) {
    if (error instanceof MissingLayerError) throw invalid('pins', 'unknown_template_version');
    throw error;
  }
  // Outside the `try`: a published pin that names no version is a broken store, not a bad list.
  const issues = pinIssues(next, published ? await layerRefsOf(published) : undefined);
  if (issues.length > 0) throw new ValidationError(issues);
  return layersOf(pins);
}

// ---------- the view ----------

export interface Shown {
  open: boolean;
  baseVersion: number;
  pins: Pin[];
  doc: ConfigDoc;
  rev: number;
  updatedBy: string | null;
  updatedAt: string | null;
}

/** §7.11: what is shown of the state; `published` is the document and pins of the published version. */
function shownOf(state: State, published: PublishedConfig): Shown {
  if (state.draft && state.draftPins && state.draftBaseVersion !== null) {
    return {
      open: true,
      baseVersion: state.draftBaseVersion,
      pins: state.draftPins,
      doc: parseConfigDoc(state.draft),
      rev: state.draftRev,
      updatedBy: state.draftUpdatedBy,
      updatedAt: state.draftUpdatedAt,
    };
  }
  return {
    open: false,
    baseVersion: state.publishedVersion,
    pins: published.pins,
    doc: published.doc,
    rev: state.draftRev,
    updatedBy: null,
    updatedAt: null,
  };
}

/** The issues of a document on pins and its changes against the published stack (§4). */
async function issuesOf(
  pins: readonly Pin[],
  doc: ConfigDoc,
  published: PublishedConfig,
): Promise<ConfigIssue[]> {
  const layers = await layersOf(pins);
  const after = { layers, doc };
  const before = { layers: await layersOf(published.pins), doc: published.doc };
  return [...stackIssues(after), ...changeIssues(before, after)];
}

const ROLE_USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * `roleIdsOf` of a publish check (§7.3): the role ids of a user in `tenant.user_roles`, read in
 * the write's transaction, ascending and each once, as `getUserRoleIds` of `@erp/permissions`
 * gives them (which this package cannot call: it reads outside the write). Also for any other
 * write that must judge the rights a user has now and not those of the role cache.
 */
export function roleIdsIn(tx: TenantTx): (userId: string) => Promise<string[]> {
  return async (userId) => {
    if (!ROLE_USER_ID.test(userId)) return [];
    const rows = await tx.query(
      `select role_id::text as role_id from tenant.user_roles
        where tenant_id = $1::uuid and user_id = $2::uuid order by role_id`,
      [tx.tenantId, userId],
    );
    return [...new Set(rows.map((r) => String(r.role_id)))].sort();
  };
}

/**
 * `neverHeld` of a publish check (§7.3). Versions are never deleted, so an id in none of them is
 * new to the tenant. Both forms are read, as a converted tenant has versions of each: documents,
 * and the rows of storage 2.
 */
function neverHeldIn(tx: TenantTx): (ids: readonly string[]) => Promise<string[]> {
  return async (ids) => {
    const asked = [...new Set(ids.filter((id) => ID_PATTERN.test(id)))].sort();
    if (asked.length === 0) return [];
    const own = await tx.query(
      `select o ->> 'id' as id
         from tenant.config_versions v
        cross join lateral jsonb_array_elements(
          case when jsonb_typeof(v.doc -> 'objects') = 'array' then v.doc -> 'objects'
               else '[]'::jsonb end) as o
        where v.tenant_id = $1::uuid and o ->> 'id' = any($2::text[])
       union
       select object_id::text as id from tenant.config_object_revs
        where tenant_id = $1::uuid and object_id = any($2::text[]::uuid[])`,
      [tx.tenantId, asked],
    );
    const held = new Set(own.map((r) => String(r.id)));
    const pinned = await tx.query(
      `select distinct pins from tenant.config_versions where tenant_id = $1::uuid`,
      [tx.tenantId],
    );
    for (const row of pinned) {
      for (const layer of await layersOf(json<Pin[]>(row.pins))) {
        for (const object of parseConfigDoc(layer.doc).objects) held.add(object.id);
      }
    }
    return asked.filter((id) => !held.has(id));
  };
}

/**
 * The type each field of `typeOf` (field id → record type id) had in the newest version of the
 * tenant that held it on that record type, by its id: in the tenant's own document (either storage)
 * or in a template layer the version pinned. An id no version held a field of that record type
 * under is absent; what it was on another record type says nothing about the values of this one.
 * Read in the write's transaction; for a publish check that asks what the values stored under a
 * field added again were written as.
 */
export async function lastFieldTypesIn(
  tx: TenantTx,
  typeOf: ReadonlyMap<string, string>,
): Promise<Map<string, string>> {
  const asked = [...typeOf.keys()].filter((id) => ID_PATTERN.test(id)).sort();
  const last = new Map<string, { version: number; type: string }>();
  if (asked.length === 0) return new Map();
  const note = (id: string, version: number, type: unknown) => {
    if (typeof type !== 'string') return;
    if ((last.get(id)?.version ?? 0) < version) last.set(id, { version, type });
  };
  const own = await tx.query(
    `select distinct on (h.id) h.id, h.version, h.type
       from (select o ->> 'id' as id, v.version, o -> 'body' ->> 'type' as type,
                    o -> 'body' ->> 'typeId' as type_id
               from tenant.config_versions v
              cross join lateral jsonb_array_elements(
                case when jsonb_typeof(v.doc -> 'objects') = 'array' then v.doc -> 'objects'
                     else '[]'::jsonb end) as o
              where v.tenant_id = $1::uuid and o ->> 'kind' = 'field'
                and o ->> 'id' = any($2::text[])
             union all
             select object_id::text, from_version, entry -> 'body' ->> 'type',
                    entry -> 'body' ->> 'typeId'
               from tenant.config_object_revs
              where tenant_id = $1::uuid and object_id = any($2::text[]::uuid[])
                and entry ->> 'kind' = 'field') as h
       join unnest($2::text[], $3::text[]) as a (id, type_id)
         on a.id = h.id and a.type_id = h.type_id
      where h.type is not null
      order by h.id, h.version desc`,
    [tx.tenantId, asked, asked.map((id) => typeOf.get(id))],
  );
  for (const row of own) note(String(row.id), Number(row.version), row.type);
  const pinned = await tx.query(
    `select pins, max(version) as version from tenant.config_versions
      where tenant_id = $1::uuid group by pins`,
    [tx.tenantId],
  );
  for (const row of pinned) {
    for (const layer of await layersOf(json<Pin[]>(row.pins))) {
      for (const object of parseConfigDoc(layer.doc).objects) {
        if (object.kind !== 'field' || !typeOf.has(object.id)) continue;
        const body = object.body as { type?: unknown; typeId?: unknown } | undefined;
        if (body?.typeId !== typeOf.get(object.id)) continue;
        note(object.id, Number(row.version), body?.type);
      }
    }
  }
  return new Map([...last].map(([id, { type }]) => [id, type]));
}

/**
 * `lastHeld` of a draft check (§7.12; TUI02-F1) and of a publish check (TUI02-F2): per id the
 * object as the newest version that has it has it. Versions are never deleted and each is read in
 * the form it was written in: the
 * documents of storage 1, and the rows of storage 2 in the versions stored as rows that each row
 * is the entry of. A version has an object by its own entry with a body, or, without an entry of
 * its own, live in a layer it pinned; a version whose own entry is a removal does not have it.
 * One statement finds the versions, one the pins; a version's document is read only for an id
 * that was found. Every query names the tenant of `tx`.
 */
function lastHeldIn(tx: TenantTx): (ids: readonly string[]) => Promise<Map<string, LiveObject>> {
  return async (ids) => {
    const held = new Map<string, LiveObject>();
    const asked = [...new Set(ids.filter((id) => ID_PATTERN.test(id)))].sort();
    if (asked.length === 0) return held;
    // Per id the newest version whose own entry has a body, and the versions whose own entry is
    // a removal.
    const own = await tx.query(
      `with docs as (
         select o ->> 'id' as id, v.version, (o -> 'removed') = 'true'::jsonb as gone
           from tenant.config_versions v
          cross join lateral jsonb_array_elements(
            case when jsonb_typeof(v.doc -> 'objects') = 'array' then v.doc -> 'objects'
                 else '[]'::jsonb end) as o
          where v.tenant_id = $1::uuid and o ->> 'id' = any($2::text[])
       ), revs as (
         select object_id::text as id, from_version, entry,
                lead(from_version) over (partition by object_id order by from_version) as until
           from tenant.config_object_revs
          where tenant_id = $1::uuid and object_id = any($2::text[]::uuid[])
       ), stored as (
         select r.id, v.version, (r.entry -> 'removed') = 'true'::jsonb as gone
           from revs r
           join tenant.config_versions v
             on v.tenant_id = $1::uuid and v.version >= r.from_version
            and (r.until is null or v.version < r.until) and v.doc = $3::jsonb
          where r.entry is not null
       )
       select id, max(version) filter (where gone is not true) as version,
              coalesce(array_agg(version) filter (where gone is true), '{}') as gone
         from (select * from docs union all select * from stored) h
        group by id`,
      [tx.tenantId, asked, JSON.stringify(ROWS_MARKER)],
    );
    const ownVersion = new Map<string, number>();
    const goneIn = new Map<string, number[]>();
    for (const row of own) {
      if (row.version != null) ownVersion.set(String(row.id), Number(row.version));
      const gone = (row.gone as unknown[]).map(Number);
      if (gone.length > 0) goneIn.set(String(row.id), gone);
    }
    // What the layers of each set of pins have live, from the newest version that pinned it and
    // has not removed the object. A layer is parsed only when its document names one of the ids.
    const pinned = await tx.query(
      `select pins, max(version) as version from tenant.config_versions
        where tenant_id = $1::uuid group by pins`,
      [tx.tenantId],
    );
    const wanted = new Set(asked);
    const names = (doc: unknown): boolean => {
      const objects = (doc as { objects?: unknown } | null)?.objects;
      return (
        Array.isArray(objects) && objects.some((o) => wanted.has((o as { id?: string })?.id ?? ''))
      );
    };
    const layered = new Map<string, { version: number; object: LiveObject }>();
    for (const row of pinned) {
      const layers = await layersOf(json<Pin[]>(row.pins));
      if (!layers.some((layer) => names(layer.doc))) continue;
      const live = liveBelow(layers);
      for (const id of asked) {
        const object = live.get(id)?.object;
        if (!object) continue;
        const gone = goneIn.get(id);
        let version: number | null = Number(row.version);
        if (gone?.includes(version)) {
          const rows = await tx.query(
            `select max(version) as version from tenant.config_versions
              where tenant_id = $1::uuid and pins = $2::jsonb and version <> all($3::int[])`,
            [tx.tenantId, JSON.stringify(json<Pin[]>(row.pins)), gone],
          );
          version = rows[0]?.version == null ? null : Number(rows[0].version);
        }
        if (version !== null && version > (layered.get(id)?.version ?? 0)) {
          layered.set(id, { version, object });
        }
      }
    }
    const versions = new Map<number, { pins: Pin[]; doc: ConfigDoc }>();
    /** The pins and the document of a version of the tenant, read once. */
    const versionOf = async (at: number): Promise<{ pins: Pin[]; doc: ConfigDoc }> => {
      const known = versions.get(at);
      if (known) return known;
      const rows = await tx.query(
        `select pins from tenant.config_versions where tenant_id = $1::uuid and version = $2`,
        [tx.tenantId, at],
      );
      const doc = await readVersionDoc(tx, at);
      if (!rows[0] || !doc) throw new Error(`config version ${at} is missing`);
      const read = { pins: json<Pin[]>(rows[0].pins), doc };
      versions.set(at, read);
      return read;
    };
    for (const id of asked) {
      const below = layered.get(id);
      const at = ownVersion.get(id);
      if (at === undefined || (below !== undefined && below.version > at)) {
        if (below) held.set(id, below.object);
        continue;
      }
      const version = await versionOf(at);
      const entry = version.doc.objects.find((o) => o.id === id) as
        | ConfigObject
        | PatchEntry
        | undefined;
      if (!entry || entry.removed === true) {
        throw new Error(`config version ${at} does not hold the object ${id}`);
      }
      if (!isPatchEntry(entry)) {
        held.set(id, entry);
        continue;
      }
      // A change stored as a patch, whole as `wholeDoc` of storage 2 shows it: applied to the
      // object the version's layers had; one that does not apply leaves that object as it is.
      const under = liveBelow(await layersOf(version.pins)).get(id)?.object;
      const whole = patchedObject(entry, under) ?? (under?.kind === entry.kind ? under : undefined);
      if (whole) held.set(id, whole);
      else if (below) held.set(id, below.object);
    }
    return held;
  };
}

/**
 * Runs the caller's check of a publish or a rollback (§7.3, §7.14, §7.15), if it gave one: last,
 * under the lock, in the write's transaction; what it throws refuses the write.
 */
async function runPublishCheck(
  tx: TenantTx,
  check: PublishCheck | undefined,
  before: { pins: readonly Pin[]; doc: unknown },
  after: { pins: readonly Pin[]; doc: unknown },
): Promise<void> {
  if (!check) return;
  const stackOf = async (v: { pins: readonly Pin[]; doc: unknown }): Promise<ConfigStack> => ({
    layers: await layersOf(v.pins),
    doc: v.doc,
  });
  await check({
    before: await stackOf(before),
    after: await stackOf(after),
    roleIdsOf: roleIdsIn(tx),
    inTransaction: (run) => run(tx),
    neverHeld: neverHeldIn(tx),
    lastFields: lastFieldsIn(tx, layersOf),
    lastHeld: lastHeldIn(tx),
  });
}

async function viewOf(state: State, published: PublishedConfig): Promise<DraftView> {
  const shown = shownOf(state, published);
  // The rules on the whole stack: several readings of every document. A reader that shows no
  // issues takes `shownOf`.
  return { ...shown, issues: await issuesOf(shown.pins, shown.doc, published) };
}

// ---------- reads ----------

/** configuration.md §7.10: the published version; null before the tenant has one. */
export function getPublished(db: TenantDb): Promise<PublishedConfig | null> {
  return db.read(async (tx) => {
    const state = await loadState(tx);
    return state ? loadVersion(tx, state.publishedVersion) : null;
  });
}

/** configuration.md §7.10: every version, newest first, without documents. */
export function listVersions(db: TenantDb): Promise<VersionInfo[]> {
  return db.read(versionsOf);
}

/** Every version, newest first, without documents, in a transaction of the tenant. */
async function versionsOf(tx: SqlRunner): Promise<VersionInfo[]> {
  const rows = await tx.query(
    `select ${VERSION_COLUMNS} from tenant.config_versions order by version desc`,
  );
  return rows.map(infoOf);
}

/** configuration.md §7.11: the draft, or the published version as a draft that is not open. */
export async function getDraft(db: TenantDb): Promise<DraftView | null> {
  const loaded = await db.read(async (tx) => {
    const state = await loadState(tx);
    const published = state ? await loadVersion(tx, state.publishedVersion) : null;
    return state && published ? { state, published } : null;
  });
  return loaded ? viewOf(loaded.state, loaded.published) : null;
}

// ---------- writes ----------

const object = (db: TenantDb) => ({ kind: 'config', id: db.tenantId });
const noAuthorize = async (): Promise<void> => {};
const conflict = (reason: ConfigConflictReason): ConfigConflictError =>
  new ConfigConflictError(reason);
const invalid = (path: string, code: ConfigIssue['code']): ValidationError =>
  new ValidationError([{ path, code }]);
const noteOf = (note: string | undefined): string | null => note ?? null;
const checkNote = (note: string | undefined): void => {
  if (note !== undefined && [...note].length > NOTE_MAX) throw invalid('note', 'too_long');
};

/** What a write inside the transaction decided; `apply` writes it. */
interface Locked {
  state: State;
  published: PublishedConfig;
}

/**
 * Locks the state row and reads the published version. Null before the first version. A tenant
 * in another storage is refused with `ConfigStorageMoved` under the lock, before anything is
 * written, so this store never writes the rows of storage 2 (the dispatcher, store.ts, then
 * calls the other store).
 */
async function lock(tx: TenantTx): Promise<Locked | null> {
  await takeConfigTurn(tx);
  const state = await loadState(tx, true);
  if (!state) return null;
  if (state.storage !== 1) throw new ConfigStorageMoved(state.storage);
  const published = await loadVersion(tx, state.publishedVersion);
  if (!published) throw new Error(`config version ${state.publishedVersion} is missing`);
  return { state, published };
}

async function locked(tx: TenantTx): Promise<Locked> {
  const found = await lock(tx);
  if (!found) throw conflict('not_provisioned');
  return found;
}

const opened = (state: State): boolean => state.draft !== null;

/** Writes the version after the published one and moves the state to it, closing no draft. */
async function insertVersion(
  tx: TenantWriteTx,
  actor: Actor,
  version: number,
  source: VersionSource,
  doc: ConfigDoc,
  pins: readonly Pin[],
  note: string | undefined,
): Promise<VersionInfo> {
  const rows = await tx.query(
    `insert into tenant.config_versions (tenant_id, version, doc, pins, source, note, created_by)
     values ($1::uuid, $2, $3::jsonb, $4::jsonb, $5, $6, $7::uuid)
     returning ${VERSION_COLUMNS}`,
    [
      tx.tenantId,
      version,
      JSON.stringify(doc),
      JSON.stringify(pins),
      source,
      noteOf(note),
      actor.userId,
    ],
  );
  return infoOf(rows[0] as Record<string, unknown>);
}

/** §7.7: the new version is published and an open draft is rebased onto it; it stays open. */
async function moveTo(tx: TenantWriteTx, from: Locked, to: VersionInfo, doc: ConfigDoc) {
  const { state } = from;
  if (!state.draft) {
    await tx.query(`update tenant.config_state set published_version = $1`, [to.version]);
    return;
  }
  const rebased = rebaseDraft(from.published.doc, doc, state.draft);
  await tx.query(
    `update tenant.config_state set published_version = $1, draft = $2::jsonb,
       draft_pins = $3::jsonb, draft_base_version = $1, draft_rev = draft_rev + 1`,
    [to.version, JSON.stringify(rebased), JSON.stringify(to.pins)],
  );
}

const draftChanged = (rev: number) => [{ topic: 'config.draft.changed', payload: { rev } }];
const published = (version: number, source: VersionSource) => [
  { topic: 'config.published', payload: { version, source } },
];

/**
 * configuration.md §7.12. `check`, when given, sees the draft the operations are applied to,
 * under the lock and after `expectedRev` matched, and refuses them by throwing (the caller's
 * per-operation permission check); what it throws reaches the caller unchanged. The write waits
 * for a check that answers with a promise; `published` and `lastHeld` of what it sees are read in
 * the same transaction, under the same lock.
 */
export function applyDraftOps(
  db: TenantDb,
  actor: Actor,
  input: ApplyDraftOpsInput,
  check?: DraftOpsCheck,
): Promise<DraftView> {
  let next: { doc: ConfigDoc; pins: Pin[]; layers: ConfigLayer[] } | undefined;
  let current: Locked | undefined;
  const change: Change<DraftView> = {
    actor,
    action: 'config.draft.apply',
    object: object(db),
    authorize: noAuthorize,
    async validate(tx) {
      current = await locked(tx);
      const { state } = current;
      if (input.expectedRev !== state.draftRev) throw conflict('draft_rev');
      const shown = shownOf(state, current.published);
      const layers = await layersOf(shown.pins);
      await check?.(
        { doc: shown.doc, layers, published: current.published.doc, lastHeld: lastHeldIn(tx) },
        input.ops,
      );
      try {
        const doc = applyOps(
          {
            owner: 'tenant',
            layers,
            base: current.published.doc,
            doc: shown.doc,
            ...(input.limits !== undefined ? { limits: input.limits } : {}),
          },
          input.ops,
        );
        next = { doc, pins: shown.pins, layers };
      } catch (error) {
        if (error instanceof ConfigFormatError) throw new ValidationError(error.issues);
        throw error;
      }
    },
    async apply(tx) {
      if (!next || !current) throw new Error('apply before validate');
      const baseVersion = current.state.publishedVersion;
      const rows = await tx.query(
        `update tenant.config_state set draft = $1::jsonb, draft_pins = $2::jsonb,
           draft_base_version = $3, draft_rev = draft_rev + 1, draft_updated_by = $4::uuid,
           draft_updated_at = now() returning ${STATE_COLUMNS}`,
        [JSON.stringify(next.doc), JSON.stringify(next.pins), baseVersion, actor.userId],
      );
      return viewOf(stateOf(rows[0] as Record<string, unknown>), current.published);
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

/** configuration.md §7.13. */
export function discardDraft(
  db: TenantDb,
  actor: Actor,
  input: DiscardDraftInput,
): Promise<DraftView> {
  let current: Locked | undefined;
  const change: Change<DraftView> = {
    actor,
    action: 'config.draft.discard',
    object: object(db),
    authorize: noAuthorize,
    async validate(tx) {
      current = await locked(tx);
      if (!opened(current.state)) throw conflict('no_draft');
      if (input.expectedRev !== current.state.draftRev) throw conflict('draft_rev');
    },
    async apply(tx) {
      if (!current) throw new Error('apply before validate');
      const rows = await tx.query(
        `update tenant.config_state set draft = null, draft_pins = null, draft_base_version = null,
           draft_rev = draft_rev + 1, draft_updated_by = null, draft_updated_at = null
         returning ${STATE_COLUMNS}`,
      );
      return viewOf(stateOf(rows[0] as Record<string, unknown>), current.published);
    },
    audit: (view) => ({ baseVersion: view.baseVersion, rev: view.rev }),
    events: (view) => draftChanged(view.rev),
  };
  return commitChange(db, change);
}

/** configuration.md §7.14; `check` runs last, under the lock (§7.3). */
export function publish(
  db: TenantDb,
  actor: Actor,
  input: PublishInput,
  check?: PublishCheck,
): Promise<VersionInfo> {
  let current: Locked | undefined;
  const change: Change<VersionInfo> = {
    actor,
    action: 'config.publish',
    object: object(db),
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
      if (!state?.draft || !state.draftPins) throw new Error('apply before validate');
      const info = await insertVersion(
        tx,
        actor,
        state.publishedVersion + 1,
        'publish',
        parseConfigDoc(state.draft),
        state.draftPins,
        input.note,
      );
      await tx.query(
        `update tenant.config_state set published_version = $1, draft = null, draft_pins = null,
           draft_base_version = null, draft_rev = draft_rev + 1, draft_updated_by = null,
           draft_updated_at = null`,
        [info.version],
      );
      return info;
    },
    audit: (info) => ({
      version: info.version,
      baseVersion: input.baseVersion,
      note: noteOf(input.note),
    }),
    events: (info) => published(info.version, 'publish'),
  };
  return commitChange(db, change);
}

/**
 * configuration.md §7.15; `check` runs last, under the lock (§7.3). Refused while a layer that would
 * leave or be lowered has data (`layer-data.ts`).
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
  let current: Locked | undefined;
  let target: PublishedConfig | null = null;
  const change: Change<VersionInfo> = {
    actor,
    action: 'config.rollback',
    object: object(db),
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
      const info = await insertVersion(
        tx,
        actor,
        current.state.publishedVersion + 1,
        'rollback',
        target.doc,
        target.pins,
        input.note,
      );
      await moveTo(tx, current, info, target.doc);
      return info;
    },
    audit: (info) => ({
      version: info.version,
      toVersion: input.toVersion,
      note: noteOf(input.note),
    }),
    events: (info) => published(info.version, 'rollback'),
  };
  return commitChange(db, change);
}

/** configuration.md §7.16: the first version of a tenant, or a template upgrade. */
export function commitVersion(
  db: TenantDb,
  actor: Actor,
  input: CommitVersionInput,
  options: CommitVersionOptions = {},
): Promise<VersionInfo> {
  const { source, expectedVersion } = input;
  let current: Locked | null = null;
  let next: { doc: ConfigDoc; pins: Pin[] } | undefined;
  const write = async (tx: TenantWriteTx): Promise<VersionInfo> => {
    if (!next) throw new Error('apply before validate');
    if (!current) {
      try {
        const info = await insertVersion(
          tx,
          actor,
          1,
          'provision',
          next.doc,
          next.pins,
          input.note,
        );
        await tx.query(
          `insert into tenant.config_state (tenant_id, published_version) values ($1::uuid, 1)`,
          [tx.tenantId],
        );
        return info;
      } catch (error) {
        // A second writer provisioned the tenant first.
        if ((error as { code?: string }).code === '23505') throw conflict('stale_base');
        throw error;
      }
    }
    const info = await insertVersion(
      tx,
      actor,
      current.state.publishedVersion + 1,
      'upgrade',
      next.doc,
      next.pins,
      input.note,
    );
    await moveTo(tx, current, info, next.doc);
    return info;
  };
  const change: Change<VersionInfo> = {
    actor,
    action: source === 'provision' ? 'config.provision' : 'config.upgrade',
    object: object(db),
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
    events: (info) => published(info.version, source),
  };
  return commitChange(db, change);
}

// What `object-store.ts` (storage 2) and the dispatcher (`store.ts`) share with this store.
export type { Locked, State };
export {
  checkNote,
  conflict,
  draftChanged,
  infoOf,
  invalid,
  issuesOf,
  lastHeldIn,
  layersOf,
  loadVersion,
  noAuthorize,
  noteOf,
  object as configObject,
  published as publishedEvents,
  runPublishCheck,
  STATE_COLUMNS,
  shownOf,
  stateOf,
  VERSION_COLUMNS,
  versionsOf,
  viewOf,
};
