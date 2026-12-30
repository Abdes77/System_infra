# Review of TIMPVWS03 · Reading a connected project

The code is right as far as I could find: no product file was changed. The tests left ten refusals and rules unproven; each has a test now.

File changed: `packages/server/test/intake/connected/read.test.ts` (44 tests before, 53 now). No frozen contract file was changed, by the step or by this review. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Problems found

I took 31 checks and rules out one at a time and ran `read.test.ts` each time. Ten of them could go without a test failing. All are of the same kind: the code is correct, but a later step could have removed it unnoticed. S04 rewrites these files, so this matters.

| What could be taken out unnoticed | Seriousness | Test that fails now |
| --- | --- | --- |
| The question for the connection when a page of fields is saved | medium | `CW39: a sign-in while the fields are on their way` |
| The same question at the end of an object: without an account id, a table of the earlier sign-in would have become `ready` | medium | `CW39: a sign-in between the last page and the end, no account id` |
| The question for `rev` before `beginObject`: an overtaken job would empty the table | medium | `a job whose place another job moved before it begins an object …` |
| The runner's signal before `beginObject` | medium | `a job that the runner cut off before it begins an object …` |
| The lock for tenant and connection when a claim is taken. The test for two claims at the same moment passed without it, by luck of timing | medium | `CW5: two that claim at the same moment`: both jobs are now held before the lock at once |
| Status of the connection, asked in the commit | low: an edit also changes the pin | `CW7: switched off with the same version …` |
| Host of the connection, asked in the commit | low, same reason | `CW8: led to another host with the same version …` |
| The account in `binding`, beside the one of the project | low: the two are saved together | `CW8: the run keeps its account itself …` |
| The run id deciding between two claims of the same time | low | `CW5: two living claims of the same moment` |
| Pages of fields with a higher number, left by an earlier run | low | `CW11: fewer pages of fields than the last time` |

After the change I took these ten out again: exactly one test failed for each, and each was put back.

Four more removals make no test fail, because other code does the same work:
- Forgetting `checkedAt` after a page was dropped: the changed connection already makes the account be asked for again.
- The state of the table in `refuseEmptied`: `stagePage` and `endObject` refuse such a table themselves.
- The run id when saved fields are read: every page of the run overwrites or deletes the earlier ones.
- The separate branch for a first `binding` without an account id: the branch after it also puts every table out of date.

## Left as it is

- The pause for a page past the workspace's limits (`too_many_rows`, `too_many_bytes`) still has no test. S04 changes that outcome to the end of the run and tests it.
- When the vendor refuses the question for the account or a page of fields, its `Retry-After` is not known to the collector. The builder's report says so; the repair belongs in `sources/run.ts`, which is frozen here.
- `autobuild/handoff/TIMPVW/S03-unfinished.patch` (2,915 lines) came in with the reviewed range. Its README says that it goes with the step's own commit, but it is still there. It belongs to the track session, so I did not touch it.

## Also checked, by reading

- Every write of the collector goes through `save` or `beginObject`; rows and place are in one commit; `ctx.commit` is used only for the end of a run.
- No call to the vendor comes before the wait, the person, the keys and the claim were looked at.
- Order of locks: the project, then the connection. A sign-in and an edit lock the connection only, and I found no circle.
- The time of the last sign-in is read after the lock was given, and the binding is read before the account is asked for.
- The chosen objects and the account cannot be changed while a run is active or paused, so saving the account overwrites no newer choice.
- Audit entries and events hold ids, numbers and codes only.

## Commands

- The `tests` command of the plan, all seven files with every named text: `395 tests passed`, `timpvw-gate tests ok`, exit 0.
- `node autobuild/steps/timpvw-gate.mjs static`: typecheck, lint and check each `exit 0`.
- `node autobuild/steps/timpvw-gate.mjs lines 8 packages/server/src/intake/collect.ts`: ok.
- `pnpm verify` was not run as a whole: the brief leaves it to the track session.
- For the removals I ran `read.test.ts` alone, through `timpvw-gate.mjs locked`.
