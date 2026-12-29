STATUS: DONE

# TIMPVNS05: the window rule

Files: `packages/server/src/intake/sources/notion-window.ts`, `packages/server/test/intake/sources/notion-window.test.ts`, two `- TIMPVNS05:` lines in `docs/DECISIONS.md`.

## Done when

`npx vitest run packages/server/test/intake/sources/notion-window.test.ts --reporter=verbose`: 30 passed (30), none skipped.

- `rule` (13 tests): rules 1 to 5 with the whole `next` (`held` included), each `bad_answer` (no time, before `w`, before `t`, before the one above), `gone` including after a page without results. Each 0 to 3 ms.
- `generated`: 2,400 tables, eight `it`s of 300 with seeds 1 to 8. Random minutes, limits 1 to 14, page sizes from 1 to past the limit changing per page, rows trashed and made between pages, empty pages with a cursor, tie order new per query, `capped` on every page or the last only. Checked: never `bad_answer`; no row handed twice; on `whole` every row there all the time came; `refused` only when one minute held the limit or more; questions bounded (the read throws past the bound). Each seed also reaches both ends and new queries. Times alone: 55, 47, 38, 38, 34, 35, 31, 38 ms.
- `real size` (limit 10,000, pages of 100, one `it` per size and place): 9,999 start/middle/end whole (44, 54, 46 ms); 10,000 end whole (39 ms); 10,000 start/middle refused (23, 34 ms); 10,001 start/middle/end refused (22, 33, 34 ms).
- Type check of the test file (`tsc --noEmit` with a temporary config naming both files, removed afterwards): exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok, exit 0.
- Files outside the track: `git status` shows only the three above from this step. `autobuild/state.json` (already modified when I started) and `autobuild/handoff/TIMPVN.md` (appeared during the step) are not mine and were not touched.
- No full `pnpm verify`, as the brief says.

Deviations: none. Rule 14: the rule is specific to this product; no search. `isoTime` of `cells.ts` is reused to read times (a plain date counts as no time).

For the reviewer (follows the brief's rule 1, not changed): the generated vendor pages by key over the live rows. A vendor that instead froze the capped result at the start of a query and filtered trashed rows out of it could, if the whole tail of later minutes were trashed, answer an empty capped last page while a minute is followed: `refused` although that minute holds fewer than the limit. Nothing is lost or repeated by it. Whether Notion behaves so is not stated in the facts of TIMPVNS01.

Skipped: none.
