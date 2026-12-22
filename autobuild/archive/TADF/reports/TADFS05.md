STATUS: DONE

# TADFS05: Reading accounts, Pages, objects, figures

`packages/ads-wire-meta/src/accounts.ts` (`listAccounts`, `getAccount`, `listIdentities`, and `readAccount(json)` for TADFS12),
`src/objects.ts` (`listObjects`, `getObject`, `findByMarker`) and `src/figures.ts` (`readFigures`), entered in `src/registry.ts`.
What the lists share (page, cursor, ids, text) is in the new `src/answers.ts`.

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s05` -> `tadf-checks cases s05: ok`
- `node autobuild/steps/tadf-checks.mjs open s05` -> `tadf-checks open s05: ok`
- `node autobuild/steps/tadf-checks.mjs fixtures all` -> `tadf-checks fixtures all: ok`
- All fixtures of the seven operations pass: `KAD14 meta: 7 of 31 operations complete (22 %)`
- The full verify, run once on the finished code: `Test Files 1417 passed | 26 skipped`, `Tests 51861 passed | 46 skipped`,
  `verify: ok in 1519.8 s`, `TADF-EXIT 0`

Verify: exit 0

- Also run: `tadf-checks.mjs scope TADFS05`, `drift TADFS05` and `package` -> `ok`; the new test files through `tsc` -> no error.

Rule 14: nothing generic in this step; design 13.2 holds the search

Copied files: none

Fixture corrections: none

Shared ground changed: none

The conformance runner was not touched.

Changed test: `test/constants.test.ts`, "holds no operation that is not built", expected an empty registry, which was true only until
the first operation. It now expects exactly the operations that `open.json` does not call open, the manager's apart.

Deviations:
- `src/answers.ts` and `test/answer.ts` are not under "Owns". Three files, and later steps, need the same reading of pages, ids and
  text; the alternative was a copy in each or a change of `src/errors.ts`.
- A cap that is set but cannot be read is an error, because null means "no cap". In a currency Meta does not list it is null.
- A cap and the value of sales are rounded down where Meta has more decimals than our currency; spending is rounded up.
- An end that is there but cannot be read is an error; the time 0 is "no end", as the research says.
- `paging.next` without a cursor, and a row of figures over more than one day, are errors.
- `listObjects` and `findByMarker` throw for a campaign with a `parentId`: at Meta a campaign hangs on the account only.
- `reviewReasons` also holds `placement_specific`, with the platform's name first. Its keys stand on no page, so any map of texts is read.
  These choices, except the last two and the new files, are in `docs/DECISIONS.md`.

For the reviewer and later steps:
- Known gap: an action `lead` or `omni_purchase` that is there without `value` counts as 0 (Q41.715: another absent number is 0).
  Meta's page on action statistics leaves open whether `value` is always filled when windows are named. Spending is not touched by it. For the live check.
- Known limit: deleted objects are in the account's figures only, so the sums of lower levels can be smaller.
- A number that is there but cannot be read (`impressions`, clicks, leads, value) makes the whole answer an error, not 0.
- An account or object without a name makes the answer an error; so does one with an unreadable status.
- `ctx.currency` and `ctx.currencyDigits` are believed for budgets and figures; accounts use their own currency and `digitsOf`.

Skipped: none
