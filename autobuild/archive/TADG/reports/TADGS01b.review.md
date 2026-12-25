# Review of TADGS01b

Four corrections in `docs/research/advertising-wire-google.md` and one line at the end of `docs/DECISIONS.md`. No code, no frozen contract file, no copied file.

## Found and changed

1. **Serious (money): C14 promised a cap that is "too low, never too high". That is not true.** Google accepts no limit below what was already served (`SPENDING_LIMIT_LOWER_THAN_ACCRUED_COST_NOT_ALLOWED`; `account_budget.proto`: when spending has passed the proposed limit at approval, the approved limit becomes the amount spent). With a credit larger than `moreMinor`, or larger than the amount served, the account can spend up to the credit more than asked. With a credit above the amount served, the formula for `limitMinor` also gave less than what is really left. C14 now has a formula that holds in both cases, names where the cap is not exact, and says to read the budget again after the approval. Section 7 lists the open part for the live check, and `docs/DECISIONS.md` has a line that corrects the older one.
2. **Medium (lost results): one reason was missing in C16.** Data Manager's list of reasons has `EU_POLITICAL_ADVERTISING_DECLARATION_REQUIRED`. A person must act in the account, so as `invalid` the results would be lost for good. It is now in the table of section 4 and in C16 (class `permission`).
3. **Small: C16 leaned on one page for all its reasons.** The page speaks only of the customer data terms and of turning on enhanced conversions. The text now says that, and that no page says which of the six reasons `events:ingest` really gives.
4. **Small: sending the same `transactionId` again.** The text said that only value and currency change. Google also adds user data when the first event had none.

## Checked against the pages, fetched today

- All 70 addresses in the added text that are pages, proto files or definition documents answered 200. Every quotation in the added text was searched in the fetched texts by a script; the one real quotation it did not find (C14) was in a part of the page the script had cut off, and is there.
- Operations: the methods of the changing requests, the request and answer fields, and the selected and filtered GAQL fields that the added parts name, against the definition documents (revisions 20261216 and 20261212), the field pages and the proto files. I looked at the error codes of assets, account budgets, manager links and customers in the definition, and at Data Manager's reasons in `error.proto`; the other codes I did not look up one by one.
- OP10, OP13, OP16, OP20 and OP21 in full: the answers and their "confirmed" or "not confirmed" agree with the pages. For OP16, the page of `campaign` does name `lead_form_submission_data` for both fields, by reference to another field's list.
- C12, C13, C15, C17 and C18: agree with the pages.

## Left as it is

- The open questions in the builder's report (length of the result key, unknown consent, 100 days in one query) are for the planner. The document describes them correctly.
- The brief of TADGS14 still takes `limitMinor` and `spentMinor` straight from the adjusted limit and the amount served. It tells its builder that section 6 wins, so C14 applies.

## Commands

- The three document checks of `autobuild/plan.json`: exit 0.
- `node tools/verify.mjs --only lint`: exit 0. `node tools/verify.mjs --only check`: exit 0.
- No full `pnpm verify`, no package test and no typecheck: the brief says lint and check are enough, because no code changed.
