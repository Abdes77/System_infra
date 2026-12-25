// `publicApi.self` and `publicApi.schema` (docs/design/part-09.md 2.13, 4.2). Both answer a request
// with an API key and nothing else: without one (every session on `/api/rpc`) they are
// `NOT_FOUND`. Who asks is read from the context the key's stage made, never from the request.
// The role is the one of the published configuration, so a draft is never seen; a role removed
// since the stage checked it is refused as the stage refuses it, `FORBIDDEN`.
import { rolesOf } from '@erp/config';
import { serviceRecordTypes } from '../api-keys/schema.ts';
import { accessContext, type RequestContext } from '../middleware/context.ts';
import { publishedConfig } from '../role-access.ts';
import { impl } from './base.ts';

type Refusals = { NOT_FOUND: () => Error; FORBIDDEN: () => Error };

/** The key of the request with its context and its live role. */
async function keyRole(context: RequestContext, errors: Refusals) {
  const principal = context.apiKey;
  if (!principal) throw errors.NOT_FOUND();
  const t = accessContext(context);
  const published = await publishedConfig(t.db.tenantId);
  const role = published?.effective.objects.find((o) => o.id === principal.roleId);
  if (!published || role?.kind !== 'role') throw errors.FORBIDDEN();
  return { t, principal, effective: published.effective, role };
}

export const publicApi = {
  self: impl.publicApi.self.handler(async ({ context, errors }) => {
    const { t, principal, role } = await keyRole(context, errors);
    return {
      key: { id: principal.id, name: principal.name, expiresAt: principal.expiresAt },
      role: { id: role.id, name: role.body.name },
      tenant: { id: t.tenant.id, name: t.tenant.name },
    };
  }),

  schema: impl.publicApi.schema.handler(async ({ context, errors }) => {
    const { effective, role } = await keyRole(context, errors);
    return { recordTypes: serviceRecordTypes(effective, rolesOf(effective, [role.id])) };
  }),
};
