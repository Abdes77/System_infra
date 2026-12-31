# Review of TBLK1S01

I tried about 60 ways to add a coded screen, and ran the check with its allow file on the code of the tracks' branches that are up to date with main. The first run found what is below; all of it is fixed in `tools/checks/blocks-first.mjs`, each behavioural fix with a test in `tools/checks/test/blocks-first.test.ts` (39 tests before, 49 now). No frozen contract file and no path under "Do not change" was touched.

## Found and changed

1. **Medium: a coded screen could hide behind the line of another.** A frame (`/staff`) and the page inside it (`path: '/'`) have the same name, and findings of one name were silently merged, so a coded index page under a listed frame passed. It is an error now that names both places.
2. **Medium: an address without a component was always taken for a redirect.** One that neither redirects nor holds pages shows what stands above it (a coded page without a path, for example) and passed. It is a finding now; a redirect through a function of the tree is followed.
3. **Medium: the helper of TUI19 could not be read.** `careRoutes(authRoute)` on its branch makes six of the expected addresses; the check refused all six, so that merge would have been red with correct lines in the file. The parent is now followed when every call hands over the same route. Several parents, none, or a helper that is handed on stay an error.
4. **Medium: thirteen false findings on the branch of TUI10.** Its catalogue also holds the inner parts of a document template (`print.text`, `print.divider`), which `standard.ts` does not register. Design 4.10 counts the types of `standard.ts`, so only those count; when the numbers do not match, the check says so instead of leaving a type out.
5. **Low: `"expected": true` crashed the check** with a stack trace, and any other text that is no track id would never have counted as finished. Both `track` and `expected` must look like a track id.
6. **Low: ways past the reading.** `r?.update(…)` and `r['lazy'](…)` were not seen; a panel registered in `panels.ts` itself was skipped; every `createRoute` in `screens.tsx` with a path from `screenPath` was exempt, now only one is (this last one has no test of its own).
7. **Low: the reason of `assistant_settings`** said the values go to the settings registry; design 4.6 and Q60.223 leave them where they are. Corrected.

Two lines in `docs/DECISIONS.md` record points 1 to 4. The ceiling and all 109 lines are otherwise unchanged: route 69, block 3, panel 0, table 17; 15 stay today, 5 more are expected to.

## Left as it is

- Still not seen, and named in the head of the script: a page without a path that draws around the pages under it, a view a component picks by the address, a component handed to `PageView` as a value, a component written into the options of a finished route (`r.options.component = …`), a file named like a test. Not named there: `defaultNotFoundComponent` and the not-found view of the root route, and routes outside `src`.
- A misspelt track that looks like an id (`TBLK99`) passes: there is no one list of all tracks to compare with.
- The builder's report says `/operations/stops` was not found in a spec; it is in `autobuild/specs/TBUY6/SPEC.md`, Q49.97. The line is right.

## Checked

- Branches (code of 29 December): TUI01, TUI02, TUI04, TUI09, TUI10, TUI16, TUI18, TUI19, T12H, T15I, TAS5 and TS9C pass with the allow file as it is. TUP5 could not be judged: its code needs its own build of `@erp/config`. Older branches (TPO1, TUI08, TUI05, TADY, TAB6, TSI1 and others) lack screens main has since got, so they say nothing about their own lines.
- Lines that stay: each is named by design section 2, section 11 (TUI01), D8 or TBLK11 Q60.206. Reasons read against the code for `/`, `/settings`, `/staff`, `/upgrades/review`, `/settings/design` and the 13 tables; the others were read for sense only.
- Fixtures: each of the 13 the brief names exists with its `expect.txt`.

## Commands, on the final code

- `node tools/checks/blocks-first.mjs`: exit 0 in 0.46 s
- `pnpm test tools/checks/test/blocks-first.test.ts`: 49 passed
- `pnpm check:selftest`: `258 fixtures of 46 checks`, 24.3 s
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- The full `pnpm verify` was not run, as the brief says; the builder's `Verify:` line is of the code before these changes, and TBLK1S09 runs it on the final code.
