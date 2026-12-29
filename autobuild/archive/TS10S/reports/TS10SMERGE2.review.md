# TS10S, merges of main 09ae5b2ff and 9ebd32ddf: independent review

Reviewer: Claude Fable 5.2, 25 December 2026. I did not see the work. Read only: no test, server,
database command or type check was run (a full `pnpm verify` ran on the machine), and no file of a
git checkout was changed. Everything below is from reading `git` and the files of the worktree
`ts10s` at HEAD 8e5fbc2fa.

approved

No MUST. Two SHOULD, both a sentence of `docs/DECISIONS.md`; no code or test has to change.

## What I read

- `git show --remerge-diff 09ae5b2ff` whole (ten files: the nine conflicts and `tenant-lock.ts`,
  which the merge edited by hand); `git show --remerge-diff 9ebd32ddf` (empty: no conflict, nothing
  edited); the diff of each merge against both parents; merge bases b069e2035 and 3709b473e.
- A line count by script for both merges: every line each side added since the merge base, looked
  up in the merged file.
- `packages/api-contract-admin/src/roles.ts`, `contract.ts`, `index.ts`, `record-type-moves.ts`,
  `test/contract.test.ts`; `packages/db/test/platform/staff-roles.test.ts` whole; migrations 1200,
  1201, 1205, 3300, 3310, 3901 (its grant), 4101 (its grant), 4302; `packages/db/src/migrate.ts`
  (how files are chosen).
- `packages/server-admin/src/tenant-lock.ts`, `lifecycle/delete.ts`, every `lockTenant` and
  `for share / update / key share` of `packages/server-admin/src`, `record-type-moves/store.ts`,
  `procedures/record-type-moves.ts`, `audit.ts`, `procedures/index.ts`, `keyset.ts`, and the report
  function `platform_api.record_type_move_report` of migration 3300.
- The walking tests: `server-admin/test/coverage.test.ts`, `gate/gate.test.ts`,
  `overrides/no-record-data.test.ts`, `staff-roles/matrix.test.ts`,
  `permissions/test/matrix/part-33.test.ts`, `tools/seed/platform.test.ts`, and the 27 test files
  that import `adminContract`.
- `docs/DECISIONS.md`, `ARCHITECTURE.md`, `BUILD_REPORT.md`, `KPI_LOG.md`, `RUNBOOK.md`,
  `docs/design/part-33.md`, `autobuild/FINDINGS.md`, `UI_DEFERRED.md`, `handoff/TS10S.md`, both
  locale files (parsed, duplicate keys looked for), `autobuild/kpi.json`,
  `docs/acceptance/suites.json`.

## 1. Staff permissions: correct

- `roles.ts` is exactly the union. Against the track parent the merge adds one line,
  `'intake.profiles'` in `STAFF_PERMISSIONS`; against main it adds `recordTypeMoves.read` and
  `recordTypeMoves.manage` there, `recordTypeMoves.read` in `support`, and the track's comment.
  30 names. `support` holds 13, the same as both parents but for `recordTypeMoves.read`;
  `intake.profiles` and `recordTypeMoves.manage` are held by `owner` only. Nothing lost, added or
  moved to another role.
- `staff-roles.test.ts`: `OWNER_BY_DEFINITION` holds the ten names of both sides; nothing else of
  the file differs from the track parent.
- Replay worked out by hand from the files: `owner` 12 (1200) + 4 (1201) + 2 (1205) + 2 (3901) = 20
  = 30 − 10, version 4; `support` 6 + 2 + 2 + 1 (3310) + 1 (3901) + 0 (4101) + 1 (4302) = 13,
  version 6. Both are what lines 286 to 299 expect. No migration of main since the base writes
  `staff.roles` (4030 to 4034 and the tenant files do not name it). The runner applies any file
  not in its ledger, so 3310 on a database of main that already ran 3901, 4101 and 4302 gives the
  same list.
- The same ten names stand in `tools/seed/platform.test.ts`; the locale files hold a label and a
  description for all 30 names, in both languages.

## 2. The lock order: fits, and the comment is true

- A request (`store.ts` 173 to 203) is one statement. Its CTE holds a row lock (`for share`), so
  PostgreSQL does not fold it into the outer query; the insert reads it first, and the update can
  only reach a move row after the join gave a row, which needs the CTE's row. So: tenant row, then
  the move row. The transaction then only inserts its audit row.
- Deletion (`delete.ts` 237): tenant row `for update`, then the rows that name it; the moves go by
  the cascade of the foreign key (3300, line 12) when the tenant row is deleted. The report of the
  tenant's job: tenant row `for key share` (3300, line 173), then the move rows. All three take
  the tenant first; a request holds one move row only. I found no ring.
- At the same time as a closing: the request waits for the row (at most 3 s), the row is checked
  again after the wait, `status = 'active'` no longer holds, nothing is written, `NOT_FOUND`. At
  the same time as a deletion of a closed tenant: the row does not pass `status = 'active'`, so it
  is neither locked nor waited for, `NOT_FOUND`. A request that came first makes the closing or the
  deletion wait until it has committed. A report during a deletion waits and then finds no tenant.
  `for share` conflicts with both strengths of `lockTenant`.
- `tenant-lock.ts` 14 to 16: true for the four requests. Two details that do not make it wrong:
  the row is taken only when the tenant is active, and `for share` lets two requests of one tenant
  run together (the move row decides between them), so "one after the other" of line 11 is not
  what happens for them; no ring follows from it. `settingsSet` names no tenant.
- Not run: this is from reading PostgreSQL's rules, not from a test of two connections. The track's
  own `store.slow.test.ts` holds the closing case; there is no test of a request against
  `deleteTenant`.

## 3. Procedures of both sides: all there

- `contract.ts`: `staff.intakeProfiles` (line 248) and `recordTypeMoves` (2232). `index.ts`: the
  track's exports; main added none. `audit.ts`: four read-only names of main, two of the track, and
  main's `staff.intakeProfiles.publish` entry. `procedures/index.ts`: eight handlers of main, seven
  of the track.
- `gate.test.ts`: the seven and the eight names, in sorted order. `coverage.test.ts`:
  `intake.profiles` and `recordTypeMoves.manage` in the list of what `support` is refused.
  `no-record-data.test.ts`: both input blocks and both blocks of expectations. `matrix.test.ts` and
  `part-33.test.ts`: the track's, main changed neither.

## 4. Documents

- Nothing of main is lost: against main the merge only adds lines in `DECISIONS`, `ARCHITECTURE`,
  `BUILD_REPORT`, `KPI_LOG`, `RUNBOOK` and `FINDINGS`; in `UI_DEFERRED` it replaces the track's own
  row, which main did not touch; the locale files gain the two labels. The script found no line
  of main missing but the three comment lines the merge rewrote on purpose. Second merge: none.
- `autobuild/kpi.json` and `docs/acceptance/suites.json` are byte for byte main's, after both
  merges and at HEAD.

**SHOULD 1, `docs/DECISIONS.md:7402`.** "these lines stand at the end of the track's section …, not
at the end of the file, where the TS10SS07 lines are." The merge moved the three TS10SS07 lines
from the end of the track's file to lines 7404 to 7406, right below this sentence, so it is no
longer true. Reword it, or say in line 7407 that they were moved.

**SHOULD 2, `docs/DECISIONS.md:7407`.** "… kept and K1 and K2 measured again." Nothing at HEAD
shows a reading: `autobuild/handoff/TS10S.md:8` lists `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate`
as still to do, `docs/KPI_LOG.md` has no K1 or K2 row after the merge, and `autobuild/kpi.json`
(main's) says 23830 cases for K2 while the merged tree also holds the track's 40
(`docs/BUILD_REPORT.md`, the TS10S table: 23870). Write the readings where the sentence stands
once they are taken, or say "to be measured".

Notes, older than the merge, no change asked: the heading of `OWNER_BY_DEFINITION`
(`staff-roles.test.ts:17`) says "that only `owner` holds", which is loose for
`recordTypeMoves.read` (as for `experiments.read`); the table of procedures and permissions in
`docs/ARCHITECTURE.md` section 13 (around line 3404) has main's row for `staff.intakeProfiles` and
none for `recordTypeMoves`, which the track describes in its own section instead.

## 5. Conflicts git did not see: none found

- Main changed none of what the track's code imports: `procedures/base.ts`, `plans.ts` (`refuse`),
  `fleet.ts` (`idIssues`), `app.ts`, `staff-roles.ts`, `testing.ts`; in `audit.ts` only main's six
  lines. `fleet.ts` and `rollouts.ts` differ from main only by the track's move of the cursor time
  check to `keyset.ts`.
- Main's new deletion code lists the tables without a cascade by hand; `record_type_moves` has
  one, and the track adds no table.
- No test counts the permissions or the procedures as a number; `STAFF_PERMISSIONS.slice(-3)` in
  `contract.test.ts` still ends with the three advertising names.
- Main's changes to `.dependency-cruiser.cjs` and `tools/checks` name other packages only.
- The second merge brings no file of the staff packages, of `packages/db` or of `packages/i18n`.

## Verdict

approved
