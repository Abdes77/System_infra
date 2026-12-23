You are the one independent security review of track TS7B, before its merge (docs/REQUIREMENTS.md section 12: a change to tenant isolation, sign-in or permissions ships only after an independent review that did not see the work). Nobody is watching and nobody can answer a question. The repository root is /home/user/System_infra; paths below are relative to it. You built nothing of this and have no earlier findings to agree with.

You only read. Change no file but your report, `autobuild/reports/TS7B-security-review.md`; commit nothing, run no `autobuild/ab.mjs` command, start nothing that reaches a hosted service, and unset `NEON_API_KEY` in every command. You may run single test files, or statements on scratch databases of your own on the local PostgreSQL 16 (`pg_ctlcluster 16 main start`; `ERP_SLOW_TESTS=1 pnpm test <file>` for a `*.slow.test.ts` file), and you drop what you made. Never alter an `erp_*` role. Another step repairs what you find: the rule of your agent type to fix what you find does not apply, you write only the report. Do not run `pnpm verify`.

What the track adds: tenants live in a region. A signup carries it, `provision_tenant` gives it to the tenant and the placement trigger finds a database there, a second deployment (`APP_REGION=na`) serves North American tenants. A deployment answers only hosts of its region, its client role opens no connection to another region's database but for provisioning, its scheduled work visits only its tenants and databases, and a workspace's address is put on its region's hosting project. All deployments share one platform database in the EU until track TS7E. The branch also holds the tracks TS6A (registry of databases, sealed credentials), TS7A (standby) and TS6B (creating and migrating databases), and TS7BS16b joined this track to them after most of it was built: read the joined code.

Read the code itself, not the reports about it, as one path from the signup to a tenant's row, and from any request or timer to a database:

- packages/db/migrations/platform/3110_regions.sql, 3111_provision_tenant_region.sql, 3112_tenants_region_idx.sql and any 3113 to 3119; for what they rely on: 3002_database_placement.sql, 2004_portal_domains_provision_merge.sql, 0644_billing_notices.sql
- packages/db/src/regions.ts, region-scope.ts, region-sweep.ts, registry.ts, tenant-db.ts (every place a pool is opened), env.ts, queue.ts (`dispatchConfigured`, `openQueue`), change-feed.ts, registry-write.ts (`addDatabase`, `setDatabase`, `requireSafeRoles`), migrate-targets.ts
- packages/server/src/regions/*.ts, middleware/host.ts, portal/host.ts, middleware/hosting.ts, app.ts and portal/app.ts (`onError`), middleware/rpc.ts (the interceptor), provision.ts, procedures/signup.ts, procedures/tenants.ts, auth/handoff.ts (`founderAtRedeem`), routes/handoff.ts, routes/cron.ts, routes/email-events.ts, routes/inbox-hooks.ts, routes/schedule-hooks.ts, routes/oauth-callback.ts, adapters/hosting.ts, billing/advance-job.ts, feed/expire-job.ts, health/facts.ts, usage-sweep.ts
- packages/jobs/src/drain.ts, worker.ts, schedules.ts, rebuild.ts; packages/server-admin/src/procedures/tenants.ts (`tenantsCreate`)
- packages/server/src/routes/signin.ts, packages/db/src/role-safety.ts (`assertSafeDbRole` in a regional deployment, `assertSafeDbRoleAt`); tools/checks/region-sweeps.mjs, tools/regions/set.mjs
- the tests packages/server/test/isolation/regions.test.ts, packages/server/test/regions/*.ts, packages/db/test/regions/*.ts: whether they prove what they say
- docs/contracts/tenancy.md §3, §4.1, §6.2, §6.3; docs/design/part-31.md sections 2.15 to 2.20, 5.4; the lines of docs/DECISIONS.md that start `- TS7BS`

Try to break it. Answer each question with the lines that show the answer:

1. The host. Is there any request (hostname, preview tenant, custom domain, portal name, staff workspace, trailing dot, cached answer, open route) through which a deployment reads or writes a tenant of another region, or tells that it exists more than an unknown host would?
2. The pools. Is there any way for the client role to get a connection to another region's database: a path TS6B added, a pool opened before the guard, the synchronous path, a cached credential, the environment naming it, an id the list does not know, a region read long ago, a list that cannot be read, an id only the environment names (it counts as `eu` in the EU deployment when a readable list has no row: can a tenant ever be in such a database?), a tenant whose region or database changes while a transaction runs?
3. The exception. Can work outside provisioning run inside `withCrossRegion` (a job started there, a promise not awaited, a hook of the sign-in library, a nested call)? Does the test that guards its callers see every way of naming it?
4. The region of a tenant. Can a tenant land in a region its signup did not choose, or in a database registered in a region nobody serves, or the choice be changed by somebody else: a concurrent signup of the same address, a changed signup after payment, a repeated or resumed run, a staff creation, `signup_set_region` called by the client role with any id?
5. The re-created `provision_tenant` (3111) and the rule of migration 0126. Does it differ from 2004's body in the region only? Can any role still change `platform.databases.region` (trigger `databases_region_fixed`)? Is finding F-02 still closed, `pg_temp` last everywhere, and no function open to more roles than intended (EXECUTE is everybody's by default)?
6. Sign-in. The hand-off to a tenant of another region leaves out the early policy check, and in a regional deployment the redeem lets the founder of the tenant's own signup in with a passkey, Google or Microsoft (`signup=<id>`, which `signup.status` sends for every workspace of another region; policy version 0, verified address). Can a weaker sign-in, another user, a removed member, an expired invitation, a founder after an admin stored a policy, or a support session reach a tenant that would refuse it at home? Does the parameter do anything in the EU deployment? Is anything about that tenant revealed by the differences?
7. The loops. For each scheduled piece of work: does it run once per region, once for all where it must, and never for a tenant or database of the other region? Can one deployment's cursor, claim or cache starve the other's?
8. Sending. Can a mail, a webhook call, a file or an AI request of a North American tenant leave through the EU's provider settings, or the other way round, at provisioning, at a billing notice, at a retry?
9. Hosting. Can an address of one region be put on, checked at or removed from the other region's project, by an empty or wrong variable, a repeated run, or a name another tenant holds?
10. A wrong setting. What happens for `APP_REGION` empty, `ca`, misspelt, or `na` on the EU project; for a regional deployment that does have a `TENANT_DATABASE_URL`; for one without `DATABASE_SECRET_KEYS`? Does each fail closed, and does the EU deployment start as before?
11. The tests. Which rule above could be deleted from the code without a test turning red?

Report format, `autobuild/reports/TS7B-security-review.md`, exactly these parts:

# Security review of track TS7B

Model: <the model and effort you run on>. Head reviewed: <git rev-parse HEAD>.

Read: a list with one line per file you read, by its path.

Findings: one line each, in this form, or the single line `none`:
F1 | critical, high, medium or low | <file>:<lines> | <how it is reached and what it gives an attacker or breaks> | <the repair you propose> | <the test that would fail today>

Critical: a tenant's data can reach another tenant or be stored in the wrong region, or a credential can leave. High: that needs one more mistake or an unusual state, or a served tenant's data or service can be lost. Medium: a guard is weaker than it says. Low: the rest worth repairing. Report what you can show in the code or by a run; say when something is only suspected, and give it as `medium` or lower. A fault in the code of tracks TS6A, TS6B or TS7A is a finding too: say so.

Answers: the numbers 1 to 11, each with its lines.

Not checked: what you could not check (real Vercel and Neon behaviour, for example).

Your final message is at most three lines: the number of findings by severity, and the path of the report.

Two things came in with merges and had no review of their own; look at both: `beforeAcceptInvitation` in packages/server/src/auth/instance.ts (merge of T12D, 6c0367db: a lost connection there is a 503 and the invitation stays usable), and `ready`, `placeOf` and the handler `status` in packages/server/src/procedures/signup.ts, where the founder repair of T12D meets the regions (autobuild/reports/TS7B-merge-T12D.md).

Also judge what the builder of TS7BS12 left: a retired database that the control plane's environment still names counts as `eu`, because `databases_list` leaves retired rows out (packages/db/src/registry.ts).
