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
// A preview that may change nothing (`readOnlyPreview`: read-only, or as roles) makes, renews and
// removes no endpoint: `FORBIDDEN`, before anything is looked up (TUI04S17). `list` answers.
import { tenantOrigin } from '../domain.ts';
import { tenantContext } from '../middleware/context.ts';
import { createHook, listHooks, removeHook, rotateHook } from '../workflows/hooks.ts';
import { publishedConfig } from '../workflows/principal.ts';
import { impl } from './base.ts';
import { readOnlyPreview } from './preview-guard.ts';
import { guarded } from './workflows.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** The base of the tenant's endpoint URLs: `https://<subdomain>.<tenantDomain()>/api/hooks/`. */
async function hooksBase(tenantId: string): Promise<string> {
  return `${await tenantOrigin(tenantId)}/api/hooks/`;
}

/** Whether `workflowId` is a workflow of the published configuration with a webhook trigger. */
async function publishedWebhook(tenantId: string, workflowId: string): Promise<boolean> {
  const published = await publishedConfig(tenantId);
  const found = published?.effective.objects.find(
    (o) => o.kind === 'workflow' && o.id === workflowId,
  );
  return found?.kind === 'workflow' && found.body.trigger?.kind === 'webhook';
}

export const workflowHooks = {
  list: impl.workflowHooks.list.handler(async ({ input, context }) => {
    const t = tenantContext(context);
    const hooks = await listHooks(t.db, { workflowId: input.workflowId });
    const base = hooks.length > 0 ? await hooksBase(t.db.tenantId) : '';
    return {
      items: hooks.map((h) => ({
        id: h.id,
        url: `${base}${h.id}`,
        createdAt: h.createdAt,
        rotatedAt: h.rotatedAt,
        disabled: h.disabledAt !== null,
      })),
    };
  }),

  create: impl.workflowHooks.create.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    if (readOnlyPreview(t)) throw (errors as unknown as Raise).FORBIDDEN?.();
    if (!(await publishedWebhook(t.db.tenantId, input.workflowId))) {
      throw (errors as unknown as Raise).NOT_FOUND?.();
    }
    const made = await guarded(errors, () =>
      createHook(t.db, t.actor, { id: input.id, workflowId: input.workflowId }),
    );
    return { id: made.id, url: `${await hooksBase(t.db.tenantId)}${made.id}`, secret: made.secret };
  }),

  rotate: impl.workflowHooks.rotate.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    if (readOnlyPreview(t)) throw (errors as unknown as Raise).FORBIDDEN?.();
    const rotated = await guarded(errors, () => rotateHook(t.db, t.actor, input.id));
    return { secret: rotated.secret };
  }),

  remove: impl.workflowHooks.remove.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    if (readOnlyPreview(t)) throw (errors as unknown as Raise).FORBIDDEN?.();
    await guarded(errors, () => removeHook(t.db, t.actor, input.id));
    return { ok: true as const };
  }),
};
