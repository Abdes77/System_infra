# TSHO18S07 · Acceptance and documents

## Outcome

The package is proven as a whole by its own tests and the static checks, and the documents say what `@erp/market` is and what was settled while building it.

## How this step is checked

- `pg_ctlcluster 16 main start` once, then `pnpm test packages/market` (no vitest project named), `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and
  `pnpm accept:run --only check:selftest --strict`, one after another, after the documents are written. The gate runs all of them itself.
- **Nobody runs a whole `pnpm verify` or a shard of it here, neither builder nor reviewer.** These commands replace every line of the rules or the prompt that asks for it. The one whole run is the track session's, at
  closing, on the head with `main` merged in. The report has a line that begins `Verify: exit 0`, which means the commands above.
- No account name, key, private detail or name of an AI model in documents or report.

## Read

- `packages/market/src/**` (describe the code, not the design); the `Decided:` and `For later tracks` lines of `autobuild/reports/TSHO18S01.md` to `TSHO18S06.md`
- `docs/ARCHITECTURE.md`: the rows of `packages/units` and `packages/posts` in the table of section 1, the import list (`units -> (none)`), the paragraph of `packages/units` below it, and the section "The pure rules of a unit (track TIP9)" (form and length)

## Owns

`docs/ARCHITECTURE.md`, `docs/DECISIONS.md` (added text only, at the places named); `docs/acceptance/suites.json` (written by the command). A fault you find in `packages/market` is repaired there with its test and named in the report.

## Do not change

What other tracks wrote; `tools/`; `.dependency-cruiser.cjs`; `autobuild/kpi.json` (no tool of this track writes readings; they stand in your report); every other package.

## The documents

`docs/ARCHITECTURE.md`: a row of `packages/market` in the table; the line `market        -> money` in the import list; one paragraph in section 2 (imports `@erp/money` and `zod`, not even `@erp/script-sdk`, no Node built-in by the rule
`market-core`; no package may import it yet, only `apps/client` and `apps/admin` through the loops; the first to add `server` is TSHO7); and one section at the end, `## The pure rules of the market (track TSHO18)`, at most 80 lines: the four documents and their
one form of bytes, what `textIssues` promises and what not, matching and its table of cases, auctions, states, the fee of nothing, the terms as a draft, the lists, how to add a member (the list in `members.test.ts` and an independent review), the KPI commands.

`docs/DECISIONS.md`, at its end, one line for each, every line beginning `- TSHO18: `, in your own short words:

1. The outline's eight steps became seven (fee, terms and lists went with matching, states with auctions); the independent review is TSHO18S06, acceptance TSHO18S07.
2. The check `no-crm-code` refuses three words the design uses: the terms say "member" and "agreement", and the moves of the two sides are the kinds `seller_says` and `buyer_says`; the check was not touched.
3. The check `neutral-words` does not exist yet; a test of the package does its work.
4. `.dependency-cruiser.cjs` changed too, which the spec does not list: every new package needs it.
5. `libphonenumber-js` is not used: 144,557 bytes bundled against 40,000 for the whole package; the size is the whole index, minified, without `zod`, not compressed.
6. Form of text: what is taken out, tab and line feed as a space, a lone surrogate refused, characters are code points, only free text is cleaned and codes must be exact, an empty string is refused.
7. The limit of 65,536 bytes holds for all four documents; at most 100 issues; a foreign member name is cut to 40 characters.
8. A profile that is not whole is refused by the parser; the fee's amount alone may be 0.
9. Identifiers are compared by letters and digits alone, marks dropped, which finds more than the spec asks.
10. Telephone numbers: how many signs may stand between digits; one exact date and a row of years are no number; a run of over 15 digits is searched for a number inside it; a price of nine digits is a hit. A letter glued in front excuses its own digit group,
    because the spec tells people to write a letter before a part number, but never a `+` or a word for calling.
11. Web endings may also be followed by a sign that ends a sentence; `(dot)` counts there too; a web hit inside an e-mail hit is left out.
12. Every string of a listing is searched, the usage amount too.
13. Usage: pieces count whatever is counted; a unit that does not belong to its measure has no base.
14. Matching: another measure, or another currency without a euro amount, counts as not said; a wanted search without class, maker and model matches nothing.
15. `MATCH_CASES` is exported from the one entry of the package.
16. Order of answers for odd input of `checkBid`; a planned auction is not open even after its start time: the caller moves it to `open` by its clock first.
17. `dealState` answers the state and why; `received` is an end; a disputed agreement comes before every other state.
18. A fee's parts are steps of the amount, added up and rounded once.
19. `from` of the terms is a time in milliseconds; the bytes hashed are the whole entry, so one hash covers both texts.
20. `MARKET_REFUSALS` holds `key_reused` too; `MARKET_WHY` was collected from the specs of TSHO7 and TSHO15, which write both `off` and `member_off`: `member_off` stands in the list, and TSHO14 adds `restored`.
21. Speed is measured as CPU time, the best of several runs, with a test of growth beside it; no target was raised.
22. The second model of an auction was finished and its sum written down before the code might be opened.
23. No step ran a whole `pnpm verify` (the suite stops at 1,000 s, a whole run takes 2,960 to 4,234 s here); the track session runs it once at closing, on the head with `main` merged in, for which GitHub's run on the draft pull request may stand in, every job green.
24. An open offer may be accepted by time too, because time ends an auction; the spec's table names the seller only.
25. `DealTerms.tax` is never null although a listing's price may be: the server asks for the tax word before an agreement.
26. Lookalike letters of another script, and an identifier spread over two members, are not found; the screen has to say so.
27. And each `Decided:` line of the reports that somebody who uses the package has to know.

If the code does something else than a line here says, the line follows the code and the report names it.

## Done when

- The commands above exit 0; the report has `Verify: exit 0` and has a table of the five KPIs with target, reading and command, and collects every `For later tracks` line of the earlier reports.
- The report names, for each of Q56.1801 to Q56.1818, the test file that proves it.
- Every exported name that the new section mentions exists in `packages/market/src/index.ts`.
- `git diff --name-status origin/main...HEAD` and the working tree show only `packages/market/`, the two shared lists of S01, `pnpm-lock.yaml`, documents and `autobuild/`; nothing of another track is deleted.
- A line `Deploy: nothing`, with its reason (no migration, variable, procedure or screen; nothing imports the package yet).

## Out of scope

The whole verify, browser suites, the merge, a pull request; `docs/HUMAN_TODO.md` (12.TSHO-2, the lawyer, is an item of the design already).
