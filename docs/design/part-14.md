# Design of part 14: money foundations

Part 14 of `docs/plan/BUILD_ORDER.md`, work group L1 of `docs/plan/ROADMAP.md`. Requirement ids
are `Q14.<n>`. Migrations and online steps use the numbers `1400` to `1499`. The part is cut
into five tracks; each has its own spec under `autobuild/specs/<track id>/SPEC.md`.

| Track | What it builds | Needs | Steps | Numbers | Spec |
| --- | --- | --- | ---: | --- | --- |
| T14P | The package `@erp/money`: currency digits, exact conversion, rate arithmetic and the rule that picks a rate, conversion of money totals, fiscal years and local days | none | 6 | none | `autobuild/archive/T14P/SPEC.md` |
| T14R | Reference rates of the European Central Bank: the platform table, two platform functions, the rate adapter with its stand-in, the hourly fetch, the history loader | none | 7 | platform `1400` | `autobuild/archive/T14R/SPEC.md` |
| T14E | Legal entities, currencies and manual rates in a workspace: three tenant tables, the default entity, the rate source, twelve procedures, the pages Company and Currencies, conversion in totals and beside money values | T14P, T14R | 16 | tenant `1410` to `1412`, online `1415` | `autobuild/archive/T14E/SPEC.md` |
| T14F | The field type `legalEntity`: records point at an entity, checked in the save, with its widgets, filter, CSV and builder option | T03, T14E | 8 | none | `autobuild/archive/T14F/SPEC.md` |
| T14N | Numbering per entity and fiscal year on top of the number patterns of T07D, and a page to see and raise counters | T07D, T14F | 7 | none | `autobuild/archive/T14N/SPEC.md` |

Words used below. A **legal entity** is one company of a tenant, with its own name, country,
tax number and base currency. A **base currency** is the currency an entity keeps its books
in. **Minor units** are the smallest unit of a currency (cents for USD, öre for SEK, whole yen
for JPY). A **rate** says how many units of one currency one unit of another is worth on a day.
A **reference rate** is a rate published by the European Central Bank (ECB) for information.
A **rate type** names a set of rates (`spot` is the daily rate; a tenant may keep others, such
as `budget` or `closing`). A **number pattern** is the text a record number is built from
(T07D, `INV-{YYYY}-{seq:5}`); its **scope** is the part of the counter's key that says which
period and which value it counts for.

## 1. What this part delivers

A tenant holds one or more legal entities, each with a base currency, a fiscal year start, a
time zone, a country and a home tax number; every tenant has one default entity, created for
existing tenants by an online step. A tenant chooses the currencies its pickers offer. Rates
come from two places: the ECB's daily reference rates, fetched once for the whole platform and
stored in the platform database, and rates a tenant enters by hand per day and rate type, which
win over the reference rates. One exact conversion function, the same in the browser and on
the server, turns an amount into another currency. A total over money of several currencies
can be shown as one amount in one currency, and a money value in a foreign currency can show
its amount in the base currency beside it. Records can point at an entity through the new field
type `legalEntity`. Number patterns (built by T07D in part 7) gain the entity's code and the
fiscal year as tokens, count per entity, and use the entity's time zone for the day. Admins
see every counter and can raise its next value. Everything visible is behind three feature
keys that start off.

What stays out:

- The document lifecycle (draft, posted, reversed), gap-free numbering, fiscal periods and
  period locks, stored PDFs, tax codes, rates and rules, VIES checks, e-invoicing: part 15
  (L2). Section 10 says what part 15 builds on.
- Customers, suppliers, products, stock, the ledger: parts 15 to 18.
- A paid rate provider; the adapter has room for one (D7).
- Converting each row of a total at the rate of its own date: totals convert with one rate per
  currency (D9); documents store their own rate and base amounts (section 10).
- A `{BRANCH}` number token: branches and warehouses come with part 16.
- Intercompany postings, consolidation, revaluation: part 18.
- A finance grant and a per-user list of allowed entities: F10 (D13).
- Anything a template brings: part 14 adds no template content; its features reach a tenant by
  feature keys only.

## 2. Design decisions

**D1. Five tracks.** The work splits along what each piece needs.

- T14P is pure code with no workspace import: it needs nothing and starts today.
- T14R touches only the platform database, one adapter, one entry of the cron list and a tool.
  It needs no tenant table and no T14P code (rates are decimal strings, checked in SQL and by a
  regular expression in the adapter). It starts today.
- T14E needs T14P (digits, conversion, rate choice) and T14R (`fx_rates_on`). It needs nothing
  of another part: legal entities are a tenant table, not a field type, and conversion in totals
  works on the money totals the store already returns.
- T14F adds a field type. It edits the lines T03 edits (the type table and count of
  `docs/contracts/records.md` §2, the frozen `field-types.test.ts`, `FIELD_TYPE_KEYS`, the
  field body of `packages/config/src/format/schema.ts`, the create path of
  `packages/records/src/store/write.ts`) and puts its default-entity fill at a point of T03's
  order inside `create` (before T03's `assignNumbers`, so a number scoped by entity is taken in
  the same save). Building beside a running T03 would make two tracks change the same frozen
  files at once, so T14F needs T03. It needs T14E for the table it points at.
- T14N extends T07D's number patterns (`autoNumber.pattern`, `perFieldId`,
  `tenant.record_counter_scopes`, `nextPatternNumber`, `docs/design/part-07.md` 2.27 and 4.6).
  It needs T07D and T14F (the `legalEntity` field it counts by).

Rejected: one track (the draft of 7 December): twenty steps behind T03, then numbering built a
second time beside T07D's. Rejected: entities and rates as two tracks after T14P: they share the
contract file, the server folder, the context read and the settings pages, and they are off
every critical path (T14E is done long before T03 is merged), so a cut would add merges and
gain nothing. Rejected: legal-entity fields inside T14N: that would put eight steps behind T07D,
which is already on the path of part 15.

Files where two tracks of this part add lines (the later track adds to what the earlier one
merged; T14P and T14R, the only two that can run at the same time, share none):

| File | Tracks | What each adds |
| --- | --- | --- |
| `packages/config/src/features.ts` | T14E, T14N | `money.entities`, `money.currencies`; `money.numbering` |
| `packages/api-contract/src/contract/money.ts`, `schemas/money.ts`, `packages/server/src/procedures/money.ts` | T14E, T14N | the `entities`, `currencies`, `rates` routers and `context`; the `numbering` router |
| `packages/server/src/money/entities.ts` | T14E, T14N | the entity changes; the fiscal-year lock rule |
| `packages/server/test/isolation-inputs/money.ts`, `isolation/part-14.test.ts`, `packages/permissions/test/matrix/part-14.test.ts` | T14R, T14E, T14F, T14N | each its cases of section 5 |
| `apps/client/src/router.tsx`, `views/shell.tsx`, catalog namespace `money` | T14E, T14F, T14N | routes, menu entries and texts |
| `packages/blocks/src/fields/FieldInput.tsx` | T14E, T14F | the currency select; the currency from the form's entity |
| `docs/contracts/records.md` | T14E, T14F, T14N | §6.7; §2, §6.8; §3.1, §3.2 (each with its own record line) |
| `packages/db/test/client-role.extras.json`, `tenant-rows.ts`, `src/schema/tenant.ts` | T14R, T14E | the function lines; the three tables |

Files shared with tracks of other parts, where a merge keeps both sides: `packages/server/src/cron.ts`
(T02A), `packages/records/src/contract.ts`, `store/totals.ts`, `store/write.ts`, `model/*.ts` (T01B,
T02B, T03, T07D), `tools/checks/layout.mjs` and `.dependency-cruiser.cjs` (T07B, T10P, T08),
`packages/config/src/format/schema.ts` and the schema editor (T03, T04, T07D),
`packages/blocks/src/blocks/{figure,chart,board,list}/settings.ts` (T10B).

**D2. A new package `@erp/money`, no workspace dependency.** The pure code is used by the
server, the record store, the blocks, the runtime and the builder. `@erp/blocks` may import
`@erp/records` only through `/expr` and `/model` (`.dependency-cruiser.cjs`), so the code cannot
sit in `@erp/records`. A package of its own follows parts 7 and 10 (`@erp/formula`,
`@erp/print`): `packages/money`, listed in `tools/checks/layout.mjs` and `.dependency-cruiser.cjs`
with no allowed target, and allowed as a target for `records`, `config`, `blocks`, `runtime`,
`builder` and `server` (T14P adds all six edges, so later tracks edit neither file).
`"sideEffects": false`, so a bundle keeps only what it imports (K6). Rejected:
`@erp/records/money` (blocks may not import it).

**D3. Legal entities are a tenant table, not a record type and not a configuration object.**
Decision 024 makes legal entities a primitive of the platform. `tenant.legal_entities` is a
plain tenant table written through `commitChange`. Rejected: a record type (a template could
change or hide its fields, and the store would read records to validate records); a
configuration object (entities change without a publish, and a draft would hold company data).

**D4. Records point at an entity through a field type, not a system column.**
`docs/plan/DATA_MODEL.md` plans a system column `legal_entity_id` on `tenant.records`. T03 (its
D2) adds no column to the record tables because T02B replaces how they are named; this part
follows. The new field type `legalEntity` holds the entity's id. A type that belongs to an
entity declares such a field; in a typed table it is an ordinary `uuid` column, which is what
the documents of part 15 need (`legal_entity_id`). No record changes and nothing is backfilled.
Rejected: a system column (a migration of the largest table for a value most CRM types never
use).

**D5. Every tenant gets one default entity.** New tenants get it in provisioning, named after
the company of the signup; existing tenants get it from online step
`1415_money_default_entity` with an empty name. An empty name is shown as the workspace's name
by every procedure (`name || ctx.tenant.name`), so the step needs no read of the platform
database. Code `MAIN`, base currency `USD`, fiscal year from January, time zone `UTC`. `USD` is
the constant `DEFAULT_CURRENCY` of `packages/blocks/src/fields/FieldInput.tsx`, the only
currency a form can enter today, so no amount changes its meaning and nothing changes on screen
until an admin edits the entity. Rejected: guessing a currency from the region or a country
(signup asks for neither; section 8 has the owner line).

**D6. Currency digits are a table in code; a tenant stores only which currencies it uses.**
`currencyDigits` in `@erp/money` answers from a table built to equal what `Intl` of Node 22
answers (a test proves it for every code), because stored amounts were written with that
answer (`minorDigits` in `packages/blocks/src/fields/format.ts`). From T14E on, `minorDigits`
calls `currencyDigits`, so browser and server agree whatever a browser's `Intl` says. Money
values keep accepting any code of three capital letters (records.md §2.2 is untouched), so no
stored value becomes invalid. `tenant.currencies` holds the codes a tenant switched on for its
pickers. Currency names come from `Intl.DisplayNames`, so no catalog text per currency is
needed. Rejected: a currency table per tenant (DATA_MODEL): digits must not differ between
tenants.

**D7. Reference rates are stored once, in the platform database; manual rates per tenant.**
Decision 024 decides ECB first, manual entry always possible, a paid provider later.
DATA_MODEL keeps all rates per tenant; copying about 30 rates per working day into every tenant
writes millions of equal rows. So `platform.fx_rates` holds what a provider published (public
data, the same for everyone) and `tenant.exchange_rates` holds what a tenant entered. They are
never joined in SQL (project rule): the server reads the reference rates through a platform
function and the manual rates through the tenant connection, and combines them in code. The
ECB publishes rates against the euro only; a rate between two other currencies goes through the
euro with the rates of one day. Rejected: per-tenant copies; calling the ECB when a rate is
needed (an outage would stop totals).

**D8. Which rate applies.** One rule, `pickRate` in `@erp/money`: among the tenant's manual
rate for the pair, its manual rate for the reversed pair, and the reference rate, the one with
the latest day not after the asked day wins; on the same day a manual rate wins, and a direct
manual rate wins over a reversed one. This is decision 024's "manual entry overrides any
provider". A manual rate is used directly or reversed, never chained through a third currency.
Rate type `spot` mixes manual and reference rates; every other rate type is manual only. A rate
whose day is more than 7 days before the asked day is still used and marked `stale`.

**D9. Totals convert after the sums, in the server, with one rate per currency.** The store
already sums money per currency in SQL (`packages/records/src/store/totals.ts`). The procedure
`records.totals` takes `convert`, asks the store for the per-currency sums with one new option,
and converts them with `@erp/money`. No rate enters SQL and the store learns nothing about
rates. The new store option `moneyCounts` makes each money entry also carry the number of rows
with a value and, for `avg`, the exact sum, so a converted average is exact
(Σ converted sums ÷ Σ counts). Without it the statement and the result are what they are today,
so K3 does not move and the frozen store cases pass unchanged. A currency without a rate stays
in the result unconverted and is named, so nothing is dropped silently. Rejected: a rate table
joined in the totals statement (crosses platform and tenant schemas, and slows the statement
closest to its limit); a `rates` dependency of the record store (the store would read tenant
rate rows during a read of records).

**D10. Arithmetic is exact and the same everywhere.** Rates are decimal strings with at most
twelve digits after the point (`numeric(24,12)` in the database). `convertAmount` works in
`BigInt`: `amount × rate × 10^(digits of target − digits of source)`, rounded half away from
zero, the rounding records.md §6.7 uses for averages. A table of fixed cases is run in the `browser`
project of `vitest.config.ts` (happy-dom) and in a file marked `// @vitest-environment node`. Rejected: floating point.

**D11. Numbering builds on T07D.** Part 7 (T07D) already adds `autoNumber.pattern` with the
tokens `{YYYY}`, `{YY}`, `{MM}`, `{seq}`, `{seq:N}`, `dateFieldId`, `perFieldId` (a choice or
reference field) and the counter table `tenant.record_counter_scopes (tenant_id, field_id,
scope)` with the scope `<period>|<per>`. L1's "numbering per entity and year" is that plus
three things, which T14N adds: `perFieldId` may be a `legalEntity` field; the tokens
`{ENTITY}` (the entity's code), `{FY}` and `{FYY}` (the entity's fiscal year, period
`FY<label>`); and the day of a number is the entity's local day. No counter table and no
configuration member is added. Rejected (the draft of 7 December): a second counter table
`tenant.number_counters` and seven new members of `autoNumber`; two pattern grammars for one
field would differ in tokens, scope and editor.

**D12. A number is taken inside the save.** T07D's counter statement takes the next value in
the save's transaction with a row lock; a refused save gives its number back. Part 14 keeps
that. The promise of no gaps (a numbered document is reversed, never deleted; numbers taken at
posting) is part 15's (section 10).

**D13. No new grant key; management needs `customize`.** Entities, currencies, rates and
counters are company settings like members and the domain, which use `customize` today
(`packages/api-contract/src/contract/domains.ts`). T04 widens the grant set to seven keys and
pins it in frozen fixtures; an eighth key would change frozen files of another running track.
Reading entity names, the usable currencies and rates is open to every member (a company name
printed on every invoice is not a secret); the full entity (tax number, address) is admin-only.
Limiting which records a member sees per entity uses ordinary rule conditions on the
`legalEntity` field (`{ op: 'in', left: <field>, right: [<ids>] }`). Rejected: a `finance`
grant now (part 15 or F10 can add it once roles have their second pass).

**D14. Feature keys gate procedures and editors, not stored behaviour.** As T03 did: the
builder offers the `legalEntity` type and the new tokens only with the key, the `money.*`
procedures answer `NOT_FOUND` without it, `records.totals` refuses `convert` without
`money.currencies`. The record store applies whatever the published schema says, because a
template upgrade may bring such a field to a tenant without the key.

**D15. The ECB fetch is a platform-wide task in the cron list.** T02A keeps "work that must see
all tenants at once" in the `jobs` list of `packages/server/src/cron.ts` (`docs/design/part-02.md`
2.8 and 2.9), before and after its own merge. The fetch is one task for the whole installation:
a `CronJob` that ignores its tenant argument, guarded by the job cursor `money.rates.fetch` and
by the remaining budget of the call. It runs as the client role, like `usage_add`, so the
platform function that stores rates checks its input hard (3.1). Rejected: a schedule per
tenant through `defineSchedule` (the same download once per tenant).

**D16. Entity helpers live in the record package, under a subpath of their own.** The record
store (T14F, T14N) reads entities inside the save's transaction, and the server and part 15 read
and lock them. One implementation: `packages/records/src/store/entities.ts`, exported as
`@erp/records/entities`. Not through `@erp/records/system`: permissions.md §6.1 lists exactly who
may import that module (the draft of 7 December got this wrong).

**D17. Entity codes may change; a stored number never does.** A code is unique in the tenant at
any moment. A changed code applies to numbers taken afterwards. Two entities that swap codes
can print an equal number, each in its own company; T07D already allows equal printed numbers
across `per` values. The fiscal year start of an entity cannot change once a counter scope of a
fiscal-year pattern holds the entity (T14N), because the scope labels would move.

Where the code differs from what the plan documents assumed: `legal_entity_id` as a system
column (D4); `numbering_scheme` as a configuration kind and `sequence_counter` (T07D's
`record_counter_scopes`, D11); `currency` and `exchange_rate` as per-tenant tables (D6, D7).

## 3. Data

All migrations are additive. Tenant tables start their primary key with `tenant_id`, call
`select tenant_fn.protect('tenant.<name>')` in the creating migration, have no foreign key, get a
Drizzle description in `packages/db/src/schema/tenant.ts`, a row factory in
`packages/db/test/tenant-rows.ts` and their grant line in `packages/db/test/client-role.extras.json`
(`docs/HOWTO.md`, "Add a migration"). `tenant_fn.purge_tenant` and the staff export read the
table list from the catalog, so neither changes.

### 3.1 T14R: `packages/db/migrations/platform/1400_money_fx_rates.sql`

Table `platform.fx_rates`:

| Column | Type | Notes |
| --- | --- | --- |
| `provider` | `text not null` | check `provider in ('ecb')` |
| `day` | `date not null` | the day the provider published the rate for |
| `base` | `text not null` | check `base ~ '^[A-Z]{3}$'`; `EUR` for `ecb` |
| `currency` | `text not null` | check `currency ~ '^[A-Z]{3}$' and currency <> base` |
| `rate` | `numeric(24,12) not null` | check `rate > 0`; 1 `base` = `rate` `currency` |
| `fetched_at` | `timestamptz not null default now()` | |

Primary key `(provider, day, currency)`. No grant to `erp_client` or `erp_admin` on the table.

Functions, `security definer`, `set search_path = pg_catalog, platform`, `EXECUTE` granted by
name to `erp_client` and `erp_admin`, errors as `raise exception '<CODE>'` (tenancy.md §3):

- `platform_api.fx_rates_put(p_provider text, p_batch jsonb) returns integer`. `p_batch` is an
  array of `{ "day": "YYYY-MM-DD", "currency": "USD", "rate": "1.0876" }` (`rate` a JSON
  string). The base is fixed inside the function per provider (`ecb`: `EUR`). The whole batch
  is refused with `INVALID_BATCH` when: the provider is unknown; the batch is not an array or
  holds more than 5,000 items; an item is not an object of exactly those three string keys; a
  day is malformed, after `current_date`, a Saturday or a Sunday, or more than 120 days before
  `current_date`; a currency does not match `^[A-Z]{3}$` or equals the base; a rate does not
  match `^\d{1,12}(\.\d{1,12})?$` or is not above 0; a rate differs by more than 50 % from the
  latest stored rate of the same provider and currency on an earlier day at most 10 days
  before it. Rows are inserted with `on conflict do nothing`; the function returns the number
  inserted. It never updates and never deletes.
- `platform_api.fx_rates_on(p_provider text, p_day date) returns table (day date, base text,
  currency text, rate text)`: the rows of the latest stored day not after `p_day` (`rate` as
  `rate::text`); no row when nothing is stored. `UNKNOWN_PROVIDER` for another provider.

`PlatformApi` (`packages/db/src/contract.ts`, implemented in `packages/db/src/platform-api.ts`):

```ts
interface FxRateItem { day: string; currency: string; rate: string }
interface FxRateRow { day: string; base: string; currency: string; rate: string } // rate without trailing zeros
fx_rates_put(provider: 'ecb', batch: FxRateItem[]): Promise<number>;
fx_rates_on(provider: 'ecb', day: string): Promise<FxRateRow[]>;
```

Rates never pass through a JavaScript number. `client-role.extras.json` gains
`"EXECUTE on platform_api.fx_rates_put"` and `"EXECUTE on platform_api.fx_rates_on"`;
`packages/server/test/isolation-inputs/platform-api.ts` gains an entry for each (the K1 suite
fails for a client-executable function without one). Tenancy.md §3 is not edited: later
functions (`domain_request`, `billing_event_once`) were added the same way.

History older than 120 days, and a correction of a wrong stored day, are written by the
migrator role with `tools/fx/load.ts` (4.1), not through the function.

### 3.2 T14E: tenant tables

**`packages/db/migrations/tenant/1410_money_legal_entities.sql`**: `tenant.legal_entities`

| Column | Type | Notes |
| --- | --- | --- |
| `tenant_id` | `uuid not null` | |
| `id` | `uuid not null` | from `newId()` |
| `code` | `text not null` | check `code ~ '^[A-Z0-9]{1,8}$'`; the `{ENTITY}` token |
| `name` | `text not null default ''` | at most 120 characters (check); empty is shown as the workspace name (D5) |
| `legal_name` | `text not null default ''` | at most 200 characters |
| `country` | `text` | check `country ~ '^[A-Z]{2}$'` (ISO 3166-1 alpha-2); null when not set |
| `registration_number` | `text not null default ''` | at most 40 characters |
| `vat_number` | `text not null default ''` | home-country tax number; shape checked only |
| `address` | `jsonb not null default '{}'` | check `jsonb_typeof(address) = 'object'`; `{ line1?, line2?, postalCode?, city?, region? }` |
| `base_currency` | `text not null` | check `base_currency ~ '^[A-Z]{3}$'` |
| `rate_type` | `text not null default 'spot'` | check `rate_type ~ '^[a-z][a-z0-9_]{0,19}$'` |
| `fiscal_year_start_month` | `smallint not null default 1` | check between 1 and 12 |
| `time_zone` | `text not null default 'UTC'` | IANA name, checked in code |
| `is_default` | `boolean not null default false` | |
| `archived_at` | `timestamptz` | |
| `currency_locked_at` | `timestamptz` | set by `lockEntityCurrency` (part 15) |
| `version` | `integer not null default 1` | for optimistic saves |
| `created_at`, `updated_at` | `timestamptz not null default now()` | UTC |

Primary key `(tenant_id, id)`. Unique `legal_entities_code_key (tenant_id, code)`. Unique
partial index `legal_entities_default_idx on (tenant_id) where is_default`. Check
`legal_entities_default_live check (not (is_default and archived_at is not null))`. Grants:
`revoke delete on tenant.legal_entities from erp_client, erp_admin` (an entity is archived,
never deleted, so ids in records and documents always resolve); extras line
`"SELECT, INSERT, UPDATE on tenant.legal_entities"`.

**`1411_money_currencies.sql`**: `tenant.currencies`: `tenant_id`, `code text not null` (check
`code ~ '^[A-Z]{3}$'`), `position integer not null default 0`,
`created_at timestamptz not null default now()`. Primary key `(tenant_id, code)`. Default grants.

**`1412_money_exchange_rates.sql`**: `tenant.exchange_rates`

| Column | Type | Notes |
| --- | --- | --- |
| `tenant_id` | `uuid not null` | |
| `rate_type` | `text not null` | same check as on the entity |
| `base` | `text not null` | check `^[A-Z]{3}$` |
| `quote` | `text not null` | check `^[A-Z]{3}$` and `quote <> base` |
| `day` | `date not null` | |
| `rate` | `numeric(24,12) not null` | check `rate > 0`; 1 `base` = `rate` `quote` |
| `note` | `text not null default ''` | at most 200 characters |
| `created_by` | `uuid` | the member who entered it |
| `created_at`, `updated_at` | `timestamptz not null default now()` | |

Primary key `(tenant_id, rate_type, base, quote, day)`; it serves "latest day not after D" for a
pair and for the reversed pair, so no further index. Default grants.

### 3.3 T14E: online step and existing data

`packages/db/online/1415_money_default_entity.ts` calls `ensureDefaultEntities(ctx)` in
`tools/money/default-entities.ts` (the pattern of `0002_search_index.ts`). For every tenant
(`ctx.forEachTenant`), with `tenantDbFor(tenantId, 'migrator', ctx.env)`, it calls
`ensureDefaultEntity` (4.2): when the tenant has no row with `is_default`, one `commitChange`
inserts `{ code: 'MAIN', name: '', baseCurrency: 'USD' }` with actor
`{ userId: null, staffId: null, requestId: 'online:1415_money_default_entity' }`. A tenant that
already has a default entity, or an entity with code `MAIN`, is left alone (with a `MAIN` row
and no default, that row is made default in the same change). Stopping and starting again
continues after the last finished tenant; a second run writes nothing.

What happens to existing data: no record, field, configuration or counter changes. Stored money
values keep amount and currency. Between the deployment and the end of the step a tenant may
have no default entity; the code treats that as "no entity": `money.context` answers
`defaultEntityId: null, baseCurrency: 'USD'`, money inputs fall back to `DEFAULT_CURRENCY`, and
(after T14F) a required `legalEntity` field without a value is refused as `required`.

### 3.4 T14F and T14N

No table and no migration. T14F stores `legalEntity` values in the record (`data` or a typed
`uuid` column). T14N uses T07D's `tenant.record_counter_scopes` and T03's
`tenant.record_counters` as they are.

## 4. Server, API and client

### 4.1 T14P and T14R

**`@erp/money`** (`packages/money`, entry `src/index.ts`, no dependency, `"sideEffects": false`):

| File | Exports |
| --- | --- |
| `currencies.ts` | `CURRENCY_CODES: readonly string[]` (active ISO 4217 codes, sorted); `isCurrency(code): boolean`; `currencyDigits(code): number` (from a map of the codes whose digits are not 2; 2 otherwise, also for an unknown code) |
| `rates.ts` | `type Rate = string`; `RATE_DIGITS = 12`; `isRate(text): boolean` (`^\d{1,12}(\.\d{1,12})?$` and above 0); `normalizeRate(text): Rate` (no leading or trailing zeros); `invertRate(rate): Rate`; `crossRate(basePerFrom, basePerTo): Rate` (the rate from→to when 1 base = `basePerFrom` from and `basePerTo` to); results rounded half away from zero to 12 digits |
| `convert.ts` | `roundHalfAway(n: bigint, d: bigint): bigint`; `convertAmount(amount: number, from: string, to: string, rate: Rate): number` (throws `RangeError` when `amount` or the result is not a safe integer) |
| `pick.ts` | `interface RateCandidate { rate: Rate; day: string; source: 'manual' \| 'ecb'; reversed: boolean }`; `pickRate(candidates, day): RateCandidate \| null` (D8); `isStale(rateDay, askedDay): boolean` (more than 7 days) |
| `totals.ts` | `interface MoneyEntry { currency: string; amount: number; count?: number; sum?: number }`; `convertEntries(fn: 'sum' \| 'avg', entries, target, rateOf: (currency) => Rate \| null): { entries: MoneyEntry[]; used: string[]; missing: string[] }`. `sum`: `[{ currency: target, amount: Σ convertAmount(amount) }]` followed by the entries without a rate, unchanged, in code order. `avg`: Σ `convertAmount(sum)` ÷ Σ `count`, rounded half away from zero, then the unconverted averages. An entry in `target` needs no rate. No converted entry when every entry lacks a rate |
| `fiscal.ts` | `fiscalYearOf(startMonth: number, day: string): { label: number; start: string; end: string }` (the year starts on day 1 of `startMonth`; `label` is the calendar year in which it ends: start month 7, day `2026-08-10` gives 2027, `2026-07-01`, `2027-06-30`); `localDay(instant: Date, timeZone: string): string` (`YYYY-MM-DD`); `isTimeZone(name): boolean` |

**Rate adapter** `packages/server/src/adapters/fx.ts` (exported from the adapters' `index.ts`):

```ts
interface FxDay { day: string; rates: { currency: string; rate: string }[] }
interface FxAdapter { provider: 'ecb'; latest(): Promise<FxDay[]>; recent(): Promise<FxDay[]>; history(): Promise<FxDay[]> }
export function fxAdapter(env?: Record<string, string | undefined>): FxAdapter | null;
export function parseEcbXml(text: string): FxDay[];
```

`FX_SOURCE` chooses: `ecb` (the default when `NODE_ENV` is `production`), `fixture` (the default
otherwise: fixed rates of 30 currencies for each of the last five weekdays before now, from a
table in the adapter, so local work, tests and the browser suites never use the network),
`off` (`null`: nothing is fetched). The ECB source reads three files under `FX_ECB_URL`
(default `https://www.ecb.europa.eu/stats/eurofxref/`): `eurofxref-daily.xml` (`latest`),
`eurofxref-hist-90d.xml` (`recent`) and `eurofxref-hist.xml` (`history`). Each holds
`<Cube time="YYYY-MM-DD">` elements with `<Cube currency="USD" rate="1.0876"/>` children,
meaning 1 EUR = `rate` units. `parseEcbXml` reads them with two regular expressions (no XML
package, no entity expansion); a text that yields no day, or a day with fewer than 20
currencies, throws. Timeout 10 s, response at most 20 MB, redirects only to the same host. The
file names and the format are written from memory: the builder checks them against the ECB's
page on the euro foreign exchange reference rates when it can be reached, and otherwise keeps
the fixture as the default and adds the line of section 8.

**Fetch** `packages/server/src/money/fx-fetch.ts`: `FX_FETCH_CURSOR = 'money.rates.fetch'`;
`fetchReferenceRates(opts?: { now?: () => Date; adapter?: FxAdapter | null; platform?: PlatformApi }): Promise<{ days: number; inserted: number } | null>`;
`fxFetchJob(opts?): CronJob` with name `money-rates-fetch`, added to `jobs` in
`packages/server/src/cron.ts`. `run(tenantId, budget)` ignores `tenantId` and returns at once
when: the adapter is `null`; this process started a fetch less than five minutes ago; the
cursor holds the current UTC hour (`YYYY-MM-DDTHH`); or `budget.remainingMs()` is below 12,000.
Otherwise it sets the cursor, reads `fx_rates_on('ecb', today)`, calls `latest()` when the
latest stored day is at most four days back and `recent()` otherwise, and stores the days with
`fx_rates_put` in batches of at most 5,000 items, skipping days older than 120 days. A feed rate
that differs from the stored rate of the same day is logged as `fx.mismatch` and not written
(the function would ignore it anyway). Log lines: `fx.fetch` `{ days, inserted }`,
`fx.fetch_failed` `{ error }`; a failure leaves the next hour to try again.

**Loader** `tools/fx/load.ts`, script `fx:load` in the root `package.json`, with the connection
settings `pnpm db:migrate` uses (role `erp_migrator`): `pnpm fx:load --history` inserts every day
of `history()` that is missing; `pnpm fx:load --replace <YYYY-MM-DD>` deletes the rows of that
day and inserts the feed's. It prints what it did. It is never run by the build against a hosted
database.

**Live check** `packages/server/test/live/fx.live.test.ts`, found by `pnpm test:live fx`
(`tools/test/live.mjs` lists the files itself): downloads `latest()` and `recent()` and checks their shape.

### 4.2 T14E: entities, currencies, rates

**Entity helpers** `packages/records/src/store/entities.ts`, exported through the new subpath
`@erp/records/entities` (`packages/records/src/entities.ts`, `exports["./entities"]` in
`packages/records/package.json`):

```ts
interface LegalEntity {
  id: string; code: string; name: string; legalName: string; country: string | null;
  registrationNumber: string; vatNumber: string;
  address: { line1?: string; line2?: string; postalCode?: string; city?: string; region?: string };
  baseCurrency: string; rateType: string; fiscalYearStartMonth: number; timeZone: string;
  isDefault: boolean; archivedAt: string | null; currencyLockedAt: string | null; version: number;
}
listEntities(db: TenantDb): Promise<LegalEntity[]>;              // all, archived too, by code
getEntity(db: TenantDb, id: string): Promise<LegalEntity | null>;
defaultEntity(db: TenantDb): Promise<LegalEntity | null>;
entitiesIn(tx: TenantTx, ids: readonly string[]): Promise<Map<string, LegalEntity>>; // inside a transaction
ensureDefaultEntity(db: TenantDb, actor: Actor, init: { name: string; code?: string; baseCurrency?: string }): Promise<LegalEntity>;
lockEntityCurrency(tx: TenantTx, id: string): Promise<void>;     // sets currency_locked_at when null
```

(`TenantTx` stands for the transaction handle type `@erp/db` gives `Change.apply`; the builder
uses the name the code has.) `name` is returned as stored; procedures replace an empty name by
`ctx.tenant.name`.

**Changes** `packages/server/src/money/entities.ts`: each one `commitChange` on
`getTenantDb(tenantId)`, object `{ kind: 'legal_entity', id }`, audit detail `{ changes }` with
`[old, new]` per changed column:

| Action | Rules (all `VALIDATION` unless said) | Event |
| --- | --- | --- |
| `money.entity.create` | `code` matches the column check (`invalid_code`) and is free (`CONFLICT`, reason `code_taken`); at most `ctx.limits['money.entities'] ?? 50` entities not archived (path `entities`, `too_many`); `baseCurrency` in `CURRENCY_CODES` (`unknown_currency`); `country` two capital letters (`invalid_country`); `timeZone` passes `isTimeZone` (`invalid_time_zone`); `vatNumber` empty or 4 to 20 of `[A-Z0-9]` after removing spaces, dots and hyphens, stored in that form (`invalid_vat_number`); lengths of 3.2 (`too_long`); `rateType` matches the column check (`invalid_rate_type`) | `money.entity.created` `{ id }` |
| `money.entity.update` | `expectedVersion` equals `version` (else `CONFLICT`, reason `version`); the rules of create for the members sent; `baseCurrency` unchanged once `currency_locked_at` is set (path `baseCurrency`, `locked`) | `money.entity.updated` `{ id }` |
| `money.entity.archive`, `money.entity.restore` | the default entity cannot be archived (path `id`, `is_default`); restore counts against the limit | `money.entity.updated` `{ id }` |
| `money.entity.default` | the entity is not archived (`archived`); the old default loses the flag in the same transaction | `money.entity.updated` `{ id }` |

Every write sets `updated_at` and raises `version` by one. An unknown id, or an id of another
tenant, is `NOT_FOUND`.

**Provisioning** (`packages/server/src/provision.ts`): `provisionRun` gains one idempotent step
after the first configuration version and before the admin role:
`await ensureDefaultEntity(db, actor, { name: signup.companyName })`.

**Currencies** `packages/server/src/money/currencies.ts`: `usableCurrencies(db): Promise<string[]>`
(the codes of `tenant.currencies` by `position`, then `code`; the base currencies of the entities
not archived are put in front when missing; `['USD']` when both are empty).
`setCurrencies(ctx, codes)`: replaces the rows in one `commitChange` (action
`money.currencies.set`, object `{ kind: 'currencies', id: <tenant id> }`, event
`money.currencies.changed` `{}`); at most 50 codes (`too_many`), each in `CURRENCY_CODES`
(`unknown_currency`), no repeat (`duplicate`).

**Manual rates** `packages/server/src/money/manual-rates.ts`: `setRate(ctx, input)` upserts one
row (action `money.rate.set`, object `{ kind: 'exchange_rate', id: '<rateType>:<base>:<quote>:<day>' }`,
event `money.rate.set` `{ rateType, base, quote, day }`); `removeRate(ctx, key)` deletes it
(action `money.rate.remove`, event `money.rate.removed`). Rules: both codes in `CURRENCY_CODES`
(`unknown_currency`), different (`same_currency`), `isRate` (`invalid_rate`), a real day between
`1990-01-01` and `2100-12-31` (`invalid_day`; future days are allowed, for budget rates), rate type
as the column check (`invalid_rate_type`), note at most 200 characters. A `note` that is not sent
keeps the stored one (read under the row lock of the write), so the audit row shows no change of
it; `''` sent on purpose clears it; a new row without one stores `''` (TUI06S15c). Two writes of one
key wait for each other (an advisory lock of tenant and key, since a rate that is not there yet has
no row to lock), so the audit row of the second shows the first one's rate and note as the old ones.

**Rate source** `packages/server/src/money/rates.ts`:

```ts
interface RateQuery { from: string; to: string; day: string; rateType?: string } // day YYYY-MM-DD; default 'spot'
interface RateAnswer { rate: Rate; day: string; source: 'same' | 'manual' | 'ecb'; stale: boolean }
interface RateSource { rateOn(q: RateQuery): Promise<RateAnswer | null> }
export function rateSourceFor(tenantId: string, deps?: { platform?: PlatformApi; db?: TenantDb; now?: () => Date }): RateSource;
```

`rateOn`: equal currencies give `{ rate: '1', day, source: 'same', stale: false }`. Otherwise
the candidates are the tenant's manual row for `(rateType, from, to)` with the latest
`day <= q.day`, its manual row for `(rateType, to, from)` reversed with `invertRate`, and, for
`spot` only, the reference rate from `fx_rates_on('ecb', q.day)`: direct when one side is
`EUR`, otherwise `crossRate` through `EUR` with both rates of that one day. `pickRate` decides
(D8); `stale` from `isStale`. No candidate: `null`. Manual rows are read through
`getTenantDb(tenantId)` (one statement per pair, both directions). The reference rows of one
`(provider, asked day)` are cached in the process for ten minutes; the cache key holds no
tenant and the cache never holds manual rates. `packages/server/src/money/index.ts` exports
`rateSourceFor`, `usableCurrencies` and the types, and `packages/server/src/index.ts` re-exports
them.

**Conversion in totals.** `TotalsQuery` (`packages/records/src/contract.ts`) gains
`moneyCounts?: boolean`; `MoneyTotal` gains `count?: number` and `sum?: number`. In
`packages/records/src/store/totals.ts`, only when `moneyCounts` is true, each per-currency
object of a money measure also carries `count` (`sum(n<i>)`) and, for `avg`, `sum`
(`sum(s<i>)`); without it no statement text changes. The API schema `totalsQuerySchema`
(`packages/api-contract/src/schemas/records.ts`) gains
`convert: z.strictObject({ currency: z.string().optional(), day: z.string().optional(), rateType: z.string().optional() }).optional()`
(not `moneyCounts`, which stays internal); `totalsResultSchema` gains
`conversion: z.object({ currency, day, rateType, rates: z.record(z.string(), z.object({ rate, day, source: z.enum(['manual','ecb']), stale })), missing: z.array(z.string()) }).optional()`.
The handler `records.totals` (`packages/server/src/procedures/records.ts`) calls
`convertedTotals(ctx, input)` in `packages/server/src/money/convert-totals.ts` when `convert` is
set:

- without the feature `money.currencies`: `VALIDATION` `{ path: 'convert', code: 'not_available' }`;
- `currency` defaults to the default entity's base currency (`USD` without one) and must be in
  `CURRENCY_CODES` (`convert.currency`, `unknown_currency`); `day` defaults to today in UTC and
  must be a real day (`convert.day`, `invalid_value`); `rateType` defaults to `spot`;
- it calls `ctx.store.totals({ ...rest, moneyCounts: true })`, collects the currencies of all
  money entries, asks `rateOn` once per currency, and rewrites each money measure with
  `convertEntries`; `count` and `sum` are removed from the answer; number measures and counts
  are untouched;
- `conversion.rates` has one entry per converted currency other than the target;
  `conversion.missing` lists the currencies without a rate.

The policy has shaped the store's result before any conversion, so a hidden field is refused
or absent exactly as without `convert`.

### 4.3 T14E: procedures

Contract `packages/api-contract/src/contract/money.ts`, schemas
`packages/api-contract/src/schemas/money.ts`, handlers `packages/server/src/procedures/money.ts`,
each listed in its `index.ts` as `money`. All have `scope: 'tenant'`. "Admin" means
`grant: 'customize'`. Where `ProcedureMeta` has `effect` (track T01A), the column "effect" is set.

| Procedure | Feature | Who, effect | Input | Output |
| --- | --- | --- | --- | --- |
| `money.context` | `core` | member, read | none | `MoneyContext` |
| `money.entities.list` | `money.entities` | admin, read | none | `{ entities: LegalEntity[]; limit: number }` |
| `money.entities.create` | `money.entities` | admin, change | `{ code, name, baseCurrency, legalName?, country?, registrationNumber?, vatNumber?, address?, rateType?, fiscalYearStartMonth?, timeZone? }` | `LegalEntity` |
| `money.entities.update` | `money.entities` | admin, change | `{ id, expectedVersion, patch }`; `patch` holds any member of create | `LegalEntity` |
| `money.entities.setArchived` | `money.entities` | admin, change | `{ id, archived: boolean }` | `LegalEntity` |
| `money.entities.setDefault` | `money.entities` | admin, change | `{ id }` | `LegalEntity` |
| `money.currencies.list` | `money.currencies` | member, read | none | `{ enabled: string[]; usable: string[] }` |
| `money.currencies.set` | `money.currencies` | admin, change | `{ codes: string[] }` | `{ enabled: string[]; usable: string[] }` |
| `money.rates.table` | `money.currencies` | member, read | `{ base?, day?, rateType? }` | `{ base, day, rateType, rates: Record<string, { rate, day, source, stale }>, missing: string[] }` for the usable currencies; `base` defaults to the default entity's base currency |
| `money.rates.list` | `money.currencies` | admin, read | `{ rateType?, base?, quote?, from?, to?, cursor?, limit? }` (`limit` 1 to 200, default 50) | `{ rates: ManualRate[]; nextCursor: string \| null }`, newest day first |
| `money.rates.set` | `money.currencies` | admin, change | `{ rateType?, base, quote, day, rate, note? }` | `ManualRate` |
| `money.rates.remove` | `money.currencies` | admin, change | `{ rateType?, base, quote, day }` | the four keys; `NOT_FOUND` when there is no such row |

`MoneyContext`: `{ entities: { id, code, name, baseCurrency, timeZone, fiscalYearStartMonth,
isDefault, archived: boolean }[]; defaultEntityId: string | null; baseCurrency: string;
currencies: string[] }` (`baseCurrency` is the default entity's, or `USD` without one;
`currencies` is `usableCurrencies`). `ManualRate`: `{ rateType, base, quote, day, rate, note,
createdBy: string | null, updatedAt }`.

**Feature keys** (`packages/config/src/features.ts`, in no plan, so they start off):

- `money.entities`: "Several legal entities in one workspace: the Company settings page and
  the legal-entity field type".
- `money.currencies`: "Currencies and exchange rates: the Currencies page, manual rates, totals
  converted to one currency and converted amounts beside money values".

Limit key `money.entities` in the limits map (plan limits with tenant overrides); 50 when unset.

**Events** (outbox topics, no handler in this part): `money.entity.created`,
`money.entity.updated`, `money.currencies.changed`, `money.rate.set`, `money.rate.removed`.

### 4.4 T14E: client

- **Digits.** `minorDigits` (`packages/blocks/src/fields/format.ts`) returns `currencyDigits`.
- **Hook** (`packages/blocks/src/hooks.ts`): `BlockRuntime` gains the optional member
  `useMoney?(opts?: { rates?: boolean }): MoneyState`; the exported wrapper `useMoney(opts?)`
  returns `{ status: 'ready', context: null, rates: null }` when the runtime has none (the
  pattern of `useAsk`), so the frozen `hooks.test.tsx` is untouched.
  `MoneyState = { status: 'loading' | 'ready' | 'error'; context: MoneyContext | null; rates: { base: string; day: string; rates: Record<string, { rate: string; stale: boolean }> } | null }`.
  The block-level `TotalsQuery` (`packages/blocks/src/contract.ts`) gains
  `convert?: { currency?: string }`; `TotalsState` carries `conversion` when the server sent it.
- **Runtime** (`packages/runtime/src/data/`): queries for `money.context` (asked the first time
  a block calls `useMoney`, fresh for five minutes, invalidated by any `money.*` change made in
  the same browser) and `money.rates.table` (only with `rates: true` and the feature
  `money.currencies`; fresh for one hour). `useTotals` drops `convert` without
  `money.currencies` in `features`. The shell loads neither.
- **Money input** (`FieldInput.tsx`, `MoneyControl`): the currency of a new value is
  `props.currency`, else `context.baseCurrency`, else `DEFAULT_CURRENCY`. When the context lists
  more than one usable currency, the currency is a select over them (plus the stored code when
  it is not among them); otherwise it stays the static text of today.
- **Converted amount**: with `money.currencies`, a money value whose currency differs from
  `context.baseCurrency` shows a second, smaller text "≈ <amount> <base>" (catalog key
  `money:converted`) under the money input and in the detail block, from `rates`; nothing when
  there is no rate; "rate from <day>" (`money:staleRate`) when stale. List cells do not show it.
- **Blocks**: `figure`, `chart`, `board` (its `sumFieldId` total) and `list` (its footer
  totals, where it has them) gain `convertMoney: z.boolean().optional()` in `settings.ts`, with
  its label meta. When true the block sends `convert: {}` and shows one amount per money
  measure; currencies in `conversion.missing` are shown beside it as today; a stale rate adds
  `money:staleRate`. `docs/BLOCKS.md` gets the setting.
- **Pages** (`apps/client/src/views/settings/`, lazy routes in `apps/client/src/router.tsx`,
  entries in `shell.tsx` shown with the feature and the grant `customize`, as the domain page
  is): `company.tsx` at `/settings/company` (list; add; edit with the version; archive and
  restore; make default; base currency read-only once locked; currency picker over
  `CURRENCY_CODES` with `Intl.DisplayNames` names; time-zone picker over
  `Intl.supportedValuesOf('timeZone')`), `currencies.tsx` at `/settings/currencies` (enabled
  currencies with order; today's table with source and day; manual rates: list with filters,
  add, remove).
- **Texts**: catalog namespace `money` in `packages/i18n/locales`; logical directions only.

### 4.5 T14F: the field type `legalEntity`

- `packages/records/src/contract.ts`: `FIELD_TYPE_KEYS` gains `legalEntity`;
  `FIELD_TYPES.legalEntity = info('uuid', 'id', ID_OPS, 'g')` (the row of `user`: stored as a
  UUID, operators `eq ne in`, groupable, not sortable, searchable or totalable).
- Value rule (`model/values.ts`): a UUID string, stored lower-case; otherwise `invalid_type` or
  `invalid_format` exactly as for `user`. Schema rules (`model/schema.ts`): `unique`,
  `autoNumber`, `onDelete` and `targetTypeId` are `invalid_setting` on it.
- Store (`packages/records/src/store/entity-values.ts`, called from `write.ts`):
  - `fillDefaultEntity(tx, type, values)`: on create, a `required` `legalEntity` field without
    a value gets the default entity's id, when there is one. It runs before T03's
    `assignNumbers` and before validation, and also when the field is hidden or read-only for
    the creator (the value is the system's, not the caller's).
  - `checkEntityValues(tx, type, values, stored?)`: for every `legalEntity` field with a value
    in `values`, one `entitiesIn` call for all ids. An id that names no row of the tenant:
    issue `{ path: <field id>, code: 'unknown_entity' }`. An archived entity newly set (create,
    or an update that changes the value): `archived_entity`. A value equal to the stored one
    is not checked again. It runs after `validateValues` in create and update, inside the
    write transaction.
  - Where T01B's `maintainIndex` exists, `legalEntity` is indexed like `user` (`v_id`).
- `packages/config/src/format/schema.ts`: `type` accepts `legalEntity`.
- **Widgets** (`packages/blocks/src/fields/`): `legalEntity` input (a select over the entities
  not archived, by name; a stored archived entity stays selectable); value (the entity's name;
  an id not in the context shows `money:unknownEntity`). `format.ts`, `printValue.ts` and the
  list block's `FilterEditor.tsx` learn the type (`eq ne in`, values picked from the context);
  group keys of this type are labelled with the name. The money input takes as its currency the
  base currency of the entity chosen in the form's first `legalEntity` field, before the rule
  of 4.4 (the form block passes `currency` to `FieldInput`).
- **Builder** (`packages/builder/src/schema-editor/FieldForm.tsx`, `model.ts`): the type is
  offered with `money.entities`.
- **CSV** (`packages/server/src/procedures/csv.ts`): export writes the entity's `code`; import
  takes a code or an id of the tenant, anything else is a row error `unknown_entity`.

### 4.6 T14N: numbering per entity and fiscal year

T07D's grammar (`docs/design/part-07.md` 4.6, in `packages/records/src/store/numbers.ts` and its
pattern parser) gains, in the files T07D wrote them:

- `perFieldId` may name a `legalEntity` field of the type, besides `choice` and `reference`.
- Tokens `{ENTITY}` (the entity's `code` at the time the number is taken), `{FY}` (the fiscal
  year label, four digits) and `{FYY}` (its last two digits). Each needs `perFieldId` to be a
  `required` `legalEntity` field. `{FY}` and `{FYY}` cannot be combined with `{YYYY}`, `{YY}` or
  `{MM}`. Violations are T03's `invalid_setting` at the field.
- Scope: the period part is `FY<label>` when the pattern has `{FY}` or `{FYY}`; otherwise T07D's
  rule. The `per` part is the entity id, as for any `perFieldId`.
- Day: when `perFieldId` is a `legalEntity` field, the day of a number without `dateFieldId` is
  `localDay(createdAt, entity.timeZone)`; the fiscal label is `fiscalYearOf(entity.fiscalYearStartMonth, day).label`.
  The entity row is read with `entitiesIn` inside the save.
- A stored number never changes when the entity, its code, the date or the pattern change later.

`money.entities.update` (T14E's file) gains one rule: `fiscalYearStartMonth` cannot change while
a row of `tenant.record_counter_scopes` has a scope that starts with `FY` and ends with
`|<entity id>` (path `fiscalYearStartMonth`, `locked`).

**Counters** `packages/server/src/money/numbering.ts`: `listCounters(ctx)` returns, for every
field of the published schema with `autoNumber`, its counter rows (T03's `record_counters` for a
field without `pattern`, T07D's `record_counter_scopes` with one) and a sample of the next number;
`raiseCounter(ctx, { fieldId, scope, next })` sets `next_value = next` in one `commitChange`
(action `money.counter.raise`, object `{ kind: 'number_counter', id: '<field id>|<scope>' }`,
event `money.counter.raised` `{ fieldId, scope }`) when `next` is higher than the stored value
(`VALIDATION`, path `next`, `not_higher`), inserting the row when it does not exist yet. The
scope must be one the field's pattern can produce: its period part of the pattern's kind and a
real period, and its `per` part empty or a value of the per field (an entity id of the tenant, an
option id, or a record id the caller may read); otherwise `VALIDATION`, path `scope`,
`invalid_scope`. A field that is not in the published schema or has no `autoNumber`: `NOT_FOUND`.

| Procedure | Feature | Who, effect | Input | Output |
| --- | --- | --- | --- | --- |
| `money.numbering.list` | `money.numbering` | admin, read | `{ typeId? }` | `{ counters: { typeId, fieldId, scope, nextValue, sample: string }[] }` |
| `money.numbering.setNext` | `money.numbering` | admin, change | `{ fieldId, scope, next }` (`next` 1 to 999,999,999,999) | `{ fieldId, scope, nextValue }` |

Feature key `money.numbering`: "Number patterns per legal entity and fiscal year, and the
Numbering page to see and raise counters". Page `apps/client/src/views/settings/numbering.tsx` at
`/settings/numbering`. The builder's pattern help (T07D's editor of the number pattern) lists the
three tokens and shows a sample with the default entity.

### 4.7 Staff-only code

None. The staff export and tenant deletion read the table list from the catalog. Staff switch the
three keys and the limit with the override tools that exist.

## 5. Isolation, sign-in and permissions

Sign-in does not change. No grant key, rule evaluation or field-mode logic changes.

**What changes for isolation.** One platform table of public data with two functions the client
role may run, one of which writes (T14R). A process-wide cache of public reference rates (T14E).
Three tenant tables (T14E). A record value whose id is checked against a tenant table (T14F).
Server code that writes counter rows (T14N).

**What changes for permissions.** Fourteen procedures, eleven behind `customize`. A read of entity
names and rates open to every member. A totals path that adds a step after the policy shaped the
result. A record value filled by the system when the creator may not write it.

**K1 cases** (inputs in `packages/server/test/isolation-inputs/money.ts`, cases in
`packages/server/test/isolation/part-14.test.ts`; A is the attacker's tenant, B the victim's):

| # | Track | Case |
| ---: | --- | --- |
| 1 | T14R | As the client role: a second put of a stored day returns 0 and the row is unchanged; a future day, a weekend day, a day 121 days back, a rate of 0, a rate 60 % off the day before, an unknown provider, an extra key and 5,001 items are each `INVALID_BATCH`; `select`, `insert`, `update`, `delete` on `platform.fx_rates` are refused (`42501`) |
| 2 | T14R | `money-rates-fetch` run with tenant A's id writes no tenant row of A or B and nothing that names a tenant |
| 3 | T14E | The three tables have row factories, so the table-driven suite proves A can neither read, insert, update nor delete B's rows |
| 4 | T14E | `money.entities.update`, `setArchived`, `setDefault` in A with B's entity id: `NOT_FOUND`; B's row unchanged |
| 5 | T14E | `money.context` and `money.entities.list` in A name no entity of B |
| 6 | T14E | B sets a manual USD to SEK rate of 99. `money.rates.table`, `money.rates.list` and `records.totals` with `convert` in A neither show nor use it |
| 7 | T14E | The rate source asked for A, then for B, in one process: B's answer never comes from A's manual rate (the cache holds reference rates only) |
| 8 | T14E | `money.rates.remove` in A with B's key: `NOT_FOUND`; B's row unchanged |
| 9 | T14E | The online step writes one entity per tenant, each with its own tenant id; a second run writes nothing |
| 10 | T14F | `records.create` and `records.update` in A with B's entity id: `VALIDATION` `unknown_entity`, the same answer as for a random id; nothing written |
| 11 | T14F | CSV import in A with B's entity code and with B's entity id: a row error, nothing written |
| 12 | T14N | `money.numbering.list` in A shows no counter of B; `money.numbering.setNext` in A with a field and scope of B: `NOT_FOUND`; B's counter unchanged |
| 13 | T14N | A and B have the same pattern and per-entity field: creates in A do not advance B's counters |
| 14 | T14K | `country_pack_entities` has a row factory, so the table-driven suite proves the same for it (P11) |
| 15 | T14K | `money.packs.status` and `money.packs.apply` in A with B's entity id: `NOT_FOUND`, the same answer as for an unknown id; B's rows unchanged |
| 16 | T14K | B's applied pack is in none of A's answers; `money.packs.list` and `money.packs.defaults` answer both tenants the same and name neither |
| 17 | T14K | An applier run for A and B at the same time sees its caller's tenant only and gets no database handle |

**K2 cases** (`packages/permissions/test/matrix/part-14.test.ts`, which `tools/kpi/k2.mjs` reads
once T03 has made it read that folder; until then `pnpm test` runs it):

1. (T14E) Each admin procedure called by a member without `customize`: `FORBIDDEN`. Each `money.*`
   procedure with its feature off: `NOT_FOUND`; `records.totals` with `convert` without
   `money.currencies`: `not_available`.
2. (T14E) A money field hidden for a role: `totals` with `convert` on it is refused exactly as
   without; `conversion.rates` names only currencies of measures the caller sees; a row rule
   limits a converted total to the rows the caller may read.
3. (T14F) A hidden `legalEntity` field: absent from `get`, `list`, CSV export; `groupBy` and a
   filter on it are refused as for any hidden field. A read-only one: a sent value is treated
   as for any read-only field.
4. (T14F) A required `legalEntity` field the creator may not write: the record gets the default
   entity; the creator's answer does not contain the field when it is hidden.
5. (T14F) A row rule `entity in [E1]`: `list` and converted `totals` cover E1's records only.
6. (T14N) A pattern with `{ENTITY}` where the role may not write the entity field: the number is
   taken in the default entity's scope; the member cannot pick another scope.
7. (T14N) `money.numbering.setNext` with a record id the caller may not read as `per`:
   `invalid_scope`.

**What the independent reviewer must examine** (an agent that did not see the work; Fable at
`high`, `docs/REQUIREMENTS.md` section 12):

1. (T14R) `1400_money_fx_rates.sql`: `search_path`, that no path updates or deletes, each
   refusal, that the table has no direct grant. Residual risk for `docs/THREAT_MODEL.md`: code
   running as the client role can insert plausible wrong rates for a day not stored yet (and set
   the fetch cursor to delay a fetch by an hour); they never overwrite, a tenant's manual rate
   wins, and `pnpm fx:load --replace` repairs a day.
2. (T14E) The three migrations: `tenant_id` first, `tenant_fn.protect`, the revoked `DELETE`,
   the row factories and extras lines.
3. (T14E) `rates.ts`: every tenant read through `getTenantDb(tenantId)`; the cache key holds no
   tenant and the cache no tenant data.
4. (T14E) `entities.ts` (store and server), `currencies.ts`, `manual-rates.ts`: every write a
   `commitChange`; errors do not tell an unknown id from another tenant's id.
5. (T14E) `convert-totals.ts` and the `moneyCounts` path of `totals.ts`: conversion runs after
   the policy shaped the result and adds no field access.
6. (T14E) `procedures/money.ts`: feature, grant and effect of each procedure against 4.3.
7. (T14E) The online step and the provisioning step: one tenant per transaction, idempotent.
8. (T14F) `entity-values.ts`: the check runs in the tenant transaction; the default fill cannot
   be steered by the caller.
9. (T14N) `numbering.ts`: scopes are checked against the published schema and the caller's read
   access; counters only rise.
10. Every changed frozen clause of section 6 against the code.

## 6. Frozen contract clauses changed

Each change is made by the step that needs it, which runs `pnpm contract:record` and appends its
`- CONTRACT` line to `docs/DECISIONS.md` (form in `docs/design/part-00.md`); its review report names
the file; `node tools/checks/frozen.mjs --reviewed` passes at the track's end.

| Track | File | Clause | New wording (in substance) | Why |
| --- | --- | --- | --- | --- |
| T14E | `docs/contracts/tenancy.md` | §1.4 | `tenant.legal_entities` has `SELECT, INSERT, UPDATE` only. | D3 |
| T14E | `docs/contracts/records.md` | §6.7 | "`moneyCounts: true` makes each money entry also carry `count` (rows with a value in that currency) and, for `avg`, `sum` (their exact sum). Without it the statement and the result are unchanged." | D9 |
| T14F | `docs/contracts/records.md` | §2 heading and §2.1 | One more type; row `legalEntity`: stored as `uuid`, class `id`, operators `eq ne in`, groupable. | D4 |
| T14F | | §2.2 | "`legalEntity`: the id of a legal entity of the tenant, a lower-case UUID string." | D4 |
| T14F | | §6.8 | "On create a required `legalEntity` field without a value gets the tenant's default entity. A `legalEntity` value must name an entity of the tenant (`unknown_entity`) that is not archived when newly set (`archived_entity`)." | D4 |
| T14F | `packages/records/test/contract/field-types.test.ts` | `TYPES` | One row: `legalEntity: ['uuid', 'id', 'eq ne in', 'g']`. | D4 |
| T14F | `docs/contracts/configuration.md` | §2.3 | The `field` body: `type` may be `legalEntity`. | D4 |
| T14N | `docs/contracts/records.md` | §3.1, §3.2 | `perFieldId` may be a `legalEntity` field; the tokens `{ENTITY}`, `{FY}`, `{FYY}`, the period `FY<label>`, the entity's local day; their `invalid_setting` cases. | D11 |

T14P and T14R change no frozen file (the two functions enter through `client-role.extras.json`;
tenancy.md §3 is not edited, as for earlier additions). Not changed: `expr-cases.json`,
`store-cases.json`, `sampleSchema()`, `docs/contracts/permissions.md`, the frozen `hooks.test.tsx`.
If another frozen test fails, the step stops and reports; it does not edit the test.

## 7. What people using the app notice

At each release: nothing. The migrations add tables; the online step inserts one row per tenant;
with the three keys off no screen, value or number changes, and the money input behaves as today
because the only usable currency is `USD`. The default entity exists unseen.

With the keys on: an admin finds Company, Currencies and Numbering under settings. Forms show a
currency select once more than one currency is usable. A foreign amount shows its value in the
base currency beside it. Blocks convert totals only where a builder switched `convertMoney` on.
Numbers of existing records never change; a changed pattern applies to new records.

Kept small by: no change to stored data; no interruption; nothing added to what the shell loads
(K6); totals without `convert` untouched (K3).

## 8. Stand-ins and lines for `docs/HUMAN_TODO.md`

No account is needed: the ECB files are public. The stand-in is the `fixture` rate source (4.1),
the default everywhere except production.

Lines (each marked with its track, written by that track's documents step into the section named):

- T14R, section 5 (environment variables): "`FX_SOURCE` (`ecb` in production, the default there;
  `fixture`; `off`) and `FX_ECB_URL` (only to point at a mirror)."
- T14R, section 9 (live checks): "Run `FX_SOURCE=ecb pnpm test:live fx` from the hosting region.
  If it fails, the ECB file names or format changed: correct `packages/server/src/adapters/fx.ts`."
  Plus, if the builder could not reach the ECB's page: "The ECB file names and format in
  `packages/server/src/adapters/fx.ts` were written from memory; confirm them with the live check."
- T14R, section 9: "After the first deployment, run `pnpm fx:load --history` once if rates older
  than 90 days are wanted."
- T14R, section 12 (before the first paying customer): "Read the ECB's terms for its reference
  rates. They are published for information; the product labels them 'ECB reference rate' and
  lets every tenant enter its own rate. Decide whether that is enough."
- T14E, section 1 (owner decisions): "Decide which plans get `money.entities` and
  `money.currencies` (and, after T14N, `money.numbering`) and add them in `tools/seed/platform.mjs`.
  Until then switch them on per tenant with a staff override."
- T14E, section 1: "Decide whether signup asks for country and currency. Today every new
  workspace's default company starts with base currency USD; the admin changes it under
  Settings, Company."
- T14E, section 6: "After the release that carries T14E, `pnpm db:online` must run (step
  `1415_money_default_entity`)."
- T14P, section 9, only if the builder could not reach the ISO 4217 list: "Compare
  `CURRENCY_CODES` in `packages/money/src/currencies.ts` with the current ISO 4217 list."

## 9. Tests and measurements

| Track | Suite | Proves |
| --- | --- | --- |
| T14P | `packages/money/test/` | digits against `Intl` for every code; `convertAmount`, `invertRate`, `crossRate`, `roundHalfAway` on a table of at least 60 fixed cases (0, 2, 3 and 4 digit currencies, negatives, exact halves, the largest safe amounts) run in the happy-dom and the node environment; 2,000 generated cases against a slow reference in decimal strings; `pickRate`; `convertEntries`; `fiscalYearOf`, `localDay` across daylight-saving changes |
| T14R | `packages/db/test/platform/fx-rates.test.ts` | the two functions and every refusal, as the client role |
| T14R | `packages/server/test/money/fx-adapter.test.ts`, `fx-fetch.test.ts` | parsing three fixture files, refusals of bad files, the fetch guard (hour, process, budget), first load, mismatch, failure |
| T14R | `tools/fx/test/load.test.ts` | `--history` adds only missing days; `--replace` replaces one day |
| T14E | `packages/records/test/entities/` | the helpers, `ensureDefaultEntity` twice, `lockEntityCurrency` |
| T14E | `packages/records/test/totals/money-counts.test.ts` | `moneyCounts` on both storage settings; the frozen store cases unchanged |
| T14E | `packages/server/test/money/` | every procedure of 4.3 (rules, errors, audit rows, events), `rateOn` (manual, reversed, reference, cross, tie, stale, other rate types, cache), `convertedTotals`, provisioning creates the default entity |
| T14E | `packages/server/test/online/1415_money_default_entity.test.ts` | one entity per tenant, stop and resume, a second run |
| T14E | `packages/blocks/test/money/`, `packages/runtime/test/money/` | the hook, the money input, the converted amount, `convertMoney` |
| T14E | `e2e/money-company.spec.ts`, `e2e/money-currencies.spec.ts` | add an entity, archive, make default; enable a currency, enter a manual rate, see a converted figure and a converted amount; both pages in the accessibility scan |
| T14F | `packages/records/test/entity-field/` | the value rule, default fill, unknown and archived entities, filters and groups on both storage settings, the index entry when present |
| T14F | `packages/server/test/csv/legal-entity.test.ts`, `e2e/money-entity-field.spec.ts` | export and import; a form with an entity field picks the entity's currency |
| T14N | `packages/records/test/store/numbers-entity.test.ts` | per entity, per fiscal year (start month 7), the entity's local day at a year boundary, 50 parallel creates in one scope give 50 consecutive numbers, a refused save gives its number back, a changed code applies to new numbers only |
| T14N | `packages/server/test/money/numbering.test.ts`, `e2e/money-numbering.spec.ts` | the two procedures; a raised counter on the page and the next record's number |
| all | `packages/server/test/isolation/part-14.test.ts`, `packages/permissions/test/matrix/part-14.test.ts` | section 5 |

KPIs: K1 0 leaks, every new table and procedure covered (T14R, T14E, T14F, T14N). K2 100 %
(T14E, T14F, T14N). K3 not worse than `main` (T14E and T14F touch the store; without `convert`
no statement changes). K4 0 failed requests (T14R and T14E add migrations; T14E an online step).
K5 provisioning at most 5 s (T14E adds one write). K6 not worse than `main` (T14E; the shell must
not load `useMoney`'s queries or the currency list). K7 unchanged.

Each spec names its acceptance commands; the common form is
`pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`
with the suites that apply to the track.

## 10. Interfaces other parts rely on

Stable from the merge of the named track. Parts 15 (invoicing), 16 (inventory) and 18
(accounting) build on these and add their own tables in their own number blocks.

**Money (T14P, T14E).**

- A money value is `{ amount: number; currency: string }`: whole minor units and an ISO 4217
  code (records.md §2.2, unchanged). In a typed table: a `bigint` column plus
  `<column>_currency text`. Amounts are never stored as decimals.
- Digits: `currencyDigits(code)` from `@erp/money`; nothing else decides them.
- Conversion: `convertAmount(amount, from, to, rate)`; rates are `Rate` strings, in the database
  `numeric(24,12)`. Rounding is half away from zero, through `roundHalfAway`.
- A rate for a day: `rateSourceFor(tenantId).rateOn({ from, to, day, rateType? })` from
  `@erp/server` (`packages/server/src/money/rates.ts`). `null` means no rate: the caller asks the
  user for one; a posting never invents a rate. The answer may be read outside the posting
  transaction; the document stores it.
- Totals in one currency: `records.totals` with `convert`, or `convertEntries` from `@erp/money`
  over a store result taken with `moneyCounts: true`. This is for dashboards and mixed views, not
  a ledger figure.
- A document of part 15 (its L2 mixin) stores `legal_entity_id uuid`, `currency text`,
  `exchange_rate numeric(24,12)` (1 document currency = `exchange_rate` base currency of its
  entity: the `rateOn` answer at posting, or the rate the user typed), and each total twice: in
  document currency and in the entity's base currency, both `bigint` minor units. Reports of
  parts 15 to 18 sum the stored base amounts.
- Rate types: `spot` is the only one with reference rates. Part 18 uses others (`closing`,
  `average`) by entering manual rates of that type; no table change.

**Entities (T14E, T14F).**

- Table `tenant.legal_entities` (3.2); type `LegalEntity`; `listEntities`, `getEntity`,
  `defaultEntity`, `entitiesIn`, `ensureDefaultEntity`, `lockEntityCurrency` from
  `@erp/records/entities`.
- A record type belongs to an entity through a `required` field of type `legalEntity`; in a typed
  table its column is `legal_entity_id`. Part 15 calls `lockEntityCurrency(tx, id)` in the
  transaction of an entity's first posting; from then on the base currency cannot change.
- Entities are never deleted; an archived entity cannot be newly set on a record.
- Later parts add their own tables keyed `(tenant_id, legal_entity_id, ...)` rather than columns
  on `tenant.legal_entities`; a column, if one is needed, is added additively. Warehouses and
  branches (part 16) are such tables; a `{BRANCH}` token is then one more token of T07D's
  grammar, added the way T14N adds `{ENTITY}`.
- Fiscal years: `fiscalYearOf(startMonth, day)`. Part 15 owns fiscal periods and period locks
  (`fiscal_period`, `period_lock`, keyed by entity). If it adds a fiscal calendar that is not
  twelve months from a start month, it changes how T14N computes the label for that entity in
  `packages/records/src/store/numbers.ts`; the token names and scope form stay.

**Tax (T14E).** Two facts only: `country` (ISO 3166-1 alpha-2) and `vat_number` (the home
registration, shape checked). Part 15 owns tax codes, rates and rules,
`tenant.tax_registrations` (keyed by tenant and entity, for registrations in further countries),
the VIES check of `vat_number`, tax amounts on lines and the rounding rule per document. It reads
the entity's `vat_number` as the registration of the entity's own country.

**Numbering (T07D, T14N).**

- A document number is a `text` field with `autoNumber: { pattern, perFieldId, dateFieldId? }`
  where `perFieldId` is the document's `legalEntity` field, for example
  `INV-{ENTITY}-{FY}-{seq:6}`. Counters live in T07D's `tenant.record_counter_scopes`; a number is
  consumed only when the transaction commits; writers of one scope wait for each other on the
  row lock.
- Numbers taken at posting instead of at create, and the promise of no gaps (a numbered document
  is reversed, never deleted; checks), are part 15's: it adds a member of `autoNumber` for that
  mode and calls T07D's `nextPatternNumber` inside its posting transaction. No new counter table
  is needed.
- Counters are raised through `money.numbering.setNext`; never lowered; never rewound by a
  restore (decision 024: the restore tool keeps the higher of the restored and the current
  `next_value` for `record_counters` and `record_counter_scopes`).

**Names.** Feature keys, procedures and events of this part start with `money.`; field type
`legalEntity`; cron job `money-rates-fetch`; catalog namespace `money`. `money.context` is the one
read every client part may rely on.

**Assumed about parts not built or not merged.**

- T03: `autoNumber`, `record_counters`, `assignNumbers`, `invalid_setting`, the order inside
  `create`, `packages/permissions/test/matrix/` read by K2, with the names of
  `docs/design/part-03.md`. If a name differs in the merged code, the merged name is used and the
  behaviour here stays.
- T07D: `pattern`, `perFieldId`, `dateFieldId`, `record_counter_scopes`, the scope form
  `<period>|<per>`, `nextPatternNumber` in `packages/records/src/store/numbers.ts`, the pattern
  editor, with the names of `docs/design/part-07.md` 2.27 and 4.6.
- T04: the grant `customize` stays a key; `ctx.grants`; format 2 shares the field body. If the
  schema editor moves, the type option goes where the field types are listed.
- T01A: `ProcedureMeta.effect`, set when present. T01B: `maintainIndex`, used when present.
  T02B: `tableOf`; this part names no record table itself.
- T02A: the `jobs` list of `cron.ts` stays for platform-wide work (its design, 2.8 and 2.9). If
  it is gone when T14R merges main, `fxFetchJob` becomes a staff schedule with the same guard.
- T08 (if merged first): an egress allow-list check; then T14R adds `packages/server/src/adapters/fx.ts`
  to it (rule 10 of `autobuild/CHAIN.md`).
- Restore tooling: keeps the higher counter (above).
- Regions (TS7B): `platform.fx_rates` is public reference data; each region fetches its own.
- F10: may add a finance grant and an entity scope for users; the procedures of 4.3 then change
  their `grant`, nothing else.

## 11. Corrections

- `autobuild/tracks.json`: replace T14 (`needs ["T03"]`, 6 steps) by five tracks:
  - `T14P`, part 14, "Money library", groups "L1: package @erp/money", `needs: []`, 6 steps.
  - `T14R`, part 14, "Reference exchange rates", groups "L1: ECB rates, platform table, fetch",
    `needs: []`, 7 steps.
  - `T14E`, part 14, "Legal entities, currencies and rates", groups "L1: entities, currencies,
    manual rates, conversion", `needs: ["T14P", "T14R"]`, 16 steps.
  - `T14F`, part 14, "Legal-entity field", groups "L1: field type legalEntity",
    `needs: ["T03", "T14E"]`, 8 steps.
  - `T14N`, part 14, "Numbering per entity and fiscal year", groups "L1: entity and fiscal-year
    number tokens, counters page", `needs: ["T07D", "T14F"]`, 7 steps.
  Branches `claude/final-build-t14p`, `-t14r`, `-t14e`, `-t14f`, `-t14n`. T14P and T14R start
  today.
- `autobuild/tracks.json`, T15: replace `T14` in `needs` by `T14N` (which needs the other four).
  T16 and T18 reach part 14 through T15; no change.
- `docs/plan/BUILD_ORDER.md`, part 14: "Needs first: F1" is "F1 and F4 (the number patterns of
  T07D)"; the size is about 4.5 thousand lines of code and 3.5 thousand of tests (roadmap: 2 to 3
  and 1.5 to 2) and 44 steps (table: 6), because conversion in fields and totals, two rate
  sources, three settings pages and five track closings are in it.
- `docs/plan/BUILD_ORDER.md`, "Changes in behaviour without any pause": part 14 brings no
  template content; its features arrive by feature keys, not by a template upgrade.
- `docs/plan/DATA_MODEL.md`: the system column `legal_entity_id` is not built (D4);
  `numbering_scheme` is not a configuration kind and `sequence_counter` is T07D's
  `record_counter_scopes` (D11); `currency` is a table in code plus `tenant.currencies`;
  `exchange_rate` is `platform.fx_rates` plus `tenant.exchange_rates` (D6, D7).
- The audit's L1 row ("convert-backfill", records §2 money): no stored value is converted or
  backfilled; the one online step creates the default entity; the frozen clauses are those of
  section 6.
- Decision 024 lists a branch among the number tokens: it waits for part 16, which owns branches
  and warehouses.
- The draft of this file (7 December 2026) is replaced: it exported entity helpers through
  `@erp/records/system` (forbidden by permissions.md §6.1), built a second numbering beside
  T07D's, and put the rate source inside the record store.

## Country packs re-cut (9 December 2026)

Owner decisions of 9 December 2026, afternoon, and its correction (`docs/DECISIONS.md`;
`docs/REQUIREMENTS.md` section 7): accounting and invoicing adapt to the country through **country
packs** held as data; first packs Sweden (with the EU layer) and the United States; **no generic
fallback pack and no tax rate typed by a tenant**: rates come only from a pack (maintained by staff,
tested) or from the tax provider (US). An entity in a country without a pack gets no accounting and no
invoicing until a pack exists, and the workspace says so. The full list of changed and new tracks is in
`autobuild/designs/recut-country-packs.md`. This part gains four tracks:

| Track | What it builds | Needs | Steps | Numbers | Spec |
| --- | --- | --- | ---: | --- | --- |
| T14C | `@erp/country-packs`: the pack format, vocabulary, validator, JSON Schema, registry with layers, lookups, tax-report arithmetic, fixture packs | none (T14P, T15T merged) | 10 | none | `autobuild/archive/T14C/SPEC.md` |
| T14S | The Sweden pack and the EU layer (data) | T14C | 9 | none | `autobuild/archive/T14S/SPEC.md` |
| T14U | The United States pack (data) | T14C | 9 | none | `autobuild/archive/T14U/SPEC.md` |
| T14K | Packs in a workspace: the applied-pack table, `requirePack`, appliers, four procedures | T14E, T14C | 11 | tenant `1420` | `autobuild/archive/T14K/SPEC.md` |

T14P, T14R (merged), T14E (running), T14F and T14N do not change. T14E continues as it is: the default
entity it creates has no country and so no pack until an admin sets the country (P1).

**P1. The pack follows the entity's country.** `packFor(entity.country)`; the workspace pack is the
default entity's. No separate pack choice per tenant, because a country's law does not change with the
tenant; once a pack is applied the entity's country is fixed (T14K adds the rule to
`money.entities.update`). Rejected: a generic fallback pack (owner correction: it would mean typed tax
rates). An entity without a country answers `entity_country_missing`; a country without a pack
`no_country_pack`. "The provider covers it" alone is not enough in this build: a pack also brings the
chart, the legal mentions and the numbering rule, so a country the provider covers gets a small pack
(data and tests only) whose engine is `provider`.

**P2. Packs ship with the code; tenants keep only choices.** A pack is reviewed data in
`packages/country-packs/packs/<id>/`, changed by a commit with its tests and a new `version`. Nothing of
a pack is copied into tenant tables except what an applier installs as the tenant's own starting rows
(accounts of the chart, the tax settings row, the tax-account map), which the tenant may then extend.
Rates are read live from the pack by day, so a rate change takes effect on its `validFrom` day with no
tenant write; posted documents keep the code and rate they used. Rejected: packs in a database table
edited by staff (no review, no tests, and staff screens wait for mockups).

**P3. The format** (`packages/country-packs/src/format.ts`, `PACK_FORMAT = 1`):

```ts
interface CountryPack {
  format: 1;
  id: string;                     // ^[a-z]{2}$ for a country (its ISO code in lower case), 'eu' for the layer
  kind: 'country' | 'layer';
  extends?: string[];             // layer ids, merged in order; the pack's own values win
  countries: string[];            // ISO 3166-1 alpha-2; exactly one for a country pack
  version: string;                // ^\d{4}-\d{2}-\d{2}(\.\d{1,3})?$, raised at every data change
  checkedOn: string;              // the day the facts were last checked
  name: LanguageMap;
  sources: { topic: string; source: string; url?: string; readOn: string; note?: string }[];
  locale?: { language: string; numberLocale: string; dateFormat: 'YYYY-MM-DD' | 'MM/DD/YYYY' | 'DD/MM/YYYY' | 'DD.MM.YYYY';
             currency: string; timeZone: string; weekStart: 1 | 7 };
  fiscalYear?: { defaultStartMonth: number; allowedStartMonths: number[] };
  tax?: TaxSection; chart?: ChartSection; reports?: ReportDef[]; invoice?: InvoiceSection;
  einvoice?: { formats: string[]; default: string | null };   // EINVOICE_FORMATS
  exports?: string[];                                          // EXPORT_FORMATS
}
interface TaxSection {
  regime: 'eu_vat' | 'us_sales_tax'; engine: 'pack' | 'provider'; provider?: 'stripe_tax';
  codes: PackTaxCode[];
  foreign?: { country: string; rateClass: RateClass; rates: DatedRate[] }[];   // layer: other states, for OSS
  registrationSchemes: ('vat' | 'oss' | 'us_sales_tax')[];
  exemptions?: { id: string; exemptionCode: string; text: LanguageMap; categories: TaxCategory[] }[];
  taxClasses?: { id: string; label: LanguageMap; supply: 'goods' | 'services'; providerTaxCode?: string }[];
  defaults: { sales: string; purchases?: string; taxClassGoods?: string; taxClassServices?: string };
  regions?: { code: string; name: string; salesTax: boolean }[];
  nexus?: NexusRule[];
}
interface PackTaxCode { code: string; name: LanguageMap; category: TaxCategory; rateClass: RateClass;
  appliesTo: 'sales' | 'purchases' | 'both'; exemptionCode?: string; exemptionText?: LanguageMap;
  purchaseKind?: PurchaseKind; rates?: DatedRate[] }            // no rates for a provider engine
interface DatedRate { validFrom: string; rate: string }         // percent, decimal text, at most 4 decimals
interface NexusRule { region: string; validFrom: string; salesThreshold: number | null;  // USD minor units
  transactionThreshold: number | null; combine: 'or' | 'and';
  period: 'current_or_previous_calendar_year' | 'previous_calendar_year' | 'rolling_12_months' | 'previous_four_quarters';
  measure: 'gross' | 'retail' | 'taxable' }
interface ChartSection { id: string; name: LanguageMap;
  accounts: { number: string; name: LanguageMap; kind: AccountKind; reportLine: string; sruCode?: string; taxCode?: string }[];
  roles: Record<string, string>;                                // role key -> account number
  taxAccounts: Record<string, { output?: string; input?: string; reverseOutput?: string; reverseInput?: string }>;
  reportLabels?: Record<string, LanguageMap>; statementLayout: 'by_nature' | 'by_function';
  classReportLines?: { prefix: string; kind: AccountKind; reportLine: string }[] }
type ReportDef =
  | { id: string; kind: 'tax_return'; name: LanguageMap; periods: ('month' | 'quarter' | 'year')[];
      rounding: 'whole_units_toward_zero' | 'minor_units'; boxes: BoxDef[] }
  | { id: string; kind: 'ec_sales_list'; name: LanguageMap }
  | { id: string; kind: 'jurisdiction_summary'; name: LanguageMap; periods: ('month' | 'quarter' | 'year')[] }
  | { id: string; kind: 'vendor_1099'; name: LanguageMap; form: 'nec';
      thresholds: { validFrom: string; amount: number }[]; excludeMethods: string[] };
type BoxDef = { box: string; label: LanguageMap; sign: 'credit' | 'debit'; sum: FigureSelector[] }
            | { box: string; label: LanguageMap; formula: { add: string[]; subtract: string[] } };
interface FigureSelector { role: VatRole; categories?: TaxCategory[]; rateClasses?: RateClass[];
  purchaseKinds?: (PurchaseKind | 'none')[] }
interface InvoiceSection {
  numbering: { gapFree: boolean; perEntity: boolean; perFiscalYear: boolean; suggestedPattern: string;
               creditNotes: 'same_series' | 'own_series' };
  legalMentions: { id: string; when: Condition; text: LanguageMap }[];
  requiredSellerFields: ('vatNumber' | 'registrationNumber' | 'legalName' | 'address')[];
  requiredBuyerFields: { when: Condition; fields: ('vatNumber' | 'address' | 'region' | 'postalCode')[] }[];
}
type Condition = { all: Condition[] } | { any: Condition[] } | { not: Condition }
  | { fact: 'categories' | 'reasons'; has: string } | { fact: 'kind' | 'sellerCountry'; eq: string }
  | { fact: 'buyerBusiness' | 'buyerEu' | 'foreignCurrency' | 'sellerFTax'; eq: boolean };
interface PackFacts { categories: string[]; reasons: string[]; kind: 'invoice' | 'credit_note';
  sellerCountry: string; buyerBusiness: boolean; buyerEu: boolean; foreignCurrency: boolean; sellerFTax: boolean }
```

`TaxCategory`, `RateClass` come from `@erp/tax`; `AccountKind`, report line keys, role keys, `VatRole`,
`PurchaseKind`, the format, export and token lists from `src/vocabulary.ts`. Data files are JSON imported
with `with { type: 'json' }`; if a tool refuses, `.ts` files holding one `export default` literal (T14CS01
decides and tests the form). Layers merge: codes by `code`, reports by `id`, mentions by `id`, the pack's
own entry winning; `foreign` only from layers.

*Validation* (`validatePack`, issue codes): `format`, `id_shape`, `country`, `currency`, `time_zone`,
`day`, `month`, `rate`, `rate_order`, `rate_category` (non-zero rate outside `S`, `L`), `missing_rates`
(pack engine), `provider_rates` (provider engine), `duplicate`, `unknown_category`, `unknown_rate_class`,
`exemption_required`, `unknown_exemption`, `unknown_kind`, `unknown_report_line`, `kind_report_line`,
`unknown_role`, `role_unmapped`, `unknown_account`, `unknown_tax_code`, `unknown_box`, `box_cycle`,
`unknown_fact`, `unknown_format`, `unknown_export`, `pattern`, `unknown_region`, `layer_unknown`,
`layer_cycle`, `not_plain_data`. A registry refuses a pack with any issue, two packs for one country, and
a layer answered by `packFor`.

**P4. Lookups** (`src/lookups.ts`, all pure): `taxCodesOn(pack, day, appliesTo?)` →
`(TaxCodeInfo & { packId; packVersion; purchaseKind?; providerRated: boolean })[]` with `id` =
`<packId>:<code>` and `rate` the rate valid on `day` (`'0'` for a provider-rated code, flagged);
`findTaxCode(pack, day)` → the `find` of `determineTax` (the own country's codes; for another country of
the layer a code synthesized from `foreign`: `code` `OSS_<CC>_<RATECLASS>`, category `S`); `rateOn(code,
day)`; `legalMentions(pack, facts)`; `nexusRule(pack, region, day)`; `reportOf(pack, idOrKind)`;
`form1099Threshold(pack, year)` (the threshold valid on 31 December of `year`); `defaultsOf(pack)` →
`{ currency, timeZone, fiscalYearStartMonth, locale }`.

**P5. Tax-report arithmetic.** `evaluateTaxReport(def, figures, currency)`: `figures` are
`TaxFigure { taxCode; category; rateClass; purchaseKind: string | null; role: VatRole; amount }` (signed,
debit positive, minor units). A sum box adds the figures its selectors match, negated when `sign` is
`credit`; with `whole_units_toward_zero` each box is truncated toward zero to whole units of the currency
(`currencyDigits`); a formula box adds and subtracts the already-rounded boxes, in dependency order;
answers `{ box, label, amount }[]` in definition order. This replaces `swedishVatBoxes` of T18P.

**P6. Sweden and the EU layer** (T14S): the EU layer holds the member states, `foreign` rates per rate
class, the mentions `eu-reverse-charge` (`{ fact: 'reasons', has: 'reverse_charge' }`),
`eu-intra-goods` (`intra_eu_goods`), `eu-export` (`export`), and the `ec-sales-list` report. Sweden
holds the codes of `starterCodes('SE')` and the fourteen purchase codes of part 17 D16 with their kinds,
the exemption options (`VATEX-EU-132` for exempt health and education services, `VATEX-EU-AE`,
`VATEX-EU-IC`, `VATEX-EU-G`, `VATEX-EU-O`, as the builder confirms in EXEMPTION_CODES), the `se-bas`
chart (part 18 D20's content, now pack data), the return `se-vat-return` (part 18 4.1 "VAT boxes" and
part 17 D24), the mentions "Godkänd för F-skatt" (`sellerFTax`) and "Omvänd betalningsskyldighet"
(reverse charge, in Swedish beside the EU text), required seller fields `vatNumber`,
`registrationNumber`, `legalName`, `address`, numbering gap-free per entity and fiscal year,
`peppol-bis-billing-3`, `sie4`. The running tracks fit: T15X writes the format the pack names, T15V's
VIES check serves the `vat` scheme and its access point the Peppol channel; nothing of theirs changes.

**P7. United States** (T14U): regime `us_sales_tax`, engine `provider` (`stripe_tax`), codes `US_ST`,
`US_EX` (exemption id `us-exempt-sale`, text "Exempt from sales tax"), `US_NT`; regions with
`salesTax`; nexus rules per state; tax classes with Stripe product tax codes (from memory:
`txcd_99999999` general tangible goods, `txcd_20030000` general services, `txcd_10000000` electronically
supplied services, `txcd_10103000` software as a service, `txcd_10201000` digital goods; the builder
checks them); reports `us-sales-tax-due` and `us-1099-nec`; the `us-gaap-starter` chart (by function,
gross profit shown); no e-invoice format, no export; fiscal year from any month (T14P's `fiscalYearOf`
and T14E's `fiscal_year_start_month` already cover it: no new work).

**P8. Stand-ins and `docs/HUMAN_TODO.md` lines.** No account is needed for the packs. Lines: (T14S) a
Swedish accountant checks the `se-bas` chart, the SKV 4700 boxes and the legal mentions; the BAS terms
of use are read; (T14U) a US accountant checks the chart, the nexus table (each state's current
threshold) and the 1099-NEC threshold for the current year; each line names the pack file and the
`checkedOn` day. Where a source could not be read, the step keeps the value and its `sources` entry says
`note: 'from memory'`.

**P9. Adding a country** (`docs/HOWTO.md`, "Add a country pack"): create `packs/<cc>/` with the sections
the country needs, list sources, run `pnpm test packages/country-packs` until `validatePack` is clean,
add one registry line and a test file `test/packs/<cc>.test.ts` (rates on change days, every role
mapped, the return's boxes on hand-computed cases), raise nothing else. A country whose tax regime is not
`eu_vat` or `us_sales_tax` needs a regime added once in `@erp/tax` (`determineSaleTax`), or the provider
engine.

**P10. Packs in a workspace** (T14K). `1420_money_country_packs.sql`: `tenant.country_pack_entities`
(`tenant_id uuid not null`, `legal_entity_id uuid not null`, `pack_id text not null` check
`^[a-z]{2}$`, `pack_version text not null`, `parts jsonb not null default '{}'` check object (part →
version applied), `applied_at timestamptz not null default now()`, `applied_by uuid`, `version integer
not null default 1`; primary key `(tenant_id, legal_entity_id)`; `tenant_fn.protect`; `revoke delete`).
`packages/server/src/packs/`: `packRegistry()`, `usePackRegistryForTests(registry | null)`,
`entityPack(db, entityId)`, `requirePack(ctx, entityId, area: 'invoicing' | 'accounting' |
'purchasing')`, `definePackApplier({ part: string, apply(tx, ctx, entity, pack): Promise<void> })`,
`packAppliers()`. Procedures (group `money`, feature `money.packs`):

| Procedure | Who, effect | Input | Output |
| --- | --- | --- | --- |
| `money.packs.list` | member, read | `{}` | `{ packs: { id, name, countries, version, regime, engine }[] }` |
| `money.packs.status` | member, read | `{ legalEntityId? }` | `{ legalEntityId, country, packId \| null, status: 'ready' \| 'not_applied' \| 'outdated' \| 'no_pack' \| 'no_country', applied: { version, parts, appliedAt } \| null, latestVersion \| null }` |
| `money.packs.defaults` | member, read | `{ country }` | `{ packId \| null, currency, timeZone, fiscalYearStartMonth, allowedStartMonths, locale }` |
| `money.packs.apply` | admin, change | `{ legalEntityId, expectedVersion? }` | the row |

`apply` runs every registered applier in order of registration inside one `commitChange`, then upserts
the row; an applier error rolls everything back.

**P11. Isolation.** New tenant table protected as every other; K1: another tenant's entity id is
`NOT_FOUND` in all four procedures; the row of tenant A is invisible to B; appliers receive only the
caller's transaction. K2: `apply` needs `customize`. The reviewer examines that `packRegistry()` holds no
tenant data (it is code), and that no applier writes outside `commitChange`.

**P12. Interfaces for later parts.** `@erp/country-packs` (P3 to P5) and `@erp/server`'s `requirePack`,
`entityPack`, `definePackApplier`; error codes `no_country_pack`, `entity_country_missing`,
`pack_not_applied`, `not_in_pack`. Parts 15, 17 and 18 call `requirePack` before any document or entry
of an entity and read codes, rates, charts and reports only from the pack.

**Corrections.** `autobuild/tracks.json` gains T14C, T14S, T14U, T14K (part 14, priority 2, prepared;
needs as the table above); the chain session adds them (this design does not edit it). Section 10
"Tax (T14E)": part 15 now reads tax codes from the pack, not from tenant tables (part 15's re-cut
section). T14N stays as it is: the packs' suggested patterns use its tokens, and gap-free numbering is
part 15's.
