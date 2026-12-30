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
  type FeatureKey,
  GRANT_KEYS,
  type GrantKey,
  ID_PATTERN,
  LANGUAGE_PATTERN,
  type LiveObject,
  materialize,
} from '@erp/config';
import { type DraftView, getDraft, type LoadedConfig, loadConfigInput } from '@erp/config/server';
import { commitChange, type JsonObject, type TenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import type { IntakePlan } from '@erp/intake';
import { CONFIG_GRANT_KEYS } from '@erp/permissions';
import { QueryLimitError } from '@erp/records';
import { readFile } from '../adapters/files.ts';
import {
  proposeSetup,
  reviseSetup,
  type SetupItem,
  type SetupOps,
  type SetupProblem,
  setupOps,
  type TemplateHints,
  type Wishes,
} from '../intake-setup/index.ts';
import { wantedLook } from '../intake-setup/match.ts';
import { cleanLabel } from '../intake-setup/names.ts';
import type { TenantContext } from '../middleware/context.ts';
import { localeOf } from '../procedures/approvals.ts';
import { policyOf } from '../procedures/csv-import.ts';
import { readOnlyPreview } from '../procedures/preview-guard.ts';
import { publishedConfig } from '../role-access.ts';
import { needsOf } from './plan.ts';
import { placesOf, type SourceInfoPage, wishesOf, withLook } from './setup-wishes.ts';
import {
  activeRunOf,
  change,
  IntakeConflictError,
  ownPlan,
  ownProject,
  ownProjectForUpdate,
  projectChanged,
  refusePlanChange,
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
};

const readSetup = async (db: TenantDb, projectId: string): Promise<SetupRow | null> => {
  const [row] = await db.read((tx) =>
    tx.query<SetupRow>(
      `select revision::text as revision, state, wishes, items, chosen, counts,
              plan_version as "planVersion"
         from tenant.intake_setup where tenant_id = $1::uuid and project_id = $2::uuid`,
      [tx.tenantId, projectId],
    ),
  );
  return row ?? null;
};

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

async function proposalOf(
  t: TenantContext,
  input: {
    plan: IntakePlan;
    was: SetupRow | null;
    info: readonly SourceInfoPage[];
    seen: LiveObject[];
    hints: TemplateHints;
  },
): Promise<Proposal> {
  const { plan, was, info, seen, hints } = input;
  const { wishes, more, passedOver } = wishesOf({
    plan,
    info,
    targets: seen,
    language: await languageFor(t),
    ...(was && { before: was.wishes, kept: keptOf(was.items, new Set(was.chosen)) }),
  });
  const items = was
    ? reviseSetup(
        withoutLostOptions(was.items, seen),
        wishes,
        seen,
        hints,
        newId,
        new Set(was.chosen),
      )
    : proposeSetup(wishes, seen, hints, newId);
  const chosen = was ? stillChosen(was, items) : new Set<string>();
  return {
    wishes,
    items: await firstWhereEmpty(t, seen, items, chosen),
    chosen: [...chosen],
    counts: { more, passedOver },
  };
}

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
  was: string | null,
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
      if ((now?.revision ?? null) !== was) throw new OvertakenError();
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
  return { ...made, revision, state: 'proposed', planVersion };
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
    const { whole, hints } = await publishedOf(t);
    const seen = seenOf(t, whole);
    const made = await proposalOf(t, { plan, was, info, seen, hints });
    try {
      const as = { action: 'setup.propose' } as const;
      const row = await writeSetup(t, as, project.id, planVersion, was?.revision ?? null, made);
      return viewOf(t, row, { planVersion, whole, seen });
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
 * have (D25). Of two that this save maps to one field, that is the second.
 */
function takenIn(
  plan: IntakePlan,
  { wishes, items }: Pick<SetupRow, 'wishes' | 'items'>,
  seen: readonly LiveObject[],
  choices: readonly SetupChoice[],
): (key: string) => boolean {
  const fieldOf = new Map<string, string | undefined>();
  for (const { key, kind, choice, mapTo, objectId } of items) {
    if (kind === 'field' && choice !== 'leave')
      fieldOf.set(key, choice === 'map' ? mapTo : objectId);
  }
  const mapped = new Map(choices.flatMap((c, n) => (c.choice === 'map' ? [[c.key, n]] : [])));
  const turnOf = (key: string): number => mapped.get(key) ?? -1;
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
  const isTaken = takenIn(plan, made, seen, choices);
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

/** The set-up with what the person chose; everything nobody chose is matched again. */
async function savedOf(
  t: TenantContext,
  input: {
    plan: IntakePlan;
    was: SetupRow;
    choices: readonly SetupChoice[];
    look: Look | null | undefined;
    seen: LiveObject[];
    hints: TemplateHints;
  },
): Promise<Proposal> {
  const { plan, was, choices, look, seen, hints } = input;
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
  const own = given.get('look');
  if (look === null || (own && own.choice !== 'leave')) chosen.delete('look');
  const fit =
    look === undefined
      ? { wishes: was.wishes, more: 0 }
      : withLook(was.wishes, look, keptOf(items, chosen));
  if (fit === null) return refuse('look', 'too_many');
  const { wishes, more } = fit;
  const revised = reviseSetup(items, wishes, seen, hints, newId, chosen);
  refuseUnfit(plan, { wishes, items: revised }, seen, choices);
  const still = stillChosen({ items, chosen: [...chosen] }, revised);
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
  const { whole, hints } = await publishedOf(t);
  const seen = seenOf(t, whole);
  const made = await savedOf(t, { plan, was, choices, look, seen, hints });
  const as = { action: 'setup.save', detail: { choices: choices.length } } as const;
  try {
    const row = await writeSetup(t, as, project.id, planVersion, was.revision, made);
    return viewOf(t, row, { planVersion, whole, seen });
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
  /** What `setupOps` says of the items on `whole`. */
  { problems }: Pick<SetupOps, 'problems'> = setupOps(items, wishes, whole),
): SetupProblem[] {
  const codes = (of: readonly SetupProblem[]) => new Map(of.map(({ key, code }) => [key, code]));
  const [own, all] = [codes(setupOps(items, wishes, seen).problems), codes(problems)];
  const visible = new Set(seen.map(({ id }) => id));
  const hidden = new Set(whole.map(({ id }) => id).filter((id) => !visible.has(id)));
  return items.flatMap(({ key, objectId }) => {
    const code = own.get(key) ?? (hidden.has(objectId) ? undefined : all.get(key));
    return code === undefined ? [] : [{ key, code }];
  });
}

function viewOf(
  t: TenantContext,
  row: SetupRow,
  now: { planVersion: number; whole: LiveObject[]; seen: LiveObject[] },
) {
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
    undo: { possible: false, toVersion: null, next: null },
  };
}

/** The set-up of a project of the person; null before the first proposal. */
export async function getSetup(t: TenantContext, projectId: string) {
  const { id, planVersion } = await ownProject(t.db, t.user.id, projectId);
  const row = await readSetup(t.db, id);
  if (row === null) return null;
  const { whole } = await publishedOf(t);
  return viewOf(t, row, { planVersion, whole, seen: seenOf(t, whole) });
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
 * The problems that stand in the way. Whoever may open the builder is shown the whole configuration
 * there, so it judges alone. Anybody else is told what the view says: that an item is mapped to
 * something hidden from them must look as if that were gone.
 */
function blockedBy(
  t: TenantContext,
  row: SetupRow,
  whole: LiveObject[],
  made: SetupOps,
): SetupProblem[] {
  const mayOpen = t.features.includes('builder') && CONFIG_GRANT_KEYS.some((key) => t.grants[key]);
  const shown = mayOpen ? [] : problemsOf(row, whole, seenOf(t, whole), made);
  return shown.length > 0 ? shown : made.problems;
}

/** The set-up with this revision, for the plan as it is now. */
async function currentSetup(
  t: TenantContext,
  projectId: string,
  expectedRevision: string,
): Promise<SetupRow> {
  const { id, planVersion } = await ownProject(t.db, t.user.id, projectId);
  const row = await readSetup(t.db, id);
  if (row?.revision !== expectedRevision || row.planVersion !== planVersion) {
    throw new IntakeConflictError('version');
  }
  if (row.state === 'settled') throw new IntakeConflictError('already_settled');
  return row;
}

/**
 * The draft operations that make what the set-up asks for. It writes nothing and holds no lock. The
 * order is what keeps a secret: who lacks a right is told so before a problem is told and before the
 * draft is read, so nothing they are answered depends on either.
 */
export async function opsOf(t: TenantContext, projectId: string, expectedRevision: string) {
  const row = await currentSetup(t, projectId, expectedRevision);
  const { items, wishes } = row;
  // Once more when a version was published between the reading of the configuration and of the draft.
  for (let left = 2; left > 0; left--) {
    const { whole, at } = await publishedOf(t);
    // Only a new entry is refused for want of room, so a workspace over its limit has none.
    const entries = at === null ? 0 : (at.stack.doc as DraftView['doc']).objects.length;
    const room = Math.max(0, configLimitsOf(t.limits).objects - entries);
    const made = setupOps(items, wishes, whole, room);
    const problems = blockedBy(t, row, whole, made);

    const missing = lacking(t, made, ...(problems.length > 0 ? [needsOfItems(items)] : []));
    if (readOnlyPreview(t) || missing.features.length > 0 || missing.grants.length > 0) {
      return { state: 'not_allowed' as const, missing };
    }
    if (problems.length > 0) return { state: 'not_ready' as const, problems };
    const { batches } = made;
    if (batches.length === 0) return { state: 'nothing' as const };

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
