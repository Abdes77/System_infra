# Independent review: merge of `main` into `claude/final-build-t01a`

Reviewed: merge commit `f2f602e` (parents `24f9862` T01A, `b544253` main; merge base `bf30cf9`)
and the repair commits `5665c2f`, `ccbbe00`, `ae2ef0d`, `0377523`. The reviewer did not make the
merge and did not see the work. Date: 2026-12-09.

## Verdict

The merge keeps both sides. No change to sign-in, tenant isolation or permissions was dropped or
weakened, and no test was weakened. Two things were repaired and one step of rule 8 was done:

1. **Repaired (metering, not security).** The emails of the T01A outbox handlers
   (`staff_access.started`, `domains.expired`, `domains.failing`, `domains.deactivated`) were sent
   without their tenant, so they were not counted as the tenant's `emails_sent`. `main` asks every
   caller of `sendEmail` that knows its tenant to pass it (`docs/design/part-11.md` 2.19; section 4
   names "the staff-access email ... when merged"). Both handlers now pass `event.tenantId`.
   Tests that fail without it: `packages/server/test/staff-access/outbox-email.test.ts` ("mails the
   admins through the cron route": expected 5 to be 6) and
   `packages/server/test/custom-domains-safety.test.ts` ("email the admins of the tenant": expected
   5 to be 30).
2. **Repaired (a weak isolation case).** The job case `tenant job on.staff_access.started`
   (`packages/server/test/isolation-jobs/staff-access.ts`) passed with a handler that took the
   tenant from the payload: with `tenantAdmins(payload.tenantId ?? event.tenantId)` in
   `staffAccessStarted` the suite stayed green, because no event of the case carried a tenant id
   (the three `on.domains.*` cases did fail with the same change). It also allowed every run to
   end `again` or `failed`, so a handler that mailed nothing passed. The case now writes three
   more events that carry B's and C's tenant id beside the row id, and `produced` throws unless
   A's owner got the three mails of A's own row. Shown by changing the handler: the admins taken
   from the payload, and the row read in the tenant the payload names, each fail the case now.
3. **Rule 8 step that was missing.** The floor of `test:a11y` stayed at `main`'s 17 and its
   recorded entry was `main`'s; the merged tree has 19 accessibility tests (T01A's "read-only
   workspace" test among them). Ran `pnpm accept:run --only test:a11y` (19 passed) and
   `node tools/accept/run.mjs --floor --raise` (17 -> 19).

## What was checked, and the finding for each

**Method.** `git merge-tree --write-tree f2f602e^1 f2f602e^2` rebuilds the automatic merge: 41
files had conflicts, and the merge commit differs from that tree in exactly those 41 files, so no
change was made outside a conflict. Each of the 41 resolutions was read (`git diff <tree> f2f602e`).
Of the 62 files both sides changed, only `autobuild/kpi.json` and `docs/acceptance/suites.json`
equal one side (main's, as rules 5 and 8 ask); `0377523` then measured K1 and K2 and ran T01A's
suites again.

**Nothing of T01A dropped.**
- Keyed sign-in functions: `packages/server/src/auth/instance.ts` keeps `functionAdapter()`,
  `verification.disableCleanup`, the sweep of expired codes, the session `host`, and
  `refuseForeignInvitation` with the session-tenant check and the billing stage. Only
  `invitationOrigin` went (see the invitation link below); `invitationMessage` is no longer
  imported there because `main` moved the email into a job.
- No grant on schema `auth` for `erp_client`: no migration of `main` (`platform/11xx`, `12xx`,
  `14xx`, `tenant/02xx`, `1200`) names `auth`; `docs/contracts/tenancy.md` §1.4 keeps "none on
  `auth`" and adds `main`'s `jobs` grants; `packages/db/test/client-role.extras.json` is the union
  (the duplicate `tenant.search_index` line of `main` removed). Direct SQL on `auth` tables exists
  only in `packages/server-admin` (role `erp_admin`) and `tools/domains/backfill.ts` (migrator).
- `branding_set` staff only: called only by `tools/seed/index.mjs` as `admin`; CF-1 expects
  exactly `branding_set` and `signup_create_staff` closed to the client.
- Read-only billing stage: `main` added only the `org.*` procedures; `ccbbe00` classifies them
  (`unitsList`, `groupsList`, `membershipGet` read; the four saves change), which is right for
  what `packages/server/src/procedures/org.ts` does. `matrix.test.ts` gained three names in its
  read list and lost nothing.
- Tenant domain and reserved names: `resolve-tenant.ts`, `isReservedSubdomain`, `normaliseHost`
  exported beside `main`'s `pingDb`; `tenants.create` keeps `isReservedSubdomain`; `ae2ef0d`
  moved `main`'s five browser specs to `tenantHost()`, and no spec names a workspace under
  `APP_DOMAIN` any more.
- `staff_access` row before the session: `routes/handoff.ts` untouched by `main`; its event goes
  through `commitChange`, so it has its pointer in `jobs.due`.
- Custom-domain safety: `domainRecheckJob` stays in the cron `jobs`; the four `domain_*` functions
  and `DOMAIN_NOT_FOUND` are kept beside `fx_rates_*` and `UNKNOWN_PROVIDER`.
- CI deploy job: `.github/workflows/ci.yml` has `verify`, `e2e`, `migrate`, `deploy` with `main`'s
  triggers (pull requests, pushes to `main`); `tools/checks/ci-workflow.mjs` keeps both rule sets;
  the fixtures changed in `ccbbe00` only so that each fails for its own reason.
- Domain-settings refusal: in both apps the refusal middleware is mounted before `main`'s new
  routes (the admin `/api/internal/cron`, the health ping), so "every route answers 503" holds.

**Nothing of `main` dropped in the same files.** The job queue (`registerServerJobs`, the drain in
`routes/cron.ts`), `fxFetchJob` and `recordIndexFillJob` in the cron `jobs`, the health ping, the
`emails_sent` tenant on the sign-in code, `findMember`'s exact-id check, the org pages and routes
of the client app, the i18n and email catalog entries are all present.

**The invitation link (`auth.invitation.email`).** The link is built in
`packages/server/src/jobs/invitation-email.ts` from the hostname stored with the organization,
only when it is a bare hostname and `resolveTenant(host)` answers this tenant, active; otherwise
the job fails with `no_host` and mails nothing. So the link names an address that resolves to the
invited tenant at that moment, or there is no mail; a stored host of another tenant is refused
(`main`'s `background/invitation-email.test.ts`), and the host of the inviter's call no longer
matters (`procedures/invitation-link.test.ts`: another tenant's host, `evil.example`, a suffix
trick and no host all give the workspace's own origin). The invitation and the organization are
read through keyed functions (`auth_invitation_get`, `auth_organization_get`, `auth_user_get`),
and an invitation of another organization is never read further. The change of the test's last
case from "`app.<APP_DOMAIN>`" to "the workspace's origin" follows the new behaviour and is
stricter. Note: a workspace whose stored hostname no longer resolves (a tenant domain moved
without `tools/domains/backfill.ts`) gets no invitation mail and a row in `jobs.failures`.

**T01A's outbox handlers as jobs.** `outboxJob` is no longer in the cron `jobs` (as on `main`;
running both would deliver twice). Every entry of `outboxHandlers` becomes the job `on.<key>`
(`registerOutboxHandlers`); the tenant of a run comes only from the queue job's data
(`packages/jobs/src/run.ts`), the event is read inside that tenant, and the handlers read through
`getTenantDb(event.tenantId)`, `listTenantMembers` and `tenantAdmins` of that tenant.

**The isolation cases of those jobs.** Run with a probe: A's owner receives the staff-access mail
and three mails per domain topic, B's and C's owners nothing after the case starts. With the
handlers changed to take the tenant from the payload, the three domain cases failed ("what the job
produced holds B's data"), the staff-access case did not: repaired as said above. K1 counts 5 of
5 jobs.

**Migration `platform/1499_money_fx_rates_search_path.sql`.** Two `alter function ... set
search_path = pg_catalog, platform, pg_temp` with schema-qualified argument types
(`pg_catalog.text, pg_catalog.jsonb`; `pg_catalog.text, pg_catalog.date`). Additive: no body,
owner or grant changes. CF-1 enumerates every function of `platform_api` and `platform` from the
catalog, so it would fail without it. The number 1499 is right: it depends on 1400 and 1401, so it
cannot sit in part 1's range (rule 1). The only security definer functions `main` brought are
these two. `fx-rates.test.ts` was changed to expect the stricter setting. One hazard for the chain
session: a later part-14 migration (1402 to 1498) that re-creates one of these functions with
`create or replace ... set search_path = pg_catalog, platform` would be applied before 1499 on a
new database (tests stay green) but after it on a database that already has 1499 (the setting is
lost). Such a migration must set `pg_temp` last itself.

**`kpi:k2` time limit 600 -> 390 s.** A shorter limit is stricter, not weaker; `pnpm kpi:k2` took
5.5 s in its recorded run and 6.7 s here. The bound of 16,200 s in
`tools/accept/test/accept.test.ts` and `MAX_EXTRAS_TOTAL_SECONDS` is unchanged; the list now adds
up to exactly 16,200 s, so the next suite a track adds needs room again.

**No test weakened.** Test changes of the merge and the repairs: unions of both sides'
expectations; `fx-rates.test.ts` (stricter setting); `invitation-link.test.ts` (runs the job,
stricter last case); `matrix.test.ts` (three more reads); `client-functions.test.ts` (two more
functions, with calls). The frozen contract: `docs/contracts/tenancy.md` is the only file both
sides changed; the manifest hash matches the file and the merge record line is the last line of
`docs/DECISIONS.md`. `node tools/checks/frozen.mjs --reviewed` and
`node tools/checks/e2e-gate.mjs --reviewed` pass.

## Left as it is (for the chain session)

- The 1499 ordering hazard above.
- The browser test "a read-only workspace ..." logs `PageView must be used inside AppRuntime` once
  when the workspace becomes shut while a page is open (`apps/client/src/views/shell.tsx` renders
  the outlet in the locked layout for one render before it navigates to `/billing`). It is caught
  by the route's error boundary, the test passes, and `main` did not change that code: older than
  the merge, not repaired here.
- `packages/db/migrations/platform/1401_money_fx_rates_qualified_types.sql` still says in a
  comment that §3 of the tenancy contract fixes `pg_catalog, platform`; an applied migration is
  not edited.

## Commands

- `git show --cc f2f602e`, `git merge-tree --write-tree f2f602e^1 f2f602e^2`, `git diff <tree> f2f602e`,
  `git show 5665c2f ccbbe00 ae2ef0d 0377523`
- `pnpm verify` before any change: exit 0 (426 files, 19,102 tests)
- `pnpm vitest run packages/server/test/isolation/jobs.test.ts` with the handlers changed (three
  runs), then restored
- `pnpm vitest run packages/server/test/staff-access/outbox-email.test.ts packages/server/test/custom-domains-safety.test.ts`
  without the repair (2 failed) and with it (passed)
- `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`: ok
- `pnpm accept:run --only test:a11y`: pass, 19 passed; `node tools/accept/run.mjs --floor --raise`
- After the changes: `pnpm verify`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`: exit 0 each
  (results below)

## Files changed by this review

- `packages/server/src/staff-access.ts`, `packages/server/src/domain-events.ts`: `tenantId` on the
  message
- `packages/server/test/staff-access/outbox-email.test.ts`,
  `packages/server/test/custom-domains-safety.test.ts`: `emails_sent` asserted
- `packages/server/test/isolation-jobs/staff-access.ts`: three more events, the control
- `tools/accept/suites.json` (`test:a11y` floor 19), `docs/acceptance/suites.json` (its entry)
- `docs/ARCHITECTURE.md` (section 5, the T01A handlers), `docs/DECISIONS.md` (one T01A line)
- this report

## Results after the changes

- `pnpm verify`: exit 0 (426 test files passed, 8 skipped; 19,102 tests passed, 15 skipped), run
  again on the tree of the commit.
- `pnpm kpi:k1 --gate`: exit 0. K1: 0 leaks (711 cases, 0 failed; tenant tables covered 18 of 18;
  tenant procedures covered 43 of 43; tenant jobs covered 5 of 5).
- `pnpm kpi:k2 --gate`: exit 0 in 6.7 s. K2: 100% (737 of 737 matrix cases pass, 0 fail).
- `autobuild/kpi.json` and `docs/KPI_LOG.md` did not change: the readings are those of `0377523`.
- No server was left running.
