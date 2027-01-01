// The makers of the staff app's views (autobuild/SPEC.md Q60.26): those of packages/server, for a
// member of the staff in place of a member of a tenant. How a question is read, how a statement is
// made and where a page ends is written there and nowhere here. The gate has checked the permission
// of the view before a handler runs. There is no `recordView`: no staff procedure returns records.
//
// A view over the platform reads all rows of its tables (`staffSqlView`). A view of one customer
// takes the customer in the param `tenantId` and opens that customer's data as every staff procedure
// does (`customerSqlView`, or `customerDb` in the `load` of the other two).
import { STAFF_MODULE_PARTS } from '@erp/api-contract-admin/modules';
import { authDb, type SqlRunner, type TenantDb, type TenantReadTx, ValidationError } from '@erp/db';
import type { ModuleParts, ModuleViewSpec } from '@erp/module-registry';
import { NotFoundError } from '@erp/records';
import {
  type ListViewOptions,
  type LoadOne,
  type LoadRows,
  listViewFor,
  oneViewFor,
  type PersonOptions,
  type Side,
  type SqlViewOptions,
  sqlViewFor,
  type ViewHandler,
  type ViewRow,
} from '@erp/server/module-views';
import type { AdminContext } from '../procedures/base.ts';
import { type StaffTenantAccess, type StaffTenantRole, staffTenantDb } from '../tenant-access.ts';

export { codeSql, sql, viewRouter } from '@erp/server/module-views';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STAFF_SIDE: Side<AdminContext, AdminContext> = {
  contextOf(context) {
    if (!context.staff) throw new Error('a staff view was called without a member of the staff');
    return context;
  },
  userId: ({ staff }) => staff.staffId,
};

/** The handler of a staff view: `impl.views.<module>.<name>.handler(…)` takes it. */
export type StaffViewHandler<S extends ModuleViewSpec> = ViewHandler<S, AdminContext>;

/** `sqlView` over tables of the platform, all rows of them that `where` leaves. */
export const staffSqlView = <const S extends ModuleViewSpec>(
  spec: S,
  options: Omit<SqlViewOptions<S, AdminContext, SqlRunner>, 'tenantId'>,
  parts: readonly ModuleParts[] = STAFF_MODULE_PARTS,
): StaffViewHandler<S> =>
  sqlViewFor(
    STAFF_SIDE,
    spec,
    options,
    (_, read) =>
      authDb('admin').transaction(async (tx) => {
        // The page and what is looked up for it are of one moment, and a view writes nothing.
        await tx.query('set transaction isolation level repeatable read, read only');
        return read(tx, 'platform');
      }),
    parts,
  );

/** Why and as whom a view opens the data of a customer: as the procedure it stands for does. */
export interface CustomerAccess {
  access: StaffTenantAccess;
  role: StaffTenantRole;
}

/**
 * The database of the customer the param `tenantId` names. The customer's own log has the row
 * `staff_access.<access>` before this returns, one for each request (`staffTenantDb`). It refuses
 * what is no id and answers `NOT_FOUND` for nobody's; then there is no row.
 */
export async function customerDb(
  ctx: AdminContext,
  tenantId: string,
  { access, role }: CustomerAccess,
): Promise<TenantDb> {
  if (!UUID.test(tenantId)) {
    throw new ValidationError([{ path: 'params.tenantId', code: 'invalid_id' }]);
  }
  const [tenant] = await authDb('admin').query(
    'select 1 from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  if (!tenant) throw new NotFoundError();
  return staffTenantDb(ctx, tenantId, access, role);
}

/** `sqlView` over a table of one customer, whom the param `tenantId` names. */
export function customerSqlView<const S extends ModuleViewSpec>(
  spec: S,
  access: CustomerAccess,
  options: SqlViewOptions<S, AdminContext, TenantReadTx>,
  parts: readonly ModuleParts[] = STAFF_MODULE_PARTS,
): StaffViewHandler<S> {
  if (spec.params.tenantId?.field.description.kind !== 'text') {
    throw new Error(`view ${spec.fullName}: a view of one customer needs the param tenantId`);
  }
  return sqlViewFor(
    STAFF_SIDE,
    spec,
    options,
    async ({ ctx, params }, read) => {
      const { tenantId } = params as { tenantId: string };
      const db = await customerDb(ctx, tenantId, access);
      return db.read((tx) => read(tx, { tenantId: tx.tenantId }));
    },
    parts,
  );
}

/** `listView` over what `load` returns to this member of the staff. */
export const staffListView = <const S extends ModuleViewSpec, R extends ViewRow<S> = ViewRow<S>>(
  spec: S,
  load: LoadRows<S, R, AdminContext>,
  options: ListViewOptions<S, R, AdminContext> = {},
  parts: readonly ModuleParts[] = STAFF_MODULE_PARTS,
): StaffViewHandler<S> => listViewFor(STAFF_SIDE, spec, load, options, parts);

/** `oneView` over what `load` returns to this member of the staff. */
export const staffOneView = <const S extends ModuleViewSpec>(
  spec: S,
  load: LoadOne<S, AdminContext>,
  options: PersonOptions<S, AdminContext> = {},
  parts: readonly ModuleParts[] = STAFF_MODULE_PARTS,
): StaffViewHandler<S> => oneViewFor(STAFF_SIDE, spec, load, options, parts);
