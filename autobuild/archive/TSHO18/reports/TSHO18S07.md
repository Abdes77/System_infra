STATUS: DONE

Verify: exit 0 (`pnpm test packages/market`, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and `pnpm accept:run --only check:selftest --strict`, one after another after the documents were written; no whole `pnpm verify` or shard, as the brief says).

## What was done

- `docs/ARCHITECTURE.md`: a row of `packages/market` in the table of section 1, `market -> money` in the import list, a paragraph in section 2, and at the end `## The pure rules of the market (track TSHO18)` (52 lines).
- `docs/DECISIONS.md`: lines beginning `- TSHO18: ` at its end.
- `docs/acceptance/suites.json`: written by `pnpm accept:run`.
- No fault in `packages/market` was looked for beyond these runs, and nothing in it was changed.

## Done when

**The commands exit 0.**
- `pg_ctlcluster 16 main start`: already running.
- `pnpm test packages/market`: exit 0, `Test Files 17 passed (17)`, `Tests 917 passed (917)`.
- `--only typecheck`: exit 0. `--only lint`: exit 0 (`Found 61 warnings. Found 45 infos.`, no error). `--only check`: exit 0, `check ok: layout, ..., selftest`.
- `pnpm accept:run --only check:selftest --strict`: exit 0, `pass 20.5 s check:selftest` (`selftest ok: 256 fixtures of 46 checks`).

**The five KPIs** (each file also run alone for its reading, all passed):

| KPI | Target | Reading | Command |
| --- | --- | --- | --- |
| KSHO17, pure half: marked secrets accepted without an issue | 0 of 1,000 | 0 of 500 as extra members, 0 of 500 in free texts | `pnpm test packages/market/test/secrets.test.ts` |
| KSHO11, pure half: auctions differing from the second model | 0 of 10,000 | 0 of 10,000 | `pnpm test packages/market/test/auction-model.test.ts` |
| Honest texts with a false hit | at most 2 % of 300 | 2 of 300 (0.7 %) | `pnpm test packages/market/test/text.test.ts` |
| Hostile values | 0 throws; 5 ms | 0 throws in 80,000, slowest 4.76 ms | `pnpm test packages/market/test/hostile.test.ts` |
| Speed: `matches` over 100,000 pairs; `textIssues` on 4,000 characters | 200 ms; 5 ms | 57.3 ms; slowest 1.27 ms | `pnpm test packages/market/test/speed.test.ts` |

Bundle (`size.test.ts`): 36,443 bytes of 40,000. The hostile reading is near its limit on this run (4.76 of 5 ms; 2.89 ms in TSHO18S06): it includes single first readings with their pauses.

**`For later tracks` of the earlier reports** (TSHO18S03 and S05 have none):
- S01: A listing's price, and so its tax word, may be null, while `DealTerms.tax` is never null: the server has to ask for the tax word before an agreement.
- S01: `bytesOf` writes any object; hash only what a parser gave back.
- S02, for the screen's text: not promised are a number written in words, a postal address, any other name, lookalike letters of another script, and an identifier spread over two members of a document.
- S02, for the screen: honest text can be marked: a long part number ("write a letter in front" lifts it) and a price of nine digits or more.
- S04: `checkBid` refuses a `planned` auction as `not_open` whatever the time: the caller first moves `planned` to `open` by its own clock.
- S04: `done` and `cancelled` of an agreement are ends: ask `dealState` before any `canMove` of `seller_says` or `buyer_says`.
- S06, TSHO14: move `planned` to `open` before asking `checkBid`; it knows no stop, so refuse during one and lengthen the end before closing. `canMove` allows `taken_back` for every offer, so refuse it for bids. Tell `reserve_reached` once, at the first bid with `reached`. Give amounts as numbers, never as text. A bid at the largest amount cannot be outbid.
- S06, TSHO15: store the first `done` or `cancelled` of `dealState`, before `quietFrom` is set again.
- S06, TSHO7: only listings have a function that looks at every string; a wanted list needs `textIssues` over its `words` and `text`. The terms name a buyer by name and country, while `shownProfile` also gives the region. `hiddenNames` finds the names as written in the profile, not a name without its legal form. Search treats a sharp s and its capitals as two spellings (`normName`, by its spec). Ask for the tax word before an agreement, since a price may be null.
- S06, for the screen: also not promised are a number behind the numero sign and a number joined to a price.

Also for the owner of the terms (S06, "Questions on settled points", nothing changed): after a hand-over 14 quiet days make the agreement `done` even when the buyer had said `cancel`, which the draft terms do not tell; and the terms say a bid cannot be taken back, while turning the market off voids the member's bids (Q56.1418). The lawyer should see both.

**Requirements and the test that proves each** (under `packages/market/test/`):

| Requirement | Test file |
| --- | --- |
| Q56.1801 the package | `imports.test.ts`, `size.test.ts`, `hostile.test.ts` |
| Q56.1802 text and names | `docs.test.ts` |
| Q56.1803 `ListingDoc` | `docs.test.ts` |
| Q56.1804 `WantedDoc` | `docs.test.ts` |
| Q56.1805 `MarketProfile` | `docs.test.ts` |
| Q56.1806 strict, one form of bytes | `docs.test.ts`, `hostile.test.ts` |
| Q56.1807 no member for a secret | `members.test.ts`, `secrets.test.ts` |
| Q56.1808 `textIssues` | `text.test.ts`, `secrets.test.ts` |
| Q56.1809 columns searched | `match.test.ts` |
| Q56.1810 `matches` | `match.test.ts` |
| Q56.1811 steps of an auction | `auction.test.ts`, `auction-model.test.ts` |
| Q56.1812 `checkBid` | `auction.test.ts`, `auction-model.test.ts` |
| Q56.1813 the end | `auction.test.ts`, `auction-model.test.ts` |
| Q56.1814 states | `states.test.ts` |
| Q56.1815 `DealTerms` | `docs.test.ts` |
| Q56.1816 `feeOf` | `fee.test.ts` |
| Q56.1817 the terms | `terms.test.ts` |
| Q56.1818 the lists | `lists.test.ts` |

**Exported names in the new section:** every backticked function, type and constant name of the section was looked up in `packages/market/src/index.ts`; all 42 are there.

**The diff.** `origin/main` is not a ref in this checkout, so the branch was compared with `287ac68c8`, the `main` merge commit the branch starts from (`git diff --name-status 287ac68c8 HEAD`), plus `git status`. Changed or added: `packages/market/**`, `tools/checks/layout.mjs`, `.dependency-cruiser.cjs`, `pnpm-lock.yaml`, `autobuild/**`, and documents (`docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/BUILD_REPORT.md`, `docs/security/findings.json`, `findings.lock.json`, `docs/acceptance/suites.json`). Nothing is deleted. The one changed line of another's text is the count of findings in `docs/BUILD_REPORT.md` (121 to 127), from the six findings of TSHO18S06.

Deploy: nothing (no migration, variable, procedure or screen; nothing imports the package yet).

## Decisions lines that follow the code, not the brief's wording

- Line 3 of the brief's list and others are in my own words; item 27 became five lines on what a user of the package has to know and that no earlier line said.
- Item 10: the limit is 3 signs between digit groups for a number beginning with `+`, `00` or `0`, and 2 where nine digits are enough. The hours of a day are also left alone (already in a TSHO18S06 line).
- Item 22: the brief says the model's sum was written down before the code might be opened. TSHO18S05 says this cannot be proven for its first attempt (only file times show the order), and TSHO18S06 later added one method to the model. The line says so.
- Item 2: the check refuses `deal`, `contact`, `company` and `companies`; the line names the first three.

Deviations: the branch was compared with `287ac68c8` instead of `origin/main` (see "The diff").

Skipped: none.
