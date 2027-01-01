// The job `industry.admins` (docs/design/part-48.md D5, Q48.807): the roles for admins where a version of
// the configuration makes them due and no role is written. Two things do that: a version that lets a role
// people hold manage members, and one that brings a module's new role for admins to people who are admins
// already. Every `config.published` starts it, written in the transaction of the version, so a stop
// between the two loses nothing. It compares the version of the event with the nearest lower one.
//
// - Who manages members by that version and did not before gets all roles for admins. When a person
//   published it, or rolled back to it, only those that this person covers now: else they could give by a
//   publish, to a colleague or to themselves, what `members.setRoles` refuses them.
// - Everybody else who manages members gets those the version brought. The system gives them: whoever
//   makes a role live by hand had to cover it (`roleDelegationIssues`).
//
// Nobody is given what the audit log shows they had since the version began: a second run gives nothing
// twice, and what somebody took off stays off. A version of `installLayers` is passed over, since its
// command gives the roles (`./roles.ts`). Everything is judged by what is published when it is given.
//
// It writes with `setUserRoles` and never with `ctx.commit`, whose first commit would record the event as
// done before the last person has their roles.
import {
  getVersionPair,
  layersOf,
  loadConfigInput,
  type PublishedConfig,
} from '@erp/config/server';
import type { Json, TenantDb, TenantReadTx } from '@erp/db';
import { defineJob, type JobContext, jobByName, onEvent } from '@erp/jobs';
import type { RoleChange } from '@erp/permissions/server';
import { isMember } from '../auth/index.ts';
import {
  type Delegation,
  delegationIn,
  heldThroughout,
  memberRoleIdsIn,
  roleChangesSince,
  ruleOf,
} from '../delegation.ts';
import { writtenByCommand } from './changes.ts';
import {
  addRolesTo,
  givenToAdmins,
  holdersOf,
  type Judge,
  NothingToGive,
  publishedOf,
  RolesMoved,
  sameIds,
} from './roles.ts';

export const INDUSTRY_ADMINS_JOB = 'industry.admins';

/** What a version changed for those who manage members. */
interface Step {
  version: number;
  /** The roles that manage members before it, and in it. */
  before: readonly string[];
  after: readonly string[];
  /** The roles a member may hold that it made live. */
  brought: ReadonlySet<string>;
  /** Who published it; null: staff or the system. */
  publisher: string | null;
}

const versionIn = (payload: Json | undefined): number | null => {
  const version = (payload as { version?: unknown } | undefined)?.version;
  return Number.isInteger(version) ? (version as number) : null;
};

async function ruleAt({ version, pins, doc }: PublishedConfig): Promise<Delegation> {
  return delegationIn({ version, layers: await layersOf(pins), doc });
}

/** Null: there is no such version, or none before it, or a command gives its roles. */
async function stepOf(db: TenantDb, version: number): Promise<Step | null> {
  if (await writtenByCommand(db, version)) return null;
  const pair = await getVersionPair(db, version);
  if (!pair?.before) return null;
  const [before, after] = [await ruleAt(pair.before), await ruleAt(pair.version)];
  const { source, createdBy } = pair.version;
  return {
    version,
    ...{ before: before.managers, after: after.managers },
    brought: new Set([...after.memberRoles].filter((id) => !before.memberRoles.has(id))),
    publisher: source === 'publish' || source === 'rollback' ? createdBy : null,
  };
}

type Tx = Pick<TenantReadTx, 'query' | 'tenantId'>;

/** What this person gets by the version, as `tx` shows them and as `judge` is published. */
async function dueTo(
  tx: Tx,
  userId: string,
  held: readonly string[],
  step: Step,
  { delegation, published }: Judge,
): Promise<string[]> {
  const some = (ids: readonly string[], of: readonly string[]) => ids.some((id) => of.includes(id));
  if (!some(held, delegation.managers)) return [];
  const changes = await roleChangesSince(tx, userId, step.version);
  const had = new Set([...held, ...changes.flatMap(({ before, after }) => [...before, ...after])]);
  const due = givenToAdmins(tx.tenantId, published).filter((id) => !had.has(id));
  // A role given since the version began was given by the rule of `withAdminRoles`.
  const then = heldThroughout(changes, held);
  if (some(then, step.before) || !some(then, step.after)) {
    return due.filter((id) => step.brought.has(id));
  }
  const { publisher } = step;
  if (publisher === null || due.length === 0) return due;
  const acting = (await isMember(tx.tenantId, publisher))
    ? await memberRoleIdsIn(tx, publisher)
    : [];
  const issues = delegation.uncovered(acting, { before: held, after: [...held, ...due] });
  const uncovered = new Set(issues.map(({ path }) => path));
  return due.filter((id) => !uncovered.has(`roleIds.${id}`));
}

/** One run: everybody who manages members now gets what the version of the event makes due. */
export async function giveDueRoles(ctx: JobContext): Promise<void> {
  const { tenantId, db, actor, signal } = ctx;
  const version = versionIn(ctx.event?.payload);
  if (version === null) return;
  const stack = await loadConfigInput(tenantId);
  // A company without a module ends here.
  if (givenToAdmins(tenantId, await publishedOf(stack)).length === 0) return;
  const step = await stepOf(db, version);
  if (!step) return;
  const raises = step.after.some((id) => !step.before.includes(id));
  if (!raises && step.brought.size === 0) return;
  for (const userId of await holdersOf(db, ruleOf(stack).managers)) {
    signal.throwIfAborted();
    if (!(await isMember(tenantId, userId))) continue;
    let due: string[] = [];
    await addRolesTo({
      ...{ db, actor, userId },
      wanted: async (judge, held) => {
        due = await db.read((tx) => dueTo(tx, userId, held, step, judge));
        return due;
      },
      decide: async (judge, { tx, before }: RoleChange) => {
        if (!(await isMember(tenantId, userId))) throw new NothingToGive();
        // The roles of the publisher may have changed since the look.
        if (!sameIds(await dueTo(tx, userId, before, step, judge), due)) throw new RolesMoved();
        return [];
      },
    });
  }
}

/** Defines `industry.admins` on `config.published`, unless this process knows it already. */
export function registerIndustryAdminsJob(): void {
  if (jobByName(INDUSTRY_ADMINS_JOB)) return;
  const job = defineJob({
    name: INDUSTRY_ADMINS_JOB,
    queue: 'interactive',
    feature: 'core',
    // It ends what a live version brought, in every stage of the account.
    account: 'records',
    handler: giveDueRoles,
  });
  onEvent('config.published', job);
}
