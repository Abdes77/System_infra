# Threat model

Written by S088 from `docs/security/inventory.md` (S087), SPEC section 2 "Safeguards",
`docs/contracts/tenancy.md` and `docs/contracts/permissions.md`. It says what the system protects,
from whom, by which control and with which proof. A gap is a finding in
`docs/security/findings.json` (locked in `findings.lock.json`); S089 closes the findings on tenancy,
sign-in, sessions, permissions and the staff boundary, S090 those on API limits, headers, the
client, files, emails, logging and operations. `node tools/checks/findings.mjs --schema` checks
that every proof below is a test file that exists or a finding that exists.

## Assets

1. Tenant data: records, configuration (published and draft), roles and role assignments, stored
   files, audit log and outbox of every tenant (schema `tenant`, row-level security per tenant).
2. Sign-in data: users and their email addresses, sessions, sign-in codes, memberships,
   invitations and subscriptions (schema `auth`), and the staff equivalents (schema `staff`).
3. Platform data: tenants, hostnames, plans, overrides, billing state, usage, signups, hand-offs,
   template library (schema `platform`).
4. Secrets: `AUTH_SECRET`, `ADMIN_AUTH_SECRET`, `CRON_SECRET`, `STRIPE_SECRET_KEY`,
   `STRIPE_WEBHOOK_SECRET`, `RESEND_API_KEY`, database URLs, `SENTRY_DSN`; one-time hand-off
   tokens and sign-in codes.
5. Integrity of the write path: every change permission-checked, validated, audited and announced
   in one transaction (R33); audit append-only and readable by staff only.
6. Availability: the API functions, the shared database pools and the email sending reputation.
7. Export archives: a full copy of one tenant, produced by staff.
8. The nightly copies (track T01C): a full copy of every database, every tenant's rows included, in
   write-once storage outside the database host, and the secrets that come with them: the copy
   job's AWS credentials, the two heartbeat addresses (`BACKUP_HEARTBEAT_URL`,
   `BACKUP_VERIFY_HEARTBEAT_URL`) and the URL of the copy role `erp_backup`, which bypasses
   row-level security.

## Actors

| Actor | Holds | Wants or may do by mistake |
| --- | --- | --- |
| Visitor | nothing; reaches any hostname | read a tenant's data or branding, guess codes, tokens and ids, flood codes or requests |
| Member | a session on one tenant host and the roles of `tenant.user_roles` | read hidden fields or records outside the read condition, write read-only fields, act on another tenant |
| Tenant admin | a member with the grants `customize` and `manageMembers` | store filters, conditions, block settings and Markdown that reach SQL or the page; invite without limit |
| Billing contact | `tenant_billing.billing_user_id` | open the payment portal; the only one who may |
| Staff `support` | an admin session (code plus authenticator) with the permissions of `STAFF_ROLES.support` | open a workspace as a user for one hour; must not export, delete or change templates |
| Staff `owner` | every staff permission | export and delete tenants; every action audited in `platform.staff_audit` |
| Staff, custom role | an admin session whose role is a row of `staff.roles` made in the admin app, with the permissions of that row (30 s cache) | give themselves or others more than they hold, change their own role, remove the last manager |
| Another tenant | a full, legitimate workspace on its own host | reach the first tenant through ids, hostnames, sessions, invitations, files or the database role |
| Scheduled caller | `CRON_SECRET` | run the outbox and sweeps; anyone else calling the route must be refused |
| Payment provider webhook | `STRIPE_WEBHOOK_SECRET` signature | change billing state; a forged or replayed event must be refused or applied once |
| Staff `owner` (service credits, track T11C) | `credits.manage` (and `credits.read`) | type a month's availability, compute, apply, hold and waive credits, edit the credit schedule; every write is audited in `platform.staff_audit` |
| Staff `support` (service credits, track T11C) | `credits.read` only | read the months, a month's tenants and the schedule; must not change a figure, a credit or the schedule |

## Boundaries

One row per threat. The first rows of each boundary come from the inventory; rows the inventory
does not list are marked "(not in the inventory)". Proof: test files, or a finding id where the
control is missing or unproven.

| Boundary | Threat | Control | Proof |
| --- | --- | --- | --- |
| Hostname to tenant | a request reaches another tenant by hostname, a reserved name, a closed tenant or the preview parameter in production | `resolveTenant` and the host stage; reserved names never resolve; preview only when `APP_ENV` is set and not production | `packages/db/test/contract/resolve-tenant.test.ts`, `packages/server/test/request-path/request-path.test.ts`, `packages/server/test/isolation/cross-cutting.test.ts` |
| Preview mode (not in the inventory) | a production deployment with a mistyped `APP_ENV` honours `__tenant` and `x-tenant` | `APP_ENV` alone decides | F-15 |
| Session to tenant and membership | session fixation across hostnames: a session issued on A, or on `app.<domain>`, is used on B; a member of A and B signed in on A acts on B | the session's `tenant_id` is set at sign-in from the hostname and must equal the host tenant (401) before membership is looked at; host-only cookies | `packages/server/test/contract/session-tenant.test.ts`, `packages/server/test/isolation/procedures.test.ts`, `packages/server/test/isolation/cross-cutting.test.ts`, `packages/server/test/request-path/request-path.test.ts` |
| Cookies (not in the inventory) | a session cookie is shared across subdomains, read by script or sent over plain HTTP | host-only, `HttpOnly`, `Secure` outside localhost, `SameSite=Lax`, prefix `erp` (admin: own prefix and secret) | `packages/server/test/auth/sign-in.test.ts`, `packages/server/test/handoff.test.ts`, `packages/server-admin/test/boundary/sessions.test.ts` |
| Client database role to tenant rows | SQL run as `erp_client` reads or moves another tenant's rows, also on a pooled connection that served a tenant | `tenant_fn.protect` forced policy on every tenant table; `getTenantDb` sets the tenant per transaction | `packages/db/test/contract/sql-isolation.test.ts`, `packages/db/test/contract/rls-catalog.test.ts`, `packages/server/test/isolation/tables.test.ts` |
| Client database role to platform and sign-in data | the client role reads platform tables or calls staff-only functions | grants of `erp_client`, narrow `platform_api` functions, allow-list of sign-in routes | `packages/db/test/contract/client-role.test.ts`, `packages/server/test/isolation/client-role.test.ts`, `packages/server/test/isolation/sign-in-tables.test.ts`, `packages/server/test/isolation/platform-api.test.ts`, `packages/server/test/contract/auth-routes.test.ts` |
| Client database role to platform and sign-in data | a bug or injected SQL in the client app reads every email address or forges a session or membership through the direct grants on schema `auth` (SPEC R30 asks for narrow functions) | none beyond no destructive verbs, hashed codes and the session-tenant rule | F-01 |
| Client database role to platform and sign-in data | the client role repaints any tenant's branding through `branding_set` | `INVALID_BRANDING` shape check only | F-02 |
| Role to record store | a member reads hidden fields or records outside the read condition, or writes read-only fields | access policy enforced only by the record store; hidden fields refused like unknown ones | `packages/permissions/test/contract/matrix.test.ts`, `packages/permissions/test/contract/enforce-read.test.ts`, `packages/permissions/test/contract/enforce-write.test.ts`, `packages/server/test/isolation/procedures.test.ts` |
| Draft to published configuration | a member without `customize` sees drafts; a preview asks for another tenant's draft | preview header only with feature `builder` and grant `customize`; draft store per tenant | `packages/server/test/procedures/builder.test.ts`, `packages/server/test/isolation/cross-cutting.test.ts` |
| Client app to admin app | staff-only code or procedures reach the client bundle or API | import rules, staff markers in the build, staff gate on every procedure | `packages/server-admin/test/coverage.test.ts`, `packages/server-admin/test/gate/gate.test.ts`, `packages/server/test/isolation/staff.test.ts` |
| Staff sign-in and roles (not in the inventory) | a client session, a session without the second factor or an expired one reaches the admin API; `support` exports, deletes or edits templates | own instance and secret, code plus authenticator, 12 hours; gate per permission (`support` refused with 403) | `packages/server-admin/test/auth/sign-in.test.ts`, `packages/server-admin/test/auth/expiry.test.ts`, `packages/server-admin/test/boundary/sessions.test.ts`, `packages/server-admin/test/boundary/audit.test.ts`, `packages/server/test/isolation/staff.test.ts` |
| Staff roles and self-escalation (not in the inventory) | a staff member gives themselves or others more than they hold, changes their own role, removes the last manager, or the seed widens an edited role | `staff.manage` on every role and user procedure; `exceeds_own_rights`, `owner_fixed`, `own_account` and `last_manager` refusals; one advisory lock (`lockStaffChanges`) and the editor's rights read fresh under it, also in `pnpm staff:owner`; a disable ends staff sessions and support access, a role change ends staff sessions, and a loss of `support.signin` ends support access; the seed only inserts missing roles | `packages/server-admin/test/staff-roles/rules.test.ts`, `packages/server-admin/test/staff-roles/roles.test.ts`, `packages/server-admin/test/staff-roles/users.test.ts`, `packages/server-admin/test/staff-roles/matrix.test.ts`, `packages/server-admin/test/staff-roles/gate.test.ts`, `packages/server-admin/test/staff-integration/owner-lock.test.ts`, `packages/server-admin/test/staff-integration/owner-commit.test.ts`, `packages/server-admin/test/staff-integration/role-reach.test.ts`, `tools/seed/platform.test.ts`, `tools/staff/test/owner.test.ts` |
| Hand-off and invitation tokens | a hand-off is reused, used after 60 s or on another tenant's host; an invitation of A is accepted on B | one-time hashed hand-off redeemed only on its tenant's host; invitation accepted only on its workspace's host | `packages/server/test/contract/session-handoff.test.ts`, `packages/server/test/handoff.test.ts`, `packages/server/test/isolation/cross-cutting.test.ts` |
| Hand-off and invitation tokens | a signed-in user who is not the recipient accepts an invitation whose id they learned | the library's own recipient check, untested | F-04 |
| Hand-off and invitation tokens | login CSRF: a victim opens the attacker's own hand-off link and is signed in as the attacker | 60 s, one use, own workspace only | F-06 |
| Support sessions (not in the inventory) | a support session outlives one hour, is unaudited, reaches another tenant or is started by a role without `support.signin` | `support` hand-off with the staff id, expiry one hour never extended, audit with both identities and the reason | `packages/server/test/support/support-signin.test.ts`, `packages/server-admin/test/support/start.test.ts`, `e2e/support.spec.ts` |
| Support sessions (not in the inventory) | staff change payment method, seats or cancel at Stripe from a support session, outside the audit | none | F-05 |
| Billing contact (not in the inventory) | a member who is not the billing contact opens the payment portal | `billing.portal` only for `billing_user_id` | `packages/server/test/billing/procedures.test.ts` |
| Webhook and cron routes | a forged or replayed payment event changes billing; anyone runs the scheduled jobs | Stripe signature check and once-only application; cron secret compared in constant time, refused when unset | `packages/server/test/billing/webhooks.test.ts`, `packages/server/test/background/cron-bearer.test.ts` |
| Admin cron route (track T02A) | anyone, or a signed-in staff member without the secret, runs the staff jobs through `/api/internal/cron` of the admin API; a leaked `CRON_SECRET` opens both cron routes, because the one value is shared by both projects | the route is opened by `CRON_SECRET` only (constant-time compare, 401 when it is wrong or unset), reads no cookie or session and is mounted before the gate; it only drains queue `staff` as `erp_admin` and answers counts; the secret is long and random (`docs/HUMAN_TODO.md`, item 5.4) and is changed in both projects together | `packages/server-admin/test/cron/cron.test.ts`, `packages/server/test/background/cron-bearer.test.ts` |
| Job queue role (track T02A) | a worker or an app role reads another tenant's rows through the queue, or the queue role (`erp_dispatch`) reads tenant, platform or staff tables | the queue carries identifiers only; a job reads its data in its own tenant under forced row-level security; `erp_dispatch` holds only schemas `jobs` and `pgboss`, owns nothing and cannot open a tenant database handle | `packages/db/test/jobs-roles.test.ts`, `packages/server/test/isolation/dispatch-role.test.ts`, `packages/server/test/isolation/jobs.test.ts` |
| Failure messages of jobs (track T02A) | the text of a job's error, which may hold a field value of the tenant, reaches `jobs.failures`, the queue's job row, a log line or the staff page | only the error's code is kept (`error message withheld`), also in the worker's and the drain's own log lines | `packages/jobs/test/run.test.ts`, `packages/jobs/test/worker.test.ts`, `packages/server/test/jobs/registry.test.ts` |
| Stored configuration and expressions as input | a tenant admin's filter or condition reaches SQL as code, names another tenant's or a hidden field, or is too deep | JSON compiled to SQL parameters, depth and size limits, no `eval`, unknown and hidden fields refused | `packages/records/test/contract/expr-sql.test.ts`, `packages/config/test/contract/format.test.ts`, `packages/server/test/isolation/cross-cutting.test.ts` |
| Block settings and record values to the page (not in the inventory) | Markdown, block settings or a stored value injects script or a `javascript:` link into the page | React text only, no HTML; Markdown links http, https and mailto only; a failing block shows a placeholder | `packages/blocks/test/layout/layout.test.tsx`, `packages/blocks/test/contract/boundary.test.tsx`, F-16 |
| Files | a file of B is read on A's host; a non-image or oversized file is stored | `/api/files/:id` of the host's tenant only, `nosniff`; PNG, JPEG, WebP by content, at most 512 kB | `packages/server/test/adapters/adapters.test.ts`, `packages/server/test/isolation/cross-cutting.test.ts` |
| Files | a future file kind is public on the tenant host without a session | the route serves every kind | F-14 |
| Logo upload (not in the inventory) | an upload stores script (SVG, HTML) or a huge file | no upload procedure exists yet; `storeFile` refuses other types, mismatched content and more than 512 kB | `packages/server/test/adapters/adapters.test.ts` |
| Export archives (not in the inventory) | someone other than staff `owner` exports a tenant; an export is not traceable | `tenants.export` needs the owner permission, streamed and not stored, audited | `packages/server-admin/test/export-delete/export-delete.test.ts`, `packages/server/test/isolation/staff.test.ts` |
| Emails with links | a link in an email points to another host or tenant | links built from the request's own origin; templates escape text | `packages/server/test/auth/emails.test.ts` |
| Emails with links | a tenant admin floods addresses with invitations from our sending domain | seat limit only, revoke and invite again is unlimited | F-11 |
| Sign-in codes (not in the inventory) | guessing a code; flooding an address with codes | six digits, three tries per code, hashed, short expiry | `packages/server/test/auth/sign-in.test.ts`, F-03 |
| Request size and query cost (not in the inventory) | a huge body, page size, filter depth or group count exhausts a function or the database | at most 200 rows per page and ids per `getMany`, expression depth and node limits, group limit of totals | `packages/records/test/contract/store-read.test.ts`, `packages/records/test/contract/store-totals.test.ts`, `packages/permissions/test/contract/enforce-read.test.ts`, F-09, F-10 |
| Headers (not in the inventory) | clickjacking of the client or admin app; script injection without a content security policy; requests from a sibling host | none | F-07, F-08 |
| Secrets in logs and error reports (not in the inventory) | error reports and logs carry email addresses, tokens or keys | Sentry only with `SENTRY_DSN`; no secret printed by design | F-12, F-13 |
| Database role at start (not in the inventory) | an API runs as a superuser, a `BYPASSRLS` role or the table owner | `assertSafeDbRole` at start; `/api/health` answers 503 | `packages/server-admin/test/boundary/startup.test.ts` |
| Browser data cache (not in the inventory) | record data outlives sign-out, a tenant switch or a permission change | data cache in memory only, cleared on all three | `packages/runtime/test/data/storage.test.tsx`, `packages/runtime/test/data/clear.test.tsx` |
| The service worker | `/api` answers or the start page are cached and shown to the next user | the worker caches the shell only, never `/api` | `e2e/pwa/pwa.spec.ts` |
| Nightly copies (track T01C) | a stolen job credential deletes or overwrites a copy | the `s3` driver never deletes (`DELETE_REFUSED`, nothing is sent) and refuses an existing key (`KEY_EXISTS`, and the conditional write); Object Lock `COMPLIANCE` until the retain-until date; the job's policy holds six actions and no delete action; old copies go by the bucket's lifecycle rules; `pnpm backup:live` must be refused both deletes | `tools/backup/test/s3.test.ts`, `tools/backup/test/store.test.ts`, `tools/backup/test/aws-files.test.ts`, `tools/backup/test/live.test.ts` |
| Nightly copies (track T01C) | the copy role `erp_backup`, which bypasses row-level security, is used outside the job, or a role that cannot read past row-level security makes a copy without tenant rows | its URL lives only in the job's secret `BACKUP_DATABASES`; the run stops with `BackupRoleError` before it writes a key when the role is neither a superuser nor `BYPASSRLS`, the restore check and the restore command refuse such a role as well | `tools/backup/test/run.test.ts`, `tools/backup/test/verify.test.ts`, `tools/backup/test/restore.test.ts` |
| Nightly copies (track T01C) | a damaged or incomplete copy is taken for a good one | a copy is complete only with its sidecar; size, sha256 and the row count of every table are compared at the restore check (monthly) and at every restore; no heartbeat after a failure, so the missed night raises the alert | `tools/backup/test/verify.test.ts`, `tools/backup/test/restore.test.ts`, `tools/backup/test/store.test.ts`, `tools/backup/test/heartbeat.test.ts` |
| Nightly copies (track T01C) | a restore or the emptying of the scratch database reaches a database that is being copied | a target equal to an entry of `BACKUP_DATABASES` is refused before any statement; the scratch database is emptied only when it has no table or holds its own marker, and a scratch URL equal to a source is refused before anything is sent | `tools/backup/test/restore.test.ts`, `tools/backup/test/verify.test.ts` |
| Nightly copies (track T01C) | a database URL, a password or a heartbeat address reaches an argument list, a log line or an error | the PostgreSQL client programs get the connection only through `PG*` variables; the temporary dump is mode 0600 in its own folder; every error is re-created with a message cleaned of URLs, passwords and heartbeat addresses, without cause or extra properties | `tools/backup/test/run.test.ts`, `tools/backup/test/heartbeat.test.ts`, `tools/backup/test/restore.test.ts`, `tools/backup/test/verify.test.ts`, `tools/backup/test/s3.test.ts` |
| Service credits | a staff member without `credits.manage` changes a figure, a credit, a hold or the schedule | the six write procedures name `credits.manage` and the gate refuses `support` (403) and a call without a session (401) before any handler runs; no audit row and no change are left by a refused call | `packages/server-admin/test/credits/permissions.test.ts`, `packages/server-admin/test/coverage.test.ts` |
| Service credits | a credit is paid twice by a repeat, a race or an expired idempotency key | the key `credit:<tenant id>:<YYYY-MM>`; a look-up of the customer's balance transactions before creating one; the per-month advisory lock held through the Stripe calls; the state guard (`applied` only `where state = 'computed'` and the amount sent) | `packages/server-admin/test/credits/apply.test.ts`, `packages/server-admin/test/credits/races.test.ts`, `packages/server-admin/test/credits/month.test.ts` |
| Service credits | tenant data reaches Stripe through a credit | only the tenant id, the month, the amount and the currency are sent (key, description, metadata); a failure is reported as a tenant id and a code, never a Stripe message | `packages/server-admin/test/credits/apply.test.ts` |
| Service credits | the Better Stack token leaks into an error, an answer or a log | `UptimeError` carries a code and the monitor id only, never the token or a response body | `packages/server-admin/test/credits/uptime.test.ts` |
| Service credits | the automatic path credits a held month or an unconfirmed figure | the run applies only from day 5 and skips a held month (it is still computed, and applied only once released); `applyCredits` itself refuses a held month (`month_held`) and one whose computation is not complete (`not_computed`) | `packages/server-admin/test/credits/run.test.ts`, `packages/server-admin/test/credits/month.test.ts` |
| Reference exchange rates (track T14R) | code running as the client role inserts plausible wrong rates for a day not stored yet, plants a row for a weekday the ECB did not publish (a holiday), which `fx_rates_on` then answers for that day, plants a rate low enough that the function then refuses the feed's real rates of the following days (see "What is accepted"), or sets the cursor `money.rates.fetch` to delay a fetch by an hour | `fx_rates_put` only inserts (`on conflict do nothing`, never an update or delete) and refuses the whole call for a malformed item, a weekend, future or more-than-120-days-back day, a currency not of three capital letters or `EUR`, a rate not above 0 and a rate more than 50 % off the latest earlier day at most 10 days before; the table `platform.fx_rates` has no grant to any app role, the two functions are `SECURITY DEFINER` with a fixed `search_path` and schema-qualified tables; the fetch job logs a feed rate that differs from a stored day (`fx.mismatch`) and leaves the row, and logs a day the function refuses (`fx.fetch_failed` with the day); a tenant's manual rate wins over the reference rate (T14E); `pnpm fx:load --replace <day>` (with `--allow-empty` for a holiday row) repairs a day as the migrator and `pnpm fx:load --history` inserts the days missed | `packages/db/test/platform/fx-rates.test.ts`, `packages/server/test/isolation/part-14.test.ts`, `packages/server/test/money/fx-path.test.ts` |
| Reference exchange rates (track T14R) | a hostile or hijacked answer to the rate adapter's download exhausts memory or leads the server elsewhere | 10 s for the whole download (the loader 120 s), at most 20 MB counted as read whatever `content-length` says, redirects only to the same scheme, host and port without user info and at most five, two regular expressions and no XML parser (no entity expansion), errors without user info, query or body | `packages/server/test/money/fx-adapter.test.ts`, `packages/server/test/money/fx-adapter-dodges.test.ts` |

## What is accepted

- F-01 and F-02: the owner decided on 7 December 2026 to fix both before launch, changing the
  frozen contract (`client-role.allow.json`, tenancy.md §1) (`docs/HUMAN_TODO.md` items 1.1 and
  1.2). Until those fixes land, tenancy.md §1 names the residual risk of the direct `auth`
  grants and its limits.
- F-06 and F-13 are low and follow from the GET redemption that tenancy.md §6.3 fixes; the owner
  accepted both as they are (`docs/DECISIONS.md`, `OWNER:` lines).
- Custom domains (R61) are built (S097), but three safety rules of the design (a pending request
  holds a name, an hourly check, deactivation after about 48 hours of failure) are not; they are
  added before launch (`docs/HUMAN_TODO.md` item 1.10).
- `support.start` takes no staff lock, so a request already in flight when a disable commits can still create one support hand-off (valid 60 s). Accepted until track T12G replaces the flow with its grant flow.
- Reference exchange rates (track T14R, design part 14 section 5 item 1): code running as the
  client role can still insert plausible wrong rates (within 50 % of the day before) into
  `platform.fx_rates` for a weekday not stored yet, plant a row for a weekday the ECB did not
  publish (a holiday, which `fx_rates_on` then answers for that day instead of the day before),
  and set the cursor `money.rates.fetch` to delay a fetch by an hour. It can never overwrite or
  delete a stored rate; a later feed rate that differs is logged `fx.mismatch`; a tenant's manual
  rate wins; and `pnpm fx:load --replace <day>` (with `--allow-empty` to remove a holiday row)
  repairs the day. The owner accepts this residual risk. One consequence is wider than the design
  names (found at the T14RS05 review, for the owner to weigh): a planted rate more than a third
  below the real one passes the 50 % rule, but the real rate of the next day is then more than
  50 % above it, so `fx_rates_put` refuses that whole feed day, every currency of it (logged
  `fx.fetch_failed` with the day and `INVALID_BATCH`), and each following day for as long as the
  planted day is the latest stored one of that currency: up to 10 days, longer when the code
  plants again. Until then every tenant's reference rates stay at the last stored day. The repair
  is `pnpm fx:load --replace <planted day>`, then `pnpm fx:load --history` for the days missed
  (`packages/server/test/money/fx-path.test.ts`, "the residual risk").
- Out of scope here: penetration testing of a deployed system (the owner decided on 7 December
  2026 that there is no paid penetration test; security review is done by independent Claude
  reviews, `docs/REQUIREMENTS.md` section 12), and the host's own protections (DDoS, TLS).
