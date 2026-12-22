# TADSS07a review

Four problems found, all fixed in the working tree. No frozen contract file changed.

Changed after the full run: packages/server/src/advertising/core/clock.ts, packages/server/src/advertising/locales/en.json, packages/server/test/advertising/clock.test.ts, packages/server/test/advertising/terms.test.ts

`docs/DECISIONS.md` changed too (a document; the track's own section).

## Found and changed

1. **Medium: the terms promised that a stop pauses "your campaigns".** In a connected account only our campaigns are paused
   (Q41.1141); those a person made there run on. `terms.stop`, `terms.unpaidWorkspace` and `terms.end` now say "the campaigns we
   run for you", and `terms.ownAccounts` says that campaigns the customer made there stay in its own hands. Test added.
2. **Medium: the terms read as if the fee applied to every account.** The fee exists on managed accounts only (Q41.1186).
   `terms.price` now says "For accounts that we manage, our fee of {fee} % ...". Test added. `TERMS_NUMBER` stays 1: nobody could
   have accepted the earlier text.
3. **Medium: the clock test missed real readings of the time.** The pattern scanner did not see SQL in a nested template
   (a sql template inside `${...}` of another, a form the server code uses) nor any string after a regular expression with a quote
   behind `return`. It now uses the parser that vitest brings (`parseAst` of `vitest/node`, as `packages/ads-wire-linkedin/test`
   does). Every planted line of before is kept, four are added. The builder's report says no parser can be imported; that is not
   so, and the line in `docs/DECISIONS.md` is corrected.
4. **Low: `dayStart` took a fixed offset (`+02:00`) as a zone while `localDayOf` refuses it.** Both now refuse the same names
   with `RangeError` (`isTimeZone` of `@erp/money`). Test added.

## Checked without a finding

- `funds-port.ts` against design 14.8, and the test that compares both; `wire.ts` against the contract by sum and bytes.
- `readPages`: no way found to lose or repeat a page when the caller stores the cursor in `take` (empty page, same cursor, end of
  time, 200, 5,000, a throw in `read` or `take`). For the callers: after a throw the caller has the cursor of the last `take` but no
  new `pages` from the result, so a caller that wants the 5,000 limit to hold across failed runs counts its `take` calls itself.
- `dayStart` and `localDayOf` for every zone the runtime knows and every day of 2026 and 2027 (305,140 days): the day begins at the
  answer and the millisecond before belongs to the day before.
- `termsReady` (production by `APP_ENV` or `VERCEL_ENV`), `.env.example`, the catalog reader, the other paragraphs of the terms
  beside design 4.10, 4.11, A22 and A24, and the fifteen differences and the additions in `docs/DECISIONS.md` against the brief.
- When the lawyer has checked the terms, the first paragraph ("Draft: ...") must be removed and `TERMS_NUMBER` raised together
  with setting `ADVERTISING_TERMS_READY=1`: the variable alone would show customers a text that calls itself a draft (for TADSS33,
  which owns the line in `docs/HUMAN_TODO.md`).

## Commands run after the last code change

- `node autobuild/steps/tads-checks.mjs contract`, `free`, `scope`: exit 0.
- `node autobuild/steps/tads-checks.mjs tests` with the five files: exit 0 (5 files, 48 tests).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- The full `pnpm verify` was not run: a reviewer of this track does not (`autobuild/steps/TADS-contract.md`, section 1).
