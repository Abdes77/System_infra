# Review of the plan of TBLK3

31 December 2026. Three critics on Opus at high, who did not write the plan: completeness and architecture (A1 to A14), step design (S1 to S15), model, effort, cost and time (C1 to C10). Every finding was checked against the code. Applied: 37. Declined: 2, one of them in part. A second and last round (R1 to R6) and four additions stand at the end; there the script was tried again. The order of commands was tried against `autobuild/ab.mjs` in a scratch run, `publish`, `await`, `whole`, `late`, `checks` and `accepted` of `autobuild/steps/tblk3.sh` in a scratch clone with a stand-in for `gh` and a local remote (green, red, unfinished and cancelled runs, a conflict with main, a late change).

## Completeness and architecture

| Finding | Verdict | Where |
| --- | --- | --- |
| A1 MUST: an arg the operation does not declare | right | S02b, step 4 of the run and its tests: the run ends, only declared args reach `toInput` |
| A2 MUST: an outcome nobody knows that arrives as a gateway error | right | S02b, "Once only" and KB5: 5xx, their codes, an error with neither code nor status |
| A3 MUST: one optional flag stops a preview | right, both stops | S02a: the flag from every preview, and a preview client that sends no operation; S02b: tests through the real `Preview`; S10, point 8 |
| A4 MUST: the question cannot use the people lookup | right | S04: a query of its own with loading and failed; the address or the id beside a name; two members of one name |
| A5 MUST: three first operations do not say who or what | right | S09: `names` on `remove` and `revokeInvitation`, the words of `setRoles`, the attack cases on the real entries; S04: `names: 'invitation'` |
| A6 MUST: the person is bound at the call and not at the press | right | S02b: the cache of the press is carried through; a change of person at three places |
| A7 MUST: where `ours` is read | right, checked with the briefs TBLK4S06 and S07 | S02a, "Whose page it is": `ours` and the key at the open page, for a button and for `modules.run`; S04, S06 |
| A8 SHOULD: three shapes of `errors` | right | S02b fixes the form of `problemOf`; S03 and S09 use it |
| A9 SHOULD: the rule for an address contradicts its tests | right | S05: the text is judged first, then `URL` |
| A10 SHOULD: what the question lists | right | S04: every arg that is sent, each cut at 200 characters; S11 |
| A11 SHOULD: a role id the seed does not have | right | S11: `$id:x_member` |
| A12 SHOULD: what `then` reads | right | S02b: the answer's row only; S07: offered only for `result: 'row'` |
| A13 SHOULD: the third attack behind "Open" | right | S05, on a stand-in operation that makes a key |
| A14 SHOULD: the version of another row | right | S02b, "The version" |

## Step design

| Finding | Verdict | Where |
| --- | --- | --- |
| S1 MUST: `publish` between two steps cannot run | right | plan notes and S03 (the carrier now): pause, gate, publish, resume, next |
| S2 MUST: four attempts lead a build to Fable | right | `max_attempts` 2, never `retry`; notes, DECISIONS line in S01 |
| S3 MUST: a step can close without a passed review | right in the danger; its repair by `replan` works only after the step has closed, because `replan` is refused while a step is in review | notes, "REVIEW": the gate of a third try only after `tblk3.sh checks` is green, so that it never closes that way |
| S4 MUST: nobody repairs a red run of S11 | right | S11 publishes and awaits before its own gate, which asks for the run |
| S5 MUST: a red run on GitHub outvoted by one here | right | `whole`, `covered`, `accepted`: GitHub's word on the same code first; a run here holds the browser suites too |
| S6 MUST: the figure of main's first load goes stale | right | `main-shell`, given by `publish` after a merge; `shell` refuses a figure of another main |
| S7 SHOULD: a later reviewer does not see committed changes | right | "For the reviewer" of every carrier |
| S8 SHOULD: the acceptance has no review | right, second option | S13: its reviewer compares the table with the records, asked for by the gate; DECISIONS line in S01 |
| S9 SHOULD: S02 is too big | right | S02a and S02b; carriers counted again |
| S10 SHOULD: users of the registry missing in `reach` | right | `reach`; for S04 and S05 the notes name the whole runs that hold those tests |
| S11 SHOULD: S10 may not repair the finder | right | S10 |
| S12 SHOULD: nothing enforces the reading on Fable | right | `tblk3.sh late`, in `publish` and in the gates of S11, of a repair step and of S12 (R2) |
| S13 SHOULD: the browser check passes with one case | right | `tblk3.sh browser`: five titles and the scan |
| S14 SHOULD: two briefs differ from their gates | right | S07: `shell`; S05: "Owns" |
| S15 SHOULD: `await` can be cut off | right | notes; its last line `AWAIT-END` |

## Model, effort, cost and time

| Finding | Verdict | Where |
| --- | --- | --- |
| C1 MUST: S03 on Opus | right: one package, no finding of A makes it cross | sonnet, medium; on Opus after one failure |
| C2 MUST: S07 on Opus | right: A12 stays inside the builder | the same |
| C3 MUST: two ways to Fable are open | right | notes, "Order of commands" and "REVIEW" |
| C4 MUST: a late change is not read on Fable | right | as S12 |
| C5 MUST: a red run between S11 and S12 | right | as S4; S12 blocked: a repair step by `replan` |
| C6 SHOULD: gates repeat a run just made | **declined** by the coordinator: a gate runs its checks itself; only the whole run on exactly the same code counts for it (order 1031). Running tests beside the other parts was looked at and left: TBLK1 saw 148 of 8,820 cases run out of time beside a second lane | notes, "Time" |
| C7 SHOULD: the new files against the limits of K1 and K2 | right, without cutting a case | S09: the seconds of both whole suites in the report; the budget itself: R5 |
| C8 SHOULD: S02 is too big | right | as S9 |
| C9 SHOULD: S10 and S11 read the reports | right | S10, S11; two files more for the reviewer of S10 |
| C10 SHOULD: `downloadBlob` exists | right | S05: moved to `@erp/ui`, one copy |

## Second round

One critic on Opus at high. All six applied.

| Finding | Verdict | Where |
| --- | --- | --- |
| R1: a red run on GitHub counts as green after one more line in docs/ | right | `tblk3.sh`: `whole` and `start` compare the code with docs/ for a carrier itself; `start` refuses code that is red on GitHub |
| R2: a repair step before S12, or a replanned carrier, gets no whole run, and the way round skips the reading on Fable | right | `tblk3.sh`: every step of plan.json with a review may carry a run; `late` and an exact `whole` for every step from S11 on; S12, S13 and `accepted` count the newest run of exactly the code as it is; `late` in the gate of S12; notes, "Order of commands" |
| R3: the list of files read on Fable has gaps | right | `LATE` in `tblk3.sh`: `AppRuntime.tsx`, the client's `api.ts`, `OperationForm.tsx`, `page-of.ts` (named in S02a); a file in a `FABLE:` line is in the fingerprint |
| R4: the reviewer of S04 is not told of changes already committed | right | S04, "For the reviewer" |
| R5: the budget of the K2 suite rests on its fastest reading | right | S09: K1 and K2 measured before and after on one machine, the matrix file at most 10 s, K2 under 100 s, or at most those 10 s more when it was over before; limits as they are, no case cut |
| R6: S05 asks for one `createObjectURL` where it may not touch a third | right | S05: one place in `packages/**`; the one of the sign-in page stays |

Additions of the chain session and the board:

| Addition | Where |
| --- | --- |
| Pages that came in by a way TBLK3S08 lets pass, with the key off: no button, no run in the browser | S10, point 9 |
| One line on when an action and a block count as held | S08, docs/HOWTO.md; S13 keeps it |
| After S09: whether TBLK5 and TBLK6 can start with `--early`, and with what | notes |
| Order 1299: a call that waited for the catalogue is dropped when the person or the session changed meanwhile | S02a, "Whose call it is", its tests and its reviewer; S02b, step 6 |

Tried in a scratch clone with a stand-in for `gh` and a local remote, 36 calls, each with the exit code it should have: red on GitHub with a green run here, before and after one more line in docs/; a repair, published and green; a repair step between S11 and S12 without a reading, with one, and with one made before the last change; S12 after it, with a late change nobody read, and with the newer run red beside an older green one; `late` at the closing; a replanned carrier.

## Warning of `validate`

The last step is `docs` and not `accept`: the documents give the figures of the acceptance, as the spec and `autobuild/CHAIN.md` order it.
