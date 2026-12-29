STATUS: DONE

# TADBS01a: Read Microsoft's pages (common part, errors, accounts, structure, manager)

Written: `docs/research/advertising-wire-microsoft.md`, and the heading `## Final build, track TADB`
with six lines in `docs/DECISIONS.md`. Nothing else was changed (`autobuild/state.json` was already changed
before the step began).

## Done when

- `node autobuild/checks/tadb-checks.mjs research first` passes. Output: `tadb research ok`.
- `pnpm check` exits 0. Output: `check ok: layout, pins, licences, …, ai-tasks, selftest`, exit 0, 84 s.
  Only documents changed, so no `pnpm verify` was run, as the brief says.
- Extra: `node autobuild/checks/tadb-checks.mjs scope` answers `tadb scope ok`.
- The line `Unconfirmed:` is below.

Unconfirmed: `listObjects`, `getObject`, `findByMarker`, `createAccount`, `findAccounts`; open points `fault body`, `partial errors`, `status of refusals`

What exactly is open in each:

- `listObjects`, `getObject`, `findByMarker`: that a comma separates several values of `ReturnAdditionalFields`. A
  guide says so for `CampaignType`. For `getObject` also the code that comes with an unknown id.
- `createAccount`: whether the Aggregator role is needed. Two Microsoft pages disagree. The fields are confirmed.
- `findAccounts`: whether a search by our customer id returns accounts in the customers under us.
- `fault body`: whether the fault stands inside a member `ApplicationFault`. Two pages disagree; the reader accepts both.
- `partial errors`: the pages show them in a successful answer, but none prints the number 200.
- `status of refusals`: no page ties an error code to an HTTP status in REST.

Confirmed: `listAccounts`, `getAccount`, `findTargets`, open point `payment codes`.

Pages that could not be read:

- `github.com/BingAds/BingAds-Python-SDK` (the MIT package `msads`): `gh api` answered 403, "GitHub access to this
  repository is not enabled for this session". It was not tried another way. It was optional (names only).
- Addresses that answered 404 and were guesses of mine, not links of the brief: `guides/rest-api`, `guides/languages`,
  `guides/product-language`, `guides/product-languages`, `guides/insertion-orders`, `guides/account-billing`,
  `guides/audience-campaigns`, `customer-management-service/market`, `customer-management-service/countrycode`,
  `campaign-management-service/timezonetype`. What they might have held was found on other pages.
- Every page of the eight operations, their objects and the error codes was read.

## Found, and important for later steps

- Without `LifetimeBudgetFields` and `CpvCpmBiddingScheme` Microsoft leaves whole campaigns out of the answer. The
  guard would not see their spending.
- Error number 207 means "too many reports" in Reporting and "address line 3 is not valid" in Customer Management. Ten numbers are used twice.
- Customer Management and Customer Billing errors have no symbolic name.
- Three time zones are spelled differently for accounts and for campaigns. There are 75 names, not about 85.
- `createAccount` needs a market language, for which the contract has no field: it follows from the country. The address and legal name
  go into `Account.BusinessAddress`. A line of the address holds 35 characters, the customer's name 90.
- Payment refusals: only 1143 and 2204. A held account shows in `getAccount`, not in an error code.

## Checks of the document itself

- The error table was made by a script from the downloaded page: every code of Q41.805 exists there, with the name shown.
- The time zone table was checked by a script against the page's offsets with Node's time zone data 2026e, for January and July 2027.
- The language table was made by a script from the two pages.

Deviations:

- The operation sections were written together at the end, not one by one after each page. The result is the same.
- `Image` is left out of the ad types although the spec says "all": Microsoft reserves it for the future.
- `DynamicSearchAds` stays in the campaign types although it is no longer in use: a refused request is seen, a hidden campaign is not.
- Proposed classes for the codes outside the spec's table are marked as proposals; TADBS04 decides.
- `Customer.CustomerAddress` is documented as "leave it out", because Microsoft says it is not used.

Skipped: none. No live check belongs to this step; the shapes marked `no` are for `TADB-1` (Q41.824, written by TADBS15).

Rule 14: searched the catalog of `pnpm-workspace.yaml` and npm once. To be used by this track: `@noble/hashes`,
`libphonenumber-js`, `fflate` (all in the catalog, MIT) and `csv-parse` 7 (MIT, added by TADBS02). `windows-iana` (MIT) was looked at
and not taken: it maps the names of Windows, not those of Microsoft Advertising. No file was copied, so `THIRD_PARTY.md` is unchanged.

Rule 16: no screen left out.
