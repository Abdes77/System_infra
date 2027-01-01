# Review of TIMPSS08a: May this load start

No error found in the code; `load-start.ts` was not changed. One test case was added to `packages/server/test/intake/load-start.test.ts` for two faults no test saw. No frozen contract file, no protected path and no attack case changed.

## Found

| What | How serious | What I did |
| --- | --- | --- |
| `setsOff` is read under the lock, because changing it leaves the preview valid. Taking it from the first read instead left all tests green: a load could have set off what the person had just switched off. | Missing test | Case "takes what the project sets off as it is at the write, and the consent as it was given" |
| A run that always said `leave_out = true` left all tests green: a consent nobody gave would have stood on the run and been followed by S08. | Missing test | The same case: without the consent the run says `false` |

## Faults planted

One at a time against `load-start.test.ts`, each removed again.

| Fault | Seen by |
| --- | --- |
| Brief: `preview_run_id` kept | "keeps its own copy …", "uses a preview once …" |
| Brief: `sets_off` not copied to the run | "keeps its own copy …" |
| Brief: `checkPlan` left out | "come in their order …" |
| Brief: the unused table not asked | "is named by the refusal …", "is what is left now …" |
| Brief: the staff session let through | "come in their order …" |
| Brief: quota counted with the updates | "lets a full workspace …", "counts the new records …" |
| Brief: quota asked with 0 | "lets a full workspace …" |
| In the commit: preview, or open project, not asked again | "asks again with the project locked …" |
| In the commit: active run not asked again | the same, and "makes one run of two starts at once" |
| Warnings of the plan refuse too | five tests |
| Any name in `updates` counts for every table; `records.csv` not asked | "come in their order …" |
| New options only the file holds not asked | "an option only the file holds …" |
| `setsOff` from before the lock; `leave_out` always true | green before, red with the new case |

## The points I was asked to look at

- **Two starts at once.** The commit locks the project first, then asks for an active run. The second start waits and gets `run_active`. `startIntakeRun` asks once more.
- **A preview used twice or gone stale.** Every change of plan, cell options, files or staging, and a restore, sets `preview_run_id` to null with the project locked. A preview's id never comes back, so the comparison in the commit covers plan, counts and what was settled. `setsOff` is the exception, and is read there.
- **Rights.** `checkPlan` runs at each start with the access of the request. On the request path the roles may come from the shared cache, about 30 seconds old, as for `preview.start`. That is acceptable only because S08 has to read them past the caches at every hand-over.
- **Quota.** Only the new rows, only when there are any, after every other refusal. Two projects started at the same moment may together pass the limit: usage is measured, not reserved, as for the CSV import.
- **What a refusal tells.** Unknown, somebody else's and malformed ids are all `NOT_FOUND`, before anything else of the project is said. A field the person may not see is `unknown_field`, by its place in the plan. The `confirm_…` names are tables and columns of the person's own source.

## The builder's deviations

All three are right.
- `project_closed` before `run_active`: closing keeps the preview, so a closed project could otherwise be loaded. `preview.start` has the same order.
- `configuration_needed` for new options only the file holds: C14 asks for that consent, and `needsOf` does not count them.
- A run of another project is `NOT_FOUND`, another run of this one `preview_outdated`: follows `_common.md`.

## What S08 must know

- Read the rights past the shared caches at every hand-over, the first one too. A start may have passed with rights of about 30 seconds ago.
- The run begins with `counts: { noHome }` and `cursor: { mark }`. `saveCursor` replaces the whole cursor, so carry `LOAD_MARK` along; writing `counts` must keep `noHome`.
- Take plan, `sets_off` and `leave_out` from the run. `leave_out` false means nothing new was needed at the start, not that it may be dropped silently.
- `onChangedHere` is not in the mark. It cannot change while the run is active, so reading it from the project is safe.

## What S09b must know

- The handler must catch `UnconfirmedError` before `answered` does: it extends `IntakeConflictError`, and `answered` passes on only `reason`. The names are in `missing`, in the form of `confirm`. The shared `CONFLICT` data has no field for objects, so S09b has to decide how they travel. `missing` holds the source's own names: not for a log, an audit entry or an event.
- `startLoad` refuses the support session only. The read-only previews need `changing`.
- The support session is tested here with a made context; `load:16` has to prove the real one.

For TIMPS2: the design clears `preview_run_id` at the end of an undo. An undo that stops half-way has already removed records, so it should be cleared when the undo starts; else an old preview could still start a load.

## Checks, after the change

- `pnpm test packages/server/test/intake/load-start.test.ts packages/server/test/limits`: 15 files, 216 tests, all passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/timps-gate.mjs owns TIMPSS08a`: ok.
- The full verify was not run (`_common.md`).

For S13a: `tools/test/count-baseline.json` has to count 13 tests for the new file, not 12.

## Not checked

- The builder's nine swaps of neighbouring refusals were not repeated; I read the order test, which holds each refusal while the later ones are wrong too.
- The start through the API and a real load after it: neither exists yet.
- How long a start takes on the largest project (`unusedOf` counts the cells anew).

Copied files: none, so no row in `THIRD_PARTY.md`.
