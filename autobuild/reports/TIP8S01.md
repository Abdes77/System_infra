STATUS: DONE

The contract of module layers is written, with its types, issue codes and three frozen case suites. A whole `pnpm verify` on this tree ended with exit 0. It is the fifth whole run; the fourth was green too, on an older tree.

Verify: exit 0
Verify time: 4190 s

## The whole runs

The brief allows three. The orchestrator allowed the fourth and the fifth in messages: the fourth after the third was red on one known file, the fifth because the merge of main b7b7de539b rewrote three files of this step's change and so made the green log of run 4 stale.

| Run | Tree | Result | Failed |
| --- | --- | --- | --- |
| 1 (from 29 December, 5062 s; `.tmp/tip8s01-verify-first.log`) | before main 79c123d8e2 | exit 1; 146,275 passed, 5 failed | `packages/server-admin/test/revenue/deletion.test.ts` (4), `tools/test/vitest-projects.test.ts` (1, 5,945 ms of its 5,000 ms) |
| 2 (30 December, 5238 s; `.tmp/tip8s01-verify-second.log`) | the same | exit 1; 146,274 passed, 6 failed | `packages/server-admin/test/revenue/deletion.test.ts` (the same 4), `packages/server/test/sites/door/review-order41.test.ts` (1), `packages/ads-wire-google/test/media.test.ts` (1) |
| 3 (30 December, 02:23 UTC, 4203 s; `.tmp/tip8s01-verify-third.log`) | with main 79c123d8e2 | exit 1; 147,687 passed, 1 failed | `packages/ads-wire-google/test/media.test.ts` (1) |
| 4 (30 December, 03:37 UTC, 4351 s; `.tmp/tip8s01-verify-fourth.log`) | HEAD f293f34bfc: main 287ac68c80 and the picked repair d4d0c906cd | exit 0; 150,877 passed, 0 failed, 89 skipped | none |
| 5 (30 December, 05:48 UTC, 4190 s; `.tmp/tip8s01-verify.log`) | HEAD 60f74b16f2: with main b7b7de539b | **exit 0**; 154,074 passed, 0 failed, 89 skipped | none |

- Run 4 stood on a repair of the tests of `packages/ads-wire-google` that was picked onto this branch before main held it. Run 5 needs no such thing: by the orchestrator's message main b7b7de539b holds that repair.
- Main b7b7de539b changed nothing the clauses, types or cases of this step stand on: in `packages/industry-packs/src` the types, lists and objects are the same, and in `packages/config` it added feature keys, `trial-defaults.ts` and a change in `test/contract/helpers.ts`, which the suites do not use. No repair of this step was needed.
- Each red file of runs 1 to 3 passed when run alone. This step changed nothing in those packages.
- The 89 skipped tests and 41 skipped files of run 5 are not of this step: `packages/config/` has none that did not pass.
- No file of the change outside `autobuild/` and `docs/` is newer than the log of run 5.

## Done when

1. **`self.test.ts` passes with the counts, nothing skipped; `tools/contract-pending.json` stays `[]`: holds.** The gate's vitest command over `packages/config/` answered `2002 tests passed, every label counted`. Titles `fails when wrong:`: compose 41 (24 wanted), pins 19 (16), pin issues 11 (7), plan 24 (17); `types:` 3 (3). `cat tools/contract-pending.json` gives `[]`.
2. **All other tests of `packages/config` pass unchanged; `PINS_MAX` is 1: holds.** The same run: 0 not passed. `git diff --stat HEAD -- packages/config/test` is empty (only new files). `packages/config/src/contract.ts` line 77: `export const PINS_MAX = 1;`.
3. **Each clause is written, `frozen.mjs` passes, one record line per changed file: holds.** `node tools/checks/frozen.mjs`: `frozen ok: 58 frozen files match the manifest`. `docs/DECISIONS.md` has six record lines, one per file below. The gate's search for 3.7 and its words in `configuration.md` passes.
4. **`node tools/checks/contract.mjs` passes: holds.** `contract ok: 14 exports in range (30 days, 365 for -public) of 2026-12-30, 1010 procedures compared`.
5. **`pnpm verify` exits 0: holds.** Last lines of the log: `verify: ok in 4190.3 s`, `TIP8S01 verify exit 0`.

Before run 5, `pnpm typecheck`, `pnpm lint` and `pnpm check`, side by side: 0, 0, 0.

Two things the checks do not show:
- In the first attempt the suites were also run against throwaway versions of `composeLayers`, `pinsAfter`, `pinIssues` and `planLayers`, written outside the tree and not kept: all 95 cases passed, so every case can be met. Not repeated in the second attempt; the suites have not changed since.
- `packages/config/tsconfig.json` covers `src` only, so `pnpm typecheck` does not check the type assertions in the tests. The first attempt ran `tsc` over the new files by hand, without an error; not repeated either.

Changed or new frozen files:
- `docs/contracts/configuration.md`
- `docs/contracts/permissions.md`
- `packages/config/test/contract/layers/compose-cases.ts`
- `packages/config/test/contract/layers/pins-cases.ts`
- `packages/config/test/contract/layers/plan-cases.ts`
- `packages/config/test/contract/layers/self.test.ts`

Rule 14: nothing generic, no search.

Deviations:
- **States of a pack.** The brief puts the packs' entries first for every field under `options`. For `unit.states` clause 3.7 keeps the order of the module's own options and only lays the pack's names over them; else a renamed state would stand before all others. Design D3 and the brief of TIP8S04 say "over the neutral states". Classes follow the brief.
- **`already_pinned` in 7.16.** The brief's order for 7.16 does not name it, its list of cases does. It stands after `unknown_template_version` and before `two_bases`. `pinIssues` gives at most one issue.
- **`not_pinned`.** The design's section 6 says "only for a base". The contract refuses an `upgrade` of any template that is not pinned, as the brief of TIP8S08 does.
- **Manifest on a base.** Design 3.1 says "only on a module"; the clause allows it on a base for `when`, as this brief says.
- **`fast-check`** is a development dependency of `packages/config` as asked, but nothing here uses it yet: its errors are not `AssertionError`s. TIP8S04 uses it.
- **Locales.** No text was added: no test asks for one per code.
- **Five whole runs instead of three**, with the orchestrator's permission.
- The remaining choices are in `docs/DECISIONS.md`, lines `- TIP8S01:`.

Skipped: none.

For the chain session:
- **TIP8-F01-1** (repaired) `deletion.test.ts`: by the brief repaired in main 79c123d8e2; not red in runs 3 to 5.
- **TIP8-F01-2** (repaired) `review-order41.test.ts`: the same; not red in runs 3 to 5.
- **TIP8-F01-3** (repaired, in main since b7b7de539b by the orchestrator's message) `packages/ads-wire-google/test/media.test.ts`, "builds the largest image": `Maximum call stack size exceeded` in the regular expression of `test/fields.ts`, red in runs 2 and 3, not in runs 4 and 5.
- **TIP8-F01-4** (open, seen once) `tools/test/vitest-projects.test.ts`, "isolates the files that mock": 5,945 ms of its 5,000 ms in run 1, not red in runs 2 to 5. It can go red again on a busy machine.
- **TIP8-F01-5** (TIP8S03) `RoleBody` needs the member `grants` (`packages/config/src/format/schema.ts`), while the brief refuses `grants` in a module's file whatever it holds. `parseModule` has to put `grants: {}` into the document it answers; the contract says so in permissions.md 1.1.
- **TIP8-F01-6** (TIP8S04) The brief takes the types of all raw layers as present. Clause 3.7 leaves out a type that its own `when` removed, and a frozen case holds that.
- **TIP8-F01-7** (TIP8S08) The brief wants one `requires` issue per missing entry. Section 4 of the contract allows each pair of path and code once, so a module has one issue whose message names all it lacks; the member `requires` lists each.
