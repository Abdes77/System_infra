# Review of TIP1S14

Four gaps in the documents, repaired by added lines only. No code, test or tool was changed.

## Found and changed

1. **Medium. docs/HOWTO.md, "Add a word": following it left the tests red.** `test/packs/vehicles.test.ts` and `test/packs/boats.test.ts` ask for every word of `WORD_KEYS` in their pack. Trial: a word added as the section said gave 2 failed of 897. The section now says that both packs get the word too, and that the rows of `TABLE` stand in the order of `wordTable`. Trial again with the word in both packs: 897 passed, KIP1 met.
2. **Medium. docs/HOWTO.md, "Add a pack": a fourth pack does not join by itself.** The case `three:` of `test/packs/services.test.ts` expects exactly 3 shipped packs. Trial: 1 failed of 898. The section now names the number to change.
3. **Low. docs/HOWTO.md, "Add a pack".** "Every key the pack defines" begins with the prefix was too wide: `checkPack` asks it of fields, classes, identifiers and equipment, and the shipped packs have options such as `petrol`. Also added: the KIP1 command writes a reading, what `INDUSTRY_STEP` is for, and `--no-write`.
4. **Low. docs/ARCHITECTURE.md, "Objects of a pack"** read as if every field got a `showWhen`. Added: a field no class lists, or whose type has no class field, gets none and is always shown.

docs/DECISIONS.md has two new lines `TIP1S14 (review)`: one for points 1 and 2, and one for finding TIP1-F14-C1 (the measure `count`), which stood only in the step's report. I read both sides of that finding in the code and it holds; it is still open and has to be settled before TIP2.

The trials changed files under `packages/industry-packs` and `tools/kpi/industry` for a moment and were taken out again; `git status` shows nothing there, and the package's 897 tests passed afterwards.

## Checked without a finding

- The ARCHITECTURE section, the rows in sections 1, 2 and 17 and the four HOWTO sections, read against `src`, `tools/kpi/industry.mjs`, `KIP1.mjs`, `KIP2.mjs` and `neutral-words.mjs`. A trial section and a trial figure, added as the HOWTO says, worked.
- TIP1-1 and TIP1-2 in docs/HUMAN_TODO.md against pack-facts.md and `Not confirmed:` of TIP1S09 and TIP1S10; the deviations of the earlier reports against docs/DECISIONS.md.
- Still true after the merge of main 4117a9995: no app or package imports the package, and `neutral-words` passes (3333 files, 19 exceptions). The step's figure of 3226 files is its own reading and stays.
- No frozen contract file and no barred path changed; nothing was copied, so `THIRD_PARTY.md` needs no row.

## Run

- `pnpm lint` and `pnpm check`: exit 0. `pnpm test packages/industry-packs`: 897 passed.
- Checks 1 and 6 to 17 of the step in `autobuild/plan.json`: exit 0, among them KIP1 and KIP2 with `--gate --no-write` (target met) and "no removed line".
- Not run, as told: the full `pnpm verify` and `pnpm test:e2e`. So the three checks that read `.tmp/verify/vitest.json`, `.tmp/tip1s14-verify.log` and `.tmp/tip1s14-e2e.log` were not run; those files are not in this folder's `.tmp`. The detached run in the other worktree started before this review's lines were added to the three documents.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `.dependency-cruiser.cjs`
- `packages/ads-wire-google/test/fields.ts`
- `tools/test/count-baseline.json`
