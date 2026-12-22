# TS6DS01a · After the merge: policies of the new tables, the subpath, the decisions

Group 2. **First step after `main` (with TS6A and T11F) was merged**; every later step depends on it. Kind
`integrate`: small, no new feature. The names in the later briefs were already checked against the merged code
by `autobuild/steps/after-merge-check.md`; do not repeat that.

## Outcome

What was built before the merge fits the merged code.

1. **The two tracks are here** (the gate's first check): `packages/db/migrations/tenant/3001_hosting.sql`,
   `packages/db/migrations/tenant/1135_purge_batch.sql`, `packages/db/src/registry.ts`,
   `packages/server-admin/src/lifecycle/alert-rules.ts`. If one is missing, report `STATUS: BLOCKED` and name
   it.
2. **Policies.** `hosting.tenants` gets `skip` (written by the move itself). Every other table with a
   `tenant_id` that the merge brought gets its entry by the rules in the header of `policies.ts`.
3. **The subpath.** `packages/db/src/copy/index.ts` and the export `./copy` in `packages/db/package.json`
   (`@erp/db/copy`), with its entry and reason in `packages/db/test/write-path/exports.test.ts`. A rule in
   `.dependency-cruiser.cjs`: no `apps/**` and no `packages/*/src/**` outside `packages/db` imports it, only
   `tools/**` and tests (design 4.4).
4. **Group 1 on the merged base.** `packages/db/test/copy/*` and the notice mail pass. `commitChange` as the
   client now calls `hosting.enter`: the scratch pair's own database ids must fit the ids its environment names.
5. **Decisions of group 1.** Every line `grep -h '^DECISIONS:' autobuild/reports/TS6DS*.md` finds goes to the
   end of `docs/DECISIONS.md` under `## Final build, track TS6D`, and below them, one line each, what was
   settled when the plan was made: row text by column name and not `row_to_json`; `record` entries carry the
   type column; `append` entries carry `since`, `open` or `parent`; the engine takes connections and does not
   open them; the migrator reads statistics (`pg_read_all_stats`) for the throttle; cleaning by the owner
   function on a named database; alert codes `database_capacity` and `database_move_failed`; `databases.read`
   made here if TS6B is not merged; the mail's key is the move, window and person.

## Read

- `packages/db/src/copy/policies.ts`, `packages/db/test/copy/kit.ts`
- `packages/db/test/write-path/exports.test.ts`; `.dependency-cruiser.cjs` lines 45 to 110 and 340 to 400
- `packages/db/src/registry.ts` (header), `packages/db/migrations/tenant/3001_hosting.sql`

## Owns

- `packages/db/src/copy/policies.ts`, `packages/db/src/copy/index.ts`, `packages/db/package.json` (`exports`),
  `packages/db/test/copy/**`, `packages/db/test/write-path/exports.test.ts`, `.dependency-cruiser.cjs`,
  `docs/DECISIONS.md` (lines at the end)

## Done when

- `pnpm db:setup && pnpm db:migrate` exits 0 twice
- `pnpm test packages/db/test/copy packages/db/test/write-path packages/server/test/hosting/move-notice.test.ts`
  passes
- the report has `Plan changes needed:` with what you found while doing this, or "none"
- `docs/DECISIONS.md` has the section with the lines of group 1
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Repairing the merge itself (the orchestrator's), the move row (TS6DS01b), opening connections (TS6DS07a).

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- After your last change, one full `pnpm verify` to its end, in the background with a timeout of 3,600 s
  (3600000 ms), and wait for it. It contains typecheck, lint, check and all tests: after it passed, run none of
  them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and below it
  `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If tests
  fail that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red
  twice is `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test (owner, 9 December 2026).
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
