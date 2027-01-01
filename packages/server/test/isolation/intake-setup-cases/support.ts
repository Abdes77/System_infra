// What the attack cases of an import's set-up (`../intake-setup.test.ts`) share. The procedures
// `intake.setup.*` are called by their path and seen only from outside, by answers and rows: the
// cases were written before that code (TIMPCS03). What a set-up row holds comes from the pure
// functions that were there already (`wishesOf`, `proposeSetup`, `setupOps`).
//
// Each file of cases has workspaces of its own, made at its first test, with a configuration of the
// workspace alone. In every test the owner's own valid call comes first (`validCall`): a procedure
// that does not work refuses an attack just as well.
import type { ConfigDoc, DraftOp, LiveObject, Pin } from '@erp/config';
import { applyDraftOps, commitVersion, discardDraft, getDraft, publish } from '@erp/config/server';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { IntakePlan, PlanField } from '@erp/intake';
import { setUserRoles } from '@erp/permissions/server';
import { expect } from 'vitest';
import { wishesOf } from '../../../src/intake/setup-wishes.ts';
import {
  proposeSetup,
  type SetupItem,
  setupOps,
  type TemplateHints,
  type Wishes,
} from '../../../src/intake-setup/index.ts';
import { publishedConfig } from '../../../src/role-access.ts';
import { seedTenant, signInAs, type TestApp, type TestSession } from '../../../src/testing.ts';
import { stageTables } from '../../intake/support.ts';
import { overrideFeatures } from '../../permissions/support.ts';
import { type Answer, callAs } from '../api.ts';
import { addProject, rowsOf, sqlOf } from '../intake-cases/support.ts';
import { changed, type IntakeHome, PLAN, type World } from '../world.ts';

export interface SetupWorld {
  app: TestApp;
  w: World;
}
/** The world, read inside a test: it is built in the suite's `beforeAll`. */
export type At = () => SetupWorld;
/** What a file of cases exports as `cases`: it declares its tests. */
export type Cases = (at: At) => void;

/** A test makes its workspace, publishes and calls many times. */
export const TEST_MS = 120_000;

/** A write that no person of the workspace made. */
const system = { userId: null, staffId: null, requestId: 'k1-intake-setup' };

// ---------- a configuration ----------

const en = (text: string) => ({ en: text });
const YES = { allow: true as const };
/** The rule of a record type a person may do everything with. */
export const ALL = { read: YES, create: YES, update: YES, delete: YES };

export const recordType = (id: string, key: string, name: string) => ({
  id,
  kind: 'record_type',
  key,
  rev: 1,
  body: { name: en(name), pluralName: en(`${name}s`), storage: 'json' },
});
export const field = (
  typeId: string,
  id: string,
  key: string,
  name: string,
  type = 'text',
  /** The options by their id. */
  options?: Record<string, string>,
) => ({
  id,
  kind: 'field',
  key,
  rev: 1,
  body: {
    typeId,
    type,
    name: en(name),
    order: 10,
    ...(options && {
      options: Object.entries(options).map(([option, label]) => ({ id: option, label: en(label) })),
    }),
  },
});
export const role = (id: string, key: string, grants: object, rules: object) => ({
  id,
  kind: 'role',
  key,
  rev: 1,
  body: { name: en(key), grants, rules },
});

// ---------- a workspace ----------

export interface Person {
  userId: string;
  session: TestSession;
}
export interface Place<P extends string = string> {
  app: TestApp;
  home: IntakeHome;
  host: string;
  db: TenantDb;
  people: Record<P, Person>;
}

/** A workspace with the configuration `doc`, and a person for each entry of `people`: their role. */
export async function makePlace<P extends string>(
  { app }: SetupWorld,
  input: {
    doc: object;
    pins?: Pin[];
    people: Record<P, string>;
    features?: Record<string, boolean>;
    limits?: Record<string, number>;
  },
): Promise<Place<P>> {
  const subdomain = `k1s${newId().replaceAll('-', '').slice(-10)}`;
  const names = Object.keys(input.people) as P[];
  const emailOf = (name: P) => `${name.toLowerCase()}.${subdomain}@example.test`;
  const { tenantId, host, users } = await seedTenant({
    subdomain,
    plan: PLAN,
    users: names.map(emailOf),
  });
  const db = getTenantDb(tenantId);
  await commitVersion(db, system, {
    source: 'provision',
    expectedVersion: null,
    pins: input.pins ?? [],
    doc: input.doc,
  });
  // Before the first request: the app keeps what it read of a workspace.
  if (input.features) await overrideFeatures(tenantId, input.features);
  if (input.limits) {
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
         on conflict (tenant_id) do update set limits = excluded.limits`,
        [tenantId, JSON.stringify(input.limits)],
      ),
    );
  }
  const people = {} as Record<P, Person>;
  for (const name of names) {
    const userId = users[emailOf(name)] as string;
    await setUserRoles(db, system, userId, [input.people[name]]);
    people[name] = { userId, session: await signInAs(emailOf(name), host) };
  }
  const ownerId = users[emailOf(names[0] as P)] as string;
  const home = { tenantId, subdomain, ownerId, sharedTypeId: newId(), recordId: newId() };
  return { app, home, host, db, people };
}

/** The document of a workspace that has these objects and pins no template. */
export const docOf = (...objects: object[]) =>
  ({ schemaVersion: 1, objects }) as unknown as ConfigDoc;

/** What is published in the workspace: every object, whoever may see it. */
export async function liveOf(place: Place): Promise<LiveObject[]> {
  const published = await publishedConfig(place.home.tenantId);
  if (!published) throw new Error('the workspace has no configuration');
  return published.effective.objects;
}

// ---------- calls ----------

export const call = (
  place: Place,
  who: Person,
  path: string,
  input: Record<string, unknown>,
): Promise<Answer> =>
  callAs(place.app, { host: place.host, cookie: who.session.cookie }, path, input);

/** The owner's own call that must work: its data. The test asserts what it says. */
export async function validCall<T = Record<string, unknown>>(
  place: Place,
  who: Person,
  path: string,
  input: Record<string, unknown>,
): Promise<T> {
  const { status, data } = await call(place, who, path, input);
  if (status === 200) return data as T;
  const { code, data: why } = (data ?? {}) as { code?: string; data?: unknown };
  const more = why === undefined || why === null ? '' : ` ${JSON.stringify(why)}`;
  throw new Error(`the owner's valid call ${path} was answered ${status} ${code}${more}`);
}

/** An answer byte for byte, without the id of the request: the one part two equal ones differ in. */
export const bytesOf = ({ status, data }: Answer): string =>
  `${status} ${JSON.stringify(data, (key, value) => (key === 'requestId' ? undefined : value))}`;

/** `attack` must leave every row of the workspace as it was, those of the audit log too. */
export async function unchangedBy<T>(
  place: Place,
  what: string,
  attack: () => Promise<T>,
): Promise<T> {
  const before = await rowsOf(place.home);
  const answer = await attack();
  expect(changed(before, await rowsOf(place.home)), `${what}: what changed`).toEqual([]);
  return answer;
}

// ---------- a project with its plan ----------

/** A column of a plan with the field it fills. */
export const fills = (
  column: string,
  to: PlanField['to'],
  transform: PlanField['transform'] = { kind: 'text' },
): PlanField => ({ to, from: { column }, transform, onError: 'skip_value' });
/** A new field of the plan. */
export const newField = (
  key: string,
  label: string,
  type: 'text' | 'choice' | 'reference' = 'text',
): PlanField['to'] => ({ newField: { key, type, label } });
/** What the cells of a choice column become: cell -> the label of a new option. */
export const newOptions = (map: Record<string, string>): PlanField['transform'] => ({
  kind: 'choice',
  map: Object.fromEntries(Object.entries(map).map(([cell, label]) => [cell, { newOption: label }])),
  other: 'empty',
});
export const table = (
  source: string,
  target: IntakePlan['objects'][number]['target'],
  ...fields: PlanField[]
): IntakePlan['objects'][number] => ({ source, target, match: { by: 'link' }, fields });
export const planOf = (...objects: IntakePlan['objects']): IntakePlan => ({ version: 1, objects });

/**
 * A new project of `who` with its tables staged and no set-up. The plan stands there as version 1:
 * written as a row, so that it may name what the person cannot see (any more).
 */
export async function projectOf(place: Place, who: Person, plan: IntakePlan): Promise<string> {
  const { tenantId } = place.home;
  const { projectId } = await addProject(place.home, who.userId);
  for (const name of ['setup', 'source_info', 'keys', 'rows', 'objects']) {
    await sqlOf(tenantId, `delete from tenant.intake_${name} where project_id = $1::uuid`, [
      projectId,
    ]);
  }
  const tables = plan.objects.map(({ source, fields }) => {
    const columns = fields.flatMap(({ from }) => ('column' in from ? [from.column] : []));
    return [source, Object.fromEntries(['Id', ...columns].map((column) => [column, ['1']]))];
  });
  await stageTables({ tenantId }, projectId, Object.fromEntries(tables));
  await sqlOf(
    tenantId,
    'update tenant.intake_projects set plan = $2::jsonb, version = 1 where id = $1::uuid',
    [projectId, JSON.stringify(plan)],
  );
  return projectId;
}

export const projectRow = async (place: Place, projectId: string) =>
  (
    await sqlOf(
      place.home.tenantId,
      'select plan, version from tenant.intake_projects where id = $1::uuid',
      [projectId],
    )
  )[0] as { plan: IntakePlan; version: number };

// ---------- a set-up as a row ----------

export interface Setup {
  wishes: Wishes;
  items: SetupItem[];
}
/** The set-up the product would store for the wishes, matched with `live`. */
export const matched = (
  wishes: Wishes,
  live: LiveObject[],
  hints: TemplateHints = { types: {} },
): Setup => ({ wishes, items: proposeSetup(wishes, live, hints, newId) });
/** The set-up of a plan for a person who sees all of the workspace. */
export async function setupOf(place: Place, plan: IntakePlan): Promise<Setup> {
  const live = await liveOf(place);
  return matched(wishesOf({ plan, info: [], targets: live, language: 'en' }).wishes, live);
}

/** Writes the set-up of a project in the place of the one it has; its new revision. */
export async function writeSetup(
  place: Place,
  projectId: string,
  { wishes, items }: Setup,
): Promise<string> {
  const revision = newId();
  await sqlOf(
    place.home.tenantId,
    `insert into tenant.intake_setup
       (tenant_id, project_id, revision, state, wishes, items, plan_version)
     values ($1::uuid, $2::uuid, $3::uuid, 'proposed', $4::jsonb, $5::jsonb, 1)
     on conflict (tenant_id, project_id) do update
       set revision = excluded.revision, wishes = excluded.wishes, items = excluded.items`,
    [place.home.tenantId, projectId, revision, JSON.stringify(wishes), JSON.stringify(items)],
  );
  return revision;
}

export const setupRow = async (place: Place, projectId: string) =>
  (
    await sqlOf(
      place.home.tenantId,
      'select revision::text, state, wishes, items from tenant.intake_setup where project_id = $1::uuid',
      [projectId],
    )
  )[0] as Setup & { revision: string; state: string };

/** The item of a set-up for the wish with this key. */
export function itemOf(items: readonly SetupItem[], wish: string): SetupItem {
  const found = items.filter(({ key }) => key === wish || key.endsWith(`:${wish}`));
  if (found.length !== 1) throw new Error(`${found.length} items for the wish ${wish}`);
  return found[0] as SetupItem;
}

// ---------- the draft of the workspace ----------

/** Puts operations into the workspace's draft as a person. */
export async function draft(place: Place, who: Person, ops: readonly DraftOp[]): Promise<void> {
  const rev = (await getDraft(place.db))?.rev ?? 0;
  const actor = { ...system, userId: who.userId };
  await applyDraftOps(place.db, actor, { expectedRev: rev, ops });
}
/** Discards the draft that is open. */
export async function dropDraft(place: Place): Promise<void> {
  const open = await getDraft(place.db);
  if (open?.open) await discardDraft(place.db, system, { expectedRev: open.rev });
}
/** Puts the operations of a set-up into the draft, as the client does after `ops`. */
export async function draftSetup(place: Place, who: Person, setup: Setup): Promise<void> {
  const { batches, problems } = setupOps(setup.items, setup.wishes, await liveOf(place));
  if (batches.length === 0 || problems.length > 0) {
    throw new Error(`the set-up gives no operations: ${JSON.stringify(problems)}`);
  }
  for (const ops of batches) await draft(place, who, ops);
}
export async function publishDraft(place: Place, who: Person): Promise<void> {
  const open = await getDraft(place.db);
  if (!open?.open) throw new Error('no draft is open');
  const actor = { ...system, userId: who.userId };
  await publish(place.db, actor, { baseVersion: open.baseVersion, expectedRev: open.rev });
}
