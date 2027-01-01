// The set-up of an import project (docs/design/part-40-settings.md 5.1; autobuild/SPEC.md Q40.518): the row of
// `tenant.intake_setup` of a project, how a proposal gets there and what its person is shown. The
// wishes come from `setup-wishes.ts`, the matching from `../intake-setup/`. Nothing here changes the
// configuration of the workspace.
//
// What the person sees and may write (`seenOf`) is all a proposal is made of. The whole published
// configuration is asked for problems, of which only codes and keys of items leave, and for the
// operations (`opsOf`), which only a person who may make them is given.
import { isDeepStrictEqual } from 'node:util';
import {
  type ConfigObject,
  configLimitsOf,
  type DraftOp,
  effectiveConfig,
  type FeatureKey,
  GRANT_KEYS,
  type GrantKey,
  ID_PATTERN,
  LANGUAGE_PATTERN,
  type LiveObject,
  materialize,
} from '@erp/config';
import {
  type DraftView,
  getDraft,
  type LoadedConfig,
  layersOf,
  listVersions,
  loadConfigInput,
  readVersionDoc,
  type VersionInfo,
} from '@erp/config/server';
import {
  commitChange,
  type JsonObject,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type { IntakePlan } from '@erp/intake';
import { CONFIG_GRANT_KEYS } from '@erp/permissions';
import { QueryLimitError } from '@erp/records';
import { readFile } from '../adapters/files.ts';
import {
  reviseSetup,
  type SetupItem,
  type SetupOps,
  type SetupProblem,
  setupOps,
  type TemplateHints,
  type Wishes,
  wishKeys,
} from '../intake-setup/index.ts';
import { wantedLook } from '../intake-setup/match.ts';
import { cleanLabel } from '../intake-setup/names.ts';
import type { TenantContext } from '../middleware/context.ts';
import { localeOf } from '../procedures/approvals.ts';
import { policyOf } from '../procedures/csv-import.ts';
import { readOnlyPreview } from '../procedures/preview-guard.ts';
import { publishedConfig } from '../role-access.ts';
import { checkPlan, needsOf } from './plan.ts';
import {
  type Hold,
  holdOf,
  idsOf,
  type LoadRun,
  madeBy,
  notPublished,
  type Round,
  settledPlan,
  stillLive,
  undoOf,
} from './setup-settle.ts';
import {
  fittedAgain,
  placesOf,
  type SourceInfoPage,
  wishesOf,
  withLook,
  withNames,
} from './setup-wishes.ts';
import {
  activeRunOf,
  change,
  IntakeConflictError,
  ownPlan,
  ownProject,
  ownProjectForUpdate,
  type PlanState,
  projectChanged,
  refusePlanChange,
  refuseUnlessOpen,
  savePlan,
  touch,
} from './store.ts';
import { targetsFor } from './targets.ts';
import { templateHintsOf } from './template-setup.ts';

// ---------- the row ----------

/** A stored set-up, as far as it is read here. */
type SetupRow = {
  revision: string;
  state: 'proposed' | 'settled';
  wishes: Wishes;
  items: SetupItem[];
  /** The keys of the items the person set, and of those whose place for new options was set for them. */
  chosen: string[];
  counts: { more?: number; passedOver?: number };
  planVersion: number;
  /** What the last settled round left, whatever `state` says; null when none was settled. */
  round: Round | null;
};
/** With the moments it was begun and last written. */
type StoredSetup = SetupRow & { createdAt: Date; updatedAt: Date };

const readSetup = async (db: TenantDb, projectId: string): Promise<StoredSetup | null> => {
  const [row] = await db.read((tx) =>
    tx.query<StoredSetup>(
      `select revision::text as revision, state, wishes, items, chosen, counts,
              plan_version as "planVersion", created_at as "createdAt", updated_at as "updatedAt",
              case when plan_before is not null then jsonb_build_object('made', made,
                'baseVersion', base_version, 'publishedVersion', published_version) end as round
         from tenant.intake_setup where tenant_id = $1::uuid and project_id = $2::uuid`,
      [tx.tenantId, projectId],
    ),
  );
  return row ?? null;
};

/** Whether a load of the project stands, and as what (`holdOf`). */
async function holdOn(tx: TenantReadTx | TenantWriteTx, projectId: string): Promise<Hold | null> {
  const runs = await tx.query<LoadRun & Record<string, unknown>>(
    `select r.state in ('done', 'failed', 'cancelled') as "isOver",
            r.batch_import_id is not null as "hasBatch", r.counts->'objects' as objects,
            u.id is not null as "isUndone", u.counts->'undo'->'kept' as kept
       from tenant.intake_runs r
       left join tenant.intake_runs u
         on u.tenant_id = r.tenant_id and u.project_id = r.project_id
        and u.id = r.undone_by_run_id and u.state = 'done'
      where r.tenant_id = $1::uuid and r.project_id = $2::uuid and r.kind in ('load', 'changes')`,
    [tx.tenantId, projectId],
  );
  return holdOf(runs);
}

/** What a connected source said of its fields and pipelines, as long as it is kept. */
const readInfo = (db: TenantDb, projectId: string): Promise<SourceInfoPage[]> =>
  db.read((tx) =>
    tx.query<Pick<SourceInfoPage, keyof SourceInfoPage>>(
      `select kind, object, items from tenant.intake_source_info
        where tenant_id = $1::uuid and project_id = $2::uuid and kind in ('fields', 'pipelines')
        order by kind, object, seq`,
      [tx.tenantId, projectId],
    ),
  );

// ---------- the workspace ----------

interface Published {
  /** Every object that is published, whoever may see it. */
  whole: LiveObject[];
  /** What the pinned templates say of theirs. */
  hints: TemplateHints;
  /** The version of `whole`, and its stack; null in a workspace without a configuration. */
  at: { version: number; stack: LoadedConfig } | null;
}
async function publishedOf(t: TenantContext): Promise<Published> {
  const published = await publishedConfig(t.tenant.id);
  if (published === null) return { whole: [], hints: { types: {} }, at: null };
  const stack = await loadConfigInput(t.tenant.id);
  const { version, effective } = published;
  return { whole: effective.objects, hints: templateHintsOf(stack.pins), at: { version, stack } };
}

/**
 * Of the published objects what the person may import into (D33): the record types of `targetsFor`,
 * of these the fields they may write, and the theme.
 */
function seenOf(t: TenantContext, whole: readonly LiveObject[]): LiveObject[] {
  const ids = new Set<string>();
  const types = new Map(t.schema.types.map((type) => [type.key, type]));
  for (const target of targetsFor(t)) {
    const type = types.get(target.key);
    if (type === undefined) continue;
    ids.add(type.id);
    const writable = new Set(target.fields.filter((f) => f.writable).map(({ key }) => key));
    for (const field of type.fields) if (writable.has(field.key)) ids.add(field.id);
  }
  return whole.filter(({ id, kind }) => kind === 'theme' || ids.has(id));
}

/**
 * Whether the person can read no record of the type. A list that is refused as too slow is one of a
 * type with many records.
 */
async function isEmptyFor(t: TenantContext, typeId: string): Promise<boolean> {
  if (policyOf(t.policy, typeId)?.read.allow !== true) return true;
  try {
    return (await t.store.list({ typeId, limit: 1 })).rows.length === 0;
  } catch (error) {
    if (error instanceof QueryLimitError) return false;
    throw error;
  }
}

/** The language the labels are stored in beside English: the person's, for a workspace has none yet. */
async function languageFor(t: TenantContext): Promise<string> {
  const language = await localeOf(t);
  return LANGUAGE_PATTERN.test(language) ? language : 'en';
}

// ---------- a proposal ----------

type Proposal = Pick<SetupRow, 'wishes' | 'items' | 'chosen'> & {
  counts: Required<SetupRow['counts']>;
};

/**
 * The items as they were, without the ids of options in a field the person does not see or may not
 * write any more. A new field would get these ids: they tell of the hidden field, and `setupOps`
 * refuses them (`stale`) for as long as that field has them. A deleted field is treated the same.
 */
function withoutLostOptions(items: readonly SetupItem[], seen: readonly LiveObject[]): SetupItem[] {
  const there = new Set(seen.map(({ id }) => id));
  for (const { kind, objectId } of items) if (kind === 'field') there.add(objectId);
  return items.map((item) => {
    if (item.mapTo === undefined || there.has(item.mapTo)) return item;
    const { optionIds: _, ...rest } = item;
    return rest;
  });
}

/** Of the chosen keys those whose item is still what was chosen. */
function stillChosen(
  row: Pick<SetupRow, 'items' | 'chosen'>,
  items: readonly SetupItem[],
): Set<string> {
  const now = new Map(items.map((item) => [item.key, item]));
  const chosen = new Set(row.chosen);
  const kept = row.items.filter(({ key, choice, mapTo }) => {
    const item = now.get(key);
    return chosen.has(key) && item?.choice === choice && item.mapTo === mapTo;
  });
  return new Set(kept.map(({ key }) => key));
}

/**
 * The keys that keep their place when there are too many: what the person chose, and the items whose new
 * object one of these uses.
 */
function keptOf(items: readonly SetupItem[], chosen: ReadonlySet<string>): Set<string> {
  const used = new Set(items.filter(({ key }) => chosen.has(key)).map(({ mapTo }) => mapTo));
  // An item of kind `options` has the id of a field that exists: it makes none.
  const makers = items.filter(({ kind, objectId }) => kind !== 'options' && used.has(objectId));
  return new Set([...chosen, ...makers.map(({ key }) => key)]);
}

/**
 * Puts the options an item adds to a field before the others, where the person can read no record of
 * the type (P8). Such an item counts as chosen from then on, for only these keep their order.
 */
async function firstWhereEmpty(
  t: TenantContext,
  seen: readonly LiveObject[],
  items: readonly SetupItem[],
  chosen: Set<string>,
): Promise<SetupItem[]> {
  const typeOf = new Map(seen.flatMap((o) => (o.kind === 'field' ? [[o.id, o.body.typeId]] : [])));
  const empty = new Map<string, boolean>();
  const out: SetupItem[] = [];
  for (const item of items) {
    const typeId = typeOf.get(item.mapTo ?? item.objectId);
    if (typeId === undefined || item.order !== 'last' || chosen.has(item.key)) {
      out.push(item);
      continue;
    }
    const isEmpty = empty.get(typeId) ?? (await isEmptyFor(t, typeId));
    empty.set(typeId, isEmpty);
    if (isEmpty) chosen.add(item.key);
    out.push(isEmpty ? { ...item, order: 'first' } : item);
  }
  return out;
}

/**
 * The items with new ids where `which` says so: `all` its ids, or those of its `options` alone. The id
 * of an item of kind `options` is that of its field and stays. Another item that uses an object nobody
 * published yet goes along with its new id.
 */
function withFreshIds(
  items: readonly SetupItem[],
  live: ReadonlySet<string>,
  which: (item: SetupItem) => 'all' | 'options' | 'none',
): SetupItem[] {
  const moved = new Map<string, string>();
  const fresh = items.map((item) => {
    const ids = which(item);
    if (ids === 'none') return item;
    const { optionIds: _, ...rest } = item;
    if (ids === 'options' || item.kind === 'options') return rest;
    const objectId = newId();
    if (!live.has(item.objectId)) moved.set(item.objectId, objectId);
    return { ...rest, objectId };
  });
  return fresh.map((item) => {
    const mapTo = moved.get(item.mapTo ?? '');
    return mapTo === undefined ? item : { ...item, mapTo };
  });
}

/**
 * The ids of objects the items were to make that a version since the set-up began held, and that are not
 * published any more. Somebody took that version back before the set-up was settled: no round tells of it.
 */
async function publishedOnce(
  db: TenantDb,
  { items, createdAt }: StoredSetup,
  whole: readonly LiveObject[],
): Promise<string[]> {
  const live = new Set(whole.map(({ id }) => id));
  const ids = items.flatMap(({ choice, objectId }) =>
    choice === 'create' && ID_PATTERN.test(objectId) && !live.has(objectId) ? [objectId] : [],
  );
  if (ids.length === 0) return [];
  // Both forms a version is stored in: as one document, and as rows.
  const held = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select o ->> 'id' as id
         from tenant.config_versions v
        cross join lateral jsonb_array_elements(
          case when jsonb_typeof(v.doc -> 'objects') = 'array' then v.doc -> 'objects'
               else '[]'::jsonb end) as o
        where v.tenant_id = $1::uuid and v.created_at >= $3::timestamptz
          and o ->> 'id' = any($2::text[])
       union
       select object_id::text as id from tenant.config_object_revs
        where tenant_id = $1::uuid and object_id = any($2::text[]::uuid[])`,
      [tx.tenantId, ids, createdAt],
    ),
  );
  return held.map(({ id }) => id);
}

/**
 * The set-up without the ids of what the settled round made and is not published any more, nor those of
 * `once`: publishing refuses an id that an older version held (D15). With `isReverted` every item gets new
 * ids, for the round is over. What the person chose stays, but for the use of a thing that is gone.
 */
function withoutTakenBack<Row extends SetupRow>(
  was: Row,
  whole: LiveObject[],
  { once = [], isReverted = false }: { once?: readonly string[]; isReverted?: boolean },
): Row {
  const live = idsOf(whole);
  const made = was.round?.made ?? [];
  const gone = new Set(
    made
      .flatMap(({ objectId, options = [] }) => [objectId, ...options])
      .concat(once)
      .filter((id) => id !== undefined && !live.has(id)),
  );
  if (!isReverted && gone.size === 0) return was;
  const makes = new Set(was.items.flatMap((o) => (o.choice === 'create' ? [o.objectId] : [])));
  const lost = new Set(
    was.items.flatMap(({ key, choice, mapTo = '' }) =>
      choice === 'map' && gone.has(mapTo) && !makes.has(mapTo) ? [key] : [],
    ),
  );
  const items = withFreshIds(was.items, live, ({ objectId, optionIds = {} }) => {
    if (isReverted || gone.has(objectId)) return 'all';
    return Object.values(optionIds).some((id) => gone.has(id)) ? 'options' : 'none';
  });
  return { ...was, items, chosen: was.chosen.filter((key) => !lost.has(key)) };
}

async function proposalOf(
  t: TenantContext,
  input: {
    plan: IntakePlan;
    was: StoredSetup | null;
    info: readonly SourceInfoPage[];
    whole: LiveObject[];
    hints: TemplateHints;
  },
): Promise<Proposal> {
  const { plan, was, info, whole, hints } = input;
  const seen = seenOf(t, whole);
  const { wishes, more, passedOver } = wishesOf({
    plan,
    info,
    targets: seen,
    language: await languageFor(t),
    ...(was && { before: was.wishes, kept: keptOf(was.items, new Set(was.chosen)) }),
  });
  const given = new Set(was?.chosen);
  const start = was ? withoutLostOptions(was.items, seen) : [];
  const theirs =
    was &&
    (await takenSince(t, { plan, wishes, items: start, chosen: given, seen, hints }, whole, was));
  const had = theirs ? usingTheirs(start, theirs) : start;
  const items = matchedFor(t, { plan, wishes, items: had, chosen: given, seen, hints });
  const chosen = was ? stillChosen({ items: had, chosen: was.chosen }, items) : new Set<string>();
  return {
    wishes,
    items: await firstWhereEmpty(t, seen, items, chosen),
    chosen: [...chosen],
    counts: { more, passedOver },
  };
}

// ---------- a thing somebody else published ----------

/** What the matching takes, with what is published. */
type Matching = Matched & {
  plan: IntakePlan;
  chosen: ReadonlySet<string>;
  seen: LiveObject[];
  hints: TemplateHints;
};

/** What an item uses of what is published, and where the options stand that it has to add there. */
type Found = Pick<SetupItem, 'mapTo' | 'order'>;

/** The items that are to make a record type or field and have not yet, by their keys. */
function makersIn(items: readonly SetupItem[], whole: readonly LiveObject[]) {
  const live = new Set(whole.map(({ id }) => id));
  return new Map(
    items.flatMap((item) => {
      const { key, kind, choice, objectId } = item;
      const makes = (kind === 'type' || kind === 'field') && choice === 'create';
      return makes && !live.has(objectId) ? [[key, item] as const] : [];
    }),
  );
}

/**
 * By the keys of `makers` what each would use if it were proposed now, where that is published and made by
 * no item. So a name is compared as a proposal compares it, and of a thing the person does not see, or may
 * not write, nothing is told.
 */
function foundFor(
  t: TenantContext,
  input: Matching,
  makers: ReadonlyMap<string, SetupItem>,
): Map<string, Found> {
  const live = new Set(input.seen.map(({ id }) => id));
  for (const { kind, objectId } of input.items) if (kind !== 'options') live.delete(objectId);
  return new Map(
    matchedFor(t, input).flatMap(({ key, choice, mapTo = '', order }): [string, Found][] =>
      makers.has(key) && choice === 'map' && live.has(mapTo)
        ? [[key, { mapTo, ...(order && { order }) }]]
        : [],
    ),
  );
}

/** What was published at a moment. */
async function publishedAt(db: TenantDb, moment: Date): Promise<LiveObject[]> {
  const [last] = (await listVersions(db))
    .filter(({ createdAt }) => new Date(createdAt) <= moment)
    .sort((a, b) => b.version - a.version);
  return objectsOf(db, last);
}

/**
 * The same for the items the person chose to have made, by the names they gave these: only what was
 * published after the set-up was last written (`updatedAt`). What stood there before, they knew of. A field
 * of a record type that they still have made is one of no other type, whatever that one has by now.
 */
async function takenSince(
  t: TenantContext,
  input: Matching,
  whole: readonly LiveObject[],
  { updatedAt }: Pick<StoredSetup, 'updatedAt'>,
): Promise<Map<string, Found>> {
  const { wishes, items, chosen } = input;
  const makers = makersIn(
    items.filter(({ key }) => chosen.has(key)),
    whole,
  );
  if (makers.size === 0) return new Map();
  const keys = wishKeys(wishes);
  const types = wishes.types.map((wish, i) => {
    const label = makers.get(keys.types[i] as string)?.label ?? wish.label;
    return label === cleanLabel(wish.label) ? wish : { ...wish, label, pluralLabel: label };
  });
  const fields = wishes.fields.map((wish, i) => {
    const label = makers.get(keys.fields[i] as string)?.label;
    return label === undefined ? wish : { ...wish, label };
  });
  const free = new Set([...chosen].filter((key) => !makers.has(key)));
  const named = { ...input, wishes: { ...wishes, types, fields }, chosen: free };
  const found = foundFor(t, named, makers);
  if (found.size === 0) return found;
  const before = idsOf(await publishedAt(t.db, updatedAt));
  const isNew = (key: string): boolean => {
    const mapTo = found.get(key)?.mapTo;
    return mapTo !== undefined && !before.has(mapTo);
  };
  return new Map(
    [...found].filter(([key]) => {
      const { parent } = makers.get(key) as SetupItem;
      return isNew(key) && (parent === undefined || !makers.has(parent) || isNew(parent));
    }),
  );
}

/** The items, those of `theirs` using what was published instead of making their own. */
const usingTheirs = (
  items: readonly SetupItem[],
  theirs: ReadonlyMap<string, Found>,
): SetupItem[] =>
  items.map((item) => {
    const found = theirs.get(item.key);
    return found === undefined ? item : { ...item, choice: 'map', ...found };
  });

/** Another proposal, or a save, came between the reading and the writing of this one. */
class OvertakenError extends Error {}
/** How often a proposal is made anew on what came between. */
const TRIES = 4;

const nothingNew = (plan: IntakePlan): boolean =>
  Object.values(needsOf(plan)).every((count) => count === 0);

/** Writes a set-up in the place of the one with the revision `was`; the row as it is then. */
async function writeSetup(
  t: TenantContext,
  /** The action, and what its audit entry says besides: numbers only. */
  as: { action: 'setup.propose' | 'setup.save'; detail?: JsonObject },
  projectId: string,
  planVersion: number,
  was: Pick<SetupRow, 'revision' | 'round'> | null,
  made: Proposal,
): Promise<SetupRow> {
  const revision = newId();
  await commitChange(t.db, {
    ...change(t.actor, as.action, 'project', projectId),
    authorize: async () => {},
    apply: async (tx) => {
      const project = await ownProjectForUpdate(tx, t.user.id, projectId);
      const hasActiveRun = (await activeRunOf(tx, project.id)) !== null;
      refusePlanChange({ project, hasActiveRun }, planVersion);
      const [now] = await tx.query<{ revision: string }>(
        `select revision::text as revision from tenant.intake_setup
          where tenant_id = $1::uuid and project_id = $2::uuid for update`,
        [tx.tenantId, project.id],
      );
      if (now?.revision !== was?.revision) throw new OvertakenError();
      // What the last settled round left (`plan_before`, `made`, both versions) stays until the next.
      await tx.query(
        `insert into tenant.intake_setup
           (tenant_id, project_id, revision, state, wishes, items, chosen, counts, plan_version)
         values ($1::uuid, $2::uuid, $3::uuid, 'proposed', $4::jsonb, $5::jsonb, $6::jsonb,
                 $7::jsonb, $8::int)
         on conflict (tenant_id, project_id) do update
           set revision = excluded.revision, state = excluded.state, wishes = excluded.wishes,
               items = excluded.items, chosen = excluded.chosen, counts = excluded.counts,
               plan_version = excluded.plan_version, updated_at = now()`,
        [
          tx.tenantId,
          project.id,
          revision,
          JSON.stringify(made.wishes),
          JSON.stringify(made.items),
          JSON.stringify(made.chosen),
          JSON.stringify(made.counts),
          planVersion,
        ],
      );
      await touch(tx, project.id);
    },
    // Ids and numbers: a label is a text of the customer's file, and so is the key of an item.
    audit: () => ({
      projectId,
      revision,
      planVersion,
      items: made.items.length,
      ...made.counts,
      ...as.detail,
    }),
    events: () => [projectChanged(projectId)],
  });
  return { ...made, revision, state: 'proposed', planVersion, round: was?.round ?? null };
}

/**
 * Proposes the set-up for the plan of version `planVersion` and stores it. The matching holds no lock:
 * when another proposal came first it is made again on that one, so that both answer the same ids.
 */
export async function proposeForPlan(t: TenantContext, projectId: string, planVersion: number) {
  for (let left = TRIES; left > 0; left--) {
    const state = await ownPlan(t.db, t.user.id, projectId);
    refusePlanChange(state, planVersion);
    const { plan, project } = state;
    if (plan === null) throw new IntakeConflictError('no_plan');
    const was = await readSetup(t.db, project.id);
    if (was?.state === 'settled' && nothingNew(plan)) {
      throw new IntakeConflictError('already_settled');
    }
    const info = await readInfo(t.db, project.id);
    const { whole, hints, at } = await publishedOf(t);
    const seen = seenOf(t, whole);
    const once = was ? await publishedOnce(t.db, was, whole) : [];
    const start = was && withoutTakenBack(was, whole, { once });
    const made = await proposalOf(t, { plan, was: start, info, whole, hints });
    try {
      const as = { action: 'setup.propose' } as const;
      const row = await writeSetup(t, as, project.id, planVersion, was, made);
      return await viewOf(t, project.id, row, { planVersion, whole, seen, at });
    } catch (error) {
      if (!(error instanceof OvertakenError)) throw error;
    }
  }
  throw new IntakeConflictError('version');
}

// ---------- what the person chooses ----------

/** What a person sets for one item. */
export interface SetupChoice {
  key: string;
  choice: SetupItem['choice'];
  mapTo?: string | undefined;
  label?: string | undefined;
  optionNames?: Record<string, string> | undefined;
  order?: SetupItem['order'] | undefined;
}
export interface SetupInput {
  expectedRevision: string;
  choices: readonly SetupChoice[];
  look?: { appName?: string | undefined; logoFileId?: string | undefined } | null | undefined;
}
type Look = NonNullable<Wishes['look']>;

const refuse = (path: string, code: string): never => {
  throw new ValidationError([{ path, code }]);
};

/** The look as it is stored; its logo must be a file `themeUpload` gave. */
async function lookOf(db: TenantDb, given: NonNullable<SetupInput['look']>): Promise<Look> {
  const { appName, logoFileId } = given;
  if (logoFileId !== undefined) {
    const file = ID_PATTERN.test(logoFileId) ? await readFile(db, logoFileId) : null;
    if (file?.kind !== 'logo') refuse('look.logoFileId', 'unknown_file');
  }
  const look = wantedLook({
    language: 'en',
    types: [],
    fields: [],
    options: [],
    look: { ...(appName !== undefined && { appName }), ...(logoFileId && { logoFileId }) },
  });
  // Only `null` takes the look away.
  return look ?? refuse('look', 'required');
}

/** Where the options stand that an item adds; none where it adds none. */
function orderOf(item: SetupItem, set: SetupChoice, mayCreate: boolean): SetupItem['order'] {
  if (item.kind !== 'field' && item.kind !== 'options') return undefined;
  if (set.choice === 'map') return mayCreate ? set.order : undefined;
  if (set.choice === 'leave' || item.kind === 'field') return undefined;
  return set.order ?? item.order ?? 'last';
}

/** An item as the person sets it. The name of the look and of a field that gets options is not its label. */
function withChoice(item: SetupItem, set: SetupChoice, mayCreate: boolean): SetupItem {
  const { mapTo: _mapTo, order: _order, ...rest } = item;
  const hasName = item.kind === 'type' || item.kind === 'field';
  const label = hasName ? cleanLabel(set.label ?? '') : '';
  const order = orderOf(item, set, mayCreate);
  return {
    ...rest,
    ...(label !== '' && { label }),
    choice: set.choice,
    ...(set.choice === 'map' && set.mapTo !== undefined && { mapTo: set.mapTo }),
    ...(order && { order }),
  };
}

/**
 * Tells of a mapped field whether another column of one of its tables fills it too, which a plan may not
 * have (D25). Of two it is the later one: what makes its own field comes first, then what the person chose
 * before (`chosen`), the rest in its order, and last the choices of this save, as they stand there.
 */
function takenIn(
  plan: IntakePlan,
  { wishes, items }: Pick<SetupRow, 'wishes' | 'items'>,
  seen: readonly LiveObject[],
  chosen: ReadonlySet<string>,
  choices: readonly SetupChoice[],
): (key: string) => boolean {
  const fieldOf = new Map<string, string | undefined>();
  const turns = new Map<string, number>();
  for (const [i, { key, kind, choice, mapTo, objectId }] of items.entries()) {
    if (kind !== 'field' || choice === 'leave') continue;
    fieldOf.set(key, choice === 'map' ? mapTo : objectId);
    if (choice === 'map') turns.set(key, chosen.has(key) ? i - items.length : i);
  }
  for (const [n, { key, choice }] of choices.entries()) {
    if (choice === 'map') turns.set(key, items.length + n);
  }
  const turnOf = (key: string): number => turns.get(key) ?? Number.NEGATIVE_INFINITY;
  const typeIds = new Map(seen.flatMap((o) => (o.kind === 'record_type' ? [[o.key, o.id]] : [])));
  const live = new Map(
    seen.flatMap((o) => (o.kind === 'field' ? [[`${o.body.typeId} ${o.key}`, o.id]] : [])),
  );
  const tables = placesOf(plan, wishes, seen).objects.map(({ fields }, i) => {
    const { target, fields: columns } = plan.objects[i] as IntakePlan['objects'][number];
    const typeId = 'typeKey' in target ? typeIds.get(target.typeKey) : undefined;
    return {
      keys: new Set(fields.filter((key) => key !== undefined && fieldOf.has(key))),
      // What the plan names itself is filled whatever becomes of its new options.
      filled: new Set(
        columns.map(({ to }) => ('fieldKey' in to ? live.get(`${typeId} ${to.fieldKey}`) : null)),
      ),
    };
  });
  return (key) => {
    const id = fieldOf.get(key);
    const isEarlier = (other: string): boolean =>
      other !== key && fieldOf.get(other) === id && turnOf(other) < turnOf(key);
    return tables.some(
      ({ keys, filled }) =>
        keys.has(key) && (filled.has(id) || [...keys].some((other) => isEarlier(other as string))),
    );
  };
}

type Matched = Pick<SetupRow, 'wishes' | 'items'>;

/**
 * The wishes without a target the person may not read, as one that is none: `targetsFor` tells of no
 * reference to such a type, so a plan with one could be published and then never settled.
 */
function withoutUnreadable(t: TenantContext, { wishes, items }: Matched): Wishes {
  const keys = wishKeys(wishes).types;
  const byKey = new Map(items.map((item) => [item.key, item]));
  const isUnreadable = (ref: Wishes['fields'][number]['target']): boolean => {
    if (ref === undefined) return false;
    if ('typeId' in ref) return policyOf(t.policy, ref.typeId)?.read.allow !== true;
    const item = byKey.get(keys[wishes.types.findIndex(({ key }) => key === ref.newType)] ?? '');
    if (item?.choice !== 'map' || item.mapTo === undefined) return false;
    // What another item makes is no type of the policy yet; its maker will read it.
    if (items.some(({ choice, objectId }) => choice === 'create' && objectId === item.mapTo)) {
      return false;
    }
    return policyOf(t.policy, item.mapTo)?.read.allow !== true;
  };
  const lost = new Set(wishes.fields.filter(({ target }) => isUnreadable(target)));
  if (lost.size === 0) return wishes;
  const fields = wishes.fields.map((wish) => {
    if (!lost.has(wish)) return wish;
    const { target: _, ...rest } = wish;
    return rest;
  });
  return { ...wishes, fields };
}

/**
 * The items without the id of a field that is published and is not what the item makes now: the plan was
 * changed, or the target of a reference, after the field was published. A field keeps its type, so with
 * this id nothing could be published any more (`id_taken`). The same items when there are none.
 */
function withoutTakenIds(items: SetupItem[], wishes: Wishes, seen: LiveObject[]): SetupItem[] {
  const live = new Set(seen.map(({ id }) => id));
  const isLive = ({ kind, choice, objectId }: SetupItem) =>
    kind === 'field' && choice === 'create' && live.has(objectId);
  if (!items.some(isLive)) return items;
  const { problems } = setupOps(items, wishes, seen);
  const taken = new Set(problems.flatMap(({ key, code }) => (code === 'id_taken' ? [key] : [])));
  const isTaken = (item: SetupItem) => isLive(item) && taken.has(item.key);
  if (!items.some(isTaken)) return items;
  return withFreshIds(items, live, (item) => (isTaken(item) ? 'all' : 'none'));
}

/**
 * The items for the wishes, such that the plan can be settled with them. The matching does not know what
 * else a table fills: an item whose field another column of its table fills too (`takenIn`) gets a field of
 * its own, and then all is matched again. It ends, for each time one more item has its own or a fresh id,
 * or a wish has no target any more.
 *
 * The wishes to be stored are those that were given: that a reference is a text is a note of its item, so
 * it is one again once the person has its target made, or uses one they may read.
 */
function matchedFor(
  t: TenantContext,
  input: Matched & {
    plan: IntakePlan;
    chosen: ReadonlySet<string>;
    /** The choices of a save: what cannot be is refused, not put right. */
    choices?: readonly SetupChoice[];
    seen: LiveObject[];
    hints: TemplateHints;
  },
): SetupItem[] {
  const { plan, chosen, choices = [], seen, hints } = input;
  const had = new Map(input.items.map((item) => [item.key, item]));
  const given = new Set(choices.map(({ key }) => key));
  const own = new Set<string>();
  let { items, wishes } = input;
  for (;;) {
    items = reviseSetup(items, wishes, seen, hints, newId, new Set([...chosen, ...own]));
    const readable = withoutUnreadable(t, { wishes, items });
    const isTaken = takenIn(plan, { wishes, items }, seen, chosen, choices);
    const taken = items.filter(
      ({ key, kind, choice }) =>
        kind === 'field' && choice === 'map' && !given.has(key) && isTaken(key),
    );
    if (readable === wishes && taken.length === 0) {
      // Only now: before, a text may still be taken for the reference it cannot be.
      const fresh = withoutTakenIds(items, wishes, seen);
      if (fresh === items) return items;
      items = fresh;
      for (const item of fresh) had.set(item.key, item);
      continue;
    }
    wishes = readable;
    for (const { key } of taken) own.add(key);
    items = items.map((item) => {
      if (!own.has(item.key) || item.choice === 'create') return item;
      const was = had.get(item.key);
      // The ids of its options stay those of its own field, never those of the field it gives up.
      if (was?.choice === 'create') return was;
      const { mapTo: _mapTo, order: _order, optionIds: _ids, ...rest } = item;
      return { ...rest, choice: 'create' };
    });
  }
}

/** What `setupOps` says of an item whose target is none. */
const NO_TARGET: ReadonlySet<string | undefined> = new Set([
  'not_fitting',
  'unknown_type',
  'target_left',
]);

/**
 * Refuses the choices that cannot be. They are judged after the matching, by what the person sees alone:
 * a target they do not see or may not write is one that stands nowhere.
 */
function refuseUnfit(
  plan: IntakePlan,
  made: Pick<SetupRow, 'wishes' | 'items'>,
  seen: LiveObject[],
  choices: readonly SetupChoice[],
): void {
  const now = new Map(made.items.map((item) => [item.key, item]));
  const { problems } = setupOps(made.items, made.wishes, seen);
  const codes = new Map<string, string>(problems.map(({ key, code }) => [key, code]));
  const isTaken = takenIn(plan, made, seen, new Set(), choices);
  const issues = choices.flatMap(({ key, choice, mapTo }, n) => {
    const item = now.get(key);
    if (choice === 'leave' || item === undefined) return [];
    const path = `choices.${n}`;
    if (now.get(item.parent ?? '')?.choice === 'leave') return [{ path, code: 'parent_left' }];
    if (choice !== 'map') return [];
    const isMapped = item.choice === 'map' && mapTo !== undefined && item.mapTo === mapTo;
    const fits = isMapped && !NO_TARGET.has(codes.get(key)) && !isTaken(key);
    return fits ? [] : [{ path, code: 'not_fitting' }];
  });
  if (issues.length > 0) throw new ValidationError(issues);
}

/** The wishes with the names the choices give to options. */
function namedWishes(wishes: Wishes, choices: readonly SetupChoice[]): Wishes {
  let named = wishes;
  const issues = choices.flatMap(({ key, optionNames = {} }, n) => {
    const made = withNames(named, key, optionNames);
    if (made === null) return [{ path: `choices.${n}`, code: 'unknown_option' }];
    named = made;
    return [];
  });
  if (issues.length > 0) throw new ValidationError(issues);
  return named;
}

/** The set-up with what the person chose; everything nobody chose is matched again. */
async function savedOf(
  t: TenantContext,
  input: {
    plan: IntakePlan;
    was: StoredSetup;
    choices: readonly SetupChoice[];
    look: Look | null | undefined;
    whole: LiveObject[];
    hints: TemplateHints;
  },
): Promise<Proposal> {
  const { plan, was, choices, look, whole, hints } = input;
  const seen = seenOf(t, whole);
  const mayCreate = mayOf(t).create;
  const given = new Map(choices.map((set) => [set.key, set]));
  // Before the choices: only then the item still says whose options it names.
  const items = withoutLostOptions(was.items, seen).flatMap((item) => {
    if (item.kind === 'look' && look === null) return [];
    const isNew = item.kind === 'look' && look !== undefined;
    const now = isNew ? { ...item, label: look?.appName ?? 'look' } : item;
    const set = given.get(item.key);
    return [set ? withChoice(now, set, mayCreate) : now];
  });
  const keys = new Set(items.map(({ key }) => key));
  const unknown = choices.flatMap(({ key }, n) =>
    keys.has(key) ? [] : [{ path: `choices.${n}`, code: 'unknown_item' }],
  );
  if (unknown.length > 0) throw new ValidationError(unknown);

  const chosen = new Set([...was.chosen, ...given.keys()]);
  // A look that is to be has one place, the theme there is or a new one (D35): it is found each time.
  const lookSet = given.get('look');
  if (look === null || (lookSet && lookSet.choice !== 'leave')) chosen.delete('look');
  const kept = keptOf(items, chosen);
  const named = namedWishes(was.wishes, choices);
  // A name can be longer than the id in whose place it stands.
  const roomy = named === was.wishes ? { wishes: named, more: 0 } : fittedAgain(named, kept);
  if (roomy === null) return refuse('choices', 'too_many');
  const fit = look === undefined ? roomy : withLook(roomy.wishes, look, kept);
  if (fit === null) return refuse('look', 'too_many');
  const { wishes } = fit;
  const more = fit === roomy ? fit.more : roomy.more + fit.more;
  // Whoever says "make it" to what somebody published meanwhile has not been shown that yet.
  const start = { plan, wishes, items, chosen, seen, hints };
  const theirs = await takenSince(t, start, whole, was);
  const had = usingTheirs(items, theirs);
  const own = choices.filter(({ key }) => !theirs.has(key));
  const revised = matchedFor(t, { ...start, items: had, choices: own });
  refuseUnfit(plan, { wishes, items: revised }, seen, choices);
  const still = stillChosen({ items: had, chosen: [...chosen] }, revised);
  return {
    wishes,
    items: await firstWhereEmpty(t, seen, revised, still),
    chosen: [...still],
    counts: { more: (was.counts.more ?? 0) + more, passedOver: was.counts.passedOver ?? 0 },
  };
}

/** Stores what the person chose for items of the set-up with the revision `expectedRevision`. */
export async function saveSetup(t: TenantContext, projectId: string, input: SetupInput) {
  const state = await ownPlan(t.db, t.user.id, projectId);
  const { plan, project } = state;
  const { planVersion } = project;
  refusePlanChange(state, planVersion);
  const was = await readSetup(t.db, project.id);
  if (was === null || was.revision !== input.expectedRevision) {
    throw new IntakeConflictError('version');
  }
  if (was.state === 'settled') throw new IntakeConflictError('already_settled');
  if (plan === null || was.planVersion !== planVersion) throw new IntakeConflictError('version');
  const look = input.look ? await lookOf(t.db, input.look) : input.look;
  const { choices } = input;
  const { whole, hints, at } = await publishedOf(t);
  const seen = seenOf(t, whole);
  const made = await savedOf(t, { plan, was, choices, look, whole, hints });
  const as = { action: 'setup.save', detail: { choices: choices.length } } as const;
  try {
    const row = await writeSetup(t, as, project.id, planVersion, was, made);
    return await viewOf(t, project.id, row, { planVersion, whole, seen, at });
  } catch (error) {
    throw error instanceof OvertakenError ? new IntakeConflictError('version') : error;
  }
}

// ---------- what the person is shown ----------

/** What an old system knows of a company and the import has no place for (P24, D20). */
const NO_SETTING_YET = (['address', 'language', 'fiscalYear'] as const).map((key) => ({
  key,
  code: 'no_setting_yet' as const,
}));

/** What the person may have made, by the features of the workspace and their own grants (P11). */
function mayOf({ features, grants }: TenantContext) {
  const publishes = features.includes('builder') && grants['config.publish'];
  const create = publishes && grants['config.edit.data'];
  return {
    create,
    roles: create && grants.customize,
    look: publishes && features.includes('builder.theme') && grants['config.edit.pages'],
  };
}

/**
 * Why items cannot be applied. An item that names something the person does not see (any more) is
 * judged by what they see, as if that stood nowhere; the whole configuration only adds to it for the
 * others.
 */
function problemsOf(
  { items, wishes }: SetupRow,
  whole: LiveObject[],
  seen: LiveObject[],
): SetupProblem[] {
  const codes = (live: LiveObject[]) =>
    new Map(setupOps(items, wishes, live).problems.map(({ key, code }) => [key, code]));
  const [own, all] = [codes(seen), codes(whole)];
  const visible = new Set(seen.map(({ id }) => id));
  const hidden = new Set(whole.map(({ id }) => id).filter((id) => !visible.has(id)));
  return items.flatMap(({ key, objectId }) => {
    const code = own.get(key) ?? (hidden.has(objectId) ? undefined : all.get(key));
    return code === undefined ? [] : [{ key, code }];
  });
}

async function viewOf(
  t: TenantContext,
  projectId: string,
  row: SetupRow,
  now: { planVersion: number; whole: LiveObject[]; seen: LiveObject[]; at: Published['at'] },
) {
  const { round } = row;
  return {
    revision: row.revision,
    state: row.state,
    planVersion: row.planVersion,
    current: row.planVersion === now.planVersion,
    items: row.items,
    look: row.wishes.look ?? null,
    problems: problemsOf(row, now.whole, now.seen),
    more: row.counts.more ?? 0,
    passedOver: row.counts.passedOver ?? 0,
    may: mayOf(t),
    settings: NO_SETTING_YET,
    undo: undoOf(round, {
      live: now.whole,
      version: now.at?.version ?? null,
      hold: round && (await t.db.read((tx) => holdOn(tx, projectId))),
    }),
  };
}

/** The set-up of a project of the person; null before the first proposal. */
export async function getSetup(t: TenantContext, projectId: string) {
  const { id, planVersion } = await ownProject(t.db, t.user.id, projectId);
  const row = await readSetup(t.db, id);
  if (row === null) return null;
  const { whole, at } = await publishedOf(t);
  return viewOf(t, id, row, { planVersion, whole, seen: seenOf(t, whole), at });
}

// ---------- the operations ----------

type Needs = Pick<SetupOps, 'features' | 'grants'>;

/**
 * What a person needs for the items that are to make or add something, whatever is published (D34):
 * for a set-up with a problem `setupOps` names the needs of nothing, or of a part.
 */
function needsOfItems(items: readonly SetupItem[]): Needs {
  const features = new Set<FeatureKey>();
  const grants = new Set<GrantKey>();
  for (const { kind, choice, order } of items) {
    // A look that is mapped changes the theme there is.
    const isLook = kind === 'look' && choice !== 'leave';
    if (!isLook && choice !== 'create' && !(choice === 'map' && order !== undefined)) continue;
    features.add('builder');
    grants.add('config.publish').add(isLook ? 'config.edit.pages' : 'config.edit.data');
    if (isLook) features.add('builder.theme');
    if (kind === 'type') grants.add('customize');
  }
  return { features: [...features], grants: [...grants] };
}

/** What of `needs` the person lacks, by the features of the workspace and the grants they hold. */
function lacking(t: TenantContext, ...needs: Needs[]) {
  const features = new Set(needs.flatMap((n) => n.features));
  const grants = new Set(needs.flatMap((n) => n.grants));
  return {
    features: [...features].filter((key) => !t.features.includes(key)).sort(),
    grants: GRANT_KEYS.filter((key) => grants.has(key) && t.grants[key] !== true),
  };
}

/** An object without the count of its changes. */
const contentOf = (o: ConfigObject | undefined) => {
  if (o === undefined) return undefined;
  const { rev: _, ...content } = o;
  return content;
};

/**
 * Whether an open draft holds the published configuration with some first part of `ops` and nothing
 * else (D16). A set-up that was cut off between two batches is one; with one other change it is not.
 */
function isFirstPart(
  draft: DraftView,
  { stack }: NonNullable<Published['at']>,
  whole: readonly LiveObject[],
  ops: readonly DraftOp[],
): boolean {
  const byId = (objects: readonly ConfigObject[]) => new Map(objects.map((o) => [o.id, o]));
  const [was, now] = [byId(materialize(stack.layers, stack.doc).objects), byId(draft.doc.objects)];
  /** The objects that are not what the operations so far make of them. */
  const others = new Set(
    [...was.keys(), ...now.keys()].filter(
      (id) => !isDeepStrictEqual(contentOf(was.get(id)), contentOf(now.get(id))),
    ),
  );
  if (others.size === 0) return true;
  const named = new Map(whole.map(({ id, kind, key }) => [id, { kind, key }]));
  return ops.some((op) => {
    if (op.op !== 'add' && op.op !== 'update') return false;
    const { id, body } = op.op === 'add' ? op.object : op;
    if (op.op === 'add') named.set(id, { kind: op.object.kind, key: op.object.key });
    const { kind, key, body: held } = now.get(id) ?? {};
    // As the draft keeps it: a member that is undefined is none.
    const made = JSON.parse(JSON.stringify({ ...named.get(id), body }));
    if (isDeepStrictEqual({ kind, key, body: held }, made)) others.delete(id);
    else others.add(id);
    return others.size === 0;
  });
}

/**
 * The operations as the person may know of them. Whoever may open the builder is shown the whole
 * configuration there. Anybody else is judged by what they see alone, and never gets an operation: so
 * no answer tells of an object hidden from them, of what a role holds or of how full the workspace is.
 */
function opsFor(
  t: TenantContext,
  { items, wishes }: SetupRow,
  whole: LiveObject[],
  room: number,
): SetupOps {
  const mayOpen = t.features.includes('builder') && CONFIG_GRANT_KEYS.some((key) => t.grants[key]);
  return mayOpen ? setupOps(items, wishes, whole, room) : setupOps(items, wishes, seenOf(t, whole));
}

/** The set-up with this revision, and the plan as it is now, which it is for. */
async function currentSetup(
  t: TenantContext,
  projectId: string,
  expectedRevision: string,
): Promise<{ row: StoredSetup; plan: IntakePlan | null }> {
  const { project, plan } = await ownPlan(t.db, t.user.id, projectId);
  const { id, planVersion } = project;
  const row = await readSetup(t.db, id);
  if (row?.revision !== expectedRevision || row.planVersion !== planVersion) {
    throw new IntakeConflictError('version');
  }
  if (row.state === 'settled') throw new IntakeConflictError('already_settled');
  return { row, plan };
}

/**
 * The items that would make a second record type or field of a name, as somebody published one since the
 * proposal: `stale`, as an option is in that case. What the person was shown and wants beside it is not.
 */
async function madeTwice(
  t: TenantContext,
  { row, plan }: Awaited<ReturnType<typeof currentSetup>>,
  { whole, hints }: Published,
): Promise<SetupProblem[]> {
  const makers = makersIn(row.items, whole);
  if (plan === null || makers.size === 0) return [];
  const { wishes, items } = row;
  const chosen = new Set(row.chosen);
  const input = { plan, wishes, items, chosen, seen: seenOf(t, whole), hints };
  const found = [...foundFor(t, input, makers), ...(await takenSince(t, input, whole, row))];
  return found.map(([key]) => ({ key, code: 'stale' }));
}

/**
 * The draft operations that make what the set-up asks for. It writes nothing and holds no lock. The
 * order is what keeps a secret: who lacks a right is told so before a problem is told and before the
 * draft is read, so nothing they are answered depends on either.
 */
export async function opsOf(t: TenantContext, projectId: string, expectedRevision: string) {
  const current = await currentSetup(t, projectId, expectedRevision);
  const { row } = current;
  // Once more when a version was published between the reading of the configuration and of the draft.
  for (let left = 2; left > 0; left--) {
    const published = await publishedOf(t);
    const { whole, at } = published;
    // Only a new entry is refused for want of room, so a workspace over its limit has none.
    const entries = at === null ? 0 : (at.stack.doc as DraftView['doc']).objects.length;
    const room = Math.max(0, configLimitsOf(t.limits).objects - entries);
    const made = opsFor(t, row, whole, room);
    const { batches, problems } = made;

    const missing = lacking(t, made, ...(problems.length > 0 ? [needsOfItems(row.items)] : []));
    if (readOnlyPreview(t) || missing.features.length > 0 || missing.grants.length > 0) {
      return { state: 'not_allowed' as const, missing };
    }
    const twice = await madeTwice(t, current, published);
    if (problems.length > 0 || twice.length > 0) {
      const codes = new Map([...twice, ...problems].map(({ key, code }) => [key, code]));
      const all = row.items.flatMap(({ key }) => {
        const code = codes.get(key);
        return code === undefined ? [] : [{ key, code }];
      });
      return { state: 'not_ready' as const, problems: all };
    }
    if (batches.length === 0) return { state: 'nothing' as const };
    // Publishing would refuse these record types; a new proposal gives them new ids.
    const once = new Set(await publishedOnce(t.db, row, whole));
    const taken = row.items.filter(({ kind, objectId }) => kind === 'type' && once.has(objectId));
    if (taken.length > 0) {
      const again = taken.map(({ key }) => ({ key, code: 'id_taken' as const }));
      return { state: 'not_ready' as const, problems: again };
    }

    const draft = await getDraft(t.db);
    if (at === null || draft?.baseVersion !== at.version) continue;
    const { rev: expectedRev, baseVersion } = draft;
    if (!draft.open) return { state: 'ready' as const, baseVersion, expectedRev, batches };
    const own = draft.updatedBy === t.user.id && isFirstPart(draft, at, whole, batches.flat());
    return own
      ? { state: 'draft_open' as const, own, expectedRev }
      : { state: 'draft_open' as const, own };
  }
  throw new IntakeConflictError('version');
}

// ---------- settling ----------

/** The version of the plan, when the set-up is settled for the plan as it is. */
async function settledVersion(t: TenantContext, projectId: string): Promise<number | null> {
  const { id, planVersion } = await ownProject(t.db, t.user.id, projectId);
  const row = await readSetup(t.db, id);
  return row?.state === 'settled' && row.planVersion === planVersion ? planVersion : null;
}

/** All objects of a version of the configuration; none when it is not there. */
async function objectsOf(db: TenantDb, info: VersionInfo | undefined): Promise<LiveObject[]> {
  if (info === undefined) return [];
  const doc = await db.read((tx) => readVersionDoc(tx, info.version));
  if (doc === null) return [];
  return effectiveConfig({ layers: await layersOf(info.pins), doc }).objects;
}

/**
 * What the round made, and the version to go back to: the one just before `published`, if it has nothing
 * of it (D13). What is new is told by the version that was published when the items were last written.
 */
async function roundOf(db: TenantDb, row: StoredSetup, published: number | undefined) {
  const earlier = (await listVersions(db))
    .filter(({ version }) => published !== undefined && version <= published)
    .sort((a, b) => b.version - a.version);
  const matched = earlier.find(({ createdAt }) => new Date(createdAt) <= row.updatedAt);
  const last = earlier.find(({ version }) => version !== published);
  const live = await objectsOf(db, last);
  const made = madeBy(row, matched === last ? live : await objectsOf(db, matched));
  return { made, base: last && stillLive(made, live).length === 0 ? last.version : null };
}

/** The plan, when it holds for the tables and targets of now; else its issues are the refusal. */
function planThatHolds(
  t: TenantContext,
  plan: unknown,
  objects: PlanState['ready'],
  targets = targetsFor(t),
): IntakePlan {
  const checked = checkPlan({ plan, objects, targets });
  const issues = checked.issues.filter(({ level }) => level === 'error');
  if (checked.plan === null || issues.length > 0) {
    throw new ValidationError(issues.map(({ path, code }) => ({ path, code })));
  }
  return checked.plan;
}

/**
 * Puts what was published in the place of what is new in the plan, and answers the version of the plan. The
 * plan and the set-up change in one commit. A repeat after a lost answer still names the old revision,
 * so a set-up that is settled for the plan as it is answers before anything is compared.
 */
export async function settleSetup(t: TenantContext, projectId: string, expectedRevision: string) {
  const done = await settledVersion(t, projectId);
  if (done !== null) return { planVersion: done };
  try {
    return { planVersion: await settle(t, projectId, expectedRevision) };
  } catch (error) {
    if (!(error instanceof IntakeConflictError && error.reason === 'version')) throw error;
    // Of two at once the second finds the work of the first.
    const planVersion = await settledVersion(t, projectId);
    if (planVersion === null) throw error;
    return { planVersion };
  }
}

async function settle(
  t: TenantContext,
  projectId: string,
  expectedRevision: string,
): Promise<number> {
  const state = await ownPlan(t.db, t.user.id, projectId);
  const { plan, project, ready } = state;
  const { planVersion } = project;
  refusePlanChange(state, planVersion);
  const row = await readSetup(t.db, project.id);
  const isCurrent = row?.revision === expectedRevision && row.planVersion === planVersion;
  if (row === null || !isCurrent || plan === null) throw new IntakeConflictError('version');

  const { whole, at } = await publishedOf(t);
  const seen = seenOf(t, whole);
  const missing = notPublished(row, whole, seen);
  if (missing.length > 0) throw new IntakeConflictError('not_published', missing);

  const targets = targetsFor(t);
  const settled = settledPlan(plan, row, { whole, seen, targets });
  const checked = planThatHolds(t, settled, ready, targets);

  const { made, base } = await roundOf(t.db, row, at?.version);
  const revision = newId();
  return savePlan(t.db, t.actor, {
    projectId: project.id,
    expectedVersion: planVersion,
    plan: checked,
    setup: {
      action: 'setup.settle',
      // Ids and numbers: a key of an item names a column of the customer's file.
      detail: {
        revision,
        items: row.items.length,
        made: made.length,
        ...(at && { publishedVersion: at.version }),
        ...(base !== null && { baseVersion: base }),
      },
      also: async (tx, version) => {
        const written = await tx.query(
          `update tenant.intake_setup
              set state = 'settled', revision = $4::uuid, plan_version = $5::int,
                  plan_before = $6::jsonb, made = $7::jsonb, published_version = $8::int,
                  base_version = $9::int, updated_at = now()
            where tenant_id = $1::uuid and project_id = $2::uuid and revision = $3::uuid
            returning 1`,
          [
            tx.tenantId,
            project.id,
            row.revision,
            revision,
            version,
            JSON.stringify(plan),
            JSON.stringify(made),
            at?.version ?? null,
            base,
          ],
        );
        if (written.length === 0) throw new IntakeConflictError('version');
      },
    },
  });
}

// ---------- taking back ----------

/** The plan before the last settled round. */
async function planBefore(db: TenantDb, projectId: string): Promise<unknown> {
  const [row] = await db.read((tx) =>
    tx.query<{ plan: unknown }>(
      `select plan_before as plan from tenant.intake_setup
        where tenant_id = $1::uuid and project_id = $2::uuid`,
      [tx.tenantId, projectId],
    ),
  );
  return row?.plan ?? null;
}

/**
 * Puts the plan of before the last settled round back, once nothing of what the round made is
 * published any more, and proposes for it anew; answers the version of the plan.
 */
export async function revertSetup(t: TenantContext, projectId: string, expectedRevision: string) {
  try {
    return { planVersion: await revert(t, projectId, expectedRevision) };
  } catch (error) {
    if (!(error instanceof IntakeConflictError && error.reason === 'version')) throw error;
    // Of two at once the second finds the work of the first, as a repeat does.
    const { id } = await ownProject(t.db, t.user.id, projectId);
    const row = await readSetup(t.db, id);
    throw row?.round ? error : new IntakeConflictError('nothing_settled');
  }
}

async function revert(
  t: TenantContext,
  projectId: string,
  expectedRevision: string,
): Promise<number> {
  const { project, ready, hasActiveRun } = await ownPlan(t.db, t.user.id, projectId);
  const was = await readSetup(t.db, project.id);
  if (!was?.round) throw new IntakeConflictError('nothing_settled');
  refuseUnlessOpen(project);
  if (was.revision !== expectedRevision) throw new IntakeConflictError('version');
  if (hasActiveRun) throw new IntakeConflictError('run_active');
  const refuseLoad = async (tx: TenantReadTx | TenantWriteTx): Promise<void> => {
    const hold = await holdOn(tx, project.id);
    if (hold !== null) throw new IntakeConflictError(hold);
  };
  await t.db.read(refuseLoad);
  const { whole, hints } = await publishedOf(t);
  const live = stillLive(was.round.made, whole);
  if (live.length > 0) throw new IntakeConflictError('still_published', live);

  const plan = planThatHolds(t, await planBefore(t.db, project.id), ready);
  const info = await readInfo(t.db, project.id);
  const start = withoutTakenBack(was, whole, { isReverted: true });
  const made = await proposalOf(t, { plan, was: start, info, whole, hints });
  const revision = newId();
  return savePlan(t.db, t.actor, {
    projectId: project.id,
    expectedVersion: project.planVersion,
    plan,
    setup: {
      action: 'setup.revert',
      // Ids and numbers, as in the entry of settling.
      detail: { revision, items: made.items.length, ...made.counts, made: was.round.made.length },
      also: async (tx, version) => {
        // Again under the project's lock: a load may have run since.
        await refuseLoad(tx);
        const written = await tx.query(
          `update tenant.intake_setup
              set state = 'proposed', revision = $4::uuid, plan_version = $5::int,
                  wishes = $6::jsonb, items = $7::jsonb, chosen = $8::jsonb, counts = $9::jsonb,
                  plan_before = null, made = '[]', published_version = null, base_version = null,
                  updated_at = now()
            where tenant_id = $1::uuid and project_id = $2::uuid and revision = $3::uuid
            returning 1`,
          [
            tx.tenantId,
            project.id,
            was.revision,
            revision,
            version,
            JSON.stringify(made.wishes),
            JSON.stringify(made.items),
            JSON.stringify(made.chosen),
            JSON.stringify(made.counts),
          ],
        );
        if (written.length === 0) throw new IntakeConflictError('version');
      },
    },
  });
}
