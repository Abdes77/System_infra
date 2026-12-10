# TFX2S01 · Staff side and the job queue: no-record-data and the jobs.overview shape made deterministic

## Outcome

Three cases that failed at random in full `pnpm verify` runs (TFX1, 9 December 2026,
`autobuild/archive/TFX1/reports/TFX1S04.md`, `TFX1S05.md`) pass every time, because what each
raced against is removed (QFX2.1): each failure shown on the old code, the cause named, each file
passing the proof under the load of the rest of the vitest suite. Report keys:

1. `no-record-data`: `packages/server-admin/test/overrides/no-record-data.test.ts`, case
   "every staff procedure but the export answers without the sentinel" (line 86). Seen:
   "Test timed out in 5000ms" (5008 ms). About sixty staff procedures one after another on the
   shared `erp_test`; alone about 0.9 s.
2. `queue-stats`: `packages/db/test/queue-tables.test.ts`, describe `stats`, case "has the shape
   of jobs.overview and counts a waiting job, an active job, a due pointer and an open failure"
   (line 374): the jobs.overview shape case TFX1 saw fail (the spec points at
   `packages/server-admin/test/jobs.test.ts`; the case name is from this file).
3. `jobs-overview`: `packages/server-admin/test/jobs.test.ts`, describe `jobs.overview`, case
   "reports a heartbeat, the queue counts and the waiting pointers of the tenant" (line 284), over
   `packages/server-admin/src/procedures/jobs.ts`. Not seen failing by name: check it for the race
   of key 2. Its last describe (four cases) runs only under `pnpm test:split`: exactly 4 skipped.

Any other case of these three files that fails under a proof is this step's too, by the same
rules, with its own `Reproduced`, `Cause` and `Proof` lines (key: the file's key plus `-other`).

**Leads to confirm, not to assume.**

- `queue-stats`: `queue.stats()` (`packages/db/src/queue.ts` line 1296) counts the whole
  `jobs.due` and the open rows of `jobs.failures`, which every test file shares. The case compares
  `after.due.count >= before.due.count + 1` and `after.openFailures >= before.openFailures + 1`:
  any file that deletes or resolves pointers or failures between the two reads (the `afterAll`
  of `jobs.test.ts`, dispatchers, `purgeTenant`, and `pruneTestPointers` of
  `tools/db/global-setup.mjs`, which every new vitest run starts with) makes the count go down.
  Seen while planning (old code, `proof … --load`, run 95): `expected 16923 to be greater than or
  equal to 16925` at line 418, `after.due.count`.
- `no-record-data`: one or more procedures whose cost grows with what the suite left in the
  shared database: `upgrades.candidates` (every tenant on the CRM template), `tenants.list`,
  `jobs.overview` (the real job table), `audit.list`, `usage.daily`, `credits.*`. Time each call
  under load first (temporary instrumentation, removed afterwards). A per-tenant walk is not a bug
  by itself: a product repair must keep every procedure's results identical for every input (a
  faster query, an index-friendly predicate); otherwise scope the test, as TFX1S04 did for
  `cron.test.ts` (a `vi.mock` that narrows only the list of tenants; every read of tenant data
  stays real).

**How.**

- **`main` first (read only):** `git fetch origin main`; `git log --oneline HEAD..origin/main --`
  the files named here. Build on what `main` changed, say what it did; do not merge `main`.
- **The proof tool** (`tfx2-proof.mjs` lines 1 to 45): under `--load`, runs until N passed **and**
  the background suite finished a whole round, every run passing (one over 300 s fails). One
  `--load` command at a time, in the background; stop yours before you report. Exploratory runs
  use names other than the gate's (`nrd`, `queue-stats`, `jobs-overview`): a failed name is marked for its tree.
- **Reproduce on the old code, under load**, each key:
  `node autobuild/steps/tfx2-proof.mjs proof nrd-old --runs 100 --load -- pnpm test packages/server-admin/test/overrides/no-record-data.test.ts`
  (`queue-stats-old`, `jobs-overview-old --skipped 4` for the others). Also try an aid that only
  strengthens the condition the cause depends on (as TFX1S04's 50,000 extra active tenants: many
  extra rows of the kind the slow call reads, or a loop that deletes old pointers and resolves
  failures while the case runs); say whether the failure needs a second vitest run starting beside
  it (the global setup's pruning). Remove the aid afterwards. Keep the 5-minute pruning windows of
  `tools/db/global-setup.mjs` unless the cause is in them, and then name it.
- **Not reproduced** (neither 100 runs nor an aid shows it): `Reproduced <key>: no`, the
  `Not reproduced <key>:` line, and that test file left as it is.
- **Repair the cause.** The `stats` case keeps asserting on `after.due.count`,
  `after.due.oldestSeconds` and `after.openFailures` as `await queue.stats()` returns them (the
  `kept` guard pins these). Allowed ways to hold the race off: take a lock the deleters already
  wait on, e.g. a `SHARE` lock on `jobs.due` and `jobs.failures` held across both reads by the
  connection that inserts the case's own rows; once held, prefer the exact `before + 1`.
  Signatures of `Queue` and of the staff procedures stay.
- **Not allowed** (`loosen` and `kept` refuse most): a longer limit (a `timeout` option, a limit
  argument of 1000 or more, a vitest setting), `setTimeout` or a sleep, `retry`, `skip`, `todo`, a
  removed case, title or `expect`, an added weak matcher (`toBeGreaterThan...`, `toContain`,
  `toMatchObject`, `.not`, `expect.any`) in these files; moving slow work into a hook with a larger
  limit; splitting a case into more cases (`it.each`) to multiply its time; running the calls with
  `Promise.all` to hide their time; in `src` and `tools`, a sleep, a delay, a retry, a statement or
  lock timeout. Traps: `loosen` reads code without strings and comments and allows `.retry(`
  property calls, but an object key `retry:` in a test still counts as a retry option.
- **A product bug** is repaired with a test and named in the report. If the bug is in
  `packages/server/**` (not yours), name it for the chain session instead.
- **Waiting in vitest:** await the event's promise, or `vi.waitFor(fn)` / `expect.poll(fn)` with defaults only.
- Rule 14 of `autobuild/RULES.md` (existing code first): no generic code expected; no dependency; say so.

## Read

- The three test files (the named cases, their hooks and helpers at the top)
- `packages/db/src/queue.ts` lines 70 to 90 and 1290 to 1350 (`stats()`); `tools/db/global-setup.mjs`
- `packages/server-admin/src/procedures/jobs.ts`, then only the procedures your timing points at
- `autobuild/steps/tfx2-proof.mjs` lines 1 to 45 (the proofs and guards)

## Owns

- The three test files; helpers next to them (`packages/server-admin/test/**`, a new
  `packages/db/test/queue*.test.ts`)
- For a real cause there only: `packages/server-admin/src/**`, `packages/db/src/queue.ts`,
  `packages/db/src/testing.ts`, `packages/jobs/src/**` (with tests), `tools/db/global-setup.mjs`
  (with `tools/db/global-setup.test.ts`)
- `docs/DECISIONS.md`: lines `- TFX2S01: …` at the very end, one per choice you made

## Do not change

- Config and environment files, `autobuild/steps/tfx2-proof.mjs`; frozen contract files;
  migrations; `packages/server/**` and `packages/formula/**`; the shared documents; no new screen.

## Interfaces

- Consumes and keeps: `Queue.stats()` and `QueueOverview`, `scratchQueue`, every staff procedure.
- Provides: for TFX2S05, in your report, one sentence per key on the cause and the repair.

## Done when

- `pnpm verify` exits 0.
- Each key: the failure shown on the old code, or not reproduced (100 runs, an aid) and unchanged.
- A `forced` key: the same aid, set up again on the repaired code, gives a passing run.
- `… proof nrd --load -- pnpm test packages/server-admin/test/overrides/no-record-data.test.ts`,
  `… proof queue-stats --load -- pnpm test packages/db/test/queue-tables.test.ts` and
  `… proof jobs-overview --load --skipped 4 -- pnpm test packages/server-admin/test/jobs.test.ts`
  each print `20 runs in a row passed under load`.
- `node autobuild/steps/tfx2-proof.mjs owned TFX2S01 && … loosen TFX2S01 && … kept TFX2S01 && … report TFX2S01` exits 0.
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0.
- `autobuild/reports/TFX2S01.md` has, per key, lines that start (a `- ` bullet allowed)
  `Reproduced <key>: natural|forced|no`, `Cause <key>:` (reproduced), `Product bug <key>: yes, <what>|no`,
  `Proof <key>: <summary line>`, `Not reproduced <key>: <--runs 100 --load command>, <result>` (no),
  `Aid <key>: <set-up, removal, failing run>` and `Aid on repaired <key>: <command> passed` (forced);
  plus `Generalises: yes|no`, the timings, whether a second vitest run was needed, what `main`
  did, and whether a `SENSITIVE` path of `tfx2-proof.mjs` changed.

## For the reviewer

You did not see this work. List the step's files with `git diff --name-status <base> HEAD` (the
base is the parent of the commit `TFX2S01: …`); put each modified file's old version back
(`git show <base>:<file> > <file>`) and move each added file out; run the reproduction the report
gives (for `forced`, with its aid) and confirm it fails as reported; restore everything; for a
`forced` key run the aid on the repaired code; run one proof above once more. Judge each change:
does it remove the race, or only make it rarer or hide it? No assertion may prove less. If
`node autobuild/steps/tfx2-proof.mjs sensitive` lists this step (or the diff touches its
`SENSITIVE` paths), this is the independent review of `docs/REQUIREMENTS.md` section 12: say so.

## Out of scope

- The tests of TFX2S02 and TFX2S03; any other flaky test (name it for the chain session).
