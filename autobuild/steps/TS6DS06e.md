# TS6DS06e · An export of the live database waits until a switch has settled

TS6DS06c made an export of the live database begin again when its tenant's database changes. One window is left
(its report, "Findings"): after a switch a process may still read the source by the route it keeps, for at most
60 s. An export that begins just then stores the new database's id, reads its first pages from the old one, sees no
difference in any later comparison and ends `done`; a row written to the target in that time is missing.

## Outcome

- An export whose source is `live` does not open its source, and lists no table, until `MOVE_SETTLE_MS` (120 s)
  have passed since the tenant's latest `platform.tenant_moves.switched_at`. Until then the operation waits as a
  deletion does beside a move (the same way back to the queue, no attempt used, a visible reason in its progress).
- The same holds for an export that begins again because its tenant moved: `beginAgain` leads to `source`, and
  `source` waits.
- The look at the switch reads the platform database, never a kept route. It is one function shared with the
  deletion (`packages/server-admin/src/lifecycle/delete.ts` lines 430 to 445 have it today), not a second copy. The
  deletion's behaviour does not change.
- The look comes before the source's database id is read, and the id is compared again as today: a switch between
  the two is then seen by the comparison of the next slice or of the manifest.
- An export of a Neon branch: say in the report from the code whether its first reads can use a kept route. If they
  can, the same wait applies; if not, it does not wait.
- An export beside an open move that has not switched still starts at once (design 2.21).
- If the request itself runs the export (`procedures/export.ts`, 8 s budget), a waiting one is left to the tick and
  the answer is the operation id as today.

## Read

- `autobuild/reports/TS6DS06c.md` and `TS6DS06c.review.md`; `packages/server-admin/src/lifecycle/{export,delete,operations,tick,branch}.ts`
- `packages/server-admin/test/lifecycle/beside-move.test.ts`; `packages/db/src/tenant-db.ts` (how long a route is kept)

## Owns

- `packages/server-admin/src/lifecycle/{export,delete,branch}.ts`, a small shared file there if it helps;
  `packages/server-admin/test/lifecycle/beside-move.test.ts`; the sentence in `docs/ARCHITECTURE.md` on an export
  beside a move; one DECISIONS line

## Done when

- A case written first and **seen red** on the code before this step (quote it in the report): on `multi`, a process
  with a kept route to the source, the tenant switched, a row written to the target only, then an export started:
  before, it ends `done` without the row; after, it waits, and once the clock is past the 120 s (the test's clock,
  no real wait) it ends `done` with the row.
- Cases: the export that begins again after a switch waits too; an export beside a move that has not switched does
  not wait; a tenant that never moved does not wait; a second switch during the wait starts the 120 s anew.
- `pnpm test packages/server-admin/test/lifecycle packages/server-admin/test/export-delete` passes with no changed
  assertion in existing cases; no case over 5 s
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- The runner of a move (TS6DS07a, TS6DS07b); restores (TS6DS11b); archive runs (TS6DS11d).

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- Run tests only as `pnpm test <path>` from the repository root: vitest started inside a package folder leaves
  files behind that break lint.
- After your last change, one full `pnpm verify` to its end (1,450 to 2,000 s), in the background with a timeout
  of 3,600 s (3600000 ms), and wait for it. It contains typecheck, lint, check and all tests: after it passed,
  run none of them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and
  below it `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there.
  If tests fail that this change cannot touch, run it once more and put both runs and the tests under
  `Findings:`; red twice is `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test (owner, 9 December 2026).
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
