# TBLK1S10 · Documents: review

Both recipes were followed in a scratch clone (since deleted), with the examples copied out of `docs/HOWTO.md` by a script and `origin/main` set by hand, so that the comparison with main ran. Eight problems, all in the text, all corrected. No code changed.

## Found and corrected

1. **Medium, `docs/HOWTO.md`, first staff view or operation.** With the three additions the recipe names, `packages/api-contract-admin/test/contract.test.ts` failed ("contractToJson describes every procedure with its meta"): it names every member of `meta`, and `effect` is new. The recipe now names that case. The file is not a frozen contract.
2. **Medium, `docs/HOWTO.md`, merging main.** The recipe asked for a run of the check only after a conflict. Two branches that each raise a ceiling from 69 to 70 merge without one, and the check is then red (70, but 71 lines). While a merge is not committed, the check also compares with the main from before it: a line for `TBLK9` passed there and was refused after the commit. The text now says to run it after every merge, once committed.
3. **Medium, `docs/HOWTO.md`, tenant example.** `confirm` used `shell:members.removeTitle` and `removeText`, which hold `{{name}}`. Nothing in the design or in `packages/blocks/src/modules.ts` fills it. The example now uses new texts, and "Texts" says to write them without a `{{…}}`.
4. **Low, `docs/HOWTO.md`, sentences of the check that were missing:** the allow file that cannot be read (it then reports every screen as new, about 90 lines), a line without kind or name, a source file that cannot be parsed, and `registers … block types, but …`.
5. **Low, `docs/HOWTO.md`:** a converted screen lowers the ceiling only when its line named a track; a `stays` line is not counted in it.
6. **Low, `docs/HOWTO.md`:** a block type listed under `alsoCounted` counts too (`meetings` today).
7. **Low, `docs/ARCHITECTURE.md`, "Shared parts":** `PageStateView` had been dropped from the list of `@erp/ui/page-parts`; it is back.
8. **Low, `docs/BUILD_REPORT.md`, "Not verified":** TBLK1S09 reports that the p95 of K4 rose from 876 ms to 2,191 ms and was not investigated; the section left that out. Added.

## For the chain session

To "Other running tracks, when they merge main" in `TBLK1S10.md`: run `node tools/checks/blocks-first.mjs` after the merge is **committed**, also when git reported no conflict (point 2).

## Checked

- Recipe 1: a new coded screen, then its line as `stays`, with another track, with `TBLK12` and `added` before and after raising the ceiling; screen removed; line removed; broken JSON; the warning; `--count --blocks`. The sentences are those of the table. The remaining rows were compared with the source of the check, not triggered.
- Recipe 2, with the corrected text: `modules:catalogue` wrote 1 name for each list; `module-catalogue ok`, `imports ok`, both packages pass `tsc`; 12 test files with 358 tests passed, among them the contract test, extended in the clone as the recipe says. With the first text, the whole `pnpm check` passed too. The view is refused with the sentence the text gives; so are a missing `effect`, a missing English text, a missing dependency and a missing line in `.dependency-cruiser.cjs`.
- The KPI table against `TBLK1S09.md`: every figure agrees.
- Each of the three titles stands once. `docs/DECISIONS.md` only gained a line. In the other files the only lines of before that changed are the "Shared parts" paragraph and the moved path in "Add a settings page with a form drawer".
- `node tools/verify.mjs --only check`: exit 0, `verify: ok in 98.3 s`, on the corrected documents. The full `pnpm verify` was not run: the brief says nothing else runs here, and no code changed.

Frozen contract files changed: none. `autobuild/steps/tblk1.sh`: not changed. Copied files: none.
