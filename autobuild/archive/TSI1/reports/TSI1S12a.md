STATUS: DONE

KSI5-pick now has p95 4.4 to 4.6 ms (target 10, this step asks 8). A content is judged once when it arrives in the process; the kernel trusts only the very object `checkContent` made, for the very definition that judged it.

Verify: exit 0 in 1908 s

## What was built

- `packages/automations/src/content.ts`: `checkContent` remembers each object it made in a `WeakMap` to the definition that judged it. `isJudged(def, content)` answers for exactly that pair. It is not exported from `index.ts`, so the public surface is the same.
- `packages/automations/src/choose.ts`: `read` takes a judged object as it is. Format and `isOut` are asked first, as before. Everything else goes through `checkContent`.
- `packages/server/src/automations/memory.ts`: `fetchContent` judges the content and keeps the object `checkContent` made; a refused one is kept as it was read. `readContents` takes the definition in place of its key (`with-version.ts` passes it).
- Tests: `packages/automations/test/judged.test.ts` (new, 10 cases) and `packages/server/test/automations/judged.test.ts` (new, 5 cases, on the real platform tables). No existing test was changed.

## Done when

1. **`node autobuild/steps/tsi1-checks.mjs tests packages/automations/test packages/server/test/automations`**: `1144 tests passed in 33 files`, `tsi1 tests ok`. The judging is counted by a stand-in around `textProblems` of `text.ts`, not by a clock. The cases asked for:
   - A judged object is not judged again: 100 picks in the kernel, 40 runs of 21 tenants on the server, one look at each text.
   - A copy with one part changed is refused, for every kind of part, frozen or not.
   - The object of definition A handed to definition B with the same key and format is judged, and refused where B is stricter.
   - A refused content is refused in each of 100 runs, in the kernel and on the server, with no log line, as before.
   - A row written anew under the same number with another hash is judged anew, both when the new text is bad and when it is good.
   - Rule 4: assigning, redefining, deleting, adding, changing the prototype and every way of changing a list throw `TypeError`, for text, texts, number, choice and switch. **Nothing had to be frozen in addition.** Tool names belong to the definition and not to a content; see Deviations.
2. **`node tools/kpi/automations-server.mjs --gate`**, three calls in a row, all with the final product code; these are all the readings I took:

   | Call | KSI5-pick p50 / p95 / p99 (ms) | cold p95 | putTotals p95 | KSI11 differ | KSI3-units right | Exit |
   | --- | --- | --- | --- | --- | --- | --- |
   | 1 | 2.13 / 4.56 / 6.91 | 11.17 | 16.37 | 0 of 1,007 | 500 of 500 | 0 |
   | 2 | 2.42 / 4.59 / 6.21 | 11.02 | 17.36 | 0 of 1,007 | 500 of 500 | 0 |
   | 3 | 2.15 / 4.44 / 6.48 | 10.65 | 17.51 | 0 of 1,007 | 500 of 500 | 0 |

   The workload was not touched. A cold pick costs more than in S12's report (p95 7.6 to 9.9 ms), because the version before the one in use is now judged when it arrives too, not only when it is needed. Cold picks have no target.
3. **`node tools/kpi/automations-kernel.mjs --gate-known`**: exit 0, twice, `0 problems`. KSI1: 0 of 100,000 histories (3,997,475 events) break a rule. KSI2: 105 cells missed of 484. Both are the figures of `autobuild/kpi.json`.
   KSI1 took 43.0 s, against 28.2 s in `kpi.json` (limit 60 s). With the old two files put back for one run it took 38.5 s on this machine, so most of the difference is the machine; one run each does not say whether the other 4.5 s are this step's. Apart from the seconds, the output of the two runs is identical.
4. **Planted, tried and undone**:

   | Fault | Tests that fail |
   | --- | --- |
   | the kernel trusts any frozen object | 15, 5 of them in the kernel's `judged.test.ts` |
   | the kernel trusts by the key of the definition | 2: one in each `judged.test.ts` |
   | a definition that can still change is trusted (my own) | 1 |
   | the process keeps the content as it was read (my own) | 3 |

5. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each. The first typecheck found a type error in my new test; it was repaired before these runs and before the full run.
   **Full run** (`tsi1-checks.mjs full TSI1S12a`): 78,926 tests passed, 52 skipped, `tsi1 full ok`. The code was not changed after it.

## Deviations:

- **One guard more than the brief asks.** A judgement is remembered only when the rules of the definition (`parts`, `toolNames`) can no longer change: frozen all the way down, no getter. Every definition of `defineAutomation` is. For one written by hand each pick judges as before; otherwise a definition changed after the judging would let an old answer stand.
- Rule 4 names "tool texts" as a kind of part. There is no such kind in `contract.ts`; the five kinds that exist are tested.
- A content is judged also when its version has another format than this process. The kernel still refuses it by its format first, so only the time of one check is spent.

## Skipped:

None. Rule 14: nothing here is generic, so nothing was searched.

## For the documents:

- A content is judged once per process, when it arrives (`memory.ts`); the kernel knows the object `checkContent` made for that definition (`isJudged`), never a copy, a hash or a key.
- `choose` now answers the kept, frozen object itself where it answered a new frozen copy in every pick.
- A definition not made by `defineAutomation` is judged in every pick.

Frozen files changed: none.
