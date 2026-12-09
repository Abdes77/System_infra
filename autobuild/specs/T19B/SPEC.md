# Spec of track T19B: staff scripts — authoring, approval, activation

Part 19 of `docs/plan/BUILD_ORDER.md`, the staff side of work group F18 of `docs/plan/ROADMAP.md`
(script versions, a second approval to publish, limits, an audit trail, kill switches, the tenant's
contract switch). The design is `docs/design/part-19.md`: sections 2.13 to 2.21, 4.2, 5, 7, 8 and
10. Decision records 018 and 027. Step ids `T19BS01` to `T19BS13`. No migration (repair numbers
`1920` to `1929`); no online step. Branch `claude/final-build-t19b`.

## Where the track starts

Needs **T19A** (the script tables, `@erp/script-sandbox` with `compileScript`, `sandboxFromEnv`,
`deploymentName`, the local stand-in), **T12H** (and through it T12A staff roles as rows, T12G
logged staff access, T11E and T11F, T05 staff passkeys and authenticator, T02A the staff worker and the
admin cron route), **T08A** (`tenant.integration_connections`) and **T08C** (`coverIssues` in
`@erp/permissions`; part 12's T12D may have replaced its body, keeping the name and result).

What is true in the code when this track starts (read it first; where a name differs, the code is
right and the planner maps it):

- Staff permissions: `STAFF_PERMISSIONS` in `packages/api-contract-admin/src/roles.ts`; roles are
  rows of `staff.roles`, read by `tableRolePermissions()`; `owner` holds every name by definition
  (part 12 2.2), so a new permission needs a migration only for another seeded role.
- No access grants (owner, 9 December 2026: staff need no customer permission): where design part
  19 names the caller's grant and its member, read the member the staff author names, checked on
  the platform (`isTenantMember`, `packages/server-admin/src/auth/members.ts`).
- After T12H the staff API's request handlers reach no tenant database; only the tick modules may
  name the role `'ops'` (check `ops-role`); the staff worker `apps/admin/server/worker.ts` and the
  admin cron route run the ticks.
- The staff gate (`packages/server-admin/src/gate.ts`), `READ_ONLY_PROCEDURES`
  (`packages/server-admin/src/audit.ts`), `platform.staff_audit`; the staff sign-in helpers in
  `packages/server-admin/src/auth/` (`totp.ts`, `secondFactorKey`, verification values).
- T11D's `defineAlertRule` and `raiseAlert` (`packages/server-admin/src/fleet/`).
- Part 11 says staff page components live in `packages/blocks-staff`; T19S later makes them
  console blocks.

## Requirements

- **Q19.20 Permissions and the store.** `scripts.read`, `scripts.write`, `scripts.publish`,
  `scripts.policy` join `STAFF_PERMISSIONS` (`owner` holds them; `support` none). Catalog labels and
  descriptions for the staff role editor. `packages/server-admin/src/scripts/store.ts` holds every
  statement on the script tables (as `erp_admin`, platform only). `deleteTenant` also removes the
  tenant's `script_operations` rows.
- **Q19.21 The life of a version.** Pure rules in `packages/server-admin/src/scripts/rules.ts`
  (design 2.13): the allowed transitions (`draft` → `submitted` → `approved` → `active` →
  `superseded`; `refused`, `withdrawn`), at most one open version per script (the unique index
  backs it), `validLimits(limits, canRaise)` (`limits_need_publish` above the defaults without
  `scripts.publish`, `limit_too_high` above the ceilings), `canApprove({ authorId, approverId,
  twoPerson, steppedUp })`. Unit tests cover every transition and refusal.
- **Q19.22 Step-up.** `staff.stepUp({ code })` with the permission `staff.me` has on `main`:
  checks the authenticator code of the signed-in staff member, at most 5 tries in 15 minutes
  (`rate_limited`), writes the verification value `staff-step-up-<session id>` valid 300 seconds;
  `assertStaffStepUp(session)` consumes it once. In `packages/server-admin/src/auth/step-up.ts`.
  Tests: a wrong code; the sixth try; use after 300 s; second use.
- **Q19.23 Authoring.** `scripts.list`, `get`, `create`, `update`, `versionGet`, `draftSave`,
  `draftDiscard`, `restore` exactly as design 4.2 (inputs, outputs, refusals). `draftSave` compiles
  with `compileScript` and stores `compiled`, `sha256` and `diagnostics`; a source that does not
  compile is saved with `compiled` null. `versionGet` returns `activeSource` for the diff. No staff
  audit row holds source text or test input (the version id and sha256 stand for them).
- **Q19.24 Submit, withdraw, reject.** `scripts.submit` needs a compiled version, a role key and a
  `memberId`, an active member of the script's tenant whose rights bound the role (`not_member`;
  in place of design 4.2's write grant and `grant_required`, owner 9 December 2026: no grants),
  and refuses when the tenant is blocked (`scripts_blocked`); it records `member_id` and
  `submitted_at`. `scripts.withdraw` returns it to `draft`. `scripts.reject` sets
  `refused` with code `rejected` and the reason.
- **Q19.25 Approval.** `scripts.approve` (design 2.14): two-person mode is set when two active
  staff users hold `scripts.publish` (`script_settings.two_person_since`, never cleared); in it, an
  author approving their own version is `same_person` even after a step-up; outside it, approval
  needs a consumed step-up (`step_up_required`) and sets `approval = 'step_up'` and `flagged`;
  otherwise `approval = 'second_staff'`. It queues an `activate` operation and returns its id. The
  staff audit row names the mode and the flag.
- **Q19.26 The script tick.** `packages/server-admin/src/scripts/tick.ts`: `runScriptTick({
  budgetMs, now })` claims due operations with `for update skip locked`, a 60-second lease and at
  most 3 attempts (then `failed` with the last code); `defineScriptOperation(kind, handler)`;
  `test` without a handler fails with `not_available`. The staff worker runs it every 5 seconds,
  the admin cron route once a minute; the `ops-role` check allows `'ops'` in
  `packages/server-admin/src/scripts/`. Tests with two concurrent ticks claim each operation once.
- **Q19.27 Activation checks.** `activate.ts`, phase `check` (design 2.16), with the tenant
  database opened as `'ops'`: the tenant is active and not blocked; the declared role exists in the
  published configuration (`role_gone`); the named member is still an active member of the
  tenant (`member_gone`, in place of design 2.16's `grant_invalid`; no grants, owner 9 December
  2026); `coverIssues(member, role)` is empty for that member (`run_as_exceeds`, issues in `refused_detail`); every named connection
  exists and is active (`connection_missing`, `connection_disabled`); records `role_id`,
  `role_hash` (hex sha256 of `canonicalJson` of the role body) and each connection's host. A failed
  check sets the version `refused` and never deploys.
- **Q19.28 Activation effects.** Phases `deploy` (`sandbox.deploy(deploymentName(versionId), js)`,
  a `script_deployments` row), `audit` (one `commitChange` in the tenant: action `script.publish`,
  object `{ kind: 'script', id }`, actor with the approver's staff id and request id
  `script-op:<operation id>`, detail of design 2.18, event `script.published`), `activate`
  (platform: the version `active`, the previous one `superseded`, `scripts.active_version_id`).
  The phase is kept in `cursor.phase`, so a tick that dies in the middle resumes at the phase and
  writes the audit row once. Tests: each phase interrupted and resumed; a sandbox failure retried.
- **Q19.29 Switches.** `scripts.kill` (reason 10 to 500 characters), `scripts.revive` (needs a
  consumed step-up), `scripts.policyGet`, `scripts.policySet` (design 2.19), each queuing a
  `notice` operation whose handler writes `script.kill`, `script.revive` or `script.policy` in the
  tenant through `commitChange`.
- **Q19.30 Deployment sweep.** Once an hour the tick calls `sandbox.remove` for every live
  deployment whose version is not active and was superseded, refused or withdrawn more than 7 days
  ago (drafts tested more than 7 days ago too), or whose tenant no longer exists, and sets
  `removed_at`. A failure leaves the row for the next hour.
- **Q19.31 Alerts and the review list.** Alert rules `script_activation_failed` (warning; one per
  refused activation of the last 24 hours; resolved when none) and `script_role_changed` (warning;
  from the meter T19C adds; the rule returns nothing while the meter does not exist); catalog text
  `admin:alerts.<code>.*`. `scripts.flagged` and `pnpm scripts:flagged` (`tools/scripts/flagged.mjs`:
  every flagged publish with author, time and the diff against the previous active version; exit 0;
  tested on the test database).
- **Q19.32 Guarded-publish suite and the staff matrix.** `packages/server-admin/test/scripts/`:
  every refusal of Q19.23 to Q19.29 and the cases of design section 5 ("Guarded publish"); part 12's
  staff matrix and `coverage.test.ts` include every new procedure against `owner`, `support` and a
  custom role.
- **Q19.33 Screens.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: As design 4.2: Scripts, Script, Version (editor with line numbers and
  diagnostics, Save, Submit, Withdraw, Test run with its result read from `scripts.operation`,
  the review view with the diff, role, connections with hosts, limits, Approve, Reject, the
  step-up dialog), Flagged publishes, the tenant page's Scripts tab. Routes in
  `apps/admin/src/routes/scripts/`, components in `packages/blocks-staff/src/console/scripts/`,
  text in `admin:scripts.*` and `admin:stepUp.*`, `start`/`end` only, in the accessibility scan.
  Until T19C merges, "Test run" shows the operation's `not_available`.
  `e2e/admin/scripts.spec.ts`: create a script for `acme`, save a draft with a compile error and
  see it, fix it, submit naming a member, approve with a step-up code, see the activation
  refused for a role wider than that member, then accepted for a covered role, and the
  version `active` and flagged.
- **Q19.34 Documents.** Added lines only: `docs/ARCHITECTURE.md` section 13 (the scripts group,
  the permissions, the tick, approval), `docs/HOWTO.md` ("Publish a script"; "Review flagged
  publishes"), `docs/RUNBOOK.md` (kill a script; block a tenant; a stuck operation),
  `docs/HUMAN_TODO.md` (design section 8, items 5 and 7), `docs/THREAT_MODEL.md` (guarded publish;
  step-up; the tick's reach).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| Guarded publish | every case of Q19.32 passes | `pnpm test packages/server-admin/test/scripts` |
| Staff matrix | every procedure × three roles as expected | `pnpm test packages/server-admin/test/staff-roles packages/server-admin/test/coverage.test.ts` |
| KA browser suite, KB accessibility | 100 % pass, none skipped; 0 serious findings | `pnpm test:e2e`, `pnpm test:a11y` |
| K1, K2 | not worse than at the start | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K7 | not worse | `pnpm kpi:k7` |

## What changes for people using the app

Tenants: nothing visible until staff activate a script for them; then an audit row
`script.publish`. Staff with the new permissions see Scripts in the console, publish through
approval or a fresh authenticator code, and can stop a script or all scripts of a tenant.

## Frozen clauses changed

None. A step that finds a frozen pin it must change records it in `docs/DECISIONS.md` with
`pnpm contract:record` and names it in its report.

## Out of scope

Running scripts, the run token, the workflow step, data sources, the tenant's Scripts page and the
`test` operation's handler (T19C); the console layout (T19S); a passkey step-up (design 2.15); AI
drafting.

## Decisions taken by default

- A rollback is a new draft through approval (2.13).
- One guarded act: approving a version; two-person mode is sticky (2.14).
- Step-up is a fresh authenticator code, used once, valid 5 minutes (2.15).
- The author's rights are checked through the member they name at submit (no grants, owner
  9 December 2026); a changed role pauses the script (2.16).
- Script operations have their own table and tick (2.17).
- No email to the tenant; audit rows (2.18).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T19BS11 | Admin script screens (design 4.2): Scripts, Script, Version (editor with line numbers and diagnostics, Save, Submit, Withdraw, Test run with its result, review view with diff, role, connections with hosts, limits, Approve, Reject, the step-up dialog), Flagged publishes, the tenant page's Scripts tab; routes in `apps/admin/src/routes/scripts/`; `e2e/admin/scripts.spec.ts`; accessibility scan | admin `scripts.list`, `scripts.read`, `scripts.write`, `scripts.submit`, `scripts.withdraw`, `scripts.approve`, `scripts.reject`, `scripts.publish`, `scripts.kill`, `scripts.revive`, `scripts.flagged`, `scripts.operation`, `scripts.policyGet`, `scripts.policySet` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T19BS12 → T19BS11, T19BS13 → T19BS12, T19BS14 → T19BS13; removed: T19BS11.

## Step outline

"Fable" is the independent review of a change to tenant isolation, sign-in or permissions (`fable`
at `high`); "opus" a standard review (`opus` at `high`). No step is built by Fable.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T19BS01 | Permissions and store | build | the four permissions with catalog labels, `scripts/store.ts`, the `deleteTenant` line. Proven by `pnpm test packages/server-admin`, `pnpm check` | sonnet, high | opus | Q19.20 |
| T19BS02 | Version rules | build | `scripts/rules.ts`, `test/scripts/rules.test.ts`. Proven by the test | opus, high | Fable | Q19.21 |
| T19BS03 | Step-up | build | `auth/step-up.ts`, `staff.stepUp` contract and handler, tests. Proven by `pnpm test packages/server-admin/test/scripts/step-up.test.ts` | opus, high | Fable | Q19.22 |
| T19BS04 | Authoring procedures | build | contract group `scripts` (authoring members), `procedures/scripts.ts`, read-only list, tests. Proven by `pnpm test packages/server-admin/test/scripts/procedures.test.ts` | opus, medium | opus | Q19.23 |
| T19BS05 | Submit and approve | build | `submit`, `withdraw`, `approve`, `reject`, two-person mode, flags, tests. Proven by `pnpm test packages/server-admin/test/scripts/approve.test.ts` | opus, high | Fable | Q19.24, Q19.25 |
| T19BS06 | Script tick | build | `scripts/tick.ts`, `defineScriptOperation`, worker and cron wiring, `ops-role` allowance, tests. Proven by `pnpm test packages/server-admin/test/scripts/tick.test.ts`, `pnpm check` | opus, high | Fable | Q19.26 |
| T19BS07 | Activation | build | `scripts/activate.ts` (four phases), tests with the local stand-in. Proven by `pnpm test packages/server-admin/test/scripts/activate.test.ts` | opus, high | Fable | Q19.27, Q19.28 |
| T19BS08 | Switches and notices | build | `kill`, `revive`, `policyGet`, `policySet`, `scripts/notice.ts`, tests. Proven by `pnpm test packages/server-admin/test/scripts` | opus, medium | opus | Q19.29 |
| T19BS09 | Sweep, alerts, review list | build | the hourly sweep, two alert rules, `scripts.flagged`, `tools/scripts/flagged.mjs` and its script, tests. Proven by `pnpm test packages/server-admin/test/scripts tools/scripts` | sonnet, high | opus | Q19.30, Q19.31 |
| T19BS10 | Guarded-publish suite and matrix | test | the consolidated suite, matrix and coverage lines. Proven by the KPI commands above | sonnet, high | opus | Q19.32 |
| T19BS11 | Integration | integrate | the whole staff flow from creation to an active, flagged version and a kill, on the local stack; repairs left by the reviews of S02, S03, S05, S06, S07. Proven by `pnpm verify`, `pnpm test:e2e` | opus, medium | Fable | Q19.20 to Q19.33 |
| T19BS12 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2 --strict`; the guarded-publish suite added to `tools/accept/suites.json`; `node tools/accept/run.mjs --floor --raise` | sonnet, medium | none | all |
| T19BS13 | Documents | docs | the added lines of Q19.34 | sonnet, medium | sonnet | Q19.34 |

Order: S01; S02 after S01; S03 at any time; S04 after S01 and S02; S05 after S03 and S04; S06 after
S01; S07 after S05 and S06; S08 after S06; S09 after S07 and S08; S10 after S09; S11 after all; then S12, S13. Fable reviews: S02, S03, S05, S06, S07, S11 (six).
