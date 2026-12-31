# TVSP2S05e · The test databases: the split-mode cases that always fail, idle pools, old rows

## Outcome

`pnpm test:split` (platform data and two tenant databases, `.env.test.split`) is red on main itself, and
the local test database slows down with use. Three defects of one place (QVSP2.10 of
`autobuild/SPEC.md`):

1. **Cases that fail in every split run.** `packages/server/test/online/1415_money_default_entity.test.ts`
   "a run stopped on B resumes after A…" and `tools/money/test/default-entities.test.ts` (exit 1), and
   `packages/server/test/health/ready-route.test.ts` ("counts twice"), which TVSP2S03 already repaired:
   confirm it, do not repair it twice. For the two others find which side is wrong: the test (a tenant
   on database `b` looked for on the first; an order of tenants that split does not give) or the
   command `tools/money/default-entities.ts` (one tenant by hand must work on whichever database
   holds it). A defect of the command is repaired in the command. A cause in `packages/db/online/` or
   another guarded source is reported, not repaired; then say what the case needs. Add every
   further split-only failure of TVSP2S05b's `Failed:` lines given to this step.
2. **Idle pools.** Each shared worker keeps the product's pools open (10 per role and database, 20 s
   idle), and under split they filled the 97 ordinary slots of a server with
   `max_connections = 100`; refused connections were retried past the 5 s case limit. The old
   container ran split only with 200, set by hand outside the repository. Take a census first
   (TVSP2S05b's `Connections:`). `packages/db/src/tenant-db.ts` stays as it is (guarded: tenant
   isolation). Repair on the test side, so split passes on a server with the default of 100: test
   helpers or files that open pools they do not need or never close, scratch layouts that leave
   pools behind, pools per URL where one would do. If the census shows no refusal and a peak under
   80, change nothing and say so. If only a change of `tenant-db.ts` would do, write it under `For the
   chain session:` with the numbers, and make `pnpm db:setup` say clearly when a local server's
   `max_connections` is too low (a message, never an edit of the server's files).
3. **Old rows.** After four days a local `erp_test` held 472,000 rows of earlier runs although their
   tenants were gone; `leak.test.ts`, which reads every table, took 3.6 s instead of 0.4 s. The setup
   (`tools/db/global-setup.mjs`, `prune-test-tenants.mjs`) removes tenants only. From TVSP2S05b's
   `Old rows:` take the tables that grow (one run on a
   clean database left about 70,000 rows in the `feed_part.ticks_*` tables, 58,000 in `jobs.due`, 5,000 in
   `feed_part.change_log_*`, 4,000 in `auth.user`), and remove their old rows there: rows without a living
   tenant, or older than a cutoff no running process can still need; in batches with a time limit like
   the tenant deletion, under its advisory lock (`TEST_LOCKS`) and its guard
   `assertLocalTestDatabases` (unchanged: it can never touch a database that is not a local test
   one). Another vitest process may be running beside: nothing younger than its cutoff goes. The
   setup must not get slower on a clean database by more than 0.5 s. Cover it in
   `tools/db/prune-test-tenants.test.ts` or `global-setup.test.ts`: an old row goes, a young one, one of
   a living tenant and one of a non-local database stay.

**Your whole split run** (one or two, in the background): `ERP_TEST_ENV=split pnpm exec vitest run
--reporter=dot --reporter=json --outputFile.json=.tmp/tvsp2/s05e-split.json` on a server with
`max_connections = 100` (`show max_connections`; remove a file of your own container that raises it),
the census beside it. Its time is a reading here, not a target: TVSP2S06 changes the layout.

**Allowed repairs and "Never"**: as in `autobuild/steps/TVSP2S05.md`.

## Owner's rules (verbatim)

Owner's rules for this track (they override anything else): repair by cause only; never drop, skip, merge away or loosen a test or an assertion (no fewer property-test runs, no smaller loops, no raised per-test timeouts); never raise any limit (verify 1,000 s, step gates 1,000 s, acceptance caps 12,600 s / 16,200 s, test timeouts); the test-count baseline (`tools/test/count.mjs --compare`) shows no test lost; reuse TVSP's tools (count.mjs, under-load.mjs, verify-run/verify.mjs) rather than writing new ones; no new browser tests or screens; no product behaviour change, no frozen contract change unless unavoidable (then the record-line step of CHAIN.md); no CI job change beyond what the measurement justifies. Fable is paused: no step and no review on `fable`; `plan.models` without fable; reviews on `opus` at `high`. Any change to tenant isolation, sign-in or permissions sources needs an independent review (a review step by an agent that did not see the work) and K1/K2 gates. Timings and flakes outside the track go to `autobuild/FINDINGS.md`-bound notes in step reports, not repairs.

**How these rules apply in this track.** The frozen-contract files and the sensitive sources
(tenant isolation, sign-in, permissions, migrations, the apps, the K1/K2 measurements) are
guarded for builders and reviewers alike (`autobuild/checks/guards.mjs`). A cause found in
a guarded path is not repaired in this track: write it under `For the chain session:` in your
report, with its numbers. No package script but `test` and `verify` may change
(`autobuild/checks/scripts.mjs`), and `.github/` is guarded: a CI change the numbers would
justify goes under `For the chain session:` as well.

## Read

- `autobuild/reports/TVSP2S05b.md` (`Failed:`, `Connections:`, `Old rows:`)
- the test files named above and `packages/server/test/online/support.ts`; `tools/money/default-entities.ts`
- `tools/db/global-setup.mjs` (`prepare`), `tools/db/prune-test-tenants.mjs`, `tools/db/lib.mjs`;
  `packages/db/src/testing.ts` (`tenantDatabases`, `createTestTenant`, the scratch layouts)
- `docs/DECISIONS.md`: `grep -n 'TVSP2S03: Cause 2'`

## Owns

- the test files named above and their helpers; `packages/*/src/testing.ts`; `tools/money/default-entities.ts`
- `tools/db/global-setup.mjs`, `prune-test-tenants.mjs`, `lib.mjs`, `setup.mjs`, `ensure.mjs` and their tests
- `docs/DECISIONS.md`: `- TVSP2S05e: …` lines at the end

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: `packages/db/src/` (but
`testing.ts`), `packages/db/online/`, `packages/db/migrations/`, `vitest.config.ts`, `.env.test*`,
`package.json`, the count baseline, frozen contracts, `.github/`, `autobuild/checks/`.

## Interfaces

- Provides a split suite that passes and a setup TVSP2S06 may make faster but not weaker.

## Done when

- `node autobuild/checks/report-lines.mjs TVSP2S05e 'Split cases:' 'Connections:' 'Old rows:' 'test:split: '
  'For the chain session:'` passes (`Connections:` peak before and after; `Old rows:` per table rows
  before and after a run and the setup's seconds on a clean and on a used database; `test:split: <s> s`).
- `node autobuild/checks/step-files.mjs TVSP2S05e <the files of the plan's check>` passes.
- `pnpm test:split` passes: the gate runs it in three shards (`--shard=1/3` to `3/3`, 960 s each).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; K1/K2 when touched.
- No process of the setup outlives a run; you ran `node autobuild/checks/clean-db.mjs` last.

Review focus (for the reviewer): what the clean-up may delete: read every new `delete` with its
condition and try it with a young row, a living tenant, a row another run is using, and a URL that is
not local; the guard and the locks unchanged. For the split cases: does each test still prove "nothing
written twice" and "one tenant only", on both databases? Every other changed test as in TVSP2S05's
review focus. Do not run the whole split suite; the gate does. Run clean-db last.

## Out of scope

- The time of split (TVSP2S06, TVSP2S07); workers, order, projects; `packages/db/src/tenant-db.ts`.
