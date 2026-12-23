# TADLS14 · Harden: review

Two minor defects and one gap in a test, all repaired. Nothing serious found.

Changed after the full run:

- `packages/ads-wire-linkedin/src/account-of.ts` (one more refusal)
- `packages/ads-wire-linkedin/src/leads.ts` (`masked`: three patterns)
- `packages/ads-wire-linkedin/test/account-of.test.ts` (two rows added)
- `packages/ads-wire-linkedin/test/leads.test.ts` (one table of four cases added)
- `packages/ads-wire-linkedin/test/injection.test.ts` (two places added to the list that must be tried)
- `docs/DECISIONS.md` (one line added)

The full `pnpm verify` was not run again (contract, section 1). No fixture changed in the review. No frozen contract file changed in the step, and no file was copied from elsewhere.

## Found and repaired

1. **Minor, personal data.** The errors of `listLeads` and `sendResults` still quoted a phone number written with `/` or with a dash that is not ASCII (`0171/1234567`, a number with U+2011), and an e-mail address encoded twice (`%2540`). They are masked now. The marker of `parse-never-throws.test.ts` has only two forms of a number, so it could not see this.
2. **Minor, safety check before money moves.** `accountOf` gave null, "no account", for `/rest/adAccounts%2F<id>`. It throws now, as for every other account that cannot be read. No request of this wire has such a path.
3. **Minor, test.** The list of places `injection.test.ts` must have tried left out `categories[]` and `results[].consent`, two places where this step found defects. Without the one fixture that holds a category, that place would have gone untested unseen. Both are in the list now.

## Known limits, not changed

- `accountOf` does not read an account under another query name or another case of one (`?ACCOUNT=5`). The builder's report has decided this; Q41.1009 names only three members.
- A list whose page tokens go round over two or more pages is not noticed: one answer cannot show it. Who walks the pages needs a limit of its own.
- A quoted local part with a blank (`"john doe"@example.com`) keeps its first word in an error, and a full-width `＠` is not known as the sign of an address.
- `sendResults` now throws for the whole batch when one result has an unknown `kind` or `consent`. That is a break of the contract by the caller, so I agree.

## Checked

- The whole diff and all of `src` but `adapter.ts` and `notes.ts`, of which only the diff was read.
- 19 deliberate breaks of `src`, one at a time, made the package's tests fail each time; without a break they pass. They cover questions 3, 4, 13, 14, 17, 18, 20, 22, 23 and the builder's repairs, but not the two of `accountOf` for case and dot, nor the one of `kind`.
- A script of my own: every operation of `wire.operations` with missing or wrong headers, a missing context, input or response, and odd statuses. No exception, and no success without a response.
- LinkedIn's page of LinkedIn campaigns, opened once more (22 December 2026, `?view=li-lms-2026-11`), by searching it for the fields of the four requests that cost money: `dailyBudget` per day in UTC, the exclusive end, `costType`, `unitCost`, the advice to change `unitCost` and `optimizationTargetType` together, the partial update, and `runSchedule` shown only whole. They agree with the code and the builder's report. The page of bid combinations was not opened.
- The builder's `Open points:` against the open lists of the earlier reviews. The larger answer limit is in the 13 fixtures and in the code.
- `src/wire.ts`, `package.json` and the public surface did not change. The older tests were changed only where a repair needed it; no assertion was removed. Of the exports of `src` outside `wire.ts`, only `RestRequest` is used by no other file of `src`, as the builder says.

## Commands run after the changes

- `node autobuild/steps/tadl-checks.mjs` with `kad14`, `words`, `contract`, `scope`: each ok
- `node autobuild/steps/tadl-checks.mjs tests parse-never-throws.test.ts injection.test.ts conformance.test.ts surface.test.ts account-of.test.ts`: `Exceptions of parse: 0 of 5000`, `KAD14 28 of 28`, `1638 tests passed`, `tadl tests ok`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `node autobuild/steps/tadl-checks.mjs verified TADLS14`: ok before the changes. After them it asked for this report to name the changed files, which it now does; it was not run again, because this report is the last action.
