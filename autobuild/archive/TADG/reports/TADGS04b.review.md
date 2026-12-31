# TADGS04b review

Three problems found and fixed, each with a test. The rest of the step holds.

## Problems

1. **Medium: a second account beside the one `accountOf` names (Data Manager). Fixed.** Google's JSON form of protocol buffers takes a
   member under both spellings, `operatingAccount` and `operating_account`. A destination with our account in the first and another in
   the second (or `account_id` beside `accountId`) gave our account. No code of this package builds such a body, but `accountOf` is the check
   that must not rely on that. Such a destination now throws. `src/account-of.ts`, two cases in `test/account-of.test.ts`, one line in `docs/DECISIONS.md`.
2. **Medium: a hostile partial failure could hold the server up. Fixed.** `failuresOf` cleaned the shared message again for every error without
   a text of its own. Measured: 20,000 empty errors under one message of 20,000 characters (about 80 KB) took 11 s; the limit of an answer is 1 MB or more.
   Shared texts are now cleaned once: 19 ms. `src/errors.ts`, test "many errors under one long message".
3. **Low: `failuresOf` could throw. Fixed.** The file says nothing in it throws, but `Number(code)` did for `{"code":{"toString":1,"valueOf":1}}`.
   `operation` would have caught it, with the failures lost. Now only a real number counts as gRPC number; a text (`"3"`), which Google does not send,
   is `unknown` instead of `invalid`. Cases added to "never hides a failure it cannot read".

A small effect of fix 2: when a vendor's code, or a Data Manager description, is empty after cleaning, the general one is used instead of an empty text.

## The four points of the brief

- **Placeholder, credential, host.** No request can leave without the placeholder or to another host: one function writes host, headers and `secrets`,
  the account passes `digits`, and the path is letters with one verb. A placeholder text inside a body stays text: the gate (`packages/egress/src/request.ts`)
  replaces it only in address and headers.
- **Accounts.** Problem 1. Otherwise nothing found: nested lists, members' names, encoded slashes, upper case, user, port, query, doubled members and
  escaped texts are refused or counted, and tested. The members named `customerId` in Google's definition document belong to request kinds this track does
  not use.
- **Outcome.** A 5xx, 408, 499 or unlisted status is always `unknown`, also with a definite code: careful, and as "HTTP status first" says. With several
  errors in a 400, a policy error before an `internalError` gives `not_applied`. That follows the brief, and I agree: a request without partial failure is
  carried out whole or not at all, and a 400 refuses it. The same careful rule holds in a partial failure whose gRPC number is 13 or 2: all its errors are `unknown`.
- **Hostile answers.** Problems 2 and 3. Deep nesting, `__proto__`, odd forms and huge single texts do not make `parse` throw or run long. Tokens in the forms
  the brief names are cut from code, message and field. Not cut, because not named: an opaque token behind `Bearer%20` or behind an escaped quote
  (`access_token\":\"…`). Google's own access tokens (`ya29.`) are cut there too.

## Also checked

- Interfaces match the brief. The two deviations in the report (index of the first path element whatever its name; stricter addresses) are right:
  OP14 asks for the first, and every path the later briefs name (`googleAds:mutate`, `assets:mutate`, `events:ingest`, `accountBudgetProposals:mutate`, …) fits the second.
- `ERROR_CLASSES` against Q41.607, C9 and the research table: complete, and the order gives the right first row.
- The tests assert values; all 76 error fixtures are compared whole. No fixture and no frozen contract file changed, no stub, no copied file, no dependency.
- `.tmp/TADGS04b.log` ends with `exit 0 in 1466 s`, as the report says.

## For later steps (no fault here)

- `accountOf` does not look at `accountType`. TADGS12b should always write `GOOGLE_ADS`, as another type has its own numbers.
- Policy topics stand at the end of the message, so a vendor text of nearly 1,000 characters would push them out.

## Commands

- `pnpm test packages/ads-wire-google`: 14 files, 965 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. The full verify was not run, as the brief says.
