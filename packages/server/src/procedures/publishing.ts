// `builder.publish` and `builder.rollback` (docs/contracts/configuration.md §7.14, §7.15), and the
// check they give the store (`publishCheck`): of the workflows they make live (design part 8,
// 2.25, 2.26), of the formulas of record types (`formulaPublishIssues`: none may read what is
// hidden from who publishes it) and of the roles (design part 12, 2.13: `exceeds_own_rights`,
// `last_admin`); that of `rollback` also refuses what the tenant's features do not allow
// (`rollbackFeatureIssues`). The draft and its edits stand in `builder.ts`.
import {
  addedTypeIds,
  type ConfigStack,
  type EffectiveConfig,
  effectiveConfig,
  isMemberRole,
  roleDelegationIssues,
  rolesOf,
  toSchemaView,
} from '@erp/config';
import {
  holderAttributes,
  LayerHasDataError,
  type PastStack,
  type PublishCheck,
  type PublishCheckInput,
  publish,
  rollback,
} from '@erp/config/server';
import { type TenantDb, ValidationError, type ValidationIssue } from '@erp/db';
import { buildAccessPolicy, grantsOf, type RoleDef } from '@erp/permissions';
import { lockRoleAssignments, membersHolding } from '@erp/permissions/server';
import { typesWrittenByOthers } from '@erp/records';
import type { SchemaView } from '@erp/records/model';
import { listTenantMembers } from '../auth/index.ts';
import { rollbackFeatureIssues } from '../config-edit-rules.ts';
import { rolesHeldSince } from '../delegation.ts';
import { layerHasDataText } from '../industry/layer-data-text.ts';
import { tenantContext } from '../middleware/context.ts';
import { reusedFieldIssues } from '../reused-fields.ts';
import {
  publishedHolder,
  workflowPublishIssues,
  workflowsActiveOf,
} from '../workflows/publish-check.ts';
import { localeOf } from './approvals.ts';
import { impl } from './base.ts';
import { mapped } from './builder.ts';
import {
  fieldsAdded,
  fieldsFilled,
  fieldsShown,
  formulaPublishIssues,
  type HeldField,
  heldBy,
  hiddenFromSome,
  templatesOf,
  worksIn,
} from './formula-publish.ts';

/** The rights of nobody: what a write with neither a user nor staff behind it is judged with. */
const NOBODY = { policy: { types: {} }, grants: grantsOf([]) };

/**
 * The ids of the live roles whose grants hold `manageMembers` (`customize` does not imply it). The
 * grants are read as stored, so a portal role, which gives no grant and no member holds, is left
 * out here.
 */
function managersOf(effective: EffectiveConfig): string[] {
  return effective.objects
    .filter((o) => o.kind === 'role')
    .filter((o) => isMemberRole(o.body))
    .filter(
      (o) => grantsOf([{ id: o.id, grants: o.body.grants, rules: {} } as RoleDef]).manageMembers,
    )
    .map((o) => o.id)
    .sort();
}

/** The ids of the live roles members can hold. */
const memberRolesOf = (side: EffectiveConfig): string[] =>
  side.objects.flatMap((o) => (o.kind === 'role' && isMemberRole(o.body) ? [o.id] : []));

/** The members of a configuration that say what a field is and who sees it. */
const fieldsAndRoles = (side: EffectiveConfig): string =>
  JSON.stringify(
    side.objects.filter((o) => o.kind === 'record_type' || o.kind === 'field' || o.kind === 'role'),
  );

/**
 * What a write does to the fields hidden from its publisher: none of them may be one they see once
 * it is live (`fieldsShown`), and what fills such a field, or answers for its values, stays as it
 * is (`fieldsFilled`).
 */
async function hiddenFieldIssues(
  input: Pick<PublishCheckInput, 'inTransaction' | 'lastFields'> & {
    stacks: { before: ConfigStack; after: ConfigStack };
    was: EffectiveConfig;
    now: EffectiveConfig;
    userId: string | null;
    heldRoleIds: readonly string[];
    /** The paths refused already. */
    refused: ReadonlySet<string>;
  },
): Promise<ValidationIssue[]> {
  const { was, now, userId, heldRoleIds } = input;
  // Most publishes change neither a record type nor a role.
  if (fieldsAndRoles(was) === fieldsAndRoles(now)) return [];
  const [prev, next] = [toSchemaView(was), toSchemaView(now)];
  const rightsOf = (side: EffectiveConfig, roleIds: readonly string[]) => (schema: SchemaView) =>
    buildAccessPolicy(
      rolesOf(side, roleIds, () => schema),
      { id: userId ?? '' },
    );
  const rightsIn = (side: EffectiveConfig) => rightsOf(side, heldRoleIds);
  // A role that is refused already is not looked through as well: it is why a field would be seen.
  const refused = now.objects.some(
    (o) => o.kind === 'role' && input.refused.has(`objects.${o.id}`),
  );
  const rights = { was: rightsIn(was), ...(refused ? {} : { now: rightsIn(now) }) };
  // A field that comes back under its id shows what is stored under it: judged by the versions
  // that held it as a field, with the roles of each. Read only when the write adds a field.
  const back = fieldsAdded(prev, next);
  // The roles they hold today are not enough: with the field gone from every role, one that showed
  // it looks like one they may give themselves. So what a role hid, and what is of a record type
  // that is gone too, is judged as well with the roles they have held since the version ended.
  const versions = new Map<PastStack, { held: HeldField; guards: (id: string) => boolean }>();
  const thenIn = new Map<PastStack, HeldField>();
  const heldIn = (stack: PastStack) => {
    let version = versions.get(stack);
    if (version === undefined) {
      const effective = effectiveConfig(stack);
      const schema = toSchemaView(effective);
      version = {
        held: heldBy(schema, [rightsIn(effective), rights.was]),
        guards: hiddenFromSome(
          schema,
          prev,
          memberRolesOf(effective).map((id) => rightsOf(effective, [id])),
        ),
      };
      versions.set(stack, version);
    }
    return version;
  };
  const heldThen = async (stack: PastStack): Promise<HeldField> => {
    let held = thenIn.get(stack);
    if (held === undefined) {
      const { endedBy } = stack;
      const roleIds =
        userId === null || endedBy === null
          ? heldRoleIds
          : await input.inTransaction((tx) => rolesHeldSince(tx, userId, endedBy));
      const effective = effectiveConfig(stack);
      held = heldBy(toSchemaView(effective), [rightsOf(effective, roleIds ?? [])]);
      thenIn.set(stack, held);
    }
    return held;
  };
  const found = back.length > 0 ? await input.lastFields(back) : new Map<string, PastStack[]>();
  const earlier = new Map<string, HeldField[]>();
  for (const [id, stacks] of found) {
    const judges: HeldField[] = [];
    for (const stack of stacks) {
      const { held, guards } = heldIn(stack);
      judges.push(held);
      if (!held.hid(id) && guards(id)) judges.push(await heldThen(stack));
    }
    earlier.set(id, judges);
  }
  const opened = fieldsShown({ prev, next, rights, earlier });

  const filling = {
    prev,
    next,
    policy: rights.was(prev),
    ...(rights.now === undefined ? {} : { after: rights.now(next) }),
    earlier,
    below: () => ({
      prev: templatesOf(input.stacks.before),
      next: templatesOf(input.stacks.after),
    }),
  };
  let filled = fieldsFilled(filling);
  if (filled.length > 0 && userId !== null) {
    // A type somebody made and gave to no role yet is hidden from its maker too: judged once more
    // with the types that hold nothing of anybody else, and will not while no role works with them.
    const at = new Set(filled.map((i) => i.path));
    const asked = next.types
      .filter((t) => t.fields.some((f) => at.has(`objects.${f.id}`)))
      .map((t) => t.id)
      .filter((id) => !memberRolesOf(now).some((r) => worksIn(rightsOf(now, [r])(next), id)));
    const others = await input.inTransaction((tx) => typesWrittenByOthers(tx, asked, userId));
    const ownTypeIds = new Set(asked.filter((id) => !others.includes(id)));
    if (ownTypeIds.size > 0) filled = fieldsFilled({ ...filling, ownTypeIds });
  }
  const said = new Set([...input.refused, ...opened.map((i) => i.path)]);
  return [...opened, ...filled.filter((i) => !said.has(i.path))];
}

/**
 * The check `publish` and `rollback` give the store (design part 8, 2.25, 2.26, 4.3; part 12,
 * 2.13): it runs under the store's lock with the published stack and the stack the write makes
 * live, so what it judges is what is written.
 *
 * Workflows: staff (`actor.staffId` set, as on the staff API's `tenantConfig.*`, and a support
 * session) meet only the limit `workflows.active`. Anyone else is judged as the user of the actor
 * (never `ctx.user`, which the staff API fills with a staff id, and never `ctx.policy`, which a
 * preview replaces), with their roles read in the write's transaction and their rights in the
 * published configuration, and, when a live role of that configuration names a role variable,
 * their attributes read from `db` (the tenant's own) through the process-wide attribute cache
 * (design part 12, 2.8).
 *
 * Roles (`roleDelegationIssues`): with `actor.userId` set (a support session too) each new or
 * changed role must be covered by that member's roles, read in the write's transaction; staff
 * without a user (the staff API) are not checked; with neither, every changed role is refused.
 * On a record type that no version ever held and nobody else ever wrote a record of, a member who
 * may edit record types counts as allowed the four actions (without that no member could make a
 * type of their own usable).
 * Formulas of record types (`formulaPublishIssues`), for the same people: a default, a show-when
 * condition or a rule the write changes may not read what is hidden from that member.
 * Fields (`fieldsShown`), for the same people: no field that was hidden from that member may be
 * one they see once the write is live, whatever of the write opens it; and the write may not
 * change what fills such a field or what answers for its values (`fieldsFilled`).
 * Then, given `memberIds` (reads the tenant's current members, called only when a role loses
 * `manageMembers`, before the lock; the staff API gives none), `last_admin`: under the per-tenant
 * lock of role assignments, when a member held a live role granting `manageMembers` before and
 * none holds one after, each such role that lost the grant or was removed is refused.
 *
 * Reused ids (`reusedFieldIssues`), whoever writes: `type_changed` for a field that comes back under
 * the id of a removed one with another type while records still hold values of the old type.
 *
 * Features (`rollbackFeatureIssues`, TUI02-F2), given `features`, which only `rollback` gives: with
 * a key off, a governed part of the last body known under an id may not be taken away or changed
 * (`feature_off` at `objects.<id>`, the key as its `message`). Asked of everyone, staff without a
 * user too (TUI02-F3), as `draftApply` asks them: only the roles are not checked for them.
 *
 * Every issue is reported together (workflows, then formulas, then roles, then fields, then
 * `last_admin`, then features) and refuses the write with VALIDATION; nothing is written.
 */
export function publishCheck(
  actor: { userId: string | null; staffId: string | null },
  limits: Readonly<Record<string, number>>,
  db: TenantDb,
  memberIds?: () => Promise<readonly string[]>,
  features?: readonly string[],
): PublishCheck {
  const activeLimit = workflowsActiveOf(limits);
  return async ({ before, after, roleIdsOf, inTransaction, neverHeld, lastFields, lastHeld }) => {
    const staff = actor.staffId !== null && actor.staffId !== undefined;
    const userId = actor.userId ?? null;
    const heldRoleIds = userId === null ? null : await roleIdsOf(userId);
    // Read for a support session too, which the workflow check skips and the others judge.
    const holder =
      userId === null || heldRoleIds === null
        ? NOBODY
        : publishedHolder(before, heldRoleIds, userId, await holderAttributes(before, db, userId));
    const issues: ValidationIssue[] = workflowPublishIssues({
      holder,
      staff,
      activeLimit,
      before,
      after,
    });

    const was = effectiveConfig(before);
    const now = effectiveConfig(after);
    // The staff API (staff without a user) is no tenant principal: its rights are not checked
    // (design 2.13), only the reused ids and the features below.
    if (userId !== null || !staff) {
      const judged = (newTypeIds?: readonly string[]): ValidationIssue[] => [
        ...formulaPublishIssues({
          holder,
          before,
          after,
          was,
          now,
          ...(newTypeIds === undefined ? {} : { newTypeIds }),
        }),
        ...roleDelegationIssues({ before: was, after: now, heldRoleIds, newTypeIds }),
      ];
      let exceeding = judged();
      // A record type this write creates had no role on it and holds no record of anyone else:
      // judged once more with those types, and only then is the history of the tenant read. Until
      // configuration.md §8.3 gave previews the published types, a preview could write records of a
      // type only the draft has, and they stay, so `neverHeld` alone does not show it is empty.
      const added = exceeding.length > 0 && userId !== null ? addedTypeIds(was, now) : [];
      if (added.length > 0 && userId !== null) {
        const fresh = await neverHeld(added);
        const others = new Set(
          await inTransaction((tx) => typesWrittenByOthers(tx, fresh, userId)),
        );
        const newTypeIds = fresh.filter((id) => !others.has(id));
        exceeding = judged(newTypeIds);
      }
      exceeding.push(
        ...(await hiddenFieldIssues({
          stacks: { before, after },
          was,
          now,
          userId,
          heldRoleIds: heldRoleIds ?? [],
          refused: new Set(exceeding.map((i) => i.path)),
          inTransaction,
          lastFields,
        })),
      );
      issues.push(...exceeding);
    }
    // Whoever writes. A field refused above says nothing of the type its id had before.
    const refused = new Set(issues.map((i) => i.path));
    const reused = await inTransaction((tx) => reusedFieldIssues(tx, was, now));
    issues.push(...reused.filter((i) => !refused.has(i.path)));
    if (memberIds !== undefined) {
      const managersBefore = managersOf(was);
      const managersAfter = new Set(managersOf(now));
      const lost = managersBefore.filter((id) => !managersAfter.has(id));
      // With no role losing the grant, whoever held one before still holds one after.
      // The members are read only then, before the lock is taken (a publish that touches no
      // manager role reads no members, so an ordinary publish costs no call to the sign-in store).
      if (lost.length > 0) {
        const members = await memberIds();
        const lockedOut = await inTransaction(async (tx) => {
          await lockRoleAssignments(tx);
          return (
            (await membersHolding(tx, managersBefore, members)) > 0 &&
            (await membersHolding(tx, [...managersAfter], members)) === 0
          );
        });
        if (lockedOut)
          issues.push(...lost.map((id) => ({ path: `objects.${id}`, code: 'last_admin' })));
      }
    }
    if (features !== undefined) {
      issues.push(...(await rollbackFeatureIssues(was, now, features, lastHeld)));
    }
    if (issues.length > 0) throw new ValidationError(issues);
  };
}

/**
 * How the check reads the current members of the tenant of the request for `last_admin`, only
 * when a role loses `manageMembers`; none for the staff API (no tenant principal, staff without a
 * user).
 */
function publishMembers(
  t: ReturnType<typeof tenantContext>,
): (() => Promise<string[]>) | undefined {
  if (t.actor.userId === null || t.actor.userId === undefined) return undefined;
  return async () => (await listTenantMembers(t.tenant.id, t.auth)).map((m) => m.userId);
}

export const publishing = {
  publish: impl.builder.publish.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      const t = tenantContext(context);
      return publish(
        t.db,
        t.actor,
        {
          baseVersion: input.baseVersion,
          expectedRev: input.expectedRev,
          ...(input.note !== undefined ? { note: input.note } : {}),
        },
        publishCheck(t.actor, t.limits, t.db, publishMembers(t)),
      );
    }),
  ),

  // With a key that governs access off, a rollback leaves the governed parts of an object as the last
  // body known under its id had them: VALIDATION `feature_off` at `objects.<id>`, the key as
  // `message`, judged by the check under the store's lock (TUI02-F2), for staff too (TUI02-F3).
  rollback: impl.builder.rollback.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      const t = tenantContext(context);
      return rollback(
        t.db,
        t.actor,
        {
          toVersion: input.toVersion,
          ...(input.expectedVersion !== undefined
            ? { expectedVersion: input.expectedVersion }
            : {}),
          ...(input.note !== undefined ? { note: input.note } : {}),
        },
        publishCheck(t.actor, t.limits, t.db, publishMembers(t), t.features),
      ).catch(async (error: unknown) => {
        // A layer with data (§7.15) is told in words, in the language of the person who asked.
        const asked = error instanceof LayerHasDataError && t.actor.userId !== null;
        throw layerHasDataText(error, asked ? [await localeOf(t)] : undefined);
      });
    }),
  ),
};
