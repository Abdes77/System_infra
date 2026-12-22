# TADFS12 · Manager account; the entry complete

## Outcome

The wire opens an account under our business, finds it again, asks for a Page and reads the answer. With that every
operation exists: `src/index.ts` exports the finished `wire: AdsWire`, and KAD14 stands at 100 %.

## Read

- autobuild/steps/TADF-common.md (all of it)
- `node autobuild/steps/tadf-checks.mjs show 704 707 727 decisions createAccount findAccounts requestIdentity identityState`
- packages/ads-wire-meta/src/wire.ts (the types of these operations); the exported signatures of src/{request,errors,money,time,json,tables}.ts
- test/fixtures/ of createAccount, findAccounts, requestIdentity, identityState
- `grep -n -A 34 "^How to read what section 14 has" docs/design/part-41.md`
- the reports' lines on limits: `grep -h -A 6 "Not confirmed:\|Measured maxResults:" autobuild/reports/TADFS*.md`

## Owns

- src/{manager,notes,index}.ts and their tests; src/registry.ts as a whole
- src/registry.ts (own entries), test/conformance/open.json (own names leave `code`), test/fixtures/ (own operations: adding, correcting by the common file's section 4)

## Do not change

- the runner (`test/conformance.test.ts`, `test/conformance/{run,context}.ts`), `src/wire.ts`, `autobuild/steps/tadf-checks.mjs`, every other package

## Interfaces

- `src/index.ts` exports exactly `wire`, all types of `wire.ts`, `WIRE_NOTES` and `PAGE_TOKEN_OPERATIONS`. `wire` is typed
  `AdsWire` without a cast; the registry loses `Partial` (`satisfies`).
- `WIRE_NOTES` (`src/notes.ts`): one entry per operation, from the research: `page`, `read`, `confirmed`, `note`. The
  notes say, at the operation concerned: `maxResults` with the name of the test that measured it; what a key must be
  and what cannot be proven (point 12); 100/33 and what TADS, TADF2 and TADI do with it; sums of lower levels below the
  account's; campaign ends and the ad sets' own; how `amount_spent` counts after a new cap; amounts in currencies
  without decimals; European places; the 100,000 archived objects; languages without a number.

## Rules

Rule 14: no search (the fixed line of the common file).

- A value that can never be changed again (`end_advertiser`) is a constant in the code, not a parameter.

## Tags

- `manager-permanent:` `end_advertiser` and `media_agency` are `UNFOUND`, `partner` `NONE`, for every input, also with `identityId`
- `manager-throws:` an unknown zone or currency, a name without the marker, `group:` followed by anything but digits
- `manager-billing:` null, `group:<digits>` and other text
- `manager-truncated:` a Page not found while a list goes on is `unknown`, `list_truncated`, never `none`; granted, pending and none
- `manager-no-success:` an account without id, or a request without `success` or status, is `unknown`, `unknown`
- `entry-members:` every member and value of Q41.704 (`maxResults` as measured), and each `effect`
- `entry-absent:` each optional member that Meta lacks is absent, by name
- `entry-notes:` one note per operation with page and day; `confirmed` is false exactly where a fixture of the operation says so; each point of the list above stands in a note
- `page-token:` exactly the three operations, and they build with the same two secret names

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s12`, `node autobuild/steps/tadf-checks.mjs open s12` and `node autobuild/steps/tadf-checks.mjs fixtures all` pass: createAccount, findAccounts, requestIdentity, identityState are built and all their fixtures pass
- `node autobuild/steps/tadf-checks.mjs kad14` and `node autobuild/steps/tadf-checks.mjs package` pass
- the report has an accepted `Verify:` line and the lines `Rule 14:`, `Copied files:`, `Fixture corrections:`, `Shared ground changed:` and `Plan changes needed:` (briefs TADFS13, 15 and 16 that no longer match, or `none`)

## Out of scope

- Meta's 2-Tier route and Instagram accounts (TADF2); anything added to `AdsWire`.

## For the reviewer

- Can any input reach a permanent value, or make `identityState` answer `none` wrongly?
- Read the finished entry and its notes as TADF2 will: is anything it must do missing? Bring `Plan changes needed:` up to date.
