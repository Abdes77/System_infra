# Review of TSHO18S07

Verify: exit 0 (`pnpm test packages/market`: 17 files, 917 tests; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; `pnpm accept:run --only check:selftest --strict`; one after another after the last edit. No whole `pnpm verify`, as the brief says).

## Problems found and corrected

All are sentences that did not say what the code does; no code and no test was changed.

1. **Medium, `docs/DECISIONS.md`, web endings.** The line said that an ending may "also be followed by a sign that ends a sentence". Since TSHO18S06 any sign but a letter, a digit, a dash or a low line ends it (`ENDING` in `packages/market/src/text-address.ts`; tried: `abc.se*` and `abc.se|` are hits, `abc.se-x` and `abc.se_x` are not). The line now follows the code.
2. **Medium, `docs/ARCHITECTURE.md`, what `textIssues` does not promise.** "A number in words, also behind a numero sign or joined to a price" mixed three things. It now names them apart: a number in words; a number written directly behind a letter or a numero sign (`№0701234567` is no hit, `№ 070 123 45 67` is one); a number behind a price that does not itself begin with `+` or `0` (`1 250 000 701 234 567` is no hit, `1 250 000 0701234567` is one).
3. **Low, `docs/DECISIONS.md`, "only the fee's amount may be 0".** A usage amount and the number of pictures may be 0 too; the line now speaks of amounts of money.
4. **Low, `docs/DECISIONS.md`, "A refused document tells `too_large` or `not_readable` as its only issue".** It read as if every refusal did; it now says that a document refused as one of these two tells that alone.

`docs/acceptance/suites.json` was written again by the command (new time and seconds, same result).

## What was checked

- The new texts of `docs/ARCHITECTURE.md` and the `- TSHO18: ` lines, read against `packages/market/src`: limits, order of refusals in `checkBid`, extension of an auction, moves, `dealState`, matching, fee, terms, lists. Every item of the brief's list has its line.
- The names in backticks in the new section were looked up in `src/index.ts` by a script: all are exported but `unknown`, `zod`, `planned`, `reached`, `done`, `cancelled` and `words`, which are no exports but a type of the language, a package, states and members. The section has 52 lines of at most 80.
- The import rules named in section 2 exist in `.dependency-cruiser.cjs` (`market-core`, the entry of `packages/market`, the loops of the two apps).
- The report against the `For later tracks` lines of TSHO18S01 to S06: all are collected. Its KPI readings were not measured apart again; the tests that hold their targets passed in the run above.
- The branch against `287ac68c8`: only `packages/market/`, the two shared lists, `pnpm-lock.yaml`, documents and `autobuild/`; nothing deleted. `origin/main` is no ref in this checkout, as the report says.
- No copied file, no key or private detail, no name of an AI model in the new texts.

Frozen contract files changed: none. Paths the builder may not change: none touched.
