// Makes a workspace of its own that takes passkeys only, with an open invitation to `email`, and
// prints its host name and the invitation's id. Run with tsx by account.spec.ts, on the database of
// the browser tests; no seeded workspace has such a rule, and theirs are read by other files. The
// workspace is made as `pnpm seed` makes one (tools/seed/index.mjs).
import { newId } from '../../packages/db/src/id.ts';
import { platformApi } from '../../packages/db/src/index.ts';
import { findOrCreateUser } from '../../packages/server/src/auth/index.ts';
import { provision } from '../../packages/server/src/provision.ts';
import { literal, psql } from '../../tools/db/lib.mjs';

const [name, email] = process.argv.slice(2);
const domain = process.env.TENANT_DOMAIN;
const owner = await findOrCreateUser(`admin@${name}.test`);
const signup = await platformApi().signup_create({
  id: newId(),
  email: `admin@${name}.test`,
  userId: owner,
  companyName: name,
  subdomain: name,
  planKey: 'standard',
  seats: 5,
});
const { tenantId } = await provision(signup.id, { domain: domain?.replace(/:\d+$/, '') });
const invitation = newId();
psql(
  [
    `insert into tenant.signin_policy (tenant_id, methods, second_factor, idle_minutes, absolute_hours)
     values (${literal(tenantId)}, '{passkey}', 'optional', 720, 720)`,
    `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
     values (${literal(invitation)}, ${literal(tenantId)}, ${literal(email)}, 'member', 'pending',
             now() + interval '1 day', ${literal(owner)})`,
  ],
  { db: 'erp_e2e' },
);
console.log(JSON.stringify({ host: `${name}.${domain?.replace(/:\d+$/, '')}`, invitation }));
process.exit(0);
