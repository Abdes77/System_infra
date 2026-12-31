# TADGS14 · Our manager account and the account cap

## Outcome

Our company can open an advertising account for a customer under its manager account and find it again by its marker. The account
cap exists only with monthly invoicing and needs ids the contract does not carry, so the contract's own operation refuses and
two side operations do the real work.

## Read

- autobuild/SPEC.md: "Words", Q41.604, Q41.606, Q41.626, "Decisions taken by default"; docs/design/part-41.md section 4.8
- docs/research/advertising-wire-google.md: section 6 (it wins over the spec), the six operations; packages/ads-wire-google/src/wire.ts: `CreateAccountInput`, `WireManager`, `setAccountCap`
- packages/ads-wire-google/src/accounts.ts (`accountOfClient`); packages/ads-wire-google/test/fixtures/{manager.createAccount,manager.findAccounts,manager.closeAccount,setAccountCap,
  googleAds.accountCapFor,googleAds.readAccountBudget}/

## Owns

- packages/ads-wire-google/src/manager.ts, src/cap.ts; packages/ads-wire-google/test/manager.test.ts, test/cap.test.ts

## Helpers that exist (from TADGS04a and TADGS04b): use them, write no second copy

- `src/operation.ts`: `operation<I, O>({ effect, manager?, check?, refuse?, build, read, onError? })` makes the
  `WireOperation`: `check` throws `TypeError`; `refuse` answers `Refusal { code, field, message } | null` and
  then `build` gives the harmless read of Q41.606 and `parse` the refusal (`invalid`, `not_applied`); `read`
  gets the JSON of a 2xx answer; `onError(ctx, input, error, json)` may replace an error (null: keep it);
  whatever `read` throws becomes class `unknown`, so `parse` never throws.
- `src/request.ts`: `search(ctx, query, { pageToken, maxResponseBytes, account, login, manager })`,
  `mutate(ctx, operations, { partialFailure })` (`googleAds:mutate`), `adsPost(ctx, path, body, options)`,
  `accessibleCustomers()`, `dataPost(ctx, path, body)`; `BIG_ANSWER_BYTES` 8,388,608, `IMAGE_BODY_BYTES`.
- `src/ids.ts`: `campaignId`, `readCampaignId` (`{ campaign, budget, letter }`), `letterOf`, `adGroupId`,
  `assetGroupId`, `readGroupId`, `adId`, `assetGroupAdId`, `readAdId`, `keywordId`, `readKeywordId`, `digits`,
  `resource(ctx, collection, id)`, `lastId(resourceName)`, `checkMarker`, `checkNamed(name, marker)`.
- A JSON file is imported `with { type: 'json' }`. `src/refuse.ts`: `refusal(code, field, message)`.
- `src/read.ts`: `objectAt`, `optObject`, `listAt`, `textAt`, `optText`, `digitsAt`, `numberAt` (absent: throws),
  `numberOr0`, `flagAt`.
- `src/errors.ts`: `errorOf`, `unknownError(message)`, `failuresOf(partialFailureError)` → `{ index, error }[]`.
- `src/gaql.ts`: `select({ fields, from, where, orderBy, limit })`, `quoted`, `contains`, `dayText`.
- `src/money.ts`: `toMicros`, `toMinor`, `toUnits`, `unitsToMinor`. `src/time.ts`: `checkDay`, `dayStart`,
  `dayEnd`, `daysBetween`, `localText`, `utcOf`. `src/cursor.ts`: `writeCursor(stage, token)`, `readCursor(text, stages)`.
- `test/fixtures.ts`: `fixturesOf(operation)`, `expectRequest(request, fixture)`, `responseOf(fixture)`;
  `test/fields.ts`: `unknownNames(request)`. A test that reads files starts with `// @vitest-environment node`.

## Interfaces

- `manager.ts`: `export const manager: WireManager` with exactly `createAccount`, `findAccounts`, `closeAccount`, all with `manager: true` (login
  `ctx.managerId ?? ctx.accountId`; `ctx.accountId` is our manager's id, and `accountOf` gives it).
  - `createAccount`: `createCustomerClient` with name, currency (three capital letters) and time zone (one `Intl` knows), else `TypeError`; the name ends with its
    marker. `trade`, `billingId`, address and the rest are not sent (for `WIRE_NOTES`). Answer: the number of `resourceName`; missing: class `unknown`, so that the
    caller looks with `findAccounts` before it tries again.
  - `findAccounts`: `customer_client` that are no managers, with the marker in the name when given, pages of 500 by id; closed ones too, `usable: false`.
  - `closeAccount`: refusal `not_supported`; the id is checked.
- `cap.ts`: `setAccountCap`: refusal `needs_account_budget`.
  - `accountCapFor(ids: { billingSetupId: string; accountBudgetId: string | null }): WireOperation<{ moreMinor: number; spentMinor: number }, { ok: true }>`, effect
    `change`: `UPDATE` with a budget, `CREATE` without. A new budget counts from 0, so without `accountBudgetId` a `spentMinor` other than 0 is a `TypeError`. `spentMinor` comes only
    from `readAccountBudget` (for `WIRE_NOTES`). The limit is `spentMinor + moreMinor`; both whole and not negative, the sum at least 1 and safe, else
    `TypeError`. Never `INFINITE`.
  - `readAccountBudget: WireOperation<Record<string, never>, { accountBudgetId: string; billingSetupId: string; limitMinor: number | null; spentMinor: number; pending: boolean } | null>`,
    effect `read`: approved budgets of the account; the one that runs at `ctx.now` (`localText` in the account's zone; no end counts as open); none: null.
    `limitMinor` from the adjusted limit, null for `INFINITE`; `spentMinor` from `amount_served_micros` (`numberOr0`: the proto field
    is not `optional`, so a real zero may be left out, and a value too low only makes the cap lower); `pending` when a proposal waits.
- For every operation: each `build*` fixture through `expectRequest`, each `answer*` and `error*` fixture
  through `parse` with `toEqual`; `unknownNames` is empty for every built request.
- **Fixtures and test tools.** `test/fixtures/**` was written from Google's pages by another agent and is the specification of
  the shapes; `test/fixtures.ts`, `test/fields.ts` and `test/fixtures.test.ts` compare with it. Change one only when Google's page,
  the spec or the contract proves it wrong, never to compare less: correct it, say so in a fixture's `note` with page and date,
  and list its full path from the repository root (`packages/ads-wire-google/test/…`) under `Fixture corrections:` in the report
  (the gate refuses an unnamed change). Your own extra cases go into the unit test, not into new fixtures.

## Rules of this track

- No call to an advertising platform, no account, no key. Allowed is reading documentation:
  `developers.google.com`, `support.google.com`, Google's proto files on GitHub and the two public definition documents
  `https://googleads.googleapis.com/$discovery/rest?version=v26` and
  `https://datamanager.googleapis.com/$discovery/rest?version=v1` (curl; keep downloads in `.tmp/tadg/`).
- Every value in code, tests and fixtures is invented: accounts `1234567890` and `9876543210`, addresses
  at `example.com`, phones `+1 …555-01xx`. Never quote a value of an input in an error message.
- `src/wire.ts` is a fixed copy (`autobuild/CHAIN_E.md` difference 9). A mistake in the contract is no
  reason to change it: report `STATUS: BLOCKED` with the member and what is wrong.
- Change only what "Owns" names. Not `packages/ads`, another `packages/ads-*`, `packages/egress`,
  `packages/server`, `autobuild/**` (but your report), `docs/design/**`.
- The words deal, contact, company, companies (any case, as whole words) fail `pnpm check` in `src/**/*.ts`;
  such a vendor word stands in `src/vendor/words.json` and is read from there.
- Existing code first (builder rule 14). For anything generic (hash, phone number, time zone, base64) use the two
  dependencies or the language itself. For a request shape Google's page leaves open, look once at `google-ads-api` (MIT) or
  `@google-ads/datamanager` (Apache-2.0) for names; copy nothing, nothing from n8n, add no dependency. Say in the report
  what you looked at and used.
- A choice you had to make gets one line at the end of `docs/DECISIONS.md` under
  `## Final build, track TADG` (add the heading at the end if it is missing): `- <step id>: …`.

## How to prove it

- First: `pg_ctlcluster 16 main start` (safe to repeat). `node_modules` and the databases are there; if not:
  `pnpm install --frozen-lockfile`, `pnpm db:setup`.
- While you work run only `pnpm test packages/ads-wire-google` and `pnpm exec biome check --write packages/ads-wire-google`.
- Known failure on a fresh or rebuilt test database: `packages/server/test/limits/import-start.test.ts`. Run it alone before
  verify; if it fails, run `pnpm test tools/seed/platform.test.ts` once, then verify. Never touch those files.
- Last, when no file will change any more, run the full verify in the background:
  `mkdir -p .tmp; s=$(date +%s); pnpm verify > .tmp/TADGS14.log 2>&1; echo "exit $? in $(( $(date +%s) - s )) s" >> .tmp/TADGS14.log`
  and wait in calls of under ten minutes, printing only the log's last line. 1,000 to 1,400 s is normal here; raise no
  limit. Write into the report, as a line of its own: `Verify: exit 0 in <seconds> s`.
- At most three full runs, each alone in the container (no second run, browser or server beside it). Another run is due when one failed, or when code
  changed after it. If a run fails only on a test outside this package that passes when run alone, add the finding to `autobuild/FINDINGS.md` (id
  `TADG-F<n>`, file, test, how many runs, that it passes alone) and to the report, change neither the test nor a limit, and run again. If the third run
  also fails that way, stop: report `STATUS: BLOCKED` with the tests' names and results. `Verify: exit 0` is written only after a run that ended so.

## From earlier reviews

- `src/errors.ts` does not know correction C17 yet: add it here with a test; the file is yours for that.
- Corrections C12 to C18 (section 6 of `docs/research/advertising-wire-google.md`, added by TADGS01b) win over this brief and the spec. C13: an `UPDATE` of an account budget carries `updateMask`. C14: use its formula as it now stands; the cap is not exact when a credit exceeds `moreMinor` or the amount served, so your report asks for the `WIRE_NOTES` line that C14 names (read the budget again after the approval). C17: one more code for `quota`.
- `read` and `onError` of an operation return a `WireAnswer`, not the bare value (`packages/ads-wire-google/src/operation.ts` as TADGS04b built it wins over this brief).

## Done when

- The six folders of fixtures pass
- `accountOf` names the manager for the manager's operations and the customer's account for the cap
- No built request can hold an unlimited or a lowered-by-rounding limit; amounts are right for 0, 2 and 3 digits
- `pnpm verify` ran to its end and the report has the line `Verify: exit 0 in <seconds> s`

## Out of scope

Billing setups (`src/billing.ts`, TADG2). Closing accounts (staff work, TADM).

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
Compare the code with the fixtures, section 6 of the research document and the spec; those were compared with Google's pages already.
Open a page only for a fixture with `confirmed: false`, a listed fixture correction, or a point named here.

You are independent: you did not see this work. Judge from the spec, the fixtures and the diff before
you read the builder's report. Say for each point in the review report what you checked and what you found:
- can the cap be raised beyond spent + more, also by the first budget, set on another account, or lose its limit;
- can a lost answer of `createAccount` lead to a second account (what does the caller see);
- does any request of our manager's rights touch an account other than the one `accountOf` names;
- does anything claim that a cap is in force when Google only got a proposal.
