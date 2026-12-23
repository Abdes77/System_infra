STATUS: BLOCKED

# TIMPV1S10: Documents

Every section of the brief is written. One "Done when" item cannot hold: three files outside the plan's list of the
track changed since `main`. TIMPV1S05a changed them (the key list and the two test plans); this step may not touch
them and they cannot be reverted without breaking the tests. The fix is in the plan check, not in the documents.

## What the orchestrator has to do

Add these three paths to the allow list of the step's "files outside the track" check in `autobuild/plan.json`, as
TIMPV1S05a's own plan did for them:

- `packages/api-contract/test/contract.test.ts`
- `packages/server/src/testing.ts`
- `packages/server/test/billing/support.ts`

Their diff against the merge base 869ea4c4 is only `intake.pipedrive` in the key list and the title, and the
`intake.*` exclusion with its comment in the two test plans (commit 30e93cac4; `git diff` read). Nothing else needs
to change; the other ten checks of the step pass on the working tree.

## Done when

The commands are the step's eleven checks of `autobuild/plan.json`, run in order after the last edit.

| Item | Check | Result |
| --- | --- | --- |
| Each section exists once, with the words the gate looks for | 1 to 6 (ARCHITECTURE, HOWTO twice, THREAT_MODEL, HUMAN_TODO, UI_DEFERRED) and 8 (BUILD_REPORT) | exit 0 each |
| The terms line is first in its section | 5 | exit 0; first line `TIMPV1-1 (owner, first): the terms.` |
| A decision line for each of S1 to S12 | 7 | exit 0 |
| No line removed but points 4 and 5 of HOWTO | 9 | exit 0; `git diff --numstat`: 3 lines removed in `docs/HOWTO.md`, 0 in the other documents I edited |
| No file outside the track changed since `main`, none deleted | 10 | **exit 1**: lists the three files above. `git diff --diff-filter=D` against the merge base is empty |
| `node tools/verify.mjs --only check` exits 0 | 11 | exit 0: `check ok: ... selftest`, `verify: ok in 72.8 s` |

No full `pnpm verify`: the gate note asks for none.

## V lines

| Line | Where it is, and the test that proves it (tests under `packages/server/test/`) |
| --- | --- |
| V1 | `intake/sources/run.ts` (`callVendor`), `pipedrive.ts`; `intake/sources/run.test.ts` "V1: a failure keeps its status", `pipedrive.test.ts` "a used cursor the vendor refuses with 400 is cursor_expired" |
| V2 | `answer.ts`, `run.ts`; `answer.test.ts`, `run.test.ts` "V2: ...", kit case `deep-nesting` |
| V3 | `cells.ts`, `run.ts`; `cells.test.ts` "V3: ...", `run.test.ts` "V3: ...", kit case `bad-text` |
| V4 | `run.ts` (`readSlice`, `askSource`), `define.ts`; `run.test.ts` "V4: ...", `harden.test.ts` "A7: after a token refresh" |
| V5 | `run.ts` (`CODES_OF_CALLS`); `run.test.ts` "V5: ..." |
| V6 | `pipedrive.ts` (`account`); `pipedrive.test.ts` "says whose account it reads", kit case `account` |
| V7 | `define.ts` (`SOURCE_LIMITS`), `run.ts`; `run.test.ts` "V7: ..." |
| V8 | `define.ts`, `run.ts`, `pipedrive.ts`; `run.test.ts` "V8: ...", kit case `notices` |
| V9 | `pipedrive.ts` (`askByStart`), kit cases `three-pages`, `row-deleted`; `pipedrive.test.ts` "lists read by offset (V9)" |
| V10 | `connectors/registry.test.ts`: `KEYS`, `KEYS_WITH_OAUTH`, `SAMPLE_SETTINGS` |
| V11 | `run.ts`, `cells.ts`, `define.ts`; `run.test.ts` "V11: ...", `define.test.ts` "V11: refuses a connector", `pipedrive.test.ts` "rate headers (V11)" |

The architecture section says for each what holds (table "What holds for V1 to V11"). I took the test names from the
reports and reviews of S02 to S08 and did not run the tests again.

## Written

- `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md`, `docs/HUMAN_TODO.md`, `docs/BUILD_REPORT.md`: one new last section each.
- `docs/HOWTO.md`: "Add a source to read from" before "Commands", points 4 and 5 of "Add a connector", one row in "Commands".
- `autobuild/UI_DEFERRED.md`: four rows of TIMPV1S10. `docs/DECISIONS.md`: 13 lines (S1 to S12, and the K6 wording).

## Deviations

- K6 is written as "limits met, shell 0.06 kB larger than at the start", not as "target met": the target says "not
  worse". Whether the track's catalog texts and feature key make the difference was not measured.
- The gap between the brief and the code on point 5 of HOWTO: `startTestServer` and `createTestEgress` are both in
  `@erp/egress/testing`, so the point names both there.
- The HOWTO source section also names the key list of `contract.test.ts`, which the brief's list of shared lines does
  not have.

Skipped: no live check of Pipedrive (`docs/HUMAN_TODO.md`, TIMPV1-1 to TIMPV1-4). Rule 14: no search, documents only.
UI deferred: the four rows above. `autobuild/state.json` was already changed when I started and is not mine.
