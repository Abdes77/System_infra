STATUS: DONE

# TBLK1S10 · Documents

Written: the two recipes in `docs/HOWTO.md` with the moved path and the line of `pnpm modules:catalogue`; the "Shared parts" line and one addition to the track's section in `docs/ARCHITECTURE.md`; `## Final build, track TBLK1` in `docs/BUILD_REPORT.md`; one line in `docs/DECISIONS.md`. No code changed.

## Done when

1. **Titles once, names exist.** `grep -c` of each of the three titles in its file printed `1`, `1`, `1`. `ls` of the files the new text names ended `paths ok`. Commands:
   - Run in this tree: `blocks-first.mjs` (with `--count`, `--count --blocks`), `module-catalogue.mjs`, `node autobuild/coord.mjs progress`.
   - Run in a scratch clone, since deleted: the three examples of the recipe copied out of the HOWTO, with the three staff additions. `pnpm i18n:test-language`, `pnpm modules:catalogue`; `tsc --noEmit` passed in the registry and the staff contract; `pnpm check:imports` ok. With the view the check gave only `members.all: there is no procedure "views.members.all"`, as the text says; without it, `module-catalogue ok: 1 names for client, 1 names for staff`.
   - `node autobuild/coord.mjs progress` shows no line "Hand-coded screens" yet: it reads main's allow file, and main has none before the closing merge.
2. **For the chain session:** below.
3. **Only additions in DECISIONS.** `git diff --numstat`: `1 0 docs/DECISIONS.md`, `50 0 docs/BUILD_REPORT.md`, `169 1 docs/HOWTO.md` (the one line is the `return-focus` path), `7 7 docs/ARCHITECTURE.md` (the "Shared parts" paragraph with TBLK1S04's sentence after it, and two added lines).
4. `node tools/verify.mjs --only check`: `verify: pnpm check ok`, `verify: ok in 91.7 s` (`selftest ok: 338 fixtures of 51 checks`).

For the chain session:

- **TBLK2S11 (Fable)** must also read `apps/client/src/module-call.ts`, `apps/admin/src/module-call.ts` and their wiring in `apps/client/src/api.ts`: design section 5 has that review examine that no string of the configuration becomes a procedure except through the catalogue.
- **Other running tracks, when they merge main:** a line in `tools/checks/blocks-first-allow.json` for each coded screen (route, block, panel or settings table) that main does not list: from blocks instead, or `"stays": true` with a reason, or `"track": "TBLK12"` with `"added": "<track id>"` and that ceiling one higher. A screen with an `expected` line, built under that name, needs no new line. Run `node tools/checks/blocks-first.mjs` after the merge.
- **This closing merge:** a scratch clone with `origin/main` 833fdb67bb merged passed `blocks-first` and `module-catalogue`; no line is needed for it.
- **Design section 11 no longer fits** where rule R-B says the line names "the track in the last column". Once main has the list, a new line to convert passes only with `TBLK12` and `added`. This hits the rows "R-B, TBLK11" for screens without a line today (for example the new staff pages of TUI20); `/operations/stops` of TBUY6 has its line. TBLK11 should then also convert the `apps/admin` lines added for TBLK12, or its plan say that TBLK12 does.
- **Design 4.10** says the check reads with the `typescript` parser; it uses `@swc/core`. **Design 4.1** shows params and args as `FieldDescription`; they are `{ field, labelKey, helpKey? }`, and a view also has `kind`.
- **The first staff view or operation** (TBLK2S06 or TBLK11) needs, beside `effect` in `AdminMeta` and a way for `adminProcedure` to take it: `@erp/settings-registry` as a dependency of `packages/api-contract-admin`, and `T('settings-registry')` in its line of `.dependency-cruiser.cjs`. Without them `pnpm modules:catalogue` cannot load the file, and `pnpm check:imports` refuses the import.
- **docs/HOWTO.md, not mine to change:** step 4 of "Blocks first" and "Add a settings page with a form drawer" name no line in the allow file, which such a page now needs; "Blocks first" still points to the design for the check, which now has its own section.

## Deviations:

- The brief asks for one short example of each. There are three: a tenant operation, a view and a staff operation, so that both folders are shown.
- Existing code (rule 14): no search; documents only.
- NOT FROM BLOCKS: none.

## Skipped:

None.
