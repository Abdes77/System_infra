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

- `src/index.ts` exports exactly `wire`, all types of `wire.ts`, `WIRE_NOTES`, `PAGE_TOKEN_OPERATIONS` and
  `OPEN_QUESTION_LABEL` (from `src/leads.ts`). `wire` is typed
  `AdsWire` without a cast; the registry loses `Partial` (`satisfies`).
- `WIRE_NOTES` (`src/notes.ts`): one entry per operation, from the research: `page`, `read`, `confirmed`, `note`. The
  notes say, at the operation concerned: `maxResults` with the name of the test that measured it; what a key must be
  and what cannot be proven (point 12); 100/33, and what TADS, TADF2 and TADI do with it; sums of lower levels below the
  account's; campaign ends and the ad sets' own; amounts in currencies without decimals; the 100,000 archived objects;
  languages without a number; and these, each from the research:
  - cap: a small `moreMinor` after an old reading can be refused, then read again; `amount_spent` goes on after a change
    but may start again at the **first** cap, so always read back; about 15 minutes until it works; none on accounts with
    prepaid funds; an account may reset itself on the 1st of the month;
  - Europe (34 codes): before the first ad set TADF2 sets both account defaults, beneficiary the customer, payor us in
    managed accounts; no wire operation does it. Singapore, Taiwan, Thailand, Australia, Malaysia, Brazil: Meta verifies the
    persons by hand first;
  - bids: what `bid_amount` counts is contradictory; compare the price of a click with the cap before a customer's bid is
    used; `setBid` cannot bring a cap back;
  - targeting: a radius place beside other places can be refused (100/1815946); with a category use a radius of 25 km for a
    city, and only interests Meta approved, which the wire cannot check;
  - creates: an error on a repeat does not prove that nothing was made, so `findByMarker` stays; every campaign, ad set and
    ad needs its own `requestId`;
  - ads: music has a switch we do not send; 19 switches are names only; a call number must be of the country shown in;
  - lead forms: the label is a constant, a gap in the contract; the headline is also the thank-you page's title;
  - results: TADC hands over a ready `fb.1.<milliseconds>.<fbclid>`; after an error each sent result is unknown; results of
    leads may need a dataset converted by hand in Events Manager (Meta's own path needs its allowlist);
  - Pages: a Page must belong to a business; rights `pages_manage_metadata` and `pages_show_list`; that one request reads
    both lists of `identityState` is unproven.

## Rules

Rule 14: no search (the fixed line of the common file).

- A value that can never be changed again (`end_advertiser`) is a constant in the code, not a parameter.
- requestIdentity is proven by `access_status` `PENDING` or `CONFIRMED`, not by `success`.
- identityState: an absent list counts as empty; a pending entry counts for a Page only by `page.id`; one whose Page cannot
  be told makes the answer `unknown`, never `none`.

## Tags

- `manager-permanent:` `end_advertiser` and `media_agency` are `UNFOUND`, `partner` `NONE`, for every input, also with `identityId`
- `manager-throws:` an unknown zone or currency, a name without the marker, `group:` followed by anything but digits
- `manager-billing:` null, `group:<digits>` and other text
- `manager-truncated:` a Page not found while a list goes on is `unknown`, `list_truncated`, never `none`; so is a pending entry that cannot be read; granted, pending and none (with an absent list)
- `manager-no-success:` an account without id, or a request without `access_status` `PENDING` or `CONFIRMED`, is `unknown`, `unknown`
- `entry-members:` every member and value of Q41.704 (`maxResults` as measured), and each `effect`
- `entry-absent:` each optional member that Meta lacks is absent, by name
- `entry-notes:` one note per operation with page and day; `confirmed` is false exactly where a fixture of the operation says so; each point of the list above stands in a note
- `page-token:` exactly the three operations, and they build with the same two secret names

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s12`, `node autobuild/steps/tadf-checks.mjs open s12` and `node autobuild/steps/tadf-checks.mjs fixtures all` pass: createAccount, findAccounts, requestIdentity, identityState are built and all their fixtures pass
- `node autobuild/steps/tadf-checks.mjs kad14` and `node autobuild/steps/tadf-checks.mjs package` pass
- the report has the line `Verify: exit 0` and the lines `Rule 14:`, `Copied files:`, `Fixture corrections:`, `Shared ground changed:` and `Plan changes needed:` (briefs TADFS13, 15 and 16 that no longer match, or `none`)

## Out of scope

- Meta's 2-Tier route and Instagram accounts (TADF2); anything added to `AdsWire`.

## For the reviewer

- Can any input reach a permanent value, or make `identityState` answer `none` wrongly?
- Read the finished entry and its notes as TADF2 will: is anything it must do missing? Bring `Plan changes needed:` up to date.
