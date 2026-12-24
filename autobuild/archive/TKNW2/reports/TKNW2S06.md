STATUS: DONE

# TKNW2S06 · Staff procedures `staff.playbooks.list`, `.generate`, `.publish`, `.edit`

Verify: exit 0 in 1691 s

## Done when

- **One full `pnpm verify` exits 0**: run once by `autobuild/steps/tknw2-gate.md`; `.tmp/TKNW2S06-verify.log` ends
  `Test Files 1509 passed | 27 skipped (1536)`, `Tests 57762 passed | 49 skipped (57811)`, `exit 0 in 1691 s`. This
  step adds no skipped test. No flaky test was met. `node tools/verify.mjs --only typecheck`, `--only lint` and
  `--only check` each exited 0. After the full run only a row in `autobuild/FINDINGS.md` was added; `--only check` was
  run again after it.
- **`pnpm test packages/server-admin/test/playbooks`**: `Test Files 3 passed (3)`, `Tests 70 passed (70)`, 7.5 s wall
  for the command. The new `procedures.test.ts` has 21 tests and took 1.7 s in the full verify; it creates one scratch
  platform database in `beforeAll`, and each case writes the few rows it needs.
- **`pnpm test packages/server-admin/test/staff-roles packages/server-admin/test/coverage.test.ts
  packages/server-admin/test/gate/gate.test.ts packages/server-admin/test/overrides/no-record-data.test.ts`**:
  `Test Files 9 passed (9)`, `Tests 432 passed (432)`.
- **`docs/DECISIONS.md`** ends with the two lines of the brief; four more TKNW2S06 lines stand before them.

Where the cases are (`packages/server-admin/test/playbooks/procedures.test.ts`):

| Case | Test |
|---|---|
| both list forms, diff, issues, completeness | "names the segments ...", "answers the versions of a segment ..." |
| limits of 500 and 50; a published version older than the page | "answers at most 500 segments and 50 versions ..." |
| no brief text | "never answers what a generation was asked" |
| JSON `null` document, malformed or oversized `sources` | "answers a row the store would not have written" |
| generate: stored, running, busy, search not ready | the first three tests of `staff.playbooks.generate` |
| every store code by path and code, none a 500 | "refuses a brief the column cannot hold", "refuses a version it cannot be based on ...", "is CONFLICT when the race ..." |
| edit refusals; completeness returned | "refuses a document by the path and code of each problem", "saves a new draft ..." |
| publish: draft only, earlier one retired, rules checked again | the first three tests of `staff.playbooks.publish` |
| one published per segment under concurrency | "leaves one published version when several are published at once", "is CONFLICT when a writer without the lock ..." |
| a tenant connection reads only the published one | "publishes a draft and retires the one before ..." |
| one audit row per write, no document or description | the `auditOf` checks, and `afterEach` over every audit row |
| a write is undone when its audit row fails | "is undone when its audit row cannot be written" |
| `support` lists and nothing else | "is refused to support, who may list" |

## Deviations

- **`gate.test.ts` has more than the four list entries.** Its case "lets a role that holds exactly the permission
  through the gate" calls every procedure with the smallest valid input and accepts no 404. For `publish` that input is
  segment `x`, version 1, which must answer `NOT_FOUND` when it does not exist. The file now inserts that version as
  `retired` in `beforeAll` and deletes it in `afterAll`, so the call is refused as no draft. No assertion was changed.
- **`store.ts` got a write too, `publishDraft`**, beside the reads it lacked (`getPublishedVersion`,
  `playbookSources`): the brief wants handlers to write through the store, and it had no publication.
- **One existing line of `store.ts` changed**: an edit with `basedOn` reads the earlier version's pages through
  `playbookSources`. A malformed `sources` value would have ended as a 500.
- Input outside the contract's own limits (segment pattern, lengths, 12 regions, version range, no `document` at all)
  is refused 400 by the contract, as `templates.aiPropose` does. The coded refusals are 422 `VALIDATION`.
- Choices the brief left open, recorded in `docs/DECISIONS.md`: the path of a document problem is its place in the
  document (`document` for the whole); a brief that cannot be stored and a busy runner name `segment`; `CONFLICT` for a
  running generation carries the reason `playbook_generation_running`; publishing locks per segment.

## Searched and used (rules 14 and 15)

- No package search: platform-specific code. Reused: the store, `@erp/knowledge/playbooks` (rules, completeness, diff),
  `stepsModelReady`, the staff audit, the existing permissions.
- The source's `service.ts` was read for behaviour; no code was taken, so no `THIRD_PARTY.md` row.

## Notes

- `TKNW2-06-1` in `autobuild/FINDINGS.md`: the version list answers whole documents, so 50 documents of the largest
  size would be about 13 MB and took 1.5 s of processor time to check in a script. Researched playbooks are far smaller.
- The audit row keeps the name and regions of a generation; only the description is redacted, as the brief says.

UI deferred (for `autobuild/UI_DEFERRED.md`): TKNW2, TKNW2S06, staff screen "Playbooks by segment": list the segments
with their published version, start a generation and see it run or fail, compare the versions of a segment (issues,
completeness, difference to the published one, research pages), edit a document into a new draft, publish a draft.
Calls `staff.playbooks.list`, `.generate`, `.edit`, `.publish`.

Skipped: none. No model is called by this step; the live check of the research is `docs/HUMAN_TODO.md` 9.TKNW2-1.
