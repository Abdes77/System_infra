// `tenantConfig.*` (docs/ARCHITECTURE.md section 13): the tenant `builder` procedures of
// `@erp/server`, mounted for one chosen tenant with a staff actor (`actor.staffId` set, `userId`
// null) and the permission `config.edit`. The handlers are the tenant's own, called with a context of
// the `TenantContext` shape for the chosen tenant: its `db` is the one `staffTenantDb` hands out
// (on the process role, `staffProcessRole`, as before the log; after the tenant's own
// `staff_access.config_read` or `config_write` log row) and its `actor` the staff actor, which is
// all the builder handlers read. The access parts (`config`,
// `schema`, `policy`, `store`) are those of nobody: no record type and no right, so the context
// cannot read a record of the tenant. Every change leaves the tenant's `audit_log` row with the staff
// id, and (written by the app) the `platform.staff_audit` row. Its `grants` are every key `true`:
// staff are checked by their own permission `config.edit`, so no builder grant or per-operation
// check of the tenant handlers refuses them. The tenant's feature keys are asked of staff too, in
// `draftApply` and in `rollback` (TUI02-F3): the refusal `feature_off` names the key, and staff who
// may switch it switch it on first.
import { CONFIG_SCHEMA_VERSION, effectiveConfig, resolveConfig, toSchemaView } from '@erp/config';
import { type Actor, authDb, platformApi } from '@erp/db';
import { buildAccessPolicy, GRANT_KEYS, type Grants } from '@erp/permissions';
import { createRecordStore } from '@erp/records';
import { layerHasDataText, procedures, type TenantContext } from '@erp/server';
import { call } from '@orpc/server';
import { type StaffTenantAccess, staffProcessRole, staffTenantDb } from '../tenant-access.ts';
import { type AdminContext, impl } from './base.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const { builder } = procedures;

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** Every grant: the staff permission `config.edit` stands for all of them. */
const STAFF_GRANTS = (): Grants =>
  Object.fromEntries(GRANT_KEYS.map((key) => [key, true])) as Grants;

/**
 * The context the tenant `builder` handlers run with, for staff working on one tenant. Its `config`
 * is resolved from the empty stack, so it holds no record type and no view (configuration.md §5.11)
 * whatever the tenant's features; the handlers judge a view by `context.features`, the tenant's own
 * (`featureIssue`). `access` is what the tenant's log row says the request does (`config_read` or
 * `config_write`). Exported for its test.
 */
export async function staffTenantContext(
  tenantId: string,
  context: AdminContext,
  errors: unknown,
  access: Extract<StaffTenantAccess, 'config_read' | 'config_write'>,
): Promise<TenantContext> {
  const raise = errors as Raise;
  if (!UUID.test(tenantId)) {
    throw raise.VALIDATION?.({ data: { issues: [{ path: 'tenantId', code: 'invalid_id' }] } });
  }
  const [row] = await authDb('admin').query<{
    name: string;
    subdomain: string;
    region: string;
    database_id: string;
    branding: Record<string, unknown>;
  }>(
    `select name, subdomain, region, database_id, branding
       from platform.tenants where id = $1::uuid`,
    [tenantId],
  );
  const found = row ? await platformApi('admin').tenant_runtime(tenantId) : null;
  if (!row || !found) throw raise.NOT_FOUND?.();
  // The tenant state of the request path (`TenantState`); staff edits are not refused by it.
  const runtime = { ...found, billing: await platformApi('admin').billing_state(tenantId) };

  const actor: Actor = {
    userId: null,
    staffId: context.staff.staffId,
    requestId: context.requestId,
  };
  const db = await staffTenantDb(context, tenantId, access, staffProcessRole());
  // Nobody's access: no role, so no record type, no right and no grant.
  const user = { id: context.staff.staffId };
  const input = {
    layers: [],
    doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] },
    features: runtime.features,
  };
  const schema = toSchemaView(effectiveConfig(input));
  const policy = buildAccessPolicy([], user);
  return {
    requestId: context.requestId,
    scope: 'tenant',
    host: '',
    tenant: {
      id: tenantId,
      name: row.name,
      subdomain: row.subdomain,
      host: '',
      databaseId: row.database_id,
      region: row.region,
      branding: row.branding,
    },
    user: { id: context.staff.staffId, email: '', name: context.staff.roleKey },
    apiKey: null,
    actor,
    headers: new Headers(),
    auth: undefined,
    features: runtime.features,
    limits: runtime.limits,
    db,
    session: {
      sessionId: context.requestId,
      userId: context.staff.staffId,
      email: '',
      tenantId,
      expiresAt: new Date(),
      supportStaffId: context.staff.staffId,
      host: null,
    },
    runtime,
    config: resolveConfig(input, [], user),
    schema,
    policy,
    store: createRecordStore({ db, schema, policy, actor }),
    configVersion: 0,
    attributesHash: '',
    grants: STAFF_GRANTS(),
  };
}

type Out = Record<string, unknown>;

export const tenantConfigDraftGet = impl.tenantConfig.draftGet.handler(
  async ({ input, context, errors }) => {
    const ctx = await staffTenantContext(input.tenantId, context, errors, 'config_read');
    return (await call(builder.draftGet, undefined, { context: ctx })) as Out;
  },
);

export const tenantConfigDraftApply = impl.tenantConfig.draftApply.handler(
  async ({ input, context, errors }) => {
    const ctx = await staffTenantContext(input.tenantId, context, errors, 'config_write');
    const { tenantId: _tenantId, ...rest } = input;
    return (await call(builder.draftApply, rest as never, { context: ctx })) as Out;
  },
);

export const tenantConfigDraftDiscard = impl.tenantConfig.draftDiscard.handler(
  async ({ input, context, errors }) => {
    const ctx = await staffTenantContext(input.tenantId, context, errors, 'config_write');
    return (await call(
      builder.draftDiscard,
      { expectedRev: input.expectedRev },
      {
        context: ctx,
      },
    )) as Out;
  },
);

export const tenantConfigPublish = impl.tenantConfig.publish.handler(
  async ({ input, context, errors }) => {
    const ctx = await staffTenantContext(input.tenantId, context, errors, 'config_write');
    const { tenantId: _tenantId, ...rest } = input;
    return (await call(builder.publish, rest, { context: ctx })) as Out;
  },
);

export const tenantConfigVersions = impl.tenantConfig.versions.handler(
  async ({ input, context, errors }) => {
    const ctx = await staffTenantContext(input.tenantId, context, errors, 'config_read');
    return (await call(builder.versions, undefined, { context: ctx })) as Out;
  },
);

export const tenantConfigRollback = impl.tenantConfig.rollback.handler(
  async ({ input, context, errors }) => {
    const ctx = await staffTenantContext(input.tenantId, context, errors, 'config_write');
    const { tenantId: _tenantId, ...rest } = input;
    try {
      return (await call(builder.rollback, rest, { context: ctx })) as Out;
    } catch (error) {
      // The tenant's handler has put the sentence of `layer_has_data` in already, and what it throws
      // passes as it is; no refusal of a store leaves here without one.
      throw layerHasDataText(error);
    }
  },
);
