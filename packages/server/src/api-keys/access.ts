// The access of a request with an API key (docs/design/part-09.md 2.9): the rights of the key's
// role, as a service. The role is read from the published configuration at every call, so a
// published change of it counts from the next one.
import { newId } from '@erp/db/id';
import { effectivePolicy } from '@erp/records/model';
import { noGrants, type RequestContext } from '../middleware/context.ts';
import { roleAccess } from '../role-access.ts';
import type { ApiPrincipal } from './credentials.ts';

/**
 * The context with the access of the principal's role, or `'role_gone'` when the tenant's
 * published configuration has no live role of this id (or the tenant has no configuration).
 *
 * No access of a person is kept, whatever `ctx` held: no user, session, resolved configuration,
 * attributes or grant, and no way to build a member's access. The record store has no totals
 * memory. `ctx` must have its tenant and database; it is not changed. Its `headers` are kept as
 * they are: the caller leaves out the cookie and the credential.
 */
export async function withKeyAccess(
  ctx: RequestContext,
  principal: ApiPrincipal,
): Promise<RequestContext | 'role_gone'> {
  if (!ctx.tenant || !ctx.db) throw new Error('withKeyAccess: the context has no tenant');
  const requestId = `${principal.requestIdPrefix}:${newId()}`;
  const access = await roleAccess(ctx.db, principal.roleId, requestId);
  if (!access) return 'role_gone';
  return {
    ...ctx,
    user: null,
    session: null,
    config: null,
    drawn: undefined,
    grants: noGrants(),
    attributesHash: '',
    kindsKey: undefined,
    buildAccess: undefined,
    freshAccess: undefined,
    storeDeps: undefined,
    apiKey: principal,
    actor: access.actor,
    schema: access.schema,
    // As `accessFor` keeps it (permissions.md §3.10); the store applies the same itself.
    policy: effectivePolicy(access.policy, access.schema),
    store: access.store,
    configVersion: access.version,
  };
}
