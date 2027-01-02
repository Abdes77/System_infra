// The staff task `tenants.provision` (track T12H): what `tenants.create` (`../../procedures/tenants.ts`)
// leaves to a runner. The request makes the signup, `paid` at once, with its region; the workspace itself
// (`provision` of `@erp/server`) is made here, by the reach of the database it gets. There is no tenant
// when the task is made, so it names none and no tenant's log has a row of it; the first rows of the new
// workspace's log are those `provision` writes.
//
// The database is chosen inside `provision_tenant` (platform/3111, 3002), so until then the task names each
// one that may be chosen (`databasesForNew`), and afterwards the workspace's own. `provision` skips what is
// done, so a run whose runner died is taken up again (`again`) and ends the same workspace.
//
// A signup left `paid` without a workspace would keep its name. So whatever ends the task without an answer
// takes the signup away in the same transaction (`withoutAnswer`): a failure (`NO_DATABASE`: the last
// database of the region closed meanwhile), the time a task waits, a runner that died for good. It is the
// one the request of this very task made, for only then the row agrees with its audit row; one that has a
// workspace, or that a customer paid for, stays.
//
// The address of a workspace another region serves is put on the hosting project of that region once there is
// a tenant. Which host runs the task nobody knows when it is made, so the runner looks itself whether it may
// use that project, before it makes anything: else half a workspace would keep the name.
import { authDb, CONTROL_PLANE_REGION, type SqlRunner, servingRegion } from '@erp/db';
import { provision } from '@erp/server';
import { HostingUnavailableError, hostingFor } from '@erp/server/adapters';
import { contractErrors as errors } from '../errors.ts';
import { registerStaffTaskKind, STAFF_TASK_TAKES_MAX_MS } from '../kinds.ts';

interface ProvisionInput {
  signupId: string;
}

/** The database a new tenant gets while it takes some, whatever its region says (`tenants_place`, rule 1). */
const FIRST_DATABASE = 'main';

/** The databases of which a new tenant of `region` gets one, by the rules of `platform.tenants_place`; none when none takes it. */
export async function databasesForNew(region: string): Promise<string[]> {
  const rows = await authDb('admin').query<{ id: string }>(
    `select id from platform.databases
      where kind = 'shared' and state = 'active' and accepts_new and region = $1 order by id`,
    [region],
  );
  const ids = rows.map(({ id }) => id);
  return ids.includes(FIRST_DATABASE) ? [FIRST_DATABASE] : ids;
}

/** Takes away the signup a request of staff made, when it has no workspace. */
export async function dropSignup(db: SqlRunner, signupId: string): Promise<void> {
  await db.query(
    `delete from platform.signups s
      where s.id = $1::uuid and s.status = 'paid' and s.tenant_id is null
        and not exists (select 1 from platform.signup_checkouts c where c.signup_id = s.id)`,
    [signupId],
  );
}

registerStaffTaskKind<ProvisionInput, { tenantId: string }>({
  name: 'tenants.provision',
  permission: 'tenants.write',
  access: null,
  mode: 'write',
  again: true,
  takesMs: STAFF_TASK_TAKES_MAX_MS,
  tenantOf: () => null,
  async databasesOf({ signupId }) {
    const [signup] = await authDb('admin').query<{ region: string; database: string | null }>(
      `select s.region, t.database_id as database
         from platform.signups s left join platform.tenants t on t.id = s.tenant_id
        where s.id = $1::uuid`,
      [signupId],
    );
    if (!signup) return [];
    return signup.database === null ? databasesForNew(signup.region) : [signup.database];
  },
  async run({ signupId }) {
    // `provision` marks a signup paid: one that a customer only started is none of ours. And one that
    // names a tenant names the workspace of its own name, no other.
    const [known] = await authDb('admin').query<{ region: string; status: string }>(
      `select s.region, s.status from platform.signups s left join platform.tenants t on t.id = s.tenant_id
        where s.id = $1::uuid
          and (s.status = 'paid' or (s.status = 'provisioned' and t.subdomain = s.subdomain))`,
      [signupId],
    );
    if (!known) throw errors.NOT_FOUND();
    const serving = servingRegion(known.region);
    if (
      known.status === 'paid' &&
      serving !== CONTROL_PLANE_REGION &&
      !hostingFor(serving).available()
    ) {
      throw new HostingUnavailableError('client', serving);
    }
    const { tenantId } = await provision(signupId);
    return { output: { tenantId } };
  },
  withoutAnswer: ({ signupId }, tx) => dropSignup(tx, signupId),
});
