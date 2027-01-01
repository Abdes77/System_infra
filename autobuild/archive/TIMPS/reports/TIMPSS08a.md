STATUS: DONE

# TIMPSS08a: May this load start

`packages/server/src/intake/load-start.ts` is new: `startLoad(t, { projectId, previewRunId, confirm })` answers `{ runId }` or refuses in the order of `_common.md`. Nothing outside Owns was changed, and nothing calls it yet (S09b).

## Done when

**1. `pnpm test packages/server/test/intake/load-start.test.ts packages/server/test/limits`**: exit 0, `Test Files 15 passed (15)`, `Tests 215 passed (215)`; 12 of them are new. `limits/import-job.slow.test.ts` is not part of `pnpm test` and did not run.

| Asked for | Test |
| --- | --- |
| Each refusal, and the earlier of two wins | "come in their order …": everything is wrong at once and is put right one by one |
| A preview used twice, after `done`, `cancelled`, `outdated` | "uses a preview once, however the load ended" |
| Two starts at once make one run | "makes one run of two starts at once" |
| Full, and over the limit: updates only accepted, one new record refused, unknown project `NOT_FOUND` | "lets a full workspace, and one over its limit …", "counts the new records of all tables, and no update" |
| Unused column and table refused, named, settled | the three tests of "what the plan leaves behind" |
| The run's copy, `setsOff` changed later | "keeps its own copy of what it writes with …" |

Two more: what changes between the checks and the commit (another load, a new plan, a closed project), and a preview of another project.

**2. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each. **`node autobuild/steps/timps-gate.mjs owns TIMPSS08a`**: `timps-gate owns: ok`. The full verify was not run (out of scope; S09b's covers this step).

**3. Faults.** 25 planted one at a time and removed; each turned at least one test red.
- The brief's: `preview_run_id` kept (2 red), `sets_off` not copied (1), `checkPlan` left out (1), the unused table not asked (1), the staff session let through (1), the quota with the updates (2), the quota asked with 0 (1).
- Nine swaps of neighbouring refusals. `FORBIDDEN` against `NOT_FOUND` was not swapped; the order test asserts it.
- The rest: `leave_out`, `noHome`, the mark or the job left out; the unused column not asked; options only the file holds not asked; and three in the checks repeated in the commit.

What the tests do not do: the support session is a context with `supportStaffId` set; case `load:16` (S09b) uses a real one. The ends of a load and the preview's count of new options are written with SQL, as `intake.load` does not exist yet.

## How it works

Everything is judged before the write, because counting the unread cells takes about a second and the quota reads the usage. The commit locks the project and asks again only for `project_closed`, `run_active` and `preview_outdated`. That is enough: a change of plan, files or cell options takes `preview_run_id` away (read in `store.ts`, `uploads.ts` and the sweep). `setsOff` does not, so it is read under the lock.

## What the next steps call

- **S09b, the names.** `confirm_updates` and `confirm_columns` are an `UnconfirmedError`, a kind of `IntakeConflictError`, with `missing: { updates, unusedColumns, unusedTables }` in the form of `confirm`. `answered` in `procedures/intake/projects.ts` passes on only `reason`, so the handler must catch this error first. The shared `CONFLICT` data has only `current`, `fields: string[]` and `reason`, so S09b has to decide how the names travel.
- **S09b, previews.** `startLoad` refuses only the support session. The read-only previews are refused by `changing`.
- **S09b, `QUOTA_EXCEEDED`** is the `ORPCError` of `checkQuota` and passes through as it is.
- **S08.** The run starts with `counts: { noHome }` and `cursor: { mark }`. Writing `counts` anew must keep `noHome`. `plan` is the stored plan, unchanged, which `knownOf` compares with the project's.

Deviations:
- `project_closed` and `project_removing` are refused after `NOT_FOUND` and before `run_active`, as `preview.start` does. `_common.md` does not list them, but closing a project keeps its preview, so a closed one could otherwise be loaded.
- `configuration_needed` also comes when the preview found new options that only the file holds (`other: 'new'`). `needsOf` does not count those, and C14 asks for consent to leave them out.
- A `previewRunId` that is no run of the project is `NOT_FOUND`; one of its other runs is `preview_outdated`.

For S13a: the three deviations are its DECISIONS lines. `tools/test/count-baseline.json`: the new file with 12 tests.

Skipped: none

Existing code (rule 14): nothing searched, the step is specific to this platform. Reused: `ownPlan`, `ownRun`, `checkPlan`, `needsOf`, `unusedOf`, `loadMark`, `startIntakeRun`, `checkQuota`.
