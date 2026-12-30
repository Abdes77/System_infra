# Part 40, sources: reading from a platform a customer connects

This is the detailed design of the "connected platform" door of part 40 (`docs/design/part-40.md`,
sections 3 to 5; decisions M1, M9, M13, M15), its tracks TIMPV1 to TIMPV4. It keeps that design's
decisions and refines them; section 11 lists where it corrects them. Requirement ids are `Q40.200`
to `Q40.399`. Feature keys start with `intake.` and start off. There is **no migration**.
An independent review is in `docs/design/part-40-sources-review.md`. **Section 4 is not changed by it**:
the lines TIMPV1 still has to take over are numbered there (V1 to V11), and the vendor specs are
written for a section 4 with those lines.

Words used here. The *vendor* is the outside platform (Pipedrive, Notion). A *connector* is our
file that knows how to call one vendor (`packages/server/src/connectors/types/`). The *gate* is the
one place outgoing calls pass (`@erp/egress`, through `callConnector`). A *source* is the new piece:
code that turns a vendor's answers into tables. A *page* is one part of a long list. A *cursor* is
the vendor's mark of where the next page starts. *Staging* is the store of raw rows TIMPS builds.

## 1. What this delivers, and what stays out

A customer connects the platform they use today, and the app can list what is there, read every
object page by page as tables of text cells, stop and go on without losing or repeating a row, and
ask later only for what changed. Ten vendors in this design: Pipedrive, Jobber, ServiceTitan, Google
(Sheets, Contacts), Microsoft 365 (Outlook contacts; Excel stays with the file door, section 7),
Airtable, Notion, monday.com, Salesforce and Zoho CRM. **Eight of the ten may forbid it in their
terms: read section 7.1 before starting a vendor track.** The connected platform only ever gives;
nothing here can write to it.

Out: understanding the tables (TIMPK, TIMPP, TIMPA); staging, preview, load, undo (TIMPS); turning
pipelines and custom fields into configuration (TIMPC); the bytes of files (TIMPF); the schedule of
"fetch what changed" and the cut-over (TIMPD); HubSpot, GoHighLevel and Housecall Pro (section 9);
the screens of this part (section 8): since board order 79 (23 December 2026) TIMPVW builds them on
TIMPSC's import page.

## 2. What is true in the code today (checked on f9f71a50)

| Fact | Where | What follows |
| --- | --- | --- |
| An operation's `read` returns `Record<string, Json>`, and nothing checks it against `output`. `calendly.event_types` already returns a list this way with `output: []` | `connectors/registry.ts`, `types/calendly.ts` | A whole page of a list can be returned today. T09F's body option is not needed for JSON (S3) |
| `build` may return `policy`; `callConnector` keeps its `timeoutMs` (at most 15,000) and `maxResponseBytes` (default 1,048,576, no upper bound) and always replaces hosts and ports | `connectors/call.ts` step 4, `egress/src/check.ts` | A read operation asks for a larger answer by itself |
| A failed call (status 400 or more) gives back only `code`, `status`, `transient`: no header, no body | `connectors/call.ts` step 5 | `Retry-After` is not visible; waiting follows our own rule (S6). TINT's branch adds `retryAfterSeconds`, TINB2's adds `readError` (a small `detail` of the error body) |
| `ConnectorCallSource` is `'test' \| 'workflow' \| 'schedule'`. The database check already allows `import` | `connectors/call.ts`, migration `3723` | One word must be added to the type (S4) |
| Every call writes one `connector_calls` row, an audit row and an event | `writeCallRecord` | One call must bring many rows: pages as large as the vendor allows |
| An OAuth connector needs fixed hosts; its client is the platform's own, from the environment; the token request is a form post | `registry.ts` `checkOAuth`, `oauth/flow.ts` | Fits Jobber, Google, Microsoft and Airtable. Does not fit Zoho (host per customer), Salesforce (host and client per customer), ServiceTitan (client per customer), Notion and monday.com (JSON token request) (S8) |
| A connector with `oauth` cannot be used without a sign-in | `callConnector` step 1b | A vendor that also takes a personal token needs a second connector entry (S7) |
| A `client_credentials` connector must not pick the vendor's account by a setting while it uses the platform's client | `docs/DECISIONS.md`, TOAUS09 | ServiceTitan needs a client per connection (S8) |
| A job ends within 20 seconds and continues with `{ again }` | `docs/HOWTO.md`, "Add a job" | Pages are read in slices (S5) |
| `no-crm-code` refuses the words deal, contact, company and companies in code and strings of `packages/*/src`; plurals `deals` and `contacts` and names such as `deal_id` pass; JSON files are not read | `tools/checks/no-crm-code.mjs` | Only Salesforce's object names hit it (S9) |
| Labels of connectors are in `packages/i18n/locales/en.json`, namespace `connectors` (and the generated `ar-XB.json`); `docs/HOWTO.md` point 4 names another file | the two catalogs | Specs name the right file |
| `packages/server/test/connectors/registry.test.ts` repeats the list of built-in connectors four times | that test | TIMPV1 turns it into one list with one key per line, so that each track adds one line |

**How sure the vendor facts are.** The facts in section 7 come from the vendor notes written on 21
December 2026 by other sessions (`docs/design/part-40-vendors/<vendor>.md`, on the branches
`claude/part-40-vendors-crm-a`, `-crm-b`, `-field`, `-work` and `-suites` until they are merged).
Most vendor sites could not be opened from there either; each note marks what was read at the
source, seen only in a search, or remembered. The first step of every vendor track checks again
against the note and the vendor's own documentation; where they differ the documentation wins and
the report says so.

## 3. Decisions

**S1. A source has no database, no connection id and no token.** It gets a `ctx` whose one ability
is `ctx.call(operation, input)`, bound to one connection and to the source's own list of read
operations. So a mistake in a vendor's file cannot reach another connection, another tenant or a
write operation. Rejected: handing the source `db` and letting it call `callConnector`.

**S2. Small functions instead of one `describe`.** M1 names `describe`, `read`, `file` and
`preferences`. A vendor with 300 objects cannot be described inside one job slice, so `describe`
becomes `objects` and `fields`, and `preferences` becomes `pipelines` and `users`. Each returns one
page and a cursor, so a job can stop between any two calls. The four questions of M1 stay.

**S3. Lists are read through the operation's `read`, not through T09F's body option.** The
operation parses the answer and returns `{ rows: [...], next: "...", ... }`. The gate and
`callConnector` clean secrets from it as from any output. Nothing of T09F is needed by any track
here. What T09F's `{ body: { maxBytes } }` (or TINB2's `raw`) would give is the bytes of a file, and
only TIMPF wants that. Rejected: waiting for T09F; adding a body option of our own.

**S4. One word in `call.ts`.** TIMPV1 adds `'import'` to `ConnectorCallSource`. Section 13.3 of part
40 keeps `call.ts` closed until TIMPV4. This union is a shared list like the check's own list in
`tools/checks/connector-call-sources.mjs`, TINB2 and TINT already conflict with `main` on that line
since TSCH added `schedule`, and the way out is always the same: keep every word. Chain D's
difference 2 allows one added line in a shared list. Rejected: a cast (it hides a wrong word); the
source `schedule` (the call log would lie).

**S5. A page is one vendor call wherever possible, and a slice never outlives its job.** A source
says how many calls a page may take (`maxCalls`, default 1, at most 4). `maxCalls` times the
operation's timeout is at most 15 s. `readSlice` starts a page only while the time used plus that
worst case stays under 18 s. Rows and the next cursor are saved together, in the caller's one
transaction, so a stopped read repeats at most the page it was in; staging writes by source id, so
a repeated page changes nothing.

**S6. Pacing without `Retry-After`.** Before the limit: an operation returns `waitMs` when the
vendor's answer shows that little is left (rate headers, GraphQL cost), and the source has a
smallest gap between calls. After the limit: waits of 30, 60, 120, 240, 480 and then 900 s, with up
to a tenth added so that connections do not return together. After one hour of refusals the code is
`quota_spent`, tried again hourly for 24 hours, then the run stops with that code and can be
resumed. A wait the vendor names with its refusal is kept when it is longer, up to a day (repairs 23
of chain F): `retryAfterSeconds` of the failed call (`Retry-After` of a 429 or 5xx) or `waitMs` of
the operation's `readError`. Rejected: a queue of our own.

**S7. Two ways of signing in are two connector entries in one file.** Pipedrive, Airtable, Notion
and monday.com give a person a token they can paste. That works on the first day, with no app
registered by the owner and no vendor review, but it is more work for the customer and often carries
write rights. Signing in needs the owner's app. Both are kept: entry `<vendor>` with a secret
`token`, entry `<vendor>_signin` with `oauth`, one file, the same operations built by one function.
A source lists both. Rejected: replacing the token entry later (it would break connections); an
"optional OAuth" member (a change in the shared call path for nothing).

**S8. The host and the client of a customer: chosen before the sign-in, never by an answer.** M9
says "a host the vendor's token answer names, inside a pattern". This design keeps the pattern and
drops the answer: the host comes from a required setting (Salesforce's My Domain name, Zoho's data
centre), either one value of a closed list or one name in front of a fixed ending. Reasons: the
secret box is sealed for the connection's host, so the host must be known before a secret exists; no
answer from outside then writes a host into our row; the person sees where the data comes from. The
price is one more field to fill (the later screen can offer the choices). Section 6 has the exact
rule, with the client per connection for ServiceTitan and Salesforce and the JSON token request. It
is one track, TIMPVH, with its own independent review.

**S9. A source never picks the objects.** Salesforce lists its own objects at run time; which of
them are imported is said by the profile in `templates/crm/intake/` or by the person. So no code
spells a vendor's word for a record type, and the exception TINT made in `no-crm-code` is not
needed. If a builder finds a place where the word cannot be avoided, the exception takes TINT's
form (exact file paths, a fixture, a review), never a word built from parts.

**S10. Column names.** A standard field's column is the vendor's API key (`first_name`,
`org_id`): short, stable, the same in every language, and what profiles list as aliases. A custom
field's column is its label, because a vendor's key for it often says nothing (Pipedrive's is 40
random characters). Both are always in `SourceField`. Rejected: labels everywhere (they follow the
account's language); keys everywhere (rules and AI would see noise).

**S11. Read access.** Only read scopes are asked for. Some have no such thing at connection level:
Salesforce (there the customer's administrator can choose a reading-only user), personal tokens
(Pipedrive, monday.com), and the app-level settings of Jobber and ServiceTitan. So the promise is
held by the code: a source can call only operations named `import_*`, each is a GET, or a POST whose
path and query document are constants, and a test runs over all of them. A scope that can write is
never asked for to make a read work (section 7, Excel).

**S12. A person gives a Google sheet by its address.** Listing a person's spreadsheets needs a
Drive scope that Google calls restricted, which can bring a paid security assessment. The scope
`spreadsheets.readonly` is only "sensitive". So the Google Sheets source takes the links as a
parameter. Rejected: `drive.metadata.readonly`. Not now: `drive.file`, which the vendor note
prefers. It reaches only the files a person picks and needs no review, but it can also write, and it
needs Google's picker, so a screen or a change in the sign-in's callback. Google Contacts needs the
review for sensitive scopes anyway. The choice can be made again when the screens are drawn.

## 4. The interface

Files of TIMPV1 in `packages/server/src/intake/sources/`: `define.ts` (types, `defineIntakeSource`,
registry), `table.ts` (the three types of part 40 section 14.1, word for word, until TIMPVW imports
them from `@erp/intake`), `cells.ts`, `run.ts`, `wait.ts`, `index.ts` (one import line per source).

```ts
interface IntakeSource {
  key: string;                         // ^[a-z][a-z0-9_]{0,39}$
  feature: FeatureKey;                 // 'intake.<key>'
  connectors: readonly string[];       // connector keys it can read through
  kind: 'crm' | 'field_service' | 'address_book' | 'sheet';
  operations: readonly string[];       // the import_* operations it may call
  params: readonly SourceParam[];      // what a person must add, e.g. sheet links
  pace: { minIntervalMs: number; pageSize: number; maxCalls: number };
  objects(ctx: SourceContext, q: PageQuery): Promise<Outcome<Paged<SourceObject>>>;
  fields(ctx: SourceContext, q: PageQuery & { object: string }): Promise<Outcome<Paged<SourceField>>>;
  read(ctx: SourceContext, q: ReadQuery): Promise<Outcome<SourcePage>>;
  pipelines?(ctx: SourceContext, q: PageQuery): Promise<Outcome<Paged<SourcePipeline>>>;
  users?(ctx: SourceContext, q: PageQuery): Promise<Outcome<Paged<SourceUser>>>;
  files?(ctx: SourceContext, q: PageQuery): Promise<Outcome<Paged<SourceFile>>>;
  file?(ctx: SourceContext, q: { id: string }): Promise<Outcome<{ bytes: Uint8Array }>>; // TIMPF
}
interface SourceParam { name: string; labelKey: string; type: 'text_list'; required: boolean; max: number }
interface SourceContext {
  call(operation: string, input: JsonObject): Promise<Outcome<Record<string, Json>>>;
  connector: string;                   // which entry is connected
  now: Date;
}
interface PageQuery { cursor: string | null; params: Record<string, string[]> }
interface ReadQuery extends PageQuery {
  object: string;
  fields: readonly SourceField[];      // the saved answer of `fields`: the columns, in this order
  size: number;                        // rows wanted; the runner lowers it after `too_large`
  since: { at: string; mark?: string } | null;  // null: everything
}
interface Paged<T> { items: T[]; cursor: string | null }   // null: the last page
interface SourceObject {
  key: string; label: string;
  idField: string;                     // the key of the field that holds the vendor's id
  count: number | null;                // when the vendor tells it cheaply
  changes: 'since' | 'mark' | 'full';  // how `since` is answered, see below
}
interface SourceField {
  key: string; column: string; label: string; custom: boolean;
  type: 'text' | 'longText' | 'number' | 'money' | 'currency' | 'date' | 'dateTime' | 'boolean'
    | 'email' | 'phone' | 'url' | 'choice' | 'multiChoice' | 'reference' | 'user' | 'other';
  options?: { value: string; label: string }[];
  refersTo?: string;                   // an object key
}
interface SourcePage {
  table: SourceTable;                  // name = the object key, columns = fields' columns
  ids: string[];                       // one per row, never empty
  changedAt: (string | null)[];        // one per row, ISO 8601 in UTC
  deleted?: string[];                  // ids the vendor says are gone
  cursor: string | null;
  mark?: string;                       // last page only, for `changes: 'mark'`
  waitMs?: number;
}
interface SourcePipeline { id: string; label: string; object: string; field: string;
  stages: { id: string; label: string; order: number; outcome: 'open' | 'won' | 'lost' | null }[] }
interface SourceUser { id: string; name: string; email: string | null; active: boolean; role: string | null }
interface SourceFile { id: string; name: string; size: number | null; object: string; recordId: string }
type Outcome<T> = { ok: true; value: T } | { ok: false; code: SourceErrorCode };
type SourceErrorCode = 'signed_out' | 'not_allowed' | 'not_found' | 'rate_limited' | 'quota_spent'
  | 'unavailable' | 'cursor_expired' | 'too_large' | 'bad_answer' | 'connection_off' | 'refused';
```

**Rules every source obeys** (the test kit checks each):

- `fields` may be asked at any time; `read` gets the saved list, so every page of one read has the
  same columns in the same order even when someone adds a field meanwhile.
- Column names are unique: `cells.ts` `uniqueColumns` applies the `_2`, `_3` rule of part 40 14.1.
- `cellOf(value)`: text as it is; a number as its shortest decimal without an exponent; a boolean as
  `true` or `false`; `null`, `undefined` and `''` as `null`; an object or array as its JSON text. A
  date is `YYYY-MM-DD`; a time is ISO with `Z`.
- A choice gives the option's label, several choices the labels joined by `|` (a `|` inside a label
  is written `/` in both the cell and `options`). A reference and a user give the vendor's id. Money
  gives the amount in one column and the currency code in its own.
- `since: 'since'`: the vendor filters by time, and `at` is the start of the earlier run less five
  minutes. `'mark'`: the vendor gives a token at the end of a read; an expired token is
  `cursor_expired` and the caller reads everything again. `'full'`: the vendor cannot filter, so the
  source reads everything and the caller compares `changedAt`.
- A vendor's text never appears in a code, an error or a log. An unreadable answer is `bad_answer`.

**The runner** (`run.ts`), the only code that touches `callConnector`:

- `openSource(db, actor, { connectionId, source, features }) → Outcome<OpenSource>`: reads the
  connection; it must be active and of one of the source's connectors, with the source's feature
  on; else `connection_off`. The caller has checked the person's right (section 5).
- `ctx.call` refuses an operation outside `operations`, calls with `source: 'import'`, and maps the
  result: `oauth_refresh_failed`, `oauth_not_connected`, `secrets_unavailable`, `secret_unknown` (the
  token was taken out of the box) and 401 to `signed_out`; 403 to `not_allowed`; 404 to `not_found`; 429 to `rate_limited`; `response_too_large`
  to `too_large`; other transient codes to `unavailable`; the rest to `refused`. An operation that
  finds an error inside a 200 answer (GraphQL) returns `{ error: SourceErrorCode }`, mapped alike; so
  may the `readError` of an operation, for the reason of an error answer.
- `readPage(open, q)` checks the page: at most 1,000 rows and 500 columns, row lengths, non-empty
  ids, a cursor of at most 4,096 characters that is not the one just used (else `bad_answer`, which
  stops an endless loop). A cell over 100,000 characters is cut and counted.
- On `too_large` it halves `size` down to 1. A single row that is still too large is `too_large` to
  the caller. A source whose cursor depends on the size says so in its file and keeps its size low.
- `readSlice(open, q, { budgetMs = 18_000, limits, onPage })` reads pages (S5), waits up to 2 s
  inside the slice for the pace, and returns `{ state: 'done', mark? }`, `{ state: 'again',
  afterSeconds }` or `{ state: 'stopped', code }`. `onPage(page)` saves rows and cursor in one
  transaction; if it throws, the slice ends and the same page is read again next time.
- `nextWait(code, tries, firstRefusedAt, now)` in `wait.ts` is pure (S6).

**Limits.** An answer: 4,194,304 bytes. An object: 250,000 rows and 524,288,000 bytes of cells (the
figures of `ReadLimits`). A project: `intake.rows`, checked by TIMPS. Reaching one stops that object
with `too_many_rows` or `too_many_bytes`, both from `readSlice`; what was read stays.

**In the connector file.** Read operations are named `import_objects`, `import_fields`,
`import_page`, `import_users`, `import_pipelines`, `import_files`; a vendor leaves out what it does
not have and may add a suffix (`import_page_v1`). Each has `output: []`, checks its input with
`ConnectorInputError` (an object key against a pattern, an id before it enters a path, a cursor by
length), sets `policy: { timeoutMs, maxResponseBytes: 4_194_304 }`, and never takes a URL: a "next
page" address from a vendor is reduced to its cursor. `test` is a cheap read of the account.

**The gap before TIMPVH, closed.** A person with the workflow grant could call `import_page` from a
workflow step and store a page in the run. TIMPVH closed it with `ConnectorOperation.sources`.
For a connector that signs a person in (`oauth`) the `http` connector gives no such ability: with
`http` the builder brings the credential, here the token is that person's and a step would read their
private data. So every operation of `google_sheets`, `google_contacts` and `microsoft_contacts` names its
callers: the imports `['import']`, the test of the connection `['test']`.

## 5. Isolation, sign-in and permissions

- The source sees `ctx` only (S1). The connection is read through the tenant's `db`, so another
  tenant's id is "not there".
- Starting a read needs `config.edit.workflows` for the connection and the rights part 40 section 8
  names for the project. TIMPVW checks this at the start and again in each job slice. A connection
  switched off or removed stops the read at its next page.
- Attack cases, in the kit and run for every vendor: a cursor, object key or parameter that holds a
  path, host, scheme, line break or `{{secret:`; a "next" address on another host; a planted token
  looked for in pages, codes, call records and audit rows; a request that is neither GET nor an
  allowed constant POST; an answer that is not JSON, cut off, endless, or repeats its cursor.
- Attack cases for K1 (TIMPVW): a project of tenant A with a connection of B; a job payload naming
  another tenant's run; a connection swapped to another connector between two slices.
- Independent review, by an agent that did not see the work: the runner and Pipedrive (TIMPV1);
  each vendor file (that track's harden step); the whole of TIMPVH; the wiring (TIMPVW).

## 6. TIMPVH: the gate rule for hosts and clients that belong to a customer

New file `packages/server/src/connectors/account.ts`; added branches in `registry.ts`, `call.ts`,
`store.ts` and `oauth/{flow,start,callback,refresh,revoke,store}.ts`. A connector without the new
members behaves exactly as before: every existing test passes unchanged.

**6.1 Account hosts.** `ConnectorDef.hosts` gains a third form:

```ts
{ account: {
    setting: string;                                          // a required setting
    choices?: Record<string, { api: string; oauth?: string }>;  // a closed list, or
    label?: { pattern: string; suffix: string; oauth?: string };  // one name before a fixed
                                                              // ending; `oauth` a fixed host
} }
```

- `accountHosts(def, settings) → { api, oauth }`: exact host names, lower case. `oauth` is `api`
  when not given. `hostOf` gives `api`; `policyFor` gives exactly these one or two hosts, port 443.
  No wildcard ever reaches the gate.
- `defineConnector` throws unless exactly one of `choices` and `label` is there, the setting is
  declared and required, the choice setting's `options` equal the keys of `choices`, every host is a
  full name without `*`, all `api` hosts differ, the suffix starts with `.` and has at least two
  dots, and `pattern` passes only names of 1 to 63 characters per part with no dot except a fixed,
  listed second part (Salesforce: `.sandbox`, `.develop`).
- OAuth URLs may be written `https://{api}/path` or `https://{oauth}/path`; the placeholder is the
  whole host or nothing. They are filled from the connection's settings at start, finish, refresh
  and revoke. The form post then goes to that host only.
- The host in use at the start is sealed in the state box, and the finish refuses with
  `oauth_state_invalid` when the connection's host is another one by then: a code never goes to a
  host other than the one the person signed in at. The host can also change while the code is being
  exchanged, and `storeTokens` seals for the row as it is then. So the finish hands `storeTokens` the
  host the tokens came from, and it refuses under the row lock when the row has another; the same
  holds for a refresh.
- `hostIssues` in `store.ts` reports under `settings.<setting>`, not `settings.baseUrl`, and runs its
  check for the platform's own hosts on every host of `accountHosts`.
- `updateConnection` already drops the tokens and asks for the secrets again when the host changes;
  `openTokens` compares the row's host with `hostOf(def, row.settings)` instead of the fixed one.
- `connections.types` and the staff list show these hosts as `{ fixed: [...] }` (the closed list, or
  `*` plus the suffix as text), so no API contract and no screen changes.

**6.2 A client per connection.** `ConnectorOAuth.client?: 'platform' | 'connection'` (default
`platform`). With `connection`, allowed only for `client_credentials`, the client id and secret are
the connection's own secrets named `clientId` and `clientSecret`; `clientIdEnv` and
`clientSecretEnv` are then absent, and `defineConnector` refuses a mix. Changing or clearing either
drops the stored access token and deletes the `integration_oauth` row in the same transaction, as a
moved connection does, so a token of the old client is never used with the new one, a running
refresh loses its lease, and the 15 minutes after a refusal do not hold back the corrected values.
In `callConnector` both values are treated like the refresh token: never handed to the gate or to
the connector's own code (`build`, `deriveSecrets`, `cleanSecrets`), only cleaned from answers.
`oauthClient(def)` reads the environment today and is asked in five places: start, finish, refresh,
revoke and the job `connections.oauth.refresh`. The first four take the client from the connection's
box; the job leaves such connectors out, since their token is fetched at the next call anyway. It may be combined with account hosts (Salesforce): the token address is then the
customer's own host, and no other host ever gets that secret. This is what TOAUS09 left to be added;
TINT2 then finds it built.

**6.3 Platform values for the gate.** `ConnectorDef.platformSecrets?: Record<name, env>` with `env`
matching `^OAUTH_[A-Z0-9_]+$`: handed to the gate as `{{secret:<name>}}` and cleaned from answers
like any secret; missing gives `oauth_not_configured`. `defineConnector` refuses a name the connector
also declares as a secret or that is one of `OAUTH_SECRET_NAMES`, and `deriveSecrets` and
`cleanSecrets` never see the values. Needed for ServiceTitan's app key.

**6.4 Token requests.** `ConnectorOAuth.tokenBody?: 'form' | 'json'` (default `form`), used for
token, refresh and revoke. `ConnectorOAuth.defaultLifetimeSeconds?` is the lifetime taken when a
vendor names none, with or without a refresh token (Salesforce: 900, because an organisation can set
a short session). Today that is 3,600 s with a refresh token and "never ends" without one.

**6.5 Operations for one caller.** `ConnectorOperation.sources?: readonly ConnectorCallSource[]`:
`callConnector` answers `invalid_input` for another source, and `connections.types` leaves the
operation out when `workflow` is not listed. TIMPVH sets `['import']` on every `import_*` operation
in `main`; later tracks set it themselves. TIMPVH also lets the runner use TINB2's `readError`: an
error detail `{ error: SourceErrorCode }` decides the code, because Salesforce answers "limit
reached" with status 403.

**6.6 What the reviewer examines.** That no value of a tenant, a record, a request or an answer can
name a host outside the connector's constants; that the platform's client secret reaches only the
vendor's own hosts, and a customer's only that customer's host; the state box rule; the token drop
of 6.2; that two tenants with one vendor account never share a token; that every old connector is
unchanged.

**6.7 Waiting.** TIMPVH edits `registry.ts` and `call.ts`, which TINB2 and TINT change on their
branches. It waits for TINB2. It does **not** wait for TINT: TINT is paused without a date, its
change to `call.ts` is 12 added lines in one place, and it merges `main` when it resumes (both sides
kept). This corrects part 40 section 13.3.

## 7. The vendors

"Entry" is the connector key. All facts under the caution of section 2. Env names are
`OAUTH_<NAME>_CLIENT_ID` and `_SECRET`.

| Vendor | Entries, hosts, sign-in | Objects and paging | Changes | Limits |
| --- | --- | --- | --- | --- |
| Pipedrive | `pipedrive`: `api.pipedrive.com`, header `x-api-token`. Later `pipedrive_signin`: `<name>.pipedrive.com`, OAuth at `oauth.pipedrive.com` (Basic) | v2 `cursor`, `limit` 500: deals, persons, organizations, activities, products, lines of deals. v1 `start`, `limit`: leads, notes, files (100), users, activity fields. Archived deals and leads have lists of their own | `updated_since` on all but files, users, fields, pipelines, archived leads | daily budget by plan and seats, shared with the customer's other apps; headers `x-ratelimit-*` |
| Jobber | `jobber`: `api.getjobber.com`, OAuth, client in the body; scopes set on the app | GraphQL at `/api/graphql`, cursors, header `X-JOBBER-GRAPHQL-VERSION`: clients, properties, requests, quotes with lines, jobs, visits, invoices; largest `first`: to check, 100 used | filter `updatedAt` for clients, requests, quotes, invoices; jobs sorted by change; else `full` | cost 10,000 points, 500 a second, in `extensions.cost`; 2,500 requests in 5 minutes |
| ServiceTitan | `servicetitan`: `api.servicetitan.io`, `auth.servicetitan.io`; client per customer, app key, tenant id in the path; the owner adds each customer to the app first | customers, their phones and e-mails, locations, jobs, estimates, invoices, employees, technicians: paths and scopes in the note | export feeds with `from` and `continueFrom` as `mark`; else `modifiedOnOrAfter` | 60 calls a second per app and customer |
| Google Sheets | `google_sheets`: `sheets.googleapis.com`, OAuth `accounts.google.com`, `oauth2.googleapis.com`; `spreadsheets.readonly` | each tab a table, by ranges of 1,000 rows, `UNFORMATTED_VALUE` with formatted date strings | `full` | 60 reads a minute per person, 300 per project |
| Google Contacts | `google_contacts`: `people.googleapis.com`, `contacts.readonly` | `connections.list`, `pageSize` 1,000; groups | `mark`: sync token, 7 days; expired as 400 (older pages: 410) | 429 |
| Outlook contacts | `microsoft_contacts`: `graph.microsoft.com`, OAuth `login.microsoftonline.com`; `Contacts.Read`, `User.Read`, `offline_access` | default folder, the other folders and their subfolders; contact groups | `mark`: a delta link per folder, all in one mark, each kept as its token only | 10,000 in 10 minutes and 4 at once per mailbox |
| Airtable | `airtable` (personal token) and `airtable_signin` (OAuth, Basic, PKCE): `api.airtable.com`, `airtable.com`; `data.records:read`, `schema.bases:read` | each table of each granted base; `pageSize` 100, `offset` (can expire: 422) | a formula on `LAST_MODIFIED_TIME()`, reported to work, to check; else `full` | 5 a second per base, after 429 wait 30 s; 1,000 calls a month on the free plan |
| Notion | `notion` (internal token); later `notion_signin` (OAuth, Basic, JSON): `api.notion.com` | each data source; `page_size` 100, `start_cursor`; properties must be named; a query ends at 10,000 rows with `request_status` "incomplete" | filter `last_edited_time`, cut to the minute | 180 in 60 s (600 on larger plans); also 529 |
| monday.com | `monday` (personal token); later `monday_signin` (OAuth 2.1, JSON, `auth.monday.com`): `api.monday.com` | each board; `items_page` 500, cursor lives 60 minutes from the first call | filter on the last update by whole days, then `updated_at`; to check, else `full` | calls a day by plan (from 200); complexity 5 million |
| Salesforce | `salesforce`: `<name>[.sandbox or .develop].my.salesforce.com`; `client_credentials` with an app the customer makes | every readable object by SOQL, `nextRecordsUrl`; the vendor gives 2,000 rows, 1,000 are asked for (the most a page may hold, section 4) | `SystemModstamp` | daily calls shared with all the customer's tools, header `Sforce-Limit-Info`; refused with 403 |
| Zoho CRM | `zoho_crm`: seven fixed pairs, `www.zohoapis.<dc>` with `accounts.zoho.<dc>` (Canada: `accounts.zohocloud.ca`); client in the body; header `Zoho-oauthtoken`; scopes below | every readable module; 200 rows, `page_token` (24 h, ends at 100,000 rows), at most 50 fields a call | `If-Modified-Since`, to check; else sorted by `Modified_Time` | credits in 24 h by plan; 5 to 25 at once |

Choices that need a word:

- **Pipedrive first, with a token.** Its documentation says OAuth calls go to the address in the
  token answer (`https://<name>.pipedrive.com`), a host per customer. So the exemplar starts with the
  personal token at the fixed host, and the sign-in entry follows TIMPVH. Part 40 did not know this.
- **monday.com needs no host rule.** One address for every customer is documented; whether that
  holds for its EU region is to check. It leaves wave 3 and starts right after TIMPV1. Its older
  sign-in ends with API version 2027-04, so only OAuth 2.1 is built.
- **Excel in OneDrive is not read here.** Microsoft's permission tables name `Files.ReadWrite` for
  reading cells, and personal accounts are not supported; one overview page says `Files.Read` is
  enough, but nobody has seen it work. The other way, downloading the workbook with `Files.Read`,
  leads to a storage host per customer (`<name>-my.sharepoint.com`, others for personal accounts),
  and Microsoft publishes no list of them. The customer drops the workbook as a file (TIMPR); for a
  single import that is also the least access. If the owner wants it later, it is a track of its own
  with needs TIMPVH, TIMPR and TINB2's `raw`, a rule for download hosts and its own review.
- **Salesforce uses the customer's own app.** An app of ours would have to be a package that each
  customer's administrator installs; from 30 March 2027 new installs also need rotating refresh
  tokens and either a fixed outgoing address or signed requests (DPoP), which the platform has not.
  An administrator can instead make a local app in their own organisation, let it run as a user with
  reading rights only, and give us its id and secret (6.2 with 6.1). That needs no person to sign in
  again and no refresh token. The flow itself is from memory and is the first thing the track checks;
  if it fails, the track stops and reports. Small plans have no API at all: there the export files
  are the only way.
- **Zoho's data centres.** The person picks one of seven; China, the Emirates and the UK are left
  out until a customer needs one and its hosts are confirmed. By default Zoho gives a client secret
  per centre; a setting makes one valid for all, and the owner switches it on. Scopes, joined by
  commas: `ZohoCRM.modules.READ`, `ZohoCRM.modules.notes.READ`, `ZohoCRM.settings.modules.READ`,
  `ZohoCRM.settings.fields.READ`, `ZohoCRM.settings.layouts.READ`, `ZohoCRM.settings.pipeline.READ`,
  `ZohoCRM.users.READ`, `ZohoCRM.org.READ`.
- **Shared daily limits.** Pipedrive, monday.com, Salesforce and Zoho count our calls together with
  the customer's other tools. Where the vendor shows what is left, a read ends for the day at half.
- **Notion's 10,000 rows.** The source sorts by `created_time` and starts a new window from the last
  one seen; repeated rows are harmless (S5). Sorting by the edit time would lose rows, because they
  move while people work.
- **Zoho's 50 fields.** A page lists 200 ids with the first 50 fields, then asks for the other fields
  by id. `maxCalls` is 4; a module that needs more says so in its report and leaves out the emptiest.
- **Files.** `files` lists what there is, for TIMPF. Vendors' file links often lead to a storage host;
  which hosts are allowed is TIMPF's decision and review.

### 7.1 The vendors' terms: the owner's decision, before anything is registered

The notes report the following; **nobody has read the full terms**, and this is not legal advice. The
platform is a CRM that customers switch to, so a clause against competitors can reach us.

| Vendor | What the notes report | What follows here |
| --- | --- | --- |
| ServiceTitan | No application whose main purpose is to move customers off it; approval needed to serve more than one customer | **Not started** without a written yes; files instead |
| Salesforce | No use for a product that replaces its core functions; moving a customer away only at that customer's documented request (sources disagree); commercial use wants its partner programme | Last, after the owner's answer |
| Zoho CRM | No use "for competitive purposes" in the general terms; the developer terms expect competing apps | Last, after the owner's answer |
| Pipedrive, Jobber | A direct competitor may not use the service (Jobber: without its written permission) | Built against a fake; no app, no live check, key off until the owner's answer |
| Airtable | A direct competitor needs prior written consent to use the API | The same |
| Notion, monday.com | No use of the API or service to compete with it | The same |
| Google, Microsoft | No such clause named; not read for this question | Free to go on |

One lawyer's reading can cover all eight with one question: may a competing CRM read a customer's
data through your API at that customer's written request? Until then the file door carries these
vendors, and its profiles (TIMPP) must not depend on any track here. Whether to spend build time on
the five vendors in the middle before the answer is the owner's choice; the order in section 8 puts
the two free ones first. If Pipedrive's answer is no, TIMPV1's interface, runner and kit stay as they
are and only its connector is left off.

## 8. Tracks, needs and order

| Track | Name | Needs in `main` | Steps |
| --- | --- | --- | ---: |
| TIMPV1 | The source interface, its test kit, Pipedrive | nothing unmerged: **starts today** | 9 |
| TIMPVJ | Jobber | TIMPV1 | 5 |
| TIMPVG | Google Sheets and Contacts | TIMPV1 | 6 |
| TIMPVM | Outlook contacts | TIMPV1 | 5 |
| TIMPVA | Airtable | TIMPV1 | 5 |
| TIMPVN | Notion | TIMPV1 | 5 |
| TIMPVD | monday.com | TIMPV1 | 5 |
| TIMPVH | Hosts and clients that belong to a customer | TIMPV1, TINB2 | 8 |
| TIMPVO | Sign-in for Pipedrive, Notion and monday.com | TIMPVH, TIMPVN, TIMPVD; the terms | 6 |
| TIMPVT | ServiceTitan | TIMPVH; a written yes | 5 |
| TIMPVS | Salesforce | TIMPVH, TIMPP; the terms | 6 |
| TIMPVZ | Zoho CRM | TIMPVH, TIMPP; the terms | 6 |
| TIMPVW | Connected platforms in the import: collecting, and the profiles | TIMPV1, TIMPS1, TIMPP; TIMPS before its step S06 | 8 |

79 steps. All vendor tracks can run beside each other: each adds its connector file, source file,
fake and tests, and one line (or block) to `connectors/types/index.ts`, `intake/sources/index.ts`,
`features.ts`, the `connectors` namespace of the two catalogs, and the list in `registry.test.ts`.
A merge keeps both sides.

Nothing else can start today: the vendor files are written against TIMPV1's helpers and proved with
its kit, and copies of either would have to be thrown away. TIMPV1 is ordered so that the interface
and kit are finished by its fifth step, but tracks start from `main`, never from its branch.

Priority after TIMPV1: TIMPVG and TIMPVM (no obstacle in the terms is known), then TIMPVA, TIMPVJ,
TIMPVN and TIMPVD; TIMPVH as soon as TINB2 is in; TIMPVW as soon as TIMPS1 and TIMPP are, whichever
vendors are there by then. TIMPVS and TIMPVZ come last; TIMPVT only with its written yes.

**Profiles.** TIMPVW builds the profiles (TIMPP's format) for the vendors with fixed objects that are
in `main` when it is planned: it teaches the existing profile of the same system the API's column
names as aliases, and adds one only where there is none (ServiceTitan). A vendor that merges after
TIMPVW does this in a last step of its own. Sheets, Airtable, Notion and monday.com have tables the
customer made up, so they go through the rules and the AI.

**What the wiring takes from TIMPS1.** `docs/design/part-40-core.md` (section 10, branch
`claude/part-40-design-core`) gives it: `source_config`, `intake_runs.progress` (per object cursor,
`since`, mark, counts, tries, first refusal), the state `paused`, `intake_source_info` for fields,
pipelines, users and files, `stagePage`, `beginObject`, `endObject`, and the registry of collectors.
A page read twice is an upsert there. No migration is needed here. Two things it has no place for,
for the chain session to settle in TIMPS1: the ids a vendor says are deleted (a kind `deleted` in
`intake_source_info`), and the vendor account a project was read from (a field of `source_config`).

**Screens for later** (`autobuild/UI_DEFERRED.md`): picking a platform and signing in; the token
field with a help text per vendor; Google links; Salesforce's name and app values, and Zoho's data
centre; the list of objects with counts and a choice; reading progress with the reason for a wait;
"sign in again".

## 9. HubSpot, GoHighLevel and Housecall Pro

Their connector files are on TINT's branch only and are neither copied nor rewritten here. When they
reach `main`, each vendor needs its `import_*` operations added to its file, one source file, a fake
and a profile alias list: about five steps for the three, on TIMPV1's kit. From the vendor notes,
to check like the rest:

- **HubSpot**: the dated API `2026-09` (v4 loses support on 30 March 2027, v1 to v3 in September
  2027); lists have no filter by time, search has one but ends at 10,000 rows, so changes are read in
  windows. The terms allow a competing product, with conditions on deleting data. An app that is not
  listed at HubSpot stops at 25 customer accounts.
- **GoHighLevel**: API v2 with a token of one location and the header `Version: v3`; contacts and
  opportunities have a filter by change, the rest is `full`; notes cost a call per contact. The terms
  bar competitors, and an app that is not listed stops at 5 agencies.
- **Housecall Pro**: an API key, which can be made read-only; it needs the largest plan, so most
  customers there bring files. No filter by change was found: sorted by `updated_at` where allowed.
  Its API terms could not be found.

The connector's feature there is `integrations.<vendor>`; the source has its own `intake.<vendor>`
and both must be on. For Jobber and ServiceTitan the reading side comes first: when TINT2 resumes it
adds its sending operations to the files of TIMPVJ and TIMPVT and creates no second file.

## 10. Stand-ins, measurements, owner work

| KPI | Target | Measured by |
| --- | --- | --- |
| KIMP20 complete reading | per vendor: 100 % of the fake's rows read, each kept once, with the read stopped after every page in turn | `pnpm test packages/server/test/intake/sources` |
| KIMP21 only reading | 0 requests other than GET or an allowed constant POST; 0 `import_*` operations that build another | the same run |
| KIMP22 secrets | 0 planted secrets in pages, codes, call records and audit rows | the same run |
| K1, K2 | 0 leaks; 100 % | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` (TIMPVH, TIMPVW) |

Every vendor has a fake: `packages/server/test/intake/sources/fakes/<vendor>.ts` on
`startTestServer` and `createTestEgress`, with made-up data. A fake proves our handling, not the
vendor's real behaviour; the live check does that: `packages/server/test/live/intake-<vendor>.live.test.ts`,
run with `pnpm test:live`.

Lines for `docs/HUMAN_TODO.md`, written by each track. **First the terms** (section 7.1), one line
per vendor, before any account or app. Then: a test account with sample data; for sign-in entries an
app with the one redirect address (`https://app.<APP_DOMAIN>/api/connections/oauth/callback`) and
its two variables. Per vendor: Google, one app for Sheets and Contacts, verification for sensitive
scopes, and out of "testing" (there a refresh token lives 7 days); Microsoft, publisher
verification, without which people in other companies cannot allow the app; Jobber, read scopes
only, and its review, since an unreviewed app stops at 5 paying accounts; monday.com, read scopes,
OAuth 2.1 and a published app; Zoho, the seven data centres and **one secret for all** of them;
Salesforce, no app of ours but the text for a customer's administrator; ServiceTitan, the app key
and the approval.

## 11. Corrections to part-40.md, for the chain session

1. **Needs.** TIMPV1 needs neither TIMPS nor TIMPP: reading can be built and proved without staging.
   What needs them is cut out as TIMPVW.
2. **Split.** TIMPV2, TIMPV3 and TIMPV4 become the tracks of section 8 (79 steps against 43): one
   track per vendor lets them run at once, and sign-in needed changes nobody had seen.
3. **monday.com** has one address and does not wait for M9. **Pipedrive's sign-in** does.
4. **ServiceTitan** does not fit "in wave 2 without a rule": its client is issued per customer (6.2).
5. **M9**: the host comes from a setting, not from the token answer (S8). The Salesforce note proposes
   to follow `instance_url` inside a pattern; the setting is stricter, and the client-credentials
   sign-in needs the address before there is an answer.
6. **Section 13.3**: `call.ts` gets one word in TIMPV1 (S4); TIMPVH waits for TINB2 only (6.7).
7. **M1**: `describe` and `preferences` are split into functions that can stop between calls (S2).
8. **Migrations**: section 7 of part 40 gives `4010` to TIMPC; the block `4010` to `4019` offered to
   this design is not used.
9. **M13**: one file per vendor holds; a vendor may have two entries (S7).
10. **Google Sheets** cannot be listed without a restricted scope; the person gives the links (S12).
11. **Excel in OneDrive** leaves the connected door (section 7). **ServiceTitan** leaves wave 2 and is
    served by files; "signs in once" is not possible there or at Salesforce, where an administrator
    hands over values, so KIMP7 (at most 3 things to do) must be counted anew for both.
12. **TIMPVW** needs TIMPS1, not TIMPS, to start (section 8).
13. **The vendors' terms** (7.1) need an owner's line before wave 1 registers any app. ServiceTitan's
    side of TINT2 (part 37) has the same question.

## 12. Not settled here

The terms of eight vendors (7.1). Salesforce's client-credentials sign-in, on which its track rests.
Airtable's and monday.com's time filters; monday.com's EU address; Zoho's comma-joined scopes and
one secret for all centres; which hosts serve files (TIMPF). Each but the first two has a fallback
above and is settled by the first step of its track or by the live check. No frozen contract clause
changes in any track here.
