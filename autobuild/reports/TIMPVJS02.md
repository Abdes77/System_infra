STATUS: DONE

# TIMPVJS02 · The documents as text, and a schema that refuses a wrong name

New, test code only: `packages/server/test/intake/sources/fakes/jobber-schema.ts` (`JOBBER_SDL`, `jobberSchema`, `checkDocument`, `costOf`) and `packages/server/test/intake/sources/jobber-schema.test.ts` (64 tests; it holds every document below). `graphql` 16.15.0 (MIT) is a development dependency of `packages/server`. Nothing was checked against Jobber.

## Documents

Each cost is our reading of F18 (`costOf`), not Jobber's number, at the source's page size: 50 rows; `quote_lines` 20 quotes with 20 lines; `client_notes` 50 clients with 10 notes; `import_rest` 50. All are under 8,000, so no size is lowered. The variables are `first`, `after`, `since`, `id`, only those a text names.

By hand, per row (then `totalCount` 1 more per row, times `first`): clients 66 (10 names and flags, emails 4, phones 5, tags 20, address 7, 4 others, custom values 16), properties 28, requests 15, quotes 40, jobs 39, visits 30, invoices 49, users 12, a quote with 20 lines 1 + 20 x 11 = 221, a client with 10 notes 1 + 10 x 3 = 31. Example: (66 + 1) x 50 = 3,350; (221 + 1) x 20 = 4,440. The definitions are (4 + 1) x 50 = 250.

Counts of notes are asked on requests, quotes, jobs, visits and invoices; counts of lines on jobs, visits and invoices. Not asked, so there is no notice (for `Left out`): notes of properties and users; lines of requests.

### clients · cost 3350

```graphql
query ($first: Int!, $after: String) { clients(first: $first, after: $after) { nodes { id isCompany isLead isArchived companyName title firstName lastName name secondaryName emails { address description primary } phones { number description primary smsAllowed } tags(first: 20) { nodes { label } pageInfo { hasNextPage } } billingAddress { street1 street2 city province postalCode country } balance createdAt updatedAt jobberWebUri customFields { __typename ... on CustomFieldText { label valueText } ... on CustomFieldNumeric { label valueNumeric unit } ... on CustomFieldDropdown { label valueDropdown } ... on CustomFieldTrueFalse { label valueTrueFalse } ... on CustomFieldArea { label valueArea { length width } } ... on CustomFieldLink { label } } } totalCount pageInfo { hasNextPage endCursor } } }
```

### clients since · cost 3350

```graphql
query ($first: Int!, $after: String, $since: ISO8601DateTime!) { clients(first: $first, after: $after, filter: { updatedAt: { after: $since } }) { nodes { id isCompany isLead isArchived companyName title firstName lastName name secondaryName emails { address description primary } phones { number description primary smsAllowed } tags(first: 20) { nodes { label } pageInfo { hasNextPage } } billingAddress { street1 street2 city province postalCode country } balance createdAt updatedAt jobberWebUri customFields { __typename ... on CustomFieldText { label valueText } ... on CustomFieldNumeric { label valueNumeric unit } ... on CustomFieldDropdown { label valueDropdown } ... on CustomFieldTrueFalse { label valueTrueFalse } ... on CustomFieldArea { label valueArea { length width } } ... on CustomFieldLink { label } } } totalCount pageInfo { hasNextPage endCursor } } }
```

### properties · cost 1450

```graphql
query ($first: Int!, $after: String) { properties(first: $first, after: $after) { nodes { id client { id } name address { street1 street2 city province postalCode country } isBillingAddress customFields { __typename ... on CustomFieldText { label valueText } ... on CustomFieldNumeric { label valueNumeric unit } ... on CustomFieldDropdown { label valueDropdown } ... on CustomFieldTrueFalse { label valueTrueFalse } ... on CustomFieldArea { label valueArea { length width } } ... on CustomFieldLink { label } } } totalCount pageInfo { hasNextPage endCursor } } }
```

### requests · cost 800

```graphql
query ($first: Int!, $after: String) { requests(first: $first, after: $after) { nodes { id title requestStatus source client { id } property { id } contactName companyName email phone createdAt updatedAt notes(first: 1) { totalCount } } totalCount pageInfo { hasNextPage endCursor } } }
```

### requests since · cost 800

```graphql
query ($first: Int!, $after: String, $since: ISO8601DateTime!) { requests(first: $first, after: $after, filter: { updatedAt: { after: $since } }) { nodes { id title requestStatus source client { id } property { id } contactName companyName email phone createdAt updatedAt notes(first: 1) { totalCount } } totalCount pageInfo { hasNextPage endCursor } } }
```

### quotes · cost 2050

```graphql
query ($first: Int!, $after: String) { quotes(first: $first, after: $after) { nodes { id quoteNumber title message quoteStatus client { id } property { id } request { id } amounts { subtotal discountAmount taxAmount depositAmount total } discount { rate type } sentAt createdAt updatedAt notes(first: 1) { totalCount } customFields { __typename ... on CustomFieldText { label valueText } ... on CustomFieldNumeric { label valueNumeric unit } ... on CustomFieldDropdown { label valueDropdown } ... on CustomFieldTrueFalse { label valueTrueFalse } ... on CustomFieldArea { label valueArea { length width } } ... on CustomFieldLink { label } } } totalCount pageInfo { hasNextPage endCursor } } }
```

### quotes since · cost 2050

```graphql
query ($first: Int!, $after: String, $since: ISO8601DateTime!) { quotes(first: $first, after: $after, filter: { updatedAt: { after: $since } }) { nodes { id quoteNumber title message quoteStatus client { id } property { id } request { id } amounts { subtotal discountAmount taxAmount depositAmount total } discount { rate type } sentAt createdAt updatedAt notes(first: 1) { totalCount } customFields { __typename ... on CustomFieldText { label valueText } ... on CustomFieldNumeric { label valueNumeric unit } ... on CustomFieldDropdown { label valueDropdown } ... on CustomFieldTrueFalse { label valueTrueFalse } ... on CustomFieldArea { label valueArea { length width } } ... on CustomFieldLink { label } } } totalCount pageInfo { hasNextPage endCursor } } }
```

### jobs · cost 2000

```graphql
query ($first: Int!, $after: String) { jobs(first: $first, after: $after) { nodes { id jobNumber title instructions jobStatus jobType billingType client { id } property { id } quote { id } request { id } startAt endAt completedAt total createdAt updatedAt notes(first: 1) { totalCount } lineItems(first: 1) { totalCount } customFields { __typename ... on CustomFieldText { label valueText } ... on CustomFieldNumeric { label valueNumeric unit } ... on CustomFieldDropdown { label valueDropdown } ... on CustomFieldTrueFalse { label valueTrueFalse } ... on CustomFieldArea { label valueArea { length width } } ... on CustomFieldLink { label } } } totalCount pageInfo { hasNextPage endCursor } } }
```

### jobs newest first · cost 2000

```graphql
query ($first: Int!, $after: String) { jobs(first: $first, after: $after, sort: [{ key: UPDATED_AT, direction: DESCENDING }]) { nodes { id jobNumber title instructions jobStatus jobType billingType client { id } property { id } quote { id } request { id } startAt endAt completedAt total createdAt updatedAt notes(first: 1) { totalCount } lineItems(first: 1) { totalCount } customFields { __typename ... on CustomFieldText { label valueText } ... on CustomFieldNumeric { label valueNumeric unit } ... on CustomFieldDropdown { label valueDropdown } ... on CustomFieldTrueFalse { label valueTrueFalse } ... on CustomFieldArea { label valueArea { length width } } ... on CustomFieldLink { label } } } totalCount pageInfo { hasNextPage endCursor } } }
```

### visits · cost 1550

```graphql
query ($first: Int!, $after: String) { visits(first: $first, after: $after) { nodes { id title instructions startAt endAt allDay isComplete completedAt visitStatus job { id } client { id } property { id } invoice { id } assignedUsers(first: 10) { nodes { id } pageInfo { hasNextPage } } createdAt notes(first: 1) { totalCount } lineItems(first: 1) { totalCount } } totalCount pageInfo { hasNextPage endCursor } } }
```

### invoices · cost 2500

```graphql
query ($first: Int!, $after: String) { invoices(first: $first, after: $after) { nodes { id invoiceNumber subject message invoiceStatus issuedDate dueDate receivedDate client { id } jobs(first: 10) { nodes { id } pageInfo { hasNextPage } } amounts { subtotal discountAmount taxAmount depositAmount tipsTotal paymentsTotal invoiceBalance total } createdAt updatedAt notes(first: 1) { totalCount } lineItems(first: 1) { totalCount } customFields { __typename ... on CustomFieldText { label valueText } ... on CustomFieldNumeric { label valueNumeric unit } ... on CustomFieldDropdown { label valueDropdown } ... on CustomFieldTrueFalse { label valueTrueFalse } ... on CustomFieldArea { label valueArea { length width } } ... on CustomFieldLink { label } } } totalCount pageInfo { hasNextPage endCursor } } }
```

### invoices since · cost 2500

```graphql
query ($first: Int!, $after: String, $since: ISO8601DateTime!) { invoices(first: $first, after: $after, filter: { updatedAt: { after: $since } }) { nodes { id invoiceNumber subject message invoiceStatus issuedDate dueDate receivedDate client { id } jobs(first: 10) { nodes { id } pageInfo { hasNextPage } } amounts { subtotal discountAmount taxAmount depositAmount tipsTotal paymentsTotal invoiceBalance total } createdAt updatedAt notes(first: 1) { totalCount } lineItems(first: 1) { totalCount } customFields { __typename ... on CustomFieldText { label valueText } ... on CustomFieldNumeric { label valueNumeric unit } ... on CustomFieldDropdown { label valueDropdown } ... on CustomFieldTrueFalse { label valueTrueFalse } ... on CustomFieldArea { label valueArea { length width } } ... on CustomFieldLink { label } } } totalCount pageInfo { hasNextPage endCursor } } }
```

### users_activated · cost 650

```graphql
query ($first: Int!, $after: String) { users(first: $first, after: $after, filter: { status: ACTIVATED }) { nodes { id name { first last full } email { raw } phone { raw } status isAccountOwner isAccountAdmin } totalCount pageInfo { hasNextPage endCursor } } }
```

### users_deactivated · cost 650

```graphql
query ($first: Int!, $after: String) { users(first: $first, after: $after, filter: { status: DEACTIVATED }) { nodes { id name { first last full } email { raw } phone { raw } status isAccountOwner isAccountAdmin } totalCount pageInfo { hasNextPage endCursor } } }
```

### quote_lines · cost 4440

```graphql
query ($first: Int!, $after: String) { quotes(first: $first, after: $after) { nodes { id lineItems(first: 20) { nodes { id name description quantity unitPrice totalPrice category taxable optional recommended textOnly } pageInfo { hasNextPage endCursor } } } totalCount pageInfo { hasNextPage endCursor } } }
```

### client_notes · cost 1600

```graphql
query ($first: Int!, $after: String) { clients(first: $first, after: $after) { nodes { id notes(first: 10) { nodes { id message createdAt } pageInfo { hasNextPage endCursor } } } totalCount pageInfo { hasNextPage endCursor } } }
```

### import_rest quote_lines · cost 602

```graphql
query ($id: EncodedId!, $first: Int!, $after: String) { quote(id: $id) { id lineItems(first: $first, after: $after) { nodes { id name description quantity unitPrice totalPrice category taxable optional recommended textOnly } totalCount pageInfo { hasNextPage endCursor } } } }
```

### import_rest client_notes · cost 202

```graphql
query ($id: EncodedId!, $first: Int!, $after: String) { client(id: $id) { id notes(first: $first, after: $after) { nodes { id message createdAt } totalCount pageInfo { hasNextPage endCursor } } } }
```

### import_account and current_account · cost 3

```graphql
query { account { id name } }
```

### import_fields · cost 250

36 texts: the one below with `<APPLIES_TO>` one of `ALL_CLIENTS`, `ALL_PROPERTIES`, `ALL_QUOTES`, `ALL_JOBS`, `ALL_INVOICES`, `TEAM` and `<VALUE_TYPE>` one of `TEXT`, `NUMERIC`, `TRUE_FALSE`, `AREA`, `DROPDOWN`, `LINK`, written into the text.

```graphql
query ($first: Int!, $after: String) { customFieldConfigurations(first: $first, after: $after, filter: { appliesTo: <APPLIES_TO>, valueType: <VALUE_TYPE> }) { nodes { id name unit dropdownOptions } totalCount pageInfo { hasNextPage endCursor } } }
```

## Done when

- Describes `the schema`, `documents`, `cost`: every document above passes `checkDocument` (the 36 definition texts too); a mutation, a subscription, two operations, introspection, a misspelt field, a missing `first` (outer and nested), an unknown variable, each old kind of custom value, a `label` outside the fragments and `updatedAt` on a visit (also property, user) are refused; costs reckoned by hand. `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS02`: `timpvj-checks tests: ok`.
- `## Documents` with a cost for each, all under 8,000 (above; the dearest is 4,440).
- The dependency is in its four places. `node autobuild/steps/timpvj-checks.mjs graphql`: `ok`. `node tools/verify.mjs --only check`: `check ok: layout, pins, licences, ...`, `verify: ok in 54.1 s`.
- Type check and phases: `timpvj-checks types TIMPVJS02`: `ok`; `--only typecheck` and `--only lint`: exit 0 and 0; `pnpm test packages/server/test/intake/sources`: 12 files, 782 tests passed. `node tools/db/ensure.mjs`: `db ok`. No full `pnpm verify`, as the brief says (TIMPVJS07 covers it).

Existing code (rule 14): the `graphql` package (MIT, named by the brief) does parsing, validation and type walking; its own `validate` is used. No cost package was looked for: the rule of cost is our reading of Jobber's and is a few lines.

For TIMPVJS03: statuses and kinds are `String` in the schema, so a value nobody lists can be answered. A custom value of an unknown `__typename` cannot come out of `execute` (the union has the six kinds only); the fake has to change it in the finished answer.

Deviations: none from the brief. Choices it left open are three `- TIMPVJS02:` lines in `docs/DECISIONS.md` (how cost counts `pageInfo`, `totalCount` and fragments; statuses as text and `edges` on clients only; definitions ask `id name unit dropdownOptions`).

Skipped: no live check in this step.
