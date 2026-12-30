# TIMPSS09b, review

No changes needed. No code, test, case or protected file was changed, so the record of the full run (exit 0, 172,743 tests) is still of this code; `node autobuild/steps/timps-gate.mjs verify TIMPSS09b` says ok.

## Is the contract stable?

**Yes. Preview, load and report can be built upon as they are; I found nothing that should still change.** What a caller has to know:

- **`missing`** stands in the `CONFLICT` data of `load.start` only, with `confirm_updates` and `confirm_columns`. It always has all three lists, in the form of `confirm`, so they can be added to the next `confirm`. `confirm_updates` comes first: a person may have to answer twice. `preview.get` has the same facts beforehand.
- **Tables are named by their key, not by their name.** The two differ for a name that is too long, unclean or numbered, and now for `__proto__`. Show the `name` of `intake.projects.get`.
- **`report.get` answers a run of any kind and state**, with the same schema as `runs.get`. Look at `kind` and `state`; until a load ends, its `counts.objects` is empty.
- **`report.skipped`**: each page is a whole CSV file of one table, so pages may not simply be joined. `rows_gone` once a later collect, preview or load has begun, also one that was cancelled.
- `written` is null when the sum was not read back or is not the person's to see. That is not a difference between the sums.

## The points the builder left

- **The key of a table called `__proto__` (`intake/stage.ts`): right, and in the right place.** I tried 11 awkward names (`constructor`, `prototype`, `toString`, `hasOwnProperty`, `toJSON`, `then`, `valueOf`, `0`, `json`, `meta`, `__proto__`) through zod's record and the serializer of oRPC: both lose `__proto__` and only that. Every collector gets its key there. The hashed key is its own key, and a numbered one goes the same way. A project staged before with the old key keeps it when its file is sent again; the feature is off by default, so I left that.
- **Other objects keyed by names of the source: none loses a name in this step's answers.**
  - Columns, `noHome`, `totals`, `unusedColumns`, `unusedTables` and `missing` are lists; there a name is a value.
  - The preview's counts of cells and options go by the place of the column; `reasons` and `issues` go by code, `clears` by field key.
  - Lookups by a source's name use a Map or `Object.hasOwn`; the stored counts are rebuilt with `fromEntries`.
  - **One known exception, older than this step and low:** the map of choices of a plan drops a cell whose text is `__proto__`. The rules rely on `other: 'new'` there. If a person maps that text to an existing option, the choice is lost without a word. It belongs to `packages/intake`, which is protected here.
- **`report.get` for any run of the project: right.** It says no more than `runs.get` already does, to the same person, through the same filter.
- **The names as `missing`: right.** The handler catches `UnconfirmedError` before `answered`, the shared error data and the frozen clauses are untouched, and the test looks for the names in console, reporter, audit entries and events.

## Checked by reading

- **Rights and isolation.** Both report procedures ask `ownRun` before anything else; `load.start` refuses previews, then the support session, before it says whether the project exists. All three are in the isolation inputs, with project and run swapped.
- **Hidden names and values.** `report.get` goes through `runShown`. The answer of `load.start` holds keys only, no cell and no number of rows.
- **The brief.** Order and reasons of the refusals are those of `_common.md`; `project_closed` and `project_removing` come before `run_active`, as S08a decided. The assistant class is `never` for all three. The two rows of docs/ARCHITECTURE.md match the code.
- **KIMP1b** compares its list with the folder and tells the four ends from the cells, not from the code under test. For the group `kind`, files with a lowered limit and unnamed files, the reader itself says what the file holds, as the builder writes; for those the test proves the way from the reader on, not the reading.
- **Outside Owns:** only `stage.ts`, with its reason. No protected path is in the diff.

## Faults planted

One at a time against the two test files of the step, each removed. The first five are the faults the brief names, the fourth as two.

| Fault | Red |
| --- | --- |
| The owner not asked in `report.skipped` | 1: "is for the person whose project it is …" |
| `changing` left out in `load.start` | 1: "answers each refusal with its own code …" |
| A refusal answered as `INTERNAL` | 2: the same, and "gives the names to the person alone …" |
| A column missing in `confirm_columns` | 2: the same two |
| A table missing in `confirm_columns` | 1: "answers each refusal …" |
| `UnconfirmedError` not caught | 2: the same two |
| `report.get` with `runView` instead of `runShown` | 1: "names no field that was hidden after the load …" |
| The support session let through | 1: "is refused in a support session …" |
| A page of skipped rows cut at 100 | 1: "have a reason each, also past the first hundred …" |
| `__proto__` kept as the key of a table | 1: KIMP1b |

All ran without KIMP1b but the last, which ran KIMP1b alone.

## Checks

- The step's two test files: 2 files, 11 tests, all passed.
- `timps-gate.mjs cases preview:7 … report:14`: ok. `… matrix preview load`: ok. `… owns TIMPSS09b`: ok.
- `pnpm test packages/server/test/isolation/procedures packages/server/test/isolation/intake.test.ts packages/server/test/assistant packages/server/test/billing-stage packages/api-contract`: 57 files, 3,495 tests, all passed.
- `node tools/checks/quota-sites.mjs`: ok. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

## Not tried

- The full verify (`_common.md`), and the whole of `packages/server/test/intake`, since no code changed.
- A load or report at volume: more than 5,000 skipped rows through the API, or a `missing` with thousands of columns. S10 measures volume.
- The three procedures from the generated client in a browser; no page uses them yet.
- Two starts at once through the API; S08a tested that one level below.
- The plan's map of choices with `__proto__` was read, not run.

The builder's lines for S13a stand. Copied files: none, so no row in `THIRD_PARTY.md`. No frozen contract file changed.
