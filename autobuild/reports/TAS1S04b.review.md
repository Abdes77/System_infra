# TAS1S04b · review

No changes needed.

Reviewed: the diff fe5489f19..929bd65bf, and its files as they stand after the merge of main (f5772dfa4).

## What was checked

- **From the switch to the last possible request, every cache just filled.** All tenants: under 5 s, because the mode is cached from the start of its read. One tenant: 30 s from the end of the read of its state, plus the milliseconds of that read. Only the second read of the mode stands after the features, so when it fails it can add its 4 s to the 30, as `docs/DECISIONS.md` says. During such an outage the last known mode also counts for up to 5 minutes. That is TAS8's rule in `mode.ts`, which this step may not change.
- **Every request is preceded by the look**: `mayAsk` runs before the first step, between steps and before the fallback model. `runModelSteps` starts nothing on its own (`maxRetries: 0`, `onRefusal: 'return'`). The request for a permit does not exist yet (TAS1S07).
- **A save that asks only at the start of the call**: one is left, `settledProposals` in `turns/resume.ts`. It finishes a save that a killed call had begun, and asks no mode. The builder reports it, and the brief of TAS1S06b gives that stop to `confirmProposal`. Until TAS1S06b is built, "no save runs later" does not hold for this one case. No other save starts inside a turn.
- **Proposals**: `storeInTurn` is the only place that stores one in a turn, and it asks before its transaction. After `off` the call gets no answer and no entry.
- **The state cannot be read** (tried with a scratch test, removed again): no further request and no proposal. The error used was not one that counts as a lost connection, so the turn ended `failed`, `internal`; a real lost connection is classed as `busy` by `reasonOf` (read, not run).
- **`runtimeNow`**: takes the tenant id from the resolved host, never from input; uses the app's one reader; stays in the context that `freshAccess` builds again. No second cache, no import of `billing/` or `auth/`. No duplicate of something the repository has.
- **`assistantFiles.add`**: `off` is refused before anything is looked up. `addFile` writes only through `commitChange`, so the test's count of rows, audit rows and events covers jobs too.
- **The merge**: `rpc.ts` differs from the step by one comment of main. The two files of `test/assistant-files` hold both the fresh start and end of main and the fixed mode of this step. The `docs/DECISIONS.md` lines stand under the track's heading.
- **Frozen paths**: the step changed none, and no frozen contract file. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## What was run (on the merged code, 2fc2dd123)

- `turn-stop.test.ts`, `test/assistant-files`, `feed/rpc-lazy.test.ts`, `ai/model-callers.test.ts`: 11 files, 152 tests passed.
- `test/assistant/turn*` and `mode`, `test/front-door`, `api-contract/test/assistant*`: 18 files, 516 tests passed.
- Three faults put in one at a time, `turn-stop.test.ts` run on each, then taken out: the mode asked once (1 test red), no look before a proposal (10 red), `fresh` ignored (1 red).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run: the full `pnpm verify`, as the chain asked. It is still open, see the builder's report and finding TAS1-V1.
