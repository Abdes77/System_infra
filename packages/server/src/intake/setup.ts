// The set-up of an import project (docs/design/part-40-settings.md 5.1; autobuild/SPEC.md Q40.518): the row of
// `tenant.intake_setup` of a project, how a proposal gets there and what its person is shown. The
// wishes come from `setup-wishes.ts`, the matching from `../intake-setup/`. Nothing here changes the
// configuration of the workspace.
//
// What the person sees and may write (`seenOf`) is all a proposal is made of. The whole published
// configuration is asked for problems only, and only codes and keys of items leave that.
import { LANGUAGE_PATTERN, type LiveObject } from '@erp/config';
import { loadConfigInput } from '@erp/config/server';
import { commitChange, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { IntakePlan } from '@erp/intake';
import { QueryLimitError } from '@erp/records';
import {
  proposeSetup,
  reviseSetup,
  type SetupItem,
  type SetupProblem,
  setupOps,
  type TemplateHints,
  type Wishes,
} from '../intake-setup/index.ts';
import type { TenantContext } from '../middleware/context.ts';
import { localeOf } from '../procedures/approvals.ts';
import { policyOf } from '../procedures/csv-import.ts';
import { publishedConfig } from '../role-access.ts';
import { needsOf } from './plan.ts';
import { type SourceInfoPage, wishesOf } from './setup-wishes.ts';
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

/** Every object that is published, whoever may see it, and what the pinned templates say of theirs. */
async function publishedOf(
  t: TenantContext,
): Promise<{ whole: LiveObject[]; hints: TemplateHints }> {
  const published = await publishedConfig(t.tenant.id);
  if (published === null) return { whole: [], hints: { types: {} } };
  const { pins } = await loadConfigInput(t.tenant.id);
  return { whole: published.effective.objects, hints: templateHintsOf(pins) };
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
function stillChosen(row: SetupRow, items: readonly SetupItem[]): Set<string> {
  const now = new Map(items.map((item) => [item.key, item]));
  const chosen = new Set(row.chosen);
  const kept = row.items.filter(({ key, choice, mapTo }) => {
    const item = now.get(key);
    return chosen.has(key) && item?.choice === choice && item.mapTo === mapTo;
  });
  return new Set(kept.map(({ key }) => key));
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
    ...(was && { before: was.wishes }),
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

/** Writes a proposal in the place of the set-up with the revision `was`; the row as it is then. */
async function writeProposal(
  t: TenantContext,
  projectId: string,
  planVersion: number,
  was: string | null,
  made: Proposal,
): Promise<SetupRow> {
  const revision = newId();
  await commitChange(t.db, {
    ...change(t.actor, 'setup.propose', 'project', projectId),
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
    audit: () => ({ projectId, revision, planVersion, items: made.items.length, ...made.counts }),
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
      const row = await writeProposal(t, project.id, planVersion, was?.revision ?? null, made);
      return viewOf(t, row, { planVersion, whole, seen });
    } catch (error) {
      if (!(error instanceof OvertakenError)) throw error;
    }
  }
  throw new IntakeConflictError('version');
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
