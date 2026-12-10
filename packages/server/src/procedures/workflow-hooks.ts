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
// custom domain.
import { platformApi, ValidationError } from '@erp/db';
import { NotFoundError } from '@erp/records';
import { tenantDomain } from '../domain.ts';
import { tenantContext } from '../middleware/context.ts';
import { createHook, listHooks, removeHook, rotateHook } from '../workflows/hooks.ts';
import { publishedConfig } from '../workflows/principal.ts';
import { impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** Runs a call of the hook functions and answers their refusals with the contract's errors. */
async function guarded<T>(errors: unknown, fn: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await fn();
  } catch (error) {
    if (error instanceof NotFoundError) throw raise.NOT_FOUND?.() ?? error;
    if (error instanceof ValidationError) {
      throw raise.VALIDATION?.({ data: { issues: error.issues } }) ?? error;
    }
    throw error;
  }
}

/** The base of the tenant's endpoint URLs: `https://<subdomain>.<tenantDomain()>/api/hooks/`. */
async function hooksBase(tenantId: string): Promise<string> {
  const { subdomain } = await platformApi().email_tenant_info(tenantId);
  return `https://${subdomain}.${tenantDomain()}/api/hooks/`;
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
    const rotated = await guarded(errors, () => rotateHook(t.db, t.actor, input.id));
    return { secret: rotated.secret };
  }),

  remove: impl.workflowHooks.remove.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    await guarded(errors, () => removeHook(t.db, t.actor, input.id));
    return { ok: true as const };
  }),
};
