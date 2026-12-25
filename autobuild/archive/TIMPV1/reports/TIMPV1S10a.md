STATUS: DONE

# TIMPV1S10a: Documents

The documents of TIMPV1S10 are put back from `autobuild/failed/TIMPV1S10.patch` (`--exclude=docs/DECISIONS.md`), read against this brief and the code, and renamed to this step. No code and no test changed. No full `pnpm verify` (gate note).

## Done when

The commands are the 12 checks of this step in `autobuild/plan.json`, run in order on the finished documents with a small script; after them only this report was written.

| Item | Check | Result |
| --- | --- | --- |
| Each section exists once, with the words the gate looks for | 1 to 6 and 8 (ARCHITECTURE, HOWTO twice, THREAT_MODEL, HUMAN_TODO, UI_DEFERRED, BUILD_REPORT) | exit 0 each |
| The terms line is first in its section | 5 | exit 0; first line `TIMPV1-1 (owner, first): the terms.` |
| A decision line for each of S1 to S12 | 7 | exit 0 |
| No line removed from a shared document but for points 4 and 5 of HOWTO | 9 | exit 0; `git diff --numstat 869ea4c4`: `docs/HOWTO.md` 37 added, 3 removed, the other shared documents 0 removed |
| No file outside the track changed since `main`, none deleted | 10 (and 11: the three key lists hold only the one key) | exit 0 each |
| `node tools/verify.mjs --only check` exits 0 | 12 | exit 0 |
| No section or line stands twice | `grep -E '^## ' <file> \| sort \| uniq -d` on the six documents; the same on the lines of the track's part of `docs/DECISIONS.md` | no output |

## V lines

Tests are under `packages/server/test/intake/sources/` unless said otherwise; the names were looked up with `grep`, the tests were not run again.

| Line | Where it is, and the test that proves it |
| --- | --- |
| V1 | `intake/sources/run.ts` (`callVendor`), `pipedrive.ts`; `run.test.ts` "V1: a failure keeps its status", `pipedrive.test.ts` "a used cursor the vendor refuses with 400 is cursor_expired" |
| V2 | `answer.ts`, `run.ts`; `answer.test.ts`, `run.test.ts` "V2: ...", kit case `deep-nesting` |
| V3 | `cells.ts`, `run.ts`; `cells.test.ts` "V3: ...", `run.test.ts` "V3: ...", kit case `bad-text` |
| V4 | `run.ts` (`readSlice`, `askSource`), `define.ts`; `run.test.ts` "V4: ...", `harden.test.ts` "A7: after a token refresh" |
| V5 | `run.ts` (`CODES_OF_CALLS`); `run.test.ts` "V5: ..." |
| V6 | `pipedrive.ts` (`account`); `pipedrive.test.ts` "says whose account it reads", kit case `account` |
| V7 | `define.ts` (`SOURCE_LIMITS`), `run.ts`; `run.test.ts` "V7: ..." |
| V8 | `define.ts`, `run.ts`, `pipedrive.ts`; `run.test.ts` "V8: ...", kit case `notices` |
| V9 | `pipedrive.ts` (`askByStart`), kit cases `three-pages`, `row-deleted`; `pipedrive.test.ts` "lists read by offset (V9)" |
| V10 | `packages/server/test/connectors/registry.test.ts`: `KEYS`, `KEYS_WITH_OAUTH`, `SAMPLE_SETTINGS` |
| V11 | `run.ts`, `cells.ts`, `define.ts`; `run.test.ts` "V11: ...", `define.test.ts` "V11: refuses a connector", `pipedrive.test.ts` "rate headers (V11)" |

The architecture section says for each what holds (table "What holds for V1 to V11").

## Written

- `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md`, `docs/BUILD_REPORT.md`: one new last section each. `docs/HUMAN_TODO.md`: its section was already in the tree and is unchanged.
- `docs/HOWTO.md`: "Add a source to read from", points 4 and 5 of "Add a connector", one row in "Commands".
- `autobuild/UI_DEFERRED.md`: four rows of TIMPV1S10a (track TIMPV1; platform picker, token field, objects with counts and choice, progress with the reason for a wait; procedures TIMPS's and TIMPVW's, not built yet).
- Changed against the patch: the step is named TIMPV1S10a; BUILD_REPORT has one line on the replaced steps (S05a, S07a, S09a, S10a, with S06b added) and why.
- `docs/DECISIONS.md`: 13 lines renamed, 1 new line.

## Deviations

- The 13 lines of TIMPV1S10 in `docs/DECISIONS.md` are renamed where they stand instead of only adding at the end: they are not on `main`, and a second set would stand twice.
- From the old report, still true: K6 is written as "limits met, shell 0.06 kB larger than at the start", not "target met", because the target says "not worse" (the difference was not traced). HOWTO point 5 names both `startTestServer` and `createTestEgress` in `@erp/egress/testing`. The HOWTO source section also names the key list of `contract.test.ts`.

Skipped: no live check of Pipedrive (`docs/HUMAN_TODO.md`, TIMPV1-1 to TIMPV1-4). Rule 14: no search, documents only. UI deferred: the four rows above. `autobuild/state.json` was already changed when I started and is not mine; `autobuild/failed/TIMPV1S10.blocked-report.md` was there untracked.
