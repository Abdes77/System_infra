// Makes workspaces of a test's own, for the rules no seeded workspace has or that a test changes:
// the seeded ones are read by other files. Run with tsx by `ownWorkspaces` of people.ts, on the
// database of the browser tests, with one JSON list: `name` (the subdomain; its founder is
// `admin@<name>.test`), `people` (addresses of further members, with the founder's roles),
// `features` (switched on), `policy` (the stored sign-in rules) and `invite` (an address). Prints a
// list of each host name and the id of its invitation. A workspace is made as `pnpm seed` makes one
// (tools/seed/index.mjs), before the server has read anything of it.
import { newId } from '../../packages/db/src/id.ts';
import { platformApi } from '../../packages/db/src/index.ts';
import { findOrCreateUser } from '../../packages/server/src/auth/index.ts';
import { provision } from '../../packages/server/src/provision.ts';
import { literal, psql } from '../../tools/db/lib.mjs';

const domain = process.env.TENANT_DOMAIN?.replace(/:\d+$/, '');

async function make({ name, people = [], features = [], policy, invite }) {
  const founder = `admin@${name}.test`;
  const owner = await findOrCreateUser(founder);
  const signup = await platformApi().signup_create({
    id: newId(),
    email: founder,
    userId: owner,
    companyName: name,
    subdomain: name,
    planKey: 'standard',
    seats: 5,
  });
  const { tenantId } = await provision(signup.id, { domain });
  const tenant = literal(tenantId);
  const invitation = newId();
  const sql = [];
  for (const email of people) {
    const id = literal(await findOrCreateUser(email));
    sql.push(
      `insert into auth.member (id, organization_id, user_id, role, created_at)
       values (gen_random_uuid(), ${tenant}, ${id}, 'member', now())`,
      `insert into tenant.user_roles (tenant_id, user_id, role_id)
       select tenant_id, ${id}, role_id from tenant.user_roles
        where tenant_id = ${tenant} and user_id = ${literal(owner)}`,
    );
  }
  if (features.length > 0) {
    const on = literal(JSON.stringify(Object.fromEntries(features.map((key) => [key, true]))));
    sql.push(
      ...features.map(
        (key) =>
          `insert into platform.features (key) values (${literal(key)}) on conflict do nothing`,
      ),
      `insert into platform.tenant_overrides (tenant_id, features) values (${tenant}, ${on}::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
    );
  }
  if (policy) {
    sql.push(
      `insert into tenant.signin_policy
         (tenant_id, methods, second_factor, idle_minutes, remember_idle_days, absolute_hours)
       values (${tenant}, ${literal(`{${policy.methods}}`)}, 'optional', ${policy.idleMinutes},
               ${policy.rememberIdleDays ?? 'null'}, ${policy.absoluteHours})`,
    );
  }
  if (invite) {
    sql.push(
      `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
       values (${literal(invitation)}, ${tenant}, ${literal(invite)}, 'member', 'pending',
               now() + interval '1 day', ${literal(owner)})`,
    );
  }
  if (sql.length > 0) psql(sql, { db: 'erp_e2e' });
  return { host: `${name}.${domain}`, invitation };
}

const made = [];
for (const workspace of JSON.parse(process.argv[2])) made.push(await make(workspace));
console.log(JSON.stringify(made));
process.exit(0);
