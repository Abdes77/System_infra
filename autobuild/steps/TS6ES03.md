# TS6ES03 · After the merge: the contract of a record written back, and its history

Group 2: tracks TS6A, TS6B, TS6D and T11F are in this branch.
**First step after `main` was merged**; every later step depends on it.

## Outcome

What was built before the merge fits the merged code, the contract says what the record store now does, and a person
sees in a record's history that a version came from a copy (Q30.84, design part 30, section 7).

1. **The merge is here** (the gate's first check, `node autobuild/steps/ts6e-checks.mjs ready`). When it fails, change
   nothing and report `STATUS: BLOCKED` with its lines.
2. **Contract**, `docs/contracts/records.md`: §6.10 "There is no restore." becomes: no method of the store and no API brings
   a deleted record back; the owner tool of restored copies does, with `writeBackRecord` of `@erp/records/system` (a new paragraph **§6.16**, after §6.15,
   "Computed values written by the system": who may import it (permissions §6.1; the policy check is only a second lock), what it leaves alone, its outcomes, files, that it starts no workflow). §6.12: the
   actions, audit detail and event of a write-back. The **second** §6.13, "History" (the first is the guard on large
   lists): the row it writes, and the `cause` below. §1.8 stays true and is not changed. `pnpm
   contract:record`; the `- CONTRACT` line in docs/DECISIONS.md names the clauses, the reason and the review
   `autobuild/reports/TS6ES03.review.md`. The text follows the code of TS6ES01.
3. **History.** `HistoryCause` gains `{ kind: 'copy', at }`; `history` answers it with `kind` and `at` only (never the copy's or
   the request's id), and keeps an entry whose stored cause has `restored: true` also when none of its changes is
   visible, because the record is there again; a changed record's entry with nothing visible left stays out, as today
   (permissions.md §3.9). The schema in packages/api-contract/src/schemas/records.ts takes both shapes. The existing
   screen shows such an entry as an edit by staff, as now.
4. **Decisions.** Every line `grep -h '^DECISIONS:' autobuild/reports/TS6ES0*.md` finds goes to the end of docs/DECISIONS.md
   under `## Final build, track TS6E`, and one line each for the corrections of `autobuild/SPEC.md`, "Corrections made at
   planning", the "reuse existing … instead of …" lines written as such.

## Read

- autobuild/SPEC.md "Corrections made at planning"; docs/HOWTO.md "How to change a frozen contract"
- packages/records/src/store/write-back.ts, history.ts; docs/contracts/records.md §6.10 to the end of section 6
- packages/api-contract/src/schemas/records.ts lines 40 to 75; packages/records/test/history/system-writes.test.ts

## Owns

- docs/contracts/records.md (§6.10, §6.12, the second §6.13, §6.16), tools/contract-frozen.json (by the command), docs/DECISIONS.md
- packages/records/src/contract.ts (`HistoryCause`), packages/records/src/store/history.ts,
  packages/api-contract/src/schemas/records.ts, packages/api-contract/openapi/v1.json (only by `pnpm api:openapi`)
- packages/records/test/copy-back/history.test.ts (new); a case in packages/server/test for `records.history`

## Do not change

- packages/*/test/contract/** (no frozen test needs a change; if one fails, the code is wrong)

## Done when

- `node autobuild/steps/ts6e-checks.mjs ready` prints ok
- `pnpm test packages/records/test/copy-back packages/records/test/history packages/api-contract` passes (at least 5 cases in
  copy-back/history.test.ts): the cause for a
  changed and a brought back record, for a reader who sees no changed field, and neither id in any answer
- `pnpm test:contract packages/records/test/contract` passes; `node tools/checks/frozen.mjs` exits 0
- docs/DECISIONS.md has the section with these lines
- the report has `Plan changes needed:`, or "none", and one line `UI_DEFERRED:`: record history, show "restored from a copy
  of <time>" for an entry with cause `copy` (procedure `records.history`)
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Repairing the merge itself (the orchestrator's); permissions.md §6.1 (TS6ES08); any screen.

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database or service:
  `unset NEON_API_KEY` in every command you run.
- After your last change, one full `pnpm verify` to its end, in the background with a timeout of 3,600 s, and wait
  for it (12 to 23 minutes). It contains typecheck, lint, check and all ordinary tests: after it passed, run none of
  them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and below it
  `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If tests fail
  that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red twice is
  `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was checked. One
  who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit 0` alone on its
  line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- Ids and counts only in rows, reports, logs, errors and answers: never a value of a record, a URL, a password or a key.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
- No new screen and no new browser test (owner, 9 December 2026).
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track TS6E`. Shared
  documents get added lines only.
- Names of other tracks were compared with the merged code before this group began. Where one still differs, the code
  wins; say so under `Deviations:`.

## For the reviewer

List `docs/contracts/records.md` by its full path in the review report. Does the new text say what the code does, no more?
