// `workflowHooks`: the incoming endpoints of a webhook workflow (docs/design/part-08.md 2.39, 4.5).
// The request path has checked the feature `workflows.incoming` (else NOT_FOUND) and the grant
// `config.edit.workflows` (else FORBIDDEN; `customize` implies it) before a handler runs. The
// endpoints are the rows of `tenant.workflow_hooks` that `createHook`, `rotateHook`, `removeHook`
// and `listHooks` (../workflows/hooks.ts) keep, each secret sealed in its own box: the secret is in
// the answer of `create` and `rotate` only, never in a row, an audit entry or an event.
//
// An endpoint's URL is `https://<subdomain>.<tenantDomain()>/api/hooks/<id>` (docs/HOWTO.md "Build
// a workspace host"): the host the route resolves the tenant from. The subdomain is the tenant's
// registered one (`email_tenant_info` of the platform), not the request's host, which may be a
// custom domain: `tenantOrigin` of ../domain.ts, which the schedule's Calendly URL uses too.
//
// Whoever holds the secret of an address starts its workflow as the workflow's role, with their own
// input. So `create` and `rotate` ask of the caller what publishing that workflow asks of the
// publisher (`serviceRoleIssues`, design 2.25): all rights of the role, in the published
// configuration, judged again in the transaction, the grant too; else `FORBIDDEN`. Staff's work is not judged, as
// in publishing. `list` says in `mayIssue` whether the two would be allowed; `remove` only ends
// something and asks the grant alone.
//
// A preview that may change nothing (`readOnlyPreview`: read-only, or as roles) makes, renews and
// removes no endpoint: `FORBIDDEN`, before anything is looked up (TUI04S17). `list` answers.
import type { EffectiveConfig } from '@erp/config';
import { tenantOrigin } from '../domain.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import {
  actingIssues,
  callerHolder,
  judgedByRights,
  type RightsCheck,
} from '../workflows/caller-holder.ts';
import { createHook, hookWorkflow, listHooks, removeHook, rotateHook } from '../workflows/hooks.ts';
import { publishedConfig } from '../workflows/principal.ts';
import type { PublishHolder } from '../workflows/publish-check.ts';
import { impl } from './base.ts';
import { readOnlyPreview } from './preview-guard.ts';
import { guarded } from './workflows.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** The base of the tenant's endpoint URLs: `https://<subdomain>.<tenantDomain()>/api/hooks/`. */
async function hooksBase(tenantId: string): Promise<string> {
  return `${await tenantOrigin(tenantId)}/api/hooks/`;
}

/**
 * Whether a holder (null: staff) may be given a secret of the workflow `workflowId` of `published`;
 * null when that is no workflow with a webhook trigger. A role that is not live lets nobody.
 */
function mayIssueIn(published: EffectiveConfig, workflowId: string) {
  const found = published.objects.find((o) => o.kind === 'workflow' && o.id === workflowId);
  if (found?.kind !== 'workflow' || found.body.trigger?.kind !== 'webhook') return null;
  const { runAs } = found.body;
  const exceeding = runAs?.kind === 'role' ? actingIssues(published, runAs.roleId) : () => null;
  return (holder: PublishHolder | null): boolean =>
    holder === null ||
    (holder.grants['config.edit.workflows'] === true && exceeding(holder)?.length === 0);
}

/** Runs `write`, which makes or renews a secret of `workflowId`, when the caller may have it. */
async function issuing<T>(
  t: TenantContext,
  workflowId: string,
  errors: unknown,
  write: (may: RightsCheck) => Promise<T>,
): Promise<T> {
  if ((await publishedConfig(t.db.tenantId)) === null) throw (errors as Raise).NOT_FOUND?.();
  return judgedByRights(
    t,
    (published) => {
      const may = mayIssueIn(published, workflowId);
      if (may === null) throw (errors as Raise).NOT_FOUND?.();
      return (holder) => {
        if (!may(holder)) throw (errors as Raise).FORBIDDEN?.();
      };
    },
    write,
  );
}

/** Whether `create` and `rotate` of `workflowId` would be allowed to this request. */
async function mayIssue(t: TenantContext, workflowId: string): Promise<boolean> {
  if (readOnlyPreview(t)) return false;
  const published = await publishedConfig(t.db.tenantId);
  const may = published && mayIssueIn(published.effective, workflowId);
  return may ? may(await callerHolder(t)) : false;
}

export const workflowHooks = {
  list: impl.workflowHooks.list.handler(async ({ input, context }) => {
    const t = tenantContext(context);
    const [hooks, mayIssueNow] = await Promise.all([
      listHooks(t.db, { workflowId: input.workflowId }),
      mayIssue(t, input.workflowId),
    ]);
    const base = hooks.length > 0 ? await hooksBase(t.db.tenantId) : '';
    return {
      items: hooks.map((h) => ({
        id: h.id,
        url: `${base}${h.id}`,
        createdAt: h.createdAt,
        rotatedAt: h.rotatedAt,
        disabled: h.disabledAt !== null,
      })),
      mayIssue: mayIssueNow,
    };
  }),

  create: impl.workflowHooks.create.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    if (readOnlyPreview(t)) throw (errors as unknown as Raise).FORBIDDEN?.();
    const { id, workflowId } = input;
    const made = await guarded(errors, () =>
      issuing(t, workflowId, errors, (may) => createHook(t.db, t.actor, { id, workflowId }, may)),
    );
    return { id: made.id, url: `${await hooksBase(t.db.tenantId)}${made.id}`, secret: made.secret };
  }),

  rotate: impl.workflowHooks.rotate.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    if (readOnlyPreview(t)) throw (errors as unknown as Raise).FORBIDDEN?.();
    const { id } = input;
    const workflowId = await hookWorkflow(t.db, id);
    if (workflowId === null) throw (errors as unknown as Raise).NOT_FOUND?.();
    const rotated = await guarded(errors, () =>
      issuing(t, workflowId, errors, (may) => rotateHook(t.db, t.actor, { id, workflowId }, may)),
    );
    return { secret: rotated.secret };
  }),

  remove: impl.workflowHooks.remove.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    if (readOnlyPreview(t)) throw (errors as unknown as Raise).FORBIDDEN?.();
    await guarded(errors, () => removeHook(t.db, t.actor, input.id));
    return { ok: true as const };
  }),
};
