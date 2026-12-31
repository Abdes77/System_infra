# Jobber API facts: check of our notes, 24 December 2026

Notes checked: `docs/design/part-40-vendors/jobber.md` ("note") and `docs/design/part-40-sources.md` ("design", sections 2, 4, 6, 7).

## What could be read

- **Jobber's documentation could not be read.** `developer.getjobber.com/docs/` answered 403 with a JavaScript challenge, and so did `help.getjobber.com` and `www.getjobber.com/terms-of-service/` (one request each to the help and terms pages). Stopped there; no retry, no other user agent, no archive copy. WebFetch could not resolve the developer host at all, so the requests were plain `curl` through the session's proxy. Before the 403, `/robots.txt` on the developer host was asked for twice; it does not exist (404) and nothing was used from the error page.
- **Therefore no fact below was confirmed on a current Jobber documentation page.** No Jobber API was called, no account made, no key used.
- Two sources published by Jobber itself were read, both old: the app template with its schema file (GitHub, January 2023) and an article on dev.to (December 2023).
- Nothing from n8n or Nango code was used. From projects without a licence only names and facts were taken, no code.

Marks in the last column:

| Mark | Meaning |
| --- | --- |
| **VENDOR, OLD** | Read at a source Jobber published (2023). Not proof for today's version |
| **EXCERPT** | Only a search tool's summary of a Jobber page. The page itself was not read. Not confirmed |
| **THIRD PARTY** | Read in someone else's code or page. "live" = the author says it was checked against the live API |
| **NOT CONFIRMED** | No usable source, or sources disagree |

## Differences from our notes that would change the code

1. **Visits, properties and products have no `updatedAt` field at all**, not only no filter. The design's `'full'` mode says "the caller compares `changedAt`"; for these types there is nothing to compare, so `changedAt` must be null and the caller has to compare the content of the row. `User` shows a `createdAt` but no `updatedAt`. [A][T][D][P][J]
2. **Two limits answer in two ways.** Query cost: HTTP **200** with `errors[].extensions.code = "THROTTLED"` [D][C][A][E]. Request count: HTTP **429** [V, 2023]. The note says "429 [M]" for the second, which now has a source. `THROTTLED` inside a 200 must become `rate_limited`.
3. **A query dearer than the whole pool is also `THROTTLED`, and never succeeds.** If `requestedQueryCost` > `throttleStatus.maximumAvailable`, return `too_large` (so the runner halves the page), not `rate_limited` (which would wait for ever). [R][K][E]
4. **Largest `first` is 100.** A larger value is not refused, it is silently cut to 100. [P] So never ask for more, and never take "fewer rows than asked" as the last page; use `hasNextPage`.
5. **The three missing custom field kinds are `CustomFieldNumeric { valueNumeric unit }`, `CustomFieldDropdown { valueDropdown }`, `CustomFieldTrueFalse { valueTrueFalse }`.** The author read them from the live schema at version 2025-01-20. [T] The old `CustomFieldNumber`, `CustomFieldSelect`, `CustomFieldBoolean` were removed in version 2026-02-17 [EXCERPT]. An unknown type or field name fails the whole query, so do not ask for the old ones.
6. **A missing scope is reported in two wordings**: "An object of type User was hidden due to permissions" [B] and "The field clients on an object of type Query was hidden due to permissions" [F]. Neither carries a code. Match only on `hidden due to permissions`. The status is 200.
7. **A missing Users scope may also show as an empty list with no error** (`assignedUsers` on a visit), says one live integration [T]; another says an error comes [B]. An empty list of assigned people must not be read as "nobody assigned" until a direct `users` query has worked.
8. **`after` in a date range is exclusive ("strict")**, says one live integration, which re-reads one second for that reason [T]. Our five-minute overlap covers it. Nothing found for `before`.
9. **Newest version is `2026-09-25`**, now from three independent sources [C][K][P]. Do not start from `2025-04-16`, which many examples still use: its 18 months ended about 16 October 2026, after which Jobber may silently serve another version. Compare `extensions.versioning.version` in the answer with the version asked for.
10. **Invoices can now be sorted by `UPDATED_AT`** [T, live at 2025-01-20]; the old schema had no such key. With filter plus `ASCENDING` a read can resume from the last row.
11. **Not one more filter than we noted.** `jobs` still has no `updatedAt` filter [A at 2026-05-12][S]; the sort way in our design stands. Two projects send `jobs(filter: { updatedAt })`, but one never proved it [T] and the other builds it only if the schema offers it [R]. Do not copy that.

Confirmed enough to leave the design as it is: addresses, client in the form body, version header, cursor paging, the four `updatedAt` filters, sort for jobs, `extensions.cost`, 10,000 / 500, 2,500 in 5 minutes.

## Facts

### Address, sign-in, scopes

| Fact | In our notes | Found | Source | State |
| --- | --- | --- | --- | --- |
| GraphQL address | `POST https://api.getjobber.com/api/graphql` | The same | [V] [A] [C] [B] [P] | VENDOR, OLD; THIRD PARTY (current) |
| Authorize address | `https://api.getjobber.com/api/oauth/authorize` | The same | [A] [C] [B] [R] | THIRD PARTY |
| Token address | `https://api.getjobber.com/api/oauth/token` | The same | [V] [A] [C] [R] [T] | VENDOR, OLD; THIRD PARTY |
| Client authentication | In the body | `client_id` and `client_secret` as form fields, `application/x-www-form-urlencoded`. Jobber's 2023 article shows the same names as query parameters of the POST; keep them in the body | [R] [T] [C] [B2]; [V] | THIRD PARTY (four projects) |
| PKCE | S256 described; one client works without | Works with S256 **together with** the client secret. Jobber recommends it for every authorization | [R] [T] [P]; excerpt of [X1] | THIRD PARTY; the recommendation EXCERPT |
| Authorization code | 10 minutes, one use | The same | [K], quoting the docs | THIRD PARTY |
| Access token life | 60 minutes, `expires_in: 3600`, JWT with `exp` | The same. JWT with `exp` read in Jobber's template | [K] [E]; [J] | THIRD PARTY; JWT is VENDOR, OLD |
| Refresh rotation | On by default; old token dies at once for apps made after 2 January 2024 | The same; the answer to a refresh holds a new refresh token | [K] [B2] [R]; excerpt of [X1] | THIRD PARTY; EXCERPT |
| Refresh token life | No fixed life found | "Long-lived", no number. Ends on disconnect, new client secret, new consent after a scope change, rotation | [K]; [V] | THIRD PARTY; the reasons VENDOR, OLD |
| Parallel refresh | One lock per connection | The same advice. One vendor sees HTTP **503** from the token address when two refreshes meet; treat it as "try again", not as signed out | [P] [B2] | THIRD PARTY |
| Scope parameter | Unclear | Not needed: the app gets what is ticked in the Developer Center. One project sends `scope` anyway | [B]; [B2] | THIRD PARTY |
| Scope names | No official list; `clients:read` or `read_clients` | Still both: `clients:read` [C][B2], `read_clients` [G]. Labels: Clients, Requests, Quotes, Jobs, Scheduled Items, Invoices, Users | [C] [B2] [G] [B] | NOT CONFIRMED |

### Version

| Fact | In our notes | Found | Source | State |
| --- | --- | --- | --- | --- |
| Header | `X-JOBBER-GRAPHQL-VERSION`, required | The same | [J] [A] [C] [P] | VENDOR, OLD (name); THIRD PARTY |
| Newest version | `2026-09-25` | `2026-09-25`; before it `2026-05-12`, `2026-04-22`, `2026-04-16`, `2026-04-13`, `2026-03-10`, `2026-02-17`, `2025-04-16`, `2025-01-20` | [K] (copied from the change log), [C], [P] | THIRD PARTY (three) |
| What `2026-09-25` breaks | Not noted | Only `signedBlobId` on `NoteAttachmentAttributes` (writing) | [C] | THIRD PARTY |
| Life of a version | At least 12 months; reachable up to 18 | The same | excerpt of [X2]; [C] [B2]. [V] says 12 months after a newer one comes out | EXCERPT; THIRD PARTY |
| Too old a version | Silently served by the oldest supported | The same, "even if it includes breaking changes" | [V]; [C] [B2] | VENDOR, OLD |
| Version in the answer | `extensions.versioning` with a warning | `extensions.versioning.version` and `.warning`; the warning comes in the last three months | [B2] [R]; excerpt of [X2] | THIRD PARTY; EXCERPT |
| Unknown or missing header | Not noted | Answer not found | [K] marks it as a guess | NOT CONFIRMED |

### Paging and cost

| Fact | In our notes | Found | Source | State |
| --- | --- | --- | --- | --- |
| Paging | `first`, `after`; `nodes`, `edges`, `pageInfo { hasNextPage endCursor }`, `totalCount` | The same; also `last`, `before`, `hasPreviousPage`, `startCursor` | [J]; [A] [C] [T] | VENDOR, OLD; THIRD PARTY |
| Largest `first` | To check, 100 used | 100; larger values act as 100 | [P] (tested 10 November 2026 against 2026-09-25); [K] quotes "maximum of 100 nodes" | THIRD PARTY |
| No `first` | Counted as 100 | The same | excerpt of [X3]; [E] [K] | EXCERPT; THIRD PARTY |
| Cost of a query | `first` times the fields, nested lists multiply | Each field 1 point; `edges`, `nodes` and the connection itself 0. `quotes(first: 10)` with 5 fields = 50, without `first` 500 | [E] [K]; excerpt of [X3] | THIRD PARTY; EXCERPT |
| Cost fields | `extensions.cost.throttleStatus { maximumAvailable currentlyAvailable restoreRate }`, `requestedQueryCost` | The same, plus `actualQueryCost`. One project reads `extensions.throttle` [B2]; that contradicts all others and should be ignored | [J] (throttleStatus); [A] [B] [R] [D] | VENDOR, OLD; THIRD PARTY |
| Pool and refill | 10,000 points, 500 a second, per app and account | The same, seen in live error texts and logs | [B] [D] [S]; excerpt of [X3] | THIRD PARTY (live) |
| What is charged | Not noted | The requested cost must fit; the actual cost is taken off | [K] | THIRD PARTY |
| Status of `THROTTLED` | "Look into the body" | HTTP 200, `errors[].extensions.code = "THROTTLED"`, message "Throttled" | [D] (measured in production), [C] [A] [E] | THIRD PARTY |
| Request limit | 2,500 in 5 minutes | The same, per app and account, not per IP | [V]; [E] [D] | VENDOR, OLD; THIRD PARTY |
| Its answer | 429 from memory | "429 Too Many Requests" for that Jobber account. A `Retry-After` header is not described anywhere; fall back to a fixed wait | [V]; [E] | VENDOR, OLD |

### Changes since a time

The range type is `Iso8601DateTimeRangeInput { before after eq }`, used as `filter: { updatedAt: { after: "…Z" } }` [J][A][T].

| Type | In our notes | `updatedAt` filter | `updatedAt` field | Source | State |
| --- | --- | --- | --- | --- | --- |
| Clients | Filter | Yes | Yes | [J] [A] [T] | VENDOR, OLD; THIRD PARTY |
| Requests | Filter | Yes | Yes | [J] [A] | VENDOR, OLD; THIRD PARTY |
| Quotes | Filter | Yes | Yes | [J] [A] | VENDOR, OLD; THIRD PARTY |
| Invoices | Filter | Yes | Yes | [J] [A] [T] (live) | VENDOR, OLD; THIRD PARTY |
| Jobs | No filter, sort | **No** | Yes | [J] [A] (at 2026-05-12) [S] | VENDOR, OLD; THIRD PARTY |
| Visits | No filter | **No**. Has `createdAt`, `startAt`, `endAt`, `completedAt`, `status`, `assignedTo`; now also `ids` | **No** | [J] [A]; [T] [D] (live) | VENDOR, OLD; THIRD PARTY |
| Properties | None | **No**, only `clientId` | **No** (nor `createdAt`) | [J] [A] | VENDOR, OLD; THIRD PARTY by absence |
| Users | None | **No**. If a filter is sent, `status` in it is required | **No** | [J] [A] | VENDOR, OLD; THIRD PARTY by absence |
| Products | None | **No** | **No** | [P] [A] | THIRD PARTY |

| Fact | In our notes | Found | Source | State |
| --- | --- | --- | --- | --- |
| Bounds | Not noted | `after` is strict (exclusive). `before`: nothing found | [T] | THIRD PARTY (one source) |
| Sort for jobs | `UPDATED_AT` `DESCENDING` | `sort: [{ key: UPDATED_AT, direction: DESCENDING }]`; a list of `JobsSortInput`. Keys in the old schema: `UPDATED_AT`, `CLIENT_FIRST_NAME`, `CLIENT_PRIMARY_NAME`. `ASCENDING` exists too | [J]; [A] | VENDOR, OLD; THIRD PARTY |
| Order without `sort` | Not noted | The old schema calls the lists "recently updated"; do not rely on it. Visits: `START_AT` ascending | [J] | VENDOR, OLD |

### Errors

| Fact | In our notes | Found | Source | State |
| --- | --- | --- | --- | --- |
| Query error | Look into the body | HTTP 200, `errors: [{ message, locations, path, extensions { code } }]`, `data` missing or null. No code for unknown fields | [A] [C] [E] | THIRD PARTY |
| Expired token | 401 | 401 (docs name it "Invalid Token Error"). Two projects also map a code `UNAUTHENTICATED` | [E] [K]; [A] | THIRD PARTY |
| Hidden object | "An object of type User was hidden due to permissions", no code | Two wordings, see difference 6. `data` beside it may be partial **or** null, both are reported | [B]; [F]; [T] | THIRD PARTY |
| Unknown id | Not noted | `null`, no error | [K] [T] | THIRD PARTY |
| `userErrors` | Not noted | Only on writes; not needed for a read-only connector | [T] [A] | THIRD PARTY |

### Fields and money

| Type | In our notes | Found | Source | State |
| --- | --- | --- | --- | --- |
| Client | As in note 3.3 | The names we need are all there: `id isCompany companyName firstName lastName name title secondaryName isLead isArchived balance billingAddress createdAt updatedAt jobberWebUri`, `emails { address description primary }`, `phones { number description primary smsAllowed }`, `tags { nodes { label } }`. `emails` and `phones` are plain lists, not connections. Newer single fields `email`, `phone` | [J]; [A] [C] [T] | VENDOR, OLD; THIRD PARTY |
| Client → properties | `clientProperties` safer | Still right; `properties` is marked deprecated in the old schema but still works | [J]; [B]; [C] | VENDOR, OLD; THIRD PARTY |
| Property | `address { … }`, `isBillingAddress`, `name` | The same. The flat `street`, `city` … are deprecated; use `address` | [J]; [A] [T] | VENDOR, OLD; THIRD PARTY |
| Request | As noted | `id title requestStatus source companyName contactName email phone client property assessment createdAt updatedAt` | [J]; [A] [T] | VENDOR, OLD; THIRD PARTY |
| Quote | As noted | `quoteNumber` is **text**; `quoteStatus`, `title`, `message`, `amounts { subtotal discountAmount taxAmount depositAmount total }`, `sentAt` (deprecated in 2023, still used at 2026-05-12), `transitionedAt`, `lastTransitioned` | [J]; [A] [C] | VENDOR, OLD; THIRD PARTY |
| QuoteLineItem | As noted | `id name description quantity unitPrice totalPrice taxable optional recommended textOnly category linkedProductOrService createdAt updatedAt`. `category` became an enum (`ProductsAndServicesCategory`) | [J]; [C] [T]; excerpt of [X4] | VENDOR, OLD; the enum EXCERPT |
| Job | As noted | `jobNumber` is a **whole number**; `title instructions jobStatus jobType billingType startAt endAt completedAt total client property quote request createdAt updatedAt` | [J]; [A] [T] | VENDOR, OLD; THIRD PARTY |
| Visit | As noted | `title instructions startAt endAt allDay isComplete completedAt visitStatus createdAt job client property assignedUsers`. With `allDay` true, `startAt` is still filled | [J]; [T] (live) | VENDOR, OLD; THIRD PARTY |
| Invoice | As noted | `invoiceNumber` is **text**; `subject message invoiceStatus issuedDate dueDate receivedDate createdAt updatedAt`, `amounts { subtotal discountAmount taxAmount depositAmount tipsTotal paymentsTotal invoiceBalance total }` | [J]; [A] [C] [T] (live) | VENDOR, OLD; THIRD PARTY |
| Voided invoice | Spelling not seen | `voided` | [R] [K] | THIRD PARTY |
| User | As noted | `id name { first last full } email { raw } phone status isAccountOwner isAccountAdmin`, now `createdAt` | [J]; [A] [S] | VENDOR, OLD; THIRD PARTY |
| Custom field: text | `CustomFieldText { valueText }` | The same, with `label` | [J] [T] | VENDOR, OLD; THIRD PARTY |
| Custom field: number, list, yes/no | Names not found | See difference 5 | [T]; [R] uses the same value names | THIRD PARTY (live at 2025-01-20) |
| Custom field: area | `CustomFieldArea { valueArea { length width } }` | Type still there; the value's form only in the old schema | [T]; [J] | VENDOR, OLD |
| Custom field: link | `CustomFieldLink { valueText valueUrl }` | Type still there. Value: old schema as noted; one project guesses `valueLink { text url }` | [J]; [R] | NOT CONFIRMED |
| Money | `Float`, whole units | The same (`Float!` on all amounts). No currency field found | [J] | VENDOR, OLD |

Introspection needs a token but is allowed; several projects read the live schema that way [T][R][A]. The first live step stays: read the schema for the pinned version and compare it with the names above.

### Terms and access

| Fact | In our notes | Found | Source | State |
| --- | --- | --- | --- | --- |
| Competitor clause | Terms bar staff and agents of competing products without written permission | **Not found again** in three searches; the page refuses reading. The page is said to be last updated 16 July 2026 | excerpt of [X5] | NOT CONFIRMED |
| Developer terms on competing products | Text not found | Still not found | – | NOT CONFIRMED |
| Draft app | 5 paying accounts, then blocked | The same | [E], from the docs | THIRD PARTY |
| Plan of the customer | Not found | One integrator says a custom app can be allowed only by an account on the **Plus** plan | [D] | THIRD PARTY (one source) |

A person must open the terms in a browser. No code answer replaces that.

## Sources

Read at the source on 24 December 2026:

- [J] Jobber's app template and schema file (version 2022-03-10, commit of 16 January 2023): https://github.com/GetJobber/Jobber-AppTemplate-RailsAPI at `0456ed1`, `db/schema.json`, `app/services/jobber_service.rb`
- [V] Jobber's article, 14 December 2023: https://dev.to/jobber/building-an-app-in-jobber-platform-5259
- [A] https://github.com/amp-labs/connectors at `1eb0380`, `providers/jobber` (pins 2026-05-12, pages of 50)
- [C] https://github.com/acaracappa/getjobber-cli at `9041d31`, constants, queries, change log (pins 2026-09-25; live schema read 24 September 2026 at 2026-05-12)
- [B] https://github.com/claudiob/jbr at `dca3003` (pins 2026-04-22)
- [B2] https://github.com/bbuehne/jobber-graphql-client at `9a0ef01`
- [K] https://github.com/wilsonccccc/fieldtwin at `8bcfeb1`, `FIDELITY.md`, `src/vendors/jobber`: an imitation built from the docs, not tested against Jobber
- [T] https://github.com/txrenters/texasrenters-inspection-app at `dcc8c11`, `backend/src/integrations/jobber`, `backend/src/workers/jobber-sync` (pins 2025-01-20, runs live)
- [R] https://github.com/Ryzeoutdoorcreations/ryze-crm at `c2c7842`, `src/lib/jobber`
- [S] https://github.com/brighton-ship-it/scws-jobs at `831f531`, `src/lib/jobber`, `src/lib/jobber-mirror`
- [P] iPaaS.com, tested 10 November 2026 against 2026-09-25: https://support.ipaas.com/en/articles/18466171-jobber-known-limitations
- [D] Adeocode, 14 August 2026, from production logs: https://www.adeocode.com/blog/jobber-api-rate-limits-what-you-can-actually-build/
- [E] Evalgent: https://www.evalgent.com/blog/jobber-ai-receptionist
- [G] Ampersand's guide: https://docs.ampersand.ai/provider-guides/jobber
- [F] Forum post with a real error text, May 2024: https://community.retool.com/t/jobber-graphql-connection-error-query-results-hidden-due-to-permissions/40153

Seen only as search excerpts, not read:

- [X1] https://developer.getjobber.com/docs/building_your_app/app_authorization/
- [X2] https://developer.getjobber.com/docs/using_jobbers_api/api_versioning
- [X3] https://developer.getjobber.com/docs/using_jobbers_api/api_rate_limits
- [X4] https://developer.getjobber.com/docs/changelog/
- [X5] https://getjobber.com/terms-of-service/
