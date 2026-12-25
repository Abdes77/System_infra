# TADBS05 · Accounts, structure, finding by marker, manager account

## Outcome

The server can list the accounts a signed-in person reaches, read one, read campaigns, ad groups, ads
and keywords as they stand, and find its own object again by its marker. The spending guard trusts
these answers: whatever cannot be read must look careful (active, budget null), never harmless. It can also create an account under our own Microsoft customer and find
that again by its marker, so that a lost answer never leads to a second account.

## Read

- autobuild/SPEC.md: Q41.808 to Q41.811, Q41.822, "Decisions taken by default"
- docs/research/advertising-wire-microsoft.md: the headings of these eight operations, "Market language of a country", "Open points", "Corrections to the spec"
- packages/ads-wire-microsoft/src/wire.ts; the contract's rules: `sed -n '/^.src.index.ts. exports/,/^### 14.3/p' docs/design/part-41.md`
- packages/ads-wire-microsoft/src/{request,errors,money,time-zones,languages,note}.ts (use them; write no second one)
- packages/ads-wire-microsoft/test/fixtures.ts and the folders of these operations in test/fixtures
- Microsoft's page of an operation only where these leave a gap

## Owns

- packages/ads-wire-microsoft/src/{accounts,objects,manager}.ts, test/{accounts,objects,manager}.test.ts,
  src/vendor/words.json (added words), src/vendor/markets.json (country to language, copied from "Market language of a country")
- a correction of a fixture of these operations, with its row

## Do not change

- `packages/ads-wire-microsoft/src/wire.ts`, `test/wire.test.ts`, `test/imports.test.ts`: the
  contract and the proof that the package stays pure
- the shared lists (`tools/checks/**`, `.dependency-cruiser.cjs`, `pnpm-workspace.yaml`,
  `pnpm-lock.yaml`): TADBS02 added this track's lines, and nothing else may change there
- the root configuration, `tools/verify.mjs`, `tools/accept`, `autobuild/checks`, `autobuild/specs`,
  `docs/design`, `docs/plan`, `docs/contracts`, `docs/REQUIREMENTS.md`: they judge or rule this track

## Interfaces

- `accounts.ts`: `listAccounts`, `getAccount`, and `readAccount(raw)`, `searchAccounts(ctx, predicates,
  cursor)`. `manager.ts`: `createAccount`, `findAccounts`. `objects.ts`: `listObjects`, `getObject`, `findByMarker`, `findTargets`.
- `ACCOUNT_NOTES: Record<string, WireNote>` in the same file as the operations (type from
  `src/note.ts`): `page`, `read`, `confirmed` and `note`, which says what is not sent, what is refused and what a
  caller must know. TADBS12 joins them. `OBJECT_NOTES` and `MANAGER_NOTES` likewise.

Settled (do it so):

- **No paging.** Design 14.2 asks lists to stay under 1 MiB; Microsoft has no paging for these reads, so
  `nextCursor` is null and `maxResponseBytes` 8,388,608, which design 14.1 allows. The note says it.
- A cursor is text this package made; one it did not make is refused (`bad_cursor`). `listAccounts`: `<user id>:<page>`, `findAccounts`: `<page>`,
  pages from 0; a page with 100 rows has a next one, a shorter one none. `listObjects` and `findByMarker` take only `null`.
- `listAccounts` starts with an empty page and a `nextCursor`, `9000000901:0` (the person's id must be read first). The other personal data of that answer is not read.
- **Account.** All reads ask for `ReturnAdditionalFields: "AccountMode"`. `usable` is true only with the life cycle `Active` and a known time zone, and false when
  `AccountMode` is there and not `Expert`. `payable` as the document says. An unknown time zone keeps Microsoft's name. An account without `Id` or
  `CurrencyCode`, or, in `getAccount`, with another `Id` than `ctx.accountId`, makes the answer `unreadable`. That a person may only look (role 100) is not seen here: note.
- **The fourteen additional fields** of the document go with every read of campaigns, in its order, as one text joined by `flags`. Without
  `LifetimeBudgetFields` and `CpvCpmBiddingScheme` Microsoft leaves whole campaigns out, and the guard would not see what they spend. They stand in one constant; a test counts them.
- **Only `[]` means "none".** A list that is `null` or missing, or that holds a `null`, makes a list answer `unreadable`: something may be hidden. Unconfirmed, for the live check.
- **`getObject`** gives `null` when the list is there and its one place is `null` or missing without a partial error, or with one of class `notFound`. Any
  other partial error is that error; 516 (a type we did not ask for) is one, never "not found".
- One unreadable object does not hide the rest, and is not dropped: without an id the whole answer is
  class `unknown`; with an id it is listed with the careful readings.
- An answer with partial errors on a list is an error, not a shorter list.
- The requests ask for **all** eight campaign types and the eight ad types (`AdTypes`, a real list, is required; `Image` is reserved for the
  future and not sent). A type the page adds later is a line in one constant.
- **What an object holds.** `name` of an ad is `''`, of a keyword its `Text`. `finalUrl` is the first of `FinalUrls` of an ad or a keyword, else null.
  `parentId` is the one asked for, null for a campaign. `endDay` is null for everything but an ad group, and null too for a day in 2050 or later (that is "no end").
  `reviewReasons` of a responsive search ad: the `Asset.Text` of each headline and description whose `EditorialStatus` is `Disapproved`; else `[]`.
  `sharedBudgetId`: `BudgetId` when it is not null and not `"0"`; `dailyMinor` then holds the shared amount.
- **Lifetime budgets.** Under `LifetimeBudgetStandard` Microsoft puts the lifetime amount in `DailyBudget`:
  it is `lifetimeMinor`, and `dailyMinor` is null. An unknown or missing `BudgetType`: both null.
- `findTargets` sends `User/Query` and always answers `invalid`, `not_supported`, `not_applied`: the
  design demands the operation, and places come from `placesFile`. A `findByMarker` marker must be 12
  characters without white space, else refused.
- **Manager account.** `ctx.accountId` is **our** customer's id here, sent as `ParentCustomerId`; it is the
  search value when `marker` is null. `accountOf` gives it for `createAccount`, null for `findAccounts`.
  Customer and account both carry `name`; `ParentCustomerId` stands at the top and in `Account`. `Account.BusinessAddress` holds `legalName` as
  `BusinessName`, `street` as `Line1` to `Line4` (cut at the last space that keeps a line within 35 characters), `City`, `StateOrProvince` (a leading
  `<country>-` is taken off; empty is sent as null), `PostalCode` (empty is sent as null), `CountryCode`. `Customer.CustomerAddress`, `ServiceLevel` and `PaymentMethodId` are not sent.
  `trade` passes unchanged. `MarketLanguage` comes from the country by `markets.json`. The zone is in the account's spelling. `phone`, `websiteUrl`, `identityId`: no field, noted.
  Refused: `billingId` not null (`not_supported`), an unknown zone, a `name` without its `marker`, a `trade` that is not one of the document's twenty (`unknown_trade`), a country
  outside the table (`unknown_country`), an empty `legalName`, `street` or `city`, for `US` and `CA` an empty `region` or `postalCode` (`missing_field`), and `too_long`: `name` over 90, `legalName` over 100, `city` over 35,
  `postalCode` over 10, a street that does not fit four lines. Nothing is cut short in silence.
- `createAccount` without a readable id is `unknown`: the account may exist, can be missing from lists for 5
  minutes and can never be unlinked, so a caller waits and looks again (note). The note says that one page calls the
  aggregator role required and another "typically" needed, and that without it a refusal of class `permission` is to be expected.
- `findAccounts` by marker (`AccountName` `Contains`) gives only accounts whose name holds the marker exactly. Without one it searches `CustomerId`; whether
  that finds the accounts in the customers under us is unconfirmed. The note says: a short or empty list proves nothing; before an account is made again, only the search by
  marker counts, and not before 5 minutes have passed.

## Rules

- **Fixtures are the specification**, written from Microsoft's pages by another agent. Make the code
  meet them. If a fixture contradicts the page it names, the contract or this brief, correct that
  fixture and add a row to `test/fixtures/CORRECTIONS.md`:
  `| `<operation>/<file>.json` | TADBS05 | <page address, or "contract", or "repository rule"> | <what it says> |`.
  The gate refuses a changed fixture without its row, and the reviewer opens the page of every row.
  Never bend a fixture to the code. New fixtures need no row.
- **A fault in an earlier file of `src`** is repaired there, with a test in that file's test, and named
  under "Deviations". Never work around it and never write a second copy.
- **Pure code.** Under `src`: no clock, no random value, no `fetch`, no Node built-in, no `@erp`
  import, no `Buffer` or `process`; time comes from `ctx.now`. JSON is imported
  `with { type: 'json' }`. A word the `no-crm-code` check refuses (Microsoft's "Company",
  "Contact") stands in `src/vendor/words.json`; the check is never changed.
- **The contract.** `src/wire.ts` is `autobuild/specs/part-41/wire.ts.txt` byte for byte and is
  never edited. Where the spec and design 14.1/14.2 disagree, the design wins; what this brief
  settles stands. If the contract itself cannot be met, report `STATUS: BLOCKED` and say why.
- **A refusal** (an input Microsoft or this contract does not allow) is
  `refuse(code, field, message)` of `src/request.ts`: a `TypeError` whose `cause` is a `WireError`
  (class `invalid`, outcome `not_applied`). An input that is allowed but only partly sent is never
  refused; it is named in the operation's note. `parse` never throws.
- **No call to an advertising platform**, no account, no app, no real credential, no sandbox token.
  Microsoft's documentation may be read, one page at a time and only its REST part:
  `curl -s "https://learn.microsoft.com/en-us/advertising/<path>?view=bingads-13&accept=text/markdown" -o <scratch>/<name>.md`,
  then `sed -n '/zone pivot="rest"/,/zone-end/p'` or `grep -n`. The scratch folder is `.tmp/ms/`. Test values are invented: ids like `9000000101`, addresses under
  `example.com`, telephone numbers from the 555-0100 to 555-0199 range.
- **Existing code first** (builder rule 14): an installed package, then npm, then GitHub; licences
  MIT, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL only; a copied file gets its row in
  `THIRD_PARTY.md`; nothing from n8n or a project of `docs/SPEC.md` section 4; no vendor SDK. The
  report says under `Rule 14:` what was used.
- **No screen, no migration, no procedure, no feature key, no Fable, no commit.** Files outside
  "Owns" are other tracks' ground.
- A choice you had to make gets one line: `printf '%s\n' '- TADBS05: …' >> docs/DECISIONS.md` (TADBS01a
  made the heading; look with `tail -n 5`; the file has 2 MB, never open it or print a search of it).

**Reviewer:** you did not see this work being made. Run the package's tests, the three
`verify.mjs --only` phases and the checks below; the full `pnpm verify` belongs to the builder and
to TADBS14 (after a repair in `src` say so in your report). Leave the report line `Verify: exit 0` as it is. Look hardest at: a campaign type, a status or a budget that is lost without an error; an
account made twice.

## Done when

- `runFixtures` passes for every operation of this step, with `accountOf`
- every status and review word of Q41.809 and an invented unknown one are tested; a budget that cannot
  be read is null; a parent that is needed and missing is refused
- a test shows that every member of the `createAccount` input is sent, refused or named in the note; a lost, an
  empty and a half answer to it all give outcome `unknown`
- `node autobuild/checks/tadb-checks.mjs tests …` (this step's files), `fixtures …`, `changed`, `wire` and `scope` pass;
  the report has `Rule 14:`
- the report has the line `Verify: exit 0` ("Full verify" below)

The orchestrator then runs the commands of this list again, with `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check` and `node autobuild/checks/tadb-checks.mjs scope`.

## Full verify

Once, after everything above passes (`CLAUDE.md`): `pg_ctlcluster 16 main start`, then in the background
`(pnpm verify > .tmp/v.log 2>&1; echo "exit $?" >> .tmp/v.log) & echo $!`. Wait only with `timeout 590 tail
--pid=<pid> -f /dev/null`, repeated until it ends (about 20 minutes; set no limit of your own), then
`tail -n 5 .tmp/v.log`; search the log with `grep`, never print it whole. Only a run that exited 0 gives the
report line `Verify: exit 0`, on its own, and `Verify time: <n> s`; name every earlier red run too.
If only tests outside this package fail, repair nothing: run those files alone, then verify again.
Known: `packages/server/test/limits/import-start.test.ts` can fail 9 of 9 with 404 NOT_FOUND on a fresh
test database (a fault of `main`, pull request 103); run verify again on the same database. After
three red runs of that kind report `STATUS: BLOCKED` with the names.

## Out of scope

- Creating and changing (TADBS06, TADBS07); criteria (TADBS08); insertion orders, billing (TADB2).
