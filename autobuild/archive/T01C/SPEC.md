# Spec of track T01C: launch items, plan extras, tax, nightly copies, recovery

Part 1 of `docs/plan/BUILD_ORDER.md`, third of three tracks. It does `docs/HUMAN_TODO.md` items
1.5, 1.6, 1.9 and 1.12, and what is code or a written procedure of items 12.9 and 12.12. The
design is `docs/design/part-01.md` (sections 2.4, 2.6, 2.9, 2.12, 4.3 and 4.8 hold the exact
names) and this spec points at them. Step ids are `T01CS01` to `T01CS08`. The track adds no
migration and no online step.

## Where the track starts

The MVP is built. This track needs no other track and starts at once, **before track T00 is
merged**. So it may not use anything T00 adds: no `--gate` on a KPI command, no
`pnpm accept:run --only` or `--strict`, no `frozen:reviewed` suite, no
`node tools/checks/findings.mjs --closed <chain step id>`, no job `e2e` in the workflow. It
changes no frozen contract file (`packages/*/test/contract/**`, `docs/contracts/*.md`) and no
file under `.github/workflows/`.

Known state of the suites without T00 (`autobuild/audit/health-run.md`): `pnpm verify` passes;
`pnpm test:e2e` has 4 failing tests and `pnpm test:a11y` 4, all with one cause, the search box
of the top bar. They are T00's to repair, not this track's (`autobuild/CHAIN.md`, rule 7). When
`main` with T00 is merged into this branch before it closes, the whole browser suite must pass.

**This track does not depend on T01A or T01B, and must not assume either is merged.**

- T01A moves workspaces to `TENANT_DOMAIN`, adds the billing stage and replaces the sign-in
  adapter. Code and tests here use `APP_DOMAIN` and the helpers as they are today.
- T01A also changes `packages/server/src/routes/health.ts` (a new 503 reason) and adds lines
  to `docs/RUNBOOK.md` and `docs/HUMAN_TODO.md`. A conflict when `main` is merged is resolved
  by keeping both sides.
- T01B adds the record index; nothing here touches the record store.

No account exists (AWS, uptime service, Stripe, a second database host). Everything is built
against stand-ins; the live steps become lines in `docs/HUMAN_TODO.md`.

## Requirements

- **Q1.5 The key `staff` exists and plan `standard` holds the six extras (items 1.5, 1.6).**
  `FEATURES` (`packages/config/src/features.ts`) has `staff`; no plan has it and no code reads
  it. `STANDARD_PLAN.features` in `tools/seed/platform.mjs` is `core`, `builder`,
  `editor.visual`, `records.csv`, `ai.chat`, `domains.custom`, `records.pdf`,
  `records.search`. `pnpm seed:platform` gives the plan exactly these on a fresh database and
  on one seeded before. A test that relied on plan `standard` lacking an extra gets a plan
  fixture of its own; no test is weakened.
- **Q1.7 Checkout calculates tax (item 1.9).** Every Checkout session built by
  `checkoutParams` (`packages/server/src/billing/checkout.ts`) carries
  `automatic_tax: { enabled: true }`, `tax_id_collection: { enabled: true }`,
  `billing_address_collection: 'required'` and, when a customer is passed,
  `customer_update: { address: 'auto', name: 'auto' }`. There is no switch.
  `tools/stripe-mock` keeps the fields, refuses automatic tax without a way to get an address,
  and returns `total_details.amount_tax`. The seat and signup suites pass against it.
  `packages/server/test/live/stripe.live.test.ts` expects a tax line and creates its price
  with `tax_behavior: 'exclusive'`.
- **Q1.10 Every database is copied every night (item 1.12).** `pnpm backup:run`
  (`tools/backup/run.mjs`) writes one copy per database of `BACKUP_DATABASES` to the store
  (`tools/backup/store.mjs`, drivers `file` and `s3`): `pg_dump` in custom format inside one
  exported snapshot, with a sidecar `<key>.json` holding size, sha256, PostgreSQL version and
  the row count of every table taken in the same snapshot. Keys:
  `<name>/daily/<YYYY-MM-DD>.dump` and, on the first of a month,
  `<name>/monthly/<YYYY-MM>.dump`. The store refuses to overwrite a key and to delete one
  before its retention date (30 days daily, 93 days monthly); the `s3` driver sets Object Lock
  retention and the Standard-IA class and never deletes. A role that cannot read past
  row-level security stops the run with a clear message. `BACKUP_HEARTBEAT_URL` is called
  only after every database succeeded; any failure exits 1 without the call.
  `pnpm backup:verify` (`tools/backup/verify.mjs`) restores the latest copy of each database
  into `BACKUP_SCRATCH_URL`, fails on a checksum or row-count difference, and calls
  `BACKUP_VERIFY_HEARTBEAT_URL` on success. `tools/backup/Dockerfile` and
  `tools/backup/aws/backup.yml` describe the job, its schedule (nightly; verify monthly), the
  bucket in `eu-north-1` with Object Lock and lifecycle rules, and credentials without delete
  rights. `pnpm backup:live` (`tools/backup/live.mjs`) is the live check: write a copy, read
  it back, be refused when deleting it.
- **Q1.11 The platform can come back at another host (items 1.12, 12.9).** `docs/RUNBOOK.md`
  gains "Come back at another host from the nightly copy" (a PostgreSQL 16 database at another
  EU host, the roles, `pnpm backup:restore --to <url> [--date YYYY-MM-DD]`, the variables of
  both hosting projects, redeploy next to the database, the scheduled call follows, no DNS
  change) and "Timed restore on the hosted database". `pnpm rehearse:recovery --log`
  (`tools/rehearse/recovery.mjs`) runs the first locally: seed, copy to the `file` store,
  restore into a second database, start the API in-process against it, sign in a seeded user
  and read a record; it compares every table's row count and writes the time into
  `docs/KPI_LOG.md`. `pnpm rehearse:hosted-restore --url <restored> --started <time> [--log]`
  (`tools/rehearse/hosted-restore.mjs`) checks a restored copy (migrations complete, tenants
  present, every table readable) and logs the time since `--started`.
- **Q1.14 Uptime can be measured from outside (item 12.12).** `/api/health` of both apps runs
  `select 1` on every call and answers 503 `database-unavailable` when it fails; the role
  check stays cached. `tools/uptime/monitors.json` lists the two health checks (30 s), the
  heartbeats `nightly-copy` (24 h, 3 h grace) and `restore-check` (32 days) and the status
  page `status.<domain>`. `docs/RUNBOOK.md` gains "Uptime from outside".

**Written from memory, to be checked.** The Stripe parameters of Q1.7, the S3 Object Lock and
storage-class settings and the CloudFormation file of Q1.10, the rule that the copy role needs
`BYPASSRLS` and whether Neon grants it, and the heartbeat addresses of the uptime service were
written without the vendors' documentation. The builder of each step checks the vendor's
documentation if it can be reached and corrects the code. If it cannot be reached, the
stand-in stays as designed, and the step adds a line to `docs/HUMAN_TODO.md` naming what is
unverified and the live check that settles it (`pnpm test:live stripe`, `pnpm backup:live`).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KF recovery rehearsal | restored copy equals the source in every table; sign-in works; time recorded | `pnpm rehearse:recovery --log` |
| KH backup suite | every case passes: retention keys, refusal of overwrite and early deletion, a damaged copy fails the check, heartbeat only on success | `pnpm test tools/backup/test` |
| Restore rehearsal of the MVP | still passes | `pnpm rehearse:restore` |
| Browser suite | the specs this track touches pass (`e2e/seats.spec.ts`, `e2e/signup.spec.ts`, `e2e/extras`); the whole suite passes once T00 is merged | `pnpm test:e2e <spec>`; `pnpm test:e2e` |
| K1 to K7 | not measured: the track touches no tenant table, sign-in, permission, migration or list query | none |

## What changes for people using the app

New tenants on plan `standard` see CSV, PDF, search, the visual editor, AI chat and custom
domains without an override (`ai.chat` and `domains.custom` work once their variables are
set). Checkout asks for a billing address, offers a VAT number field and shows a tax line.
Nothing else is visible.

## Frozen clauses changed

None. If a step finds that it must change a frozen file, it stops and reports: that work
belongs to T01A, which has the guard.

## Out of scope

- Creating the AWS account, the bucket, the job, the monitors or the status page; any
  deployment or hosted database. They are lines in `docs/HUMAN_TODO.md`.
- A command that creates monitors through the uptime service's API.
- An export from a database branch; copies of several databases beyond the list in
  `BACKUP_DATABASES` (S6); the standby region (S7).
- The terms, the privacy notice and the other documents of checklist section 12.
- Switching on the `staff` key for tenant number one (checklist item 8.2).
- Every other launch item (T01A, T01B); `.github/workflows/ci.yml` (T01A).

## Decisions taken by default

- The nightly copy dumps directly inside one snapshot, not from a database branch as
  `docs/plan/STACK.md` names: it works at every PostgreSQL host, which the recovery procedure
  needs. Recorded as a line in `docs/DECISIONS.md`.
- The bucket deletes old copies by lifecycle rules; the job's credentials cannot delete.
- Tax has no on/off switch. The price's tax behaviour is a Stripe setting (checklist).
- The live backup check is `pnpm backup:live`, not a file under `packages/*/test/live/`,
  because the tool lives outside the packages.
- The `s3` driver uses `@aws-sdk/client-s3` and `@aws-sdk/lib-storage` (Apache-2.0), added to
  the root package as development dependencies and recorded as the licence rules require.
- The acceptance step runs its commands directly and writes the results into its report. It
  adds the suites `rehearse:recovery` and `backup:test` to `tools/accept/suites.json`; it
  runs `pnpm accept:run` in full only if `pnpm verify` then demands a recorded result for
  every suite.

## Step outline

Tier and effort are suggestions. No step needs Fable: nothing here changes isolation, sign-in
or permissions.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T01CS01 | The `staff` key and the plan's extras | build | `features.ts`, `tools/seed/platform.mjs`, a seed test (fresh and already seeded database), plan fixtures where a test relied on the old plan. Proven by `pnpm check`, the test and `pnpm test:e2e e2e/extras` | haiku, medium | opus, high | Q1.5 |
| T01CS02 | Tax in Checkout | build | `checkout.ts`, `tools/stripe-mock`, tests of the parameters and the refusal, the live Stripe test. Proven by `pnpm test packages/server/test/billing` and `pnpm test:e2e e2e/seats.spec.ts e2e/signup.spec.ts` | sonnet, medium | opus, high | Q1.7 |
| T01CS03 | Nightly copy: store and run | build | `tools/backup/store.mjs`, `run.mjs`, `live.mjs`, `Dockerfile`, `aws/backup.yml`, scripts `backup:run` and `backup:live`, `tools/backup/test/`; `.env.example` lines marked "none" | opus, high | opus, high | Q1.10 |
| T01CS04 | Restore check and the recovery rehearsal | build | `verify.mjs`, `restore.mjs`, `tools/rehearse/recovery.mjs`, scripts `backup:verify`, `backup:restore`, `rehearse:recovery`; the RUNBOOK section "Come back at another host from the nightly copy". Proven by `pnpm rehearse:recovery --log` | sonnet, high | opus, high | Q1.10, Q1.11 |
| T01CS05 | Hosted restore command, monitors, health | build | `tools/rehearse/hosted-restore.mjs` with a test against a local database; `tools/uptime/monitors.json`; `select 1` in both health routes with tests; RUNBOOK sections "Timed restore on the hosted database" and "Uptime from outside" | sonnet, medium | none | Q1.11, Q1.14 |
| T01CS06 | Integrate | integrate | `pnpm verify`, `pnpm rehearse:restore`, `pnpm rehearse:recovery`, `pnpm test tools/backup/test`, `pnpm test:e2e` (a failure outside the four known ones is repaired; the four are listed in the report if T00 is not merged yet); repairs | sonnet, high | none | all |
| T01CS07 | Acceptance: run and record | accept | The commands of the KPI table run and recorded in the step report; the two suites added to `tools/accept/suites.json`; the row of the rehearsal in `docs/KPI_LOG.md` | sonnet, medium | none | all |
| T01CS08 | Documents | accept | Added lines only: `docs/ARCHITECTURE.md` (nightly copies, recovery, health), `docs/BUILD_REPORT.md`, `docs/DECISIONS.md` (direct dump), `THIRD_PARTY.md` if the licence rules ask for it, and the `docs/HUMAN_TODO.md` lines of design section 8 for items 2.7, 3, 5.3, 9, 12.2, 12.9, 12.12 and 1.12 | sonnet, high | none | all |

Order and dependencies: T01CS01, T01CS02, T01CS03 and T01CS05 depend on no other step and may
run side by side; T01CS04 needs T01CS03.
