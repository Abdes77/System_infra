STATUS: DONE

# TIMPVJS01 · What exists already, the vendor's facts, the decisions

Nothing here was checked against Jobber. No Jobber page was read and no request was made to Jobber in this step. Every value below comes from `autobuild/JOBBER_FACTS.md`, from `docs/design/part-40-vendors/jobber.md` ("note") or from memory, as the origin says.

## What exists

Paths are under `packages/server/` unless they begin with `packages/` or `docs/`.

| Need | What does it | Where |
| --- | --- | --- |
| Call and gate | `callConnector` builds the request, lets the gate fill `{{secret:...}}`, records and cleans the answer. Status 400 or more is a failure before `read` runs (429 and 5xx are transient). `ConnectorOperation` has no `sources` yet (TIMPVH is not in main) | `src/connectors/call.ts`, `src/connectors/registry.ts`, `src/adapters/egress.ts`, `@erp/egress` |
| OAuth with refresh | Code flow with PKCE S256, `clientAuth: 'body'`, no `scope` sent when `scopes` is empty; one refresh at a time under a lease, new token stored by the lease holder; 429 and 5xx of the token address are `http_<status>`, transient, and the connection is not marked failed | `src/connectors/oauth/flow.ts`, `refresh.ts`, `store.ts`, `start.ts`, `callback.ts`, `pkce.ts`, `state.ts`, `revoke.ts` |
| Reading an answer | `readAnswer`: strict UTF-8 and JSON, at most 64 levels, never throws, `{ error: 'bad_answer' }`; empty 204 or 304 is `pick(null)` | `src/intake/sources/answer.ts` |
| Cells | `cellOf`, `cleanText`, `uniqueColumns`, `joinFields`, `choiceCell`, `hasOption`, `isoTime` | `src/intake/sources/cells.ts`, `table.ts` |
| Runner | `defineIntakeSource`, `openSource`, `readPage`, `readSlice`, `nextWait`; maps the codes of calls to `SourceErrorCode`, halves the size on `too_large`, refreshes the token ahead of a slice. `http_503` of a refresh becomes `unavailable` | `src/intake/sources/define.ts`, `run.ts`, `wait.ts`, `index.ts` |
| Kit | `sourceCases(source, fake)`; `SourceFake` has `posts` with `allows(body)`, so a query by POST can be declared as reading; figures for KIMP20 to KIMP22 | `test/intake/sources/kit.ts`, `cases.ts`, `cases-extra.ts`, `registry.test.ts`, `fakes/sample.ts`, `fakes/pipedrive.ts` |
| OAuth stand-in | A fake vendor with rotating refresh tokens, PKCE, client in the body or Basic, and paths of its own through `other` | `test/connectors/oauth-fake.ts` |
| GraphQL in tests | Nothing: no test or source file of `packages/server` reads or checks GraphQL, and `graphql` is not installed. TIMPVJS02 adds `graphql` 16.15.0 (MIT) as a development dependency | new: `test/intake/sources/fakes/jobber-schema.ts` |

Searched for builder rule 14: `node_modules` and the repository for GraphQL code (none), and the npm registry entry `graphql@16.15.0` (licence MIT). The owner's repository (rule 15) could not be looked at: this build has access to one repository only.

## Jobber facts

In "Used in", S03 means TIMPVJS03, and so on. `vendor page 2023` without an address is Jobber's app template with its schema file (January 2023, https://github.com/GetJobber/Jobber-AppTemplate-RailsAPI), [J] in the note. "The note" is `docs/design/part-40-vendors/jobber.md`.

| F | Fact | Value we build | Origin | Used in |
| --- | --- | --- | --- | --- |
| F1 | The three addresses | `POST https://api.getjobber.com/api/graphql`, `/api/oauth/authorize`, `/api/oauth/token` | vendor page 2023 (https://dev.to/jobber/building-an-app-in-jobber-platform-5259: GraphQL and token; authorize: third party) | S05, S09 |
| F2 | Version header and where the answer names the version used | `X-JOBBER-GRAPHQL-VERSION: 2026-09-25`; answer: `extensions.versioning.version`, `.warning` beside it. A version that ran out is served by the oldest supported one without a word (vendor page 2023). What a missing or unknown header gives is not known | third party (2026-09-25 and `extensions.versioning`; the header name is vendor page 2023, https://github.com/GetJobber/Jobber-AppTemplate-RailsAPI) | S03, S05, S06 |
| F3 | Client in the form body, PKCE | `client_id`, `client_secret` as form fields; PKCE S256 together with the secret | third party | S05 |
| F4 | No scope is sent; read scopes to tick | `scopes: []`. Tick read only: Clients, Requests, Quotes, Jobs, Scheduled Items, Invoices, Users, Custom Field Configurations (the last from the note [E8]; that reading needs it is assumed). **Labels for properties and notes, which we read, were not found**, nor for products, payments and tax rates | third party (no `scope` needed; the labels and the exact scope strings are not confirmed: `clients:read` or `read_clients`) | S05, S09, S10 |
| F5 | Life and rotation of the tokens | Access 60 minutes (`expires_in: 3600`, a JWT; JWT is vendor page 2023); code 10 minutes, one use; refresh token rotates, old one dies at once (apps after 2 January 2024), no fixed life | third party | S05, S08 |
| F6 | 503 at the token address | Met when two refreshes collide: try again, stay signed in | third party | S05, S08 |
| F7 | A revoke address | None known, none built. The note names `appDisconnect` [E3] only as something that ends the refresh token; that it is a mutation, so a request that writes, is from memory. It is not sent | not confirmed | S05, S10 |
| F8 | Members of paging | `first`, `after`; `nodes`, `edges`, `pageInfo { hasNextPage endCursor hasPreviousPage startCursor }`, `totalCount` | vendor page 2023 (https://github.com/GetJobber/Jobber-AppTemplate-RailsAPI) | S02, S05, S06 |
| F9 | Largest `first`; more is cut without a word | 100; never ask more; the end is `hasNextPage` false; no `first` counts as 100 | third party | S02, S03, S05 |
| F10 | Is the cursor an offset | Not known. Cursor is opaque; `rows_fewer` when fewer rows than `totalCount` came | not confirmed | S03, S06, S07 |
| F11 | Order of each list without `sort`; a sort by creation or id | No sort by creation or id is known for any list (clients has `sort` by a third party, keys unknown; jobs keys: UPDATED_AT, CLIENT_FIRST_NAME, CLIENT_PRIMARY_NAME; invoices by `UPDATED_AT`, third party, live at 2025-01-20; quotes and visits have a `sort` too, other keys not named). Full reads send no `sort`. The 2023 schema calls the lists "recently updated" (do not rely on it); visits are by START_AT ascending (vendor page 2023) | not confirmed | S02, S06, S07 |
| F12 | Whether a list without a filter holds archived rows and leads | Not known; send no filter | not confirmed | S06, S09 |
| F13 | States of a user; a filter needs `status` | `ACTIVATED`, `DEACTIVATED`; the filter is optional, but a filter that is sent must hold `status` | vendor page 2023 | S02, S05, S06 |
| F14 | Filter on `updatedAt`, its form, the variable's type | `filter: { updatedAt: { after: $since } }` on clients, requests, quotes, invoices; range type `Iso8601DateTimeRangeInput { before after eq }` (vendor page 2023). Variable `$since: ISO8601DateTime!`: the scalar's name is from memory | memory (the variable's type); filter and range type vendor page 2023 | S02, S05, S07 |
| F15 | Whether `after` takes the very moment | It does not (strict); read again from one second before | third party | S03, S07 |
| F16 | Sort of jobs | `sort: [{ key: UPDATED_AT, direction: DESCENDING }]` | vendor page 2023 | S02, S07 |
| F17 | Objects without `updatedAt` | Visits, properties, users, products | vendor page 2023 (products: third party) | S02, S04, S07 |
| F18 | Rule of the cost | Each field 1; `edges`, `nodes`, the connection 0; `first` times what is below, nested ones multiply; 100 without `first`. That `pageInfo` costs 0 is our assumption | third party | S02, S03 |
| F19 | Members of the cost, pool, refill | `extensions.cost.requestedQueryCost`, `actualQueryCost`, `throttleStatus { maximumAvailable currentlyAvailable restoreRate }`; pool 10,000, 500 a second, per app and account. The requested cost must fit into what is left, the actual cost is taken off (`throttleStatus` is vendor page 2023) | third party | S03, S05 |
| F20 | Throttled answer | Status 200, `errors[].extensions.code` `THROTTLED`, message "Throttled" | third party | S03, S05 |
| F21 | A document dearer than the pool | `THROTTLED` for ever: `too_large` when `requestedQueryCost` is above `maximumAvailable` | third party | S05, S07 |
| F22 | 429 | Request limit 2,500 in 5 minutes, then 429; no `Retry-After` known | vendor page 2023 (https://dev.to/jobber/building-an-app-in-jobber-platform-5259) | S05 |
| F23 | 401 and `UNAUTHENTICATED` | Expired token: 401; a code `UNAUTHENTICATED` also `signed_out` | third party | S05 |
| F24 | The two texts of a hidden object | "An object of type User was hidden due to permissions", "The field clients on an object of type Query was hidden due to permissions"; no code; status 200; match `hidden due to permissions`; `data` partial or null | third party | S03, S05 |
| F25 | Empty `assignedUsers` for a missing scope | May be an empty list with no error (another source says an error comes) | third party | S03, S04 |
| F26 | Codes of a fault of the server | No source names one. Build `INTERNAL_SERVER_ERROR` only, a common GraphQL convention | memory | S03, S05 |
| F27 | Answer to a used cursor no longer taken | Not known; `refused` after a used cursor is `cursor_expired` | not confirmed | S03, S06 |
| F28 | One row by id; unknown id | `client(id: $id)`, `quote(id: $id)` (the two names are from memory); an unknown id is `null` without an error | third party (the unknown id; the query names are not confirmed) | S02, S03, S05, S07 |
| F29 | Form and length of ids and cursors; types of variables | Ids are the scalar `EncodedId` (vendor page 2023); no source gives form or length of ids or cursors. `$id: EncodedId!`; `$first: Int!`, `$after: String` from memory. Pattern: printable ASCII without space and braces, id 500, cursor 2,048 | not confirmed (form and length) | S02, S05 |
| F30 | Kinds of custom values and their members | `CustomFieldText { valueText }`, `CustomFieldArea { valueArea { length width } }`, `CustomFieldLink` are vendor page 2023. The value of LINK is told in two forms, `valueText valueUrl` (vendor page 2023) and `valueLink { text url }` (third party, a guess), so it is not asked; `CustomFieldNumeric { valueNumeric unit }`, `CustomFieldDropdown { valueDropdown }`, `CustomFieldTrueFalse { valueTrueFalse }` read live at 2025-01-20. `label` inside every fragment: sources show it for `CustomFieldText`; on the other five kinds it is from memory | third party (Numeric, Dropdown, TrueFalse; Text and Area vendor page 2023; the value of Link not confirmed) | S02, S03, S04 |
| F31 | List of definitions; which member of a value names its definition | `customFieldConfigurations(filter: { appliesTo, valueType })` with `id name readOnly sortOrder transferable`, `dropdownOptions`, `unit`; `appliesTo` ALL_CLIENTS, ALL_PROPERTIES, ALL_QUOTES, ALL_JOBS, ALL_INVOICES, TEAM; `valueType` TEXT, NUMERIC, TRUE_FALSE, AREA, DROPDOWN, LINK. A value names its definition by `label` only, as far as any source shows: two of one name lose both (`custom_value_unplaced`) | note [J] | S02, S04, S06 |
| F32 | Whether a `User` has custom values | No source shows it; definitions exist for `TEAM` and are counted | not confirmed | S06 |
| F33 | Values of every status and kind | requestStatus: new, unscheduled, upcoming, today, overdue, assessment_completed, completed, converted, archived, needs_approval [E4]. quoteStatus: draft, awaiting_response, changes_requested, approved, converted, archived. jobStatus: requires_invoicing, archived, late, today, upcoming, action_required, on_hold, unscheduled, active. jobType: ONE_OFF, RECURRING. billingType: FIXED_PRICE, VISIT_BASED. visitStatus: ACTIVE, COMPLETED, LATE, TODAY, UNSCHEDULED, UPCOMING. invoiceStatus: draft, awaiting_payment, paid, past_due, bad_debt, voided (third party spelling). User status: ACTIVATED, DEACTIVATED. Built as text, not as a choice: `discount.type` (Percent, Unit: note section 5.1) and `category` of a line (an enum today, its values not confirmed) | note [J] (`needs_approval` is an excerpt: not confirmed) | S03, S04 |
| F34 | `notes` and `lineItems` with `totalCount` | `notes` is a connection on request, quote, job, invoice, visit (and client); `lineItems` on job, invoice, visit (and quote); `totalCount` is a member of paging. That `lineItems` is a connection too is our reading (the note only speaks of paging the inner lists); no source shows `lineItems` on a request | note [J] | S02, S03, S04 |

## Fields built

Types are those of `SourceField`. "2023" is Jobber's schema file and article (`vendor page 2023`, https://github.com/GetJobber/Jobber-AppTemplate-RailsAPI). Names that JOBBER_FACTS.md only covers with "as noted" (links such as `client`, `jobs` of an invoice, the parts of an address) are those of the note's section 3.3 [J], the same schema file. Links are asked as `{ id }`.

| Object | Vendor's field | Origin | Type |
| --- | --- | --- | --- |
| clients | `id`; `isCompany`, `isLead`, `isArchived`; `companyName`, `title`, `firstName`, `lastName`, `name`, `secondaryName` | vendor page 2023 | text; the three `is...` boolean |
| clients | `emails { address description primary }`, `phones { number description primary smsAllowed }` (plain lists); `tags { nodes { label } }` | vendor page 2023 | email and phone, `_all` longText; tags text |
| clients | `billingAddress { street1 street2 city province postalCode country }`; `balance`; `createdAt`, `updatedAt`; `jobberWebUri` | vendor page 2023 | text; money; dateTime; url |
| properties | `id`, `client`, `address { street1 street2 city province postalCode country }`, `isBillingAddress` | vendor page 2023 | text, reference, text, boolean |
| properties | `name` | vendor page 2023 (so JOBBER_FACTS, also read live by a third party; the note says it is newer than the 2023 schema, [T3]) | text |
| requests | `id`, `title`, `requestStatus`, `source`, `client`, `property`, `contactName`, `companyName`, `email`, `phone`, `createdAt`, `updatedAt` | vendor page 2023 | text; status choice; links reference; email; phone; dateTime |
| quotes | `id`, `quoteNumber`, `title`, `message`, `quoteStatus`, `client`, `property`, `request`, `amounts { subtotal discountAmount taxAmount depositAmount total }`, `sentAt`, `createdAt`, `updatedAt` | vendor page 2023 (`sentAt` was marked deprecated there; a third party still uses it at 2026-05-12) | text, message longText, choice, reference, money, dateTime |
| quotes | `discount { rate type }` | note [J] | number, text |
| quote_lines | parent `quote(id)`; `lineItems { nodes { id name description quantity unitPrice totalPrice category taxable optional recommended textOnly } }` | vendor page 2023 (`category` an enum today, by a search excerpt) | text, longText, number, money, text, boolean |
| jobs | `id`, `jobNumber`, `title`, `instructions`, `jobStatus`, `jobType`, `billingType`, `client`, `property`, `quote`, `request`, `startAt`, `endAt`, `completedAt`, `total`, `createdAt`, `updatedAt` | vendor page 2023 | jobNumber number; kinds choice; links reference; total money; times dateTime |
| visits | `id`, `title`, `instructions`, `startAt`, `endAt`, `allDay`, `isComplete`, `completedAt`, `visitStatus`, `job`, `client`, `property`, `createdAt`; `assignedUsers { nodes { id } }` (that it is a connection is from memory) | vendor page 2023 | text, dateTime, boolean, choice, reference; user |
| visits | `invoice` | note [J] | reference |
| invoices | `id`, `invoiceNumber`, `subject`, `message`, `invoiceStatus`, `issuedDate`, `dueDate`, `receivedDate`, `client`, `jobs { nodes { id } }`, `amounts { subtotal discountAmount taxAmount depositAmount tipsTotal paymentsTotal invoiceBalance total }`, `createdAt`, `updatedAt` | vendor page 2023 | text, message longText, choice, dates dateTime, reference, money |
| users | `id`, `name { first last full }`, `email { raw }`, `status`, `isAccountOwner`, `isAccountAdmin` | vendor page 2023 | text, email, choice, boolean |
| users | `phone { raw }` (JOBBER_FACTS writes `phone`; the note writes `phone { raw }`, which is built) | note [J] | phone |
| client_notes | parent `client(id)`; `notes { nodes { id message createdAt } }` | note [J] | text, longText, dateTime |
| account | `account { id name }` | note [J] | id and label of the connection |
| custom values | `customFields` on clients, properties, quotes, jobs, invoices: a union, `__typename` and fragments as in F30 | note [J] | by kind (F30) |

The amounts of money are `Float` in whole units, and no currency field is known (vendor page 2023).

**Left out** (a name without a source that is Jobber's own or runs live, or a scope nobody could name):

- `salesperson` on quotes and `sortOrder` on quote lines: only one third party's code (note [T3]), which JOBBER_FACTS.md does not mark as live, and its own later check of quotes and lines does not list them. Without `sortOrder` the place of a line is the order Jobber gives (note section 5.1).
- `taxRate`, `taxDetails`, tax rates, products, `linkedProductOrService`: the scope is not named anywhere.
- `createdBy`, `lastEditedBy`, `pinned` of notes; `contacts` of a property; further people of a client; payments; form answers and assessment; `noteAttachments` and files; tasks and events; `User.createdAt`; `lastTransitioned`, `transitionedAt`; the value of `CustomFieldLink`.

## Not confirmed

All of the facts above are unchecked. What the live check has to settle first, each with what our code does if it is wrong:

| What | If it is wrong |
| --- | --- |
| Every field, type and argument name (read the live schema first) | Jobber refuses the whole document: the object stops with `refused`, never a silent gap. After a used cursor it reads as `cursor_expired` and the object starts anew, so TIMPVW must bound restarts |
| Variable types `ISO8601DateTime`, `EncodedId`, `Int`, `String` | As above, for the documents that name them |
| Query names `client(id:)`, `quote(id:)` | Lines and notes beyond the first page of a parent are refused |
| `customFields` a union with `label` on each kind; definitions taking `dropdownOptions` (a list of texts) and `unit` as plain fields, read page by page | The documents are refused: the object or its field list stops |
| `phone { raw }`, `email { raw }` as objects; `assignedUsers`, `jobs`, `tags`, `lineItems`, `notes` as connections, the last two with `totalCount` | The document is refused |
| The cursor is a place in the list (F10), and the order of the lists (F11) | A deleted or moved row makes a read pass over one: `rows_fewer` on a deletion; a move can go unseen until the next read of changes (full objects: next full read) |
| Archived rows and leads are in an unfiltered list (F12) | They are missing from the read, with no notice |
| `updatedAt.after` strict or not (F15) | Nothing: one second of overlap and equal times kept |
| A changed line moves its quote's `updatedAt` | Nothing: `quote_lines` is `full` |
| Codes of a server fault (F26) | Read as `refused`; after a used cursor the object starts anew |
| Answer to a stale cursor (F27) | If it is not `refused`, its code passes on and the object stops instead of restarting |
| Cursor and id form and length (F29) | `bad_answer`, the object stops |
| The cost rule and `pageInfo` at 0 (F18); page sizes fit 10,000 | `too_large`: the runner halves the size |
| Empty `assignedUsers` for a missing scope (F25) | `assigned_users_unseen` only when a whole page names nobody |
| Token answer: `token_type` bearer or absent, `expires_in`, a new refresh token each time | Another `token_type` is refused at sign-in; without `expires_in` one hour is assumed |
| Which scope opens properties and notes (F4), and the wording of a hidden object (F24) | An error beside the rows stops the object: `not_allowed`, or `refused` if the wording is another. Requests, quotes, jobs, invoices and visits ask `notes(first: 1) { totalCount }`, so a scope missing for notes alone would stop those five as well |
| Quote field `sentAt` is still there (deprecated in 2023) | The documents of quotes are refused |
| Scope names (F4); whether the token lists them | Our code sends only queries; a scope that writes is visible only in the live check |
| The members that filter requests, quotes and jobs by status `archived` | The live check's count is refused and reported; the product does not use it |
| Version `2026-09-25` still served; the answer to a missing or unknown header | `version_old` on the read; an error answer is `refused` |
| Terms: whether this use is allowed | No app, no live check, key off |

## Plan changes needed

1. `autobuild/steps/TIMPVJS02.md` line 52: a union has no common fields, so `label` outside a fragment would be refused (F30, F31). Put in place of "custom values with `__typename`, `label` and `CustomFieldText { valueText }`, ..." the words: "custom values with `__typename` outside the fragments and `label` **inside every fragment**: `CustomFieldText { label valueText }`, `CustomFieldNumeric { label valueNumeric unit }`, `CustomFieldDropdown { label valueDropdown }`, `CustomFieldTrueFalse { label valueTrueFalse }`, `CustomFieldArea { label valueArea { length width } }`, `CustomFieldLink { label }`. `JOBBER_SDL` makes `customFields` a union, so a bare `label` is refused." The rest of the bullet (the value of LINK is not asked for; the three old names) stays.
2. `autobuild/steps/TIMPVJS04.md` line 58: in the row `quotes` take out `salesperson, `. Reason: "Fields built", one third party only.
3. `autobuild/steps/TIMPVJS04.md` line 59: in the row `quote_lines` take out `, sortOrder`. Same reason.
4. `autobuild/steps/TIMPVJS04.md` line 66: put "`assignedUsers` type `user`" in place of "`salesperson` and `assignedUsers` type `user`".
5. `autobuild/steps/TIMPVJS09.md` line 58: after "the same for the statuses `archived` of requests, quotes and jobs" add "(no source names these filter members: take them from the introspection; a refused count is printed as refused and fails nothing else)".
6. `autobuild/steps/TIMPVJS10.md` line 31: after "no revoke address is known" add "(the vendor notes name an `appDisconnect`, from memory a mutation; that would be a request that writes, so this track does not send it)".
7. `autobuild/steps/TIMPVJS10.md` line 47: in the list of `## Left out` add "the salesperson of a quote and the order of quote lines (not counted); ".
8. `autobuild/steps/TIMPVJS09.md` line 61: after "the custom values of a `User`," add "`salesperson` of a quote, `sortOrder` of a quote line,". Reason: corrections 2 and 3 leave them out only for want of a source; the live schema settles it.
9. `autobuild/steps/TIMPVJS10.md` line 36: after "(the list by name)" add "; for properties and notes no label is known, so the owner looks for them among the scopes offered". Reason: F4.

TIMPVJS03, TIMPVJS05, TIMPVJS06, TIMPVJS07, TIMPVJS08: no contradiction found. (TIMPVJS03's columns follow TIMPVJS04, so corrections 2 to 4 reach it.)

K6 at the start: shell 321.44 kB, navigation p95 60.8 ms

(Last K6 row of `docs/KPI_LOG.md` in file order, step S081. An earlier row dated a day later, TIMPCO-merge4, reads 319.4 kB and 139.4 ms.)

## Done when

- Five headings, rows F1 to F34 each with an origin, the K6 line, twelve `- TIMPVJ plan` lines: `node autobuild/steps/timpvj-checks.mjs facts` printed `timpvj-checks facts: ok`.
- Briefs TIMPVJS02 to TIMPVJS09 compared: differences under `## Plan changes needed` (items for TIMPVJS10 are there too).
- `node tools/db/ensure.mjs`: `db ok`. `node tools/verify.mjs --only typecheck` and `--only lint`: exit 0 and 0. `node tools/verify.mjs --only check`: exit 0.

Deviations: the first cell of the facts table header reads `F`, not `F1` as the brief writes it, because the `facts` check takes the first row that begins with `F1` and would read the header. Also, one registry query (`pnpm view graphql@16.15.0`, licence and version) was made for builder rule 14, although the brief says to make no request to anyone; nothing was sent to Jobber. One extra decision line, `- TIMPVJS01:`, records the two columns left out. The `facts` check was run on a copy of this report in the scratch folder, before the report was written, so that writing it stays the last action.

Skipped: no live check in this step. The live check of the track (TIMPVJS09) waits for the terms; its `docs/HUMAN_TODO.md` entries (12.TIMPVJ-1 to 7) are written by TIMPVJS10.

For TIMPVJS10 (protected files, nothing to add from this step beyond its brief and corrections 6, 7 and 9).
