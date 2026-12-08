# Design of part 14: money foundations

Part 14 of `docs/plan/BUILD_ORDER.md`, work group L1 of `docs/plan/ROADMAP.md`. One track,
T14 (`autobuild/specs/T14/SPEC.md`). Migrations and online steps use the numbers `1400` to
`1499`. Requirement ids are `Q14.<n>`, step ids `T14S01` and so on.

Words used below. A **legal entity** is one company of a tenant: it has its own name, country,
tax number and base currency. A **base currency** is the currency an entity keeps its books
in. **Minor units** are the smallest unit of a currency (cents for USD, öre for SEK, whole
yen for JPY). A **rate** says how many units of one currency one unit of another is worth on
a day. A **reference rate** is a rate published by a central bank, here the European Central
Bank (ECB). A **number scheme** is the pattern a document number is built from, with a
counter behind it. A **scope** is the part of a counter's key that says which entity and
which period it counts for.

## 1. What this part delivers

A tenant can hold several legal entities, each with a base currency, a fiscal year start and a
time zone; every tenant has one default entity. Records can point at an entity through a new
field type, `legalEntity`. Money values keep their shape (whole minor units plus a currency
code); what is new is a currency list per tenant, daily ECB reference rates stored once for
all tenants, manual rates per tenant that win over the reference rates, one conversion
function used in the browser and on the server, conversion of money totals to one currency,
and a converted amount next to a foreign-currency value. Automatic numbers (track T03) grow
into number schemes: a pattern with year, month, fiscal year and entity, a counter per
entity and period, and a mode in which the number is taken later by a posting step.
Everything is behind three feature keys that start off.

What stays out:

- Tax codes, tax rates, tax rules, further tax registrations, VIES checks, e-invoicing, fiscal
  calendars, period locks, the document lifecycle (draft, posted, void) and the gap-free
  promise: all L2 (part 15). This part only makes them possible (section 10).
- Customers, suppliers, products, the ledger: modules (parts 15 to 18).
- A paid rate provider. The provider interface has room for one (D7).
- Converting each row at the rate of its own date. Totals convert with one rate per currency
  (D9); documents of parts 15 to 18 store their own rate and base amounts.
- A `{branch}` token in number patterns: no branch or warehouse exists before part 16.
- Intercompany postings, consolidation, revaluation of open items: part 18.
- A finance grant and a per-user list of allowed entities: F10 (D13).

## 2. Design decisions

**D1. One track, built in sequence.** The work is about twenty small steps (section 11). It
was not cut into parallel tracks: entities, the `legalEntity` type, number schemes and
conversion all edit `packages/records/src/contract.ts`, `packages/records/src/store/write.ts`,
`packages/records/src/model/schema.ts`, `packages/config/src/format/schema.ts`,
`packages/blocks/src/fields/` and `packages/builder/src/schema-editor/FieldForm.tsx`, and
number schemes need entities (the `{entity}` token and the scope). Rejected: a track for
rates beside a track for entities and numbers; the rates work is seven steps, shares the API
contract file, the settings routes and the money module with the rest, and would need its own
integration, acceptance and document steps for little gain.

**D2. No new package.** `tools/checks/layout.mjs` pins two apps and fourteen packages. The
pure code (currency table, conversion, pattern, fiscal year) lives in
`packages/records/src/money/` and is exported as `@erp/records/money`; it imports nothing
from Node and nothing from the store, so the browser bundle can use it. SQL helpers live in
`packages/records/src/store/`. Management code, the rate source and the ECB fetch live in
`packages/server/src/money/`. Rejected: a package `@erp/money` (edits a shared check and the
import rules of every package for about 600 lines of pure code).

**D3. Legal entities are a tenant table, not a record type and not a configuration object.**
Decision 024 makes legal entities a primitive of the platform. `tenant.legal_entities` is a
plain tenant table written through `commitChange`. Rejected: a record type (a template could
change or hide its fields, and the store would have to read records to validate records);
a configuration object (entities are data that changes without a publish, and a draft would
then hold company data).

**D4. Records point at an entity through a field type, not a system column.**
`docs/plan/DATA_MODEL.md` plans a system column `legal_entity_id` on `tenant.records`. Today
there is one `records` table and the typed tables `rt_*`; track T02B replaces how tables are
named and T03 (its D2) adds no column to them for that reason. This part follows T03: a
seventeenth field type `legalEntity` (after T03's sixteen) whose value is the entity's id.
A type that needs an entity declares such a field; in a typed table the field is an ordinary
`uuid` column, which is what the document mixin of L2 needs (`column: 'legal_entity_id'`).
No existing record changes and nothing is backfilled. Rejected: a system column (a migration
on the largest table, for a value most CRM types never use).

**D5. Every tenant gets one default entity.** New tenants get it in provisioning; existing
tenants get it from online step `1400_money_default_entity`. Its name is the workspace name,
its code `MAIN`, its base currency `USD`. `USD` is the constant `DEFAULT_CURRENCY` of
`packages/blocks/src/fields/FieldInput.tsx`, the only currency a form can enter today, so no
amount changes its meaning and nothing changes on screen until a feature key is on and an
admin edits the entity. Rejected: guessing the currency from a country (signup does not ask
for one; section 8 has the owner line).

**D6. Currencies are a table in code; the tenant stores only which ones it uses.**
`CURRENCIES` in `packages/records/src/money/currencies.ts` lists the active ISO 4217 codes
with their number of minor digits. A test proves that the digits equal what `Intl` of Node 22
answers for every code, because stored amounts were written with that answer
(`minorDigits` in `packages/blocks/src/fields/format.ts`); where the two differ, Node's value
is kept and the difference is listed in a comment. Money values keep accepting any code of
three capital letters (`docs/contracts/records.md` §2.2 is untouched), so no stored value
becomes invalid. `tenant.currencies` holds the codes a tenant switched on for its pickers.
Currency names come from `Intl.DisplayNames`, so no catalog text per currency is needed.
Rejected: a `currency` table per tenant with names and digits (DATA_MODEL): digits must not
differ between tenants, and copying 155 rows into every tenant gives nothing.

**D7. Reference rates are stored once, in the platform schema; manual rates per tenant.**
Decision 024 decides ECB first, manual entry always possible, a paid provider later. DATA_MODEL
keeps all rates per tenant. Copying about 30 rates per working day into every tenant would
write millions of equal rows, so the design splits the table: `platform.fx_rates` holds what a
provider published (public data, the same for everyone), `tenant.exchange_rates` holds what a
tenant entered. They are never joined in SQL (project rule): the server reads the reference
rates through a platform function and the manual rates through the tenant connection, and
combines them in code. The ECB publishes rates against the euro only; a rate between two
other currencies goes through the euro with the rates of one day. Rejected: per-tenant copies
(volume, and a fetch job per tenant); calling the ECB at read time (an outage would stop
totals).

**D8. Which rate applies.** One rule, in `rateOn` (4.3): among the tenant's manual rate for
the pair, its manual rate for the reversed pair, and the reference rate, the one with the
latest day not after the asked day wins; on the same day the manual rate wins. This is
decision 024's "manual entry per date overrides any provider". A manual rate is used directly
or reversed, never chained through a third currency. A **rate type** is a name for a set of
rates (`spot` is the daily rate; a tenant may keep others, for example `budget`). Rate type
`spot` mixes manual and reference rates; every other rate type is manual only. Each entity
names its rate type. A rate older than seven days is still used and marked `stale`.

**D9. Totals convert after the sums, with one rate per currency.** The store already sums
money per currency in SQL (`packages/records/src/store/totals.ts`). With the new member
`convert` it converts those per-currency sums in code, with the rates of one day, and adds
them up. Without `convert` the store runs exactly the statements it runs today, so K3 does not
move (the grouped total sits at 850 to 935 ms against a limit of 1,000 ms). No rate enters
SQL. A currency without a rate stays in the result unconverted and is named, so nothing is
dropped silently. Rejected: joining a rate table in the totals statement (crosses the
platform and tenant schemas, and slows the statement that is closest to its limit);
converting each row at its own date (needs a date per type and a rate per row; documents
store their base amounts instead, section 10).

**D10. Arithmetic is exact and the same everywhere.** Rates are decimal strings with at most
twelve digits after the point (`numeric(24,12)` in the database). `convertAmount` works in
`BigInt`: `amount × rate × 10^(digits of the target − digits of the source)`, rounded half
away from zero (the rounding §6.7 already uses for averages). The one function runs in the
browser and on the server, and a table of fixed cases is run in both. Rejected: floating
point (results differ by a minor unit between machines).

**D11. Number schemes extend T03's field option; they are not a new configuration kind.**
DATA_MODEL names a configuration kind `numbering_scheme`. T03 built numbering as the option
`autoNumber` on a `text` field with a counter row per field. This part adds optional members
to that option (pattern, entity field, date field, reset, shared series, start, assign) and a
second counter table with a wider key. A field with none of the new members keeps T03's path
and T03's table untouched. Rejected: a new object kind (T04 is rewriting the configuration
format at the same time, and a scheme that lives apart from its field needs its own editor,
references and upgrade rules); widening T03's table (its primary key cannot change without a
rewrite, and T03 owns it).

**D12. Counters are rows, taken inside the writing transaction.** `takeNumber` is one
statement (`insert ... on conflict do update ... returning`) on `tenant.number_counters`. The
row lock makes concurrent writers of one scope wait for each other, and a write that fails
gives its number back because the whole transaction rolls back. So a number is used only by a
record that was saved. That is what part 15 needs for gap-free numbering; the promise itself
(no deleting a numbered document, checks, reports) is L2. Counter rows are never deleted and
`next_value` is only raised (no `DELETE` grant; the raise procedure refuses a lower value).
Rejected: database sequences (not per tenant, not transactional, T03 D11).

**D13. No new grant key; management needs `customize`.** T04 pins the whole grants object in
frozen fixtures, so one more key changes frozen permission and configuration files for every
track. Entities, rates and counters are company settings like members and the domain, and
those use `customize` today. Reading entity names, the currency list and rates is open to
every member (a company name printed on every invoice is not a secret). Limiting which
records a member sees per entity is done with ordinary rule conditions on the `legalEntity`
field (`{ op: 'in', left: <field>, right: [<ids>] }`). Rejected: a `finance` grant now (part
15 or F10 can add it once roles have their second pass).

**D14. Feature keys gate procedures and editors, not stored behaviour.** As T03 did for
`attachment`: the builder offers the `legalEntity` type and the scheme options only with the
key, the `money.*` procedures answer `NOT_FOUND` without it, and totals refuse `convert`
without it. The record store itself applies whatever the published schema says, because a
template upgrade (part 10) may bring such a field to a tenant, and a record store that
ignored half of a published schema would be worse than one feature used unpaid.

**D15. The ECB fetch is a platform-wide task in the cron sweep.** T02A's design keeps "work
that must see all tenants at once" in `packages/server/src/cron.ts`. The fetch is one task
for the whole installation, so it is a `CronJob` that ignores the tenant it is called for and
is guarded by the job cursor `money.rates.fetch`. It runs as the client role, like
`usage_add`, so the platform function that stores rates checks its input hard (3.1).
Rejected: a job per tenant through `defineSchedule` (the same download once per tenant).

Where the code differs from what the plan documents assumed: `legal_entity_id` as a system
column (D4), `numbering_scheme` as a configuration kind (D11), `currency` and `exchange_rate`
as per-tenant tables (D6, D7), `sequence_counter` (it is `tenant.number_counters`, beside
T03's `tenant.record_counters`).

## 3. Data

All migrations are additive. Numbers are unique across the two folders, as T01A did.

### 3.1 Platform: `packages/db/migrations/platform/1400_money_fx_rates.sql`

Table `platform.fx_rates`:

| Column | Type | Notes |
| --- | --- | --- |
| `provider` | `text not null` | check `provider in ('ecb')` |
| `day` | `date not null` | the day the provider published the rate for |
| `base` | `text not null` | check `base ~ '^[A-Z]{3}$'`; `EUR` for `ecb` |
| `currency` | `text not null` | check `currency ~ '^[A-Z]{3}$'` and `currency <> base` |
| `rate` | `numeric(24,12) not null` | check `rate > 0`; 1 `base` = `rate` `currency` |
| `fetched_at` | `timestamptz not null default now()` | |

Primary key `(provider, day, currency)`. No grant to `erp_client` or `erp_admin` on the table.

Functions, `security definer`, `set search_path = pg_catalog, platform`, `EXECUTE` granted to
`erp_client` and `erp_admin`:

- `platform_api.fx_rates_put(p_provider text, p_batch jsonb) returns integer`. `p_batch` is an
  array of `{ "day": "YYYY-MM-DD", "currency": "USD", "rate": "1.0876" }`. The base is fixed
  inside the function per provider (`ecb`: `EUR`). The whole batch is refused with
  `INVALID_BATCH` (the code `usage_add` uses) when: the provider is unknown; the batch is not
  an array or has more than 5,000 items; an item has a malformed day, currency or rate; a day
  is after `current_date`, is a Saturday or Sunday, or is more than 120 days back; a rate is
  not above 0; a rate differs by more than 50 % from the latest stored rate of the same
  provider and currency on an earlier day that is at most 10 days older. Rows are inserted
  with `on conflict do nothing`; the function returns the number inserted. It never updates
  and never deletes, so a stored rate cannot be changed through it.
- `platform_api.fx_rates_on(p_provider text, p_day date) returns table (day date, base text,
  currency text, rate numeric)`: the rows of the latest stored day not after `p_day`; no row
  when nothing is stored.

`PlatformApi` (`packages/db/src/contract.ts`, `platform-api.ts`) gains
`fx_rates_put(provider: string, batch: { day: string; currency: string; rate: string }[]): Promise<number>`
and `fx_rates_on(provider: string, day: string): Promise<{ day: string; base: string; currency: string; rate: string }[]>`
(rates as strings, never as JavaScript numbers). `packages/db/test/client-role.extras.json`
gains `"EXECUTE on platform_api.fx_rates_put"` and `"EXECUTE on platform_api.fx_rates_on"`.
`docs/contracts/tenancy.md` §3 is not edited (later functions were added the same way).

History older than 120 days, and a correction of a wrong stored day, are written by the
migrator role with `tools/fx/load.ts` (4.6), not through the function.

### 3.2 Tenant tables

Each has `tenant_id uuid not null` first in its primary key and
`select tenant_fn.protect('<table>')` in its migration. `tenant_fn.purge_tenant` and the staff
export read the table list from the catalog, so neither changes. Each table gets a Drizzle
description in `packages/db/src/schema/tenant.ts`, a row factory in
`packages/db/test/tenant-rows.ts` and its grant line in `client-role.extras.json`.

**`packages/db/migrations/tenant/1410_money_legal_entities.sql`**: `tenant.legal_entities`

| Column | Type | Notes |
| --- | --- | --- |
| `tenant_id` | `uuid not null` | |
| `id` | `uuid not null` | from `newId()` |
| `code` | `text not null` | check `code ~ '^[A-Z0-9]{1,8}$'`; the `{entity}` token |
| `name` | `text not null` | 1 to 120 characters |
| `legal_name` | `text not null default ''` | |
| `country` | `text` | check `country ~ '^[A-Z]{2}$'` (ISO 3166-1); null when not set |
| `registration_number` | `text not null default ''` | company registration number |
| `vat_number` | `text not null default ''` | home-country tax number; shape checked only |
| `address` | `jsonb not null default '{}'` | `{ line1?, line2?, postalCode?, city?, region? }`, strings of at most 200 characters |
| `base_currency` | `text not null` | check `base_currency ~ '^[A-Z]{3}$'` |
| `rate_type` | `text not null default 'spot'` | check `rate_type ~ '^[a-z][a-z0-9_]{0,19}$'` |
| `fiscal_year_start_month` | `smallint not null default 1` | check between 1 and 12 |
| `time_zone` | `text not null default 'UTC'` | IANA name, checked in code |
| `is_default` | `boolean not null default false` | |
| `archived_at` | `timestamptz` | |
| `currency_locked_at` | `timestamptz` | set by `lockEntityCurrency` (section 10) |
| `version` | `integer not null default 1` | for optimistic saves |
| `created_at`, `updated_at` | `timestamptz not null default now()` | UTC |

Primary key `(tenant_id, id)`. Unique `legal_entities_code_key (tenant_id, code)`. Unique
partial index `legal_entities_default_idx on (tenant_id) where is_default`. Check
`not (is_default and archived_at is not null)`. Grants: `SELECT, INSERT, UPDATE` for
`erp_client` and `erp_admin`; the migration revokes `DELETE` (an entity is archived, never
deleted, so ids in records and numbers always resolve).

**`1411_money_currencies.sql`**: `tenant.currencies`: `tenant_id`, `code text not null` (check
three capital letters), `position integer not null default 0`,
`created_at timestamptz not null default now()`. Primary key `(tenant_id, code)`. Default
grants.

**`1412_money_exchange_rates.sql`**: `tenant.exchange_rates`

| Column | Type | Notes |
| --- | --- | --- |
| `tenant_id` | `uuid not null` | |
| `rate_type` | `text not null` | same check as on the entity |
| `base` | `text not null` | three capital letters |
| `quote` | `text not null` | three capital letters, check `quote <> base` |
| `day` | `date not null` | |
| `rate` | `numeric(24,12) not null` | check `rate > 0`; 1 `base` = `rate` `quote` |
| `note` | `text not null default ''` | at most 200 characters |
| `created_by` | `uuid` | the member who entered it |
| `created_at`, `updated_at` | `timestamptz not null default now()` | |

Primary key `(tenant_id, rate_type, base, quote, day)`; it serves the lookup "latest day not
after D" for a pair and for the reversed pair, so no further index. Default grants.

**`1413_money_number_counters.sql`**: `tenant.number_counters`: `tenant_id`,
`series text not null`, `scope text not null default ''`,
`next_value bigint not null` (check `next_value >= 1`),
`updated_at timestamptz not null default now()`. Primary key `(tenant_id, series, scope)`.
Grants `SELECT, INSERT, UPDATE`; `DELETE` revoked. `series` is `f:<field id>` or
`s:<series key>`; `scope` is built by `scopeOf` (4.4).

### 3.3 Online step and existing data

`packages/db/online/1400_money_default_entity.ts` calls `tools/money/default-entities.ts`
(the pattern of `0002_search_index.ts`). For every tenant (`ctx.forEachTenant`) it calls
`ensureDefaultEntity` (4.2): when the tenant has no row with `is_default`, one `commitChange`
inserts the default entity (name: the organization's name, read by a new
`organizationName(tenantId)` beside `organizationExists` in
`packages/server/src/billing/store.ts`; `Company` when there is none; code `MAIN`; base
currency `USD`; actor `{ userId: null, staffId: null, requestId }`). Stopping and starting it
again continues after the last finished tenant; a tenant that has a default entity is left
alone.

What happens to existing data: no record, field or configuration changes. Stored money values
keep amount and currency. Existing `autoNumber` fields keep their counters in
`tenant.record_counters`. Between the deployment and the end of the online step a tenant may
have no default entity; the code treats that as "no entity" (money inputs fall back to
`DEFAULT_CURRENCY`, a required `legalEntity` field without a value is reported as `required`).

## 4. Server, API and client

### 4.1 Field type `legalEntity` and the money module

`packages/records/src/contract.ts`: `FIELD_TYPE_KEYS` gains `legalEntity`;
`FIELD_TYPES.legalEntity = info('uuid', 'id', ID_OPS, 'g')` (the row of `user`: stored as a
UUID, operators `eq`, `ne`, `in`, groupable, not sortable, not searchable, not totalable).
Value rule (`model/values.ts`): a lower-case UUID string, otherwise `invalid_value` as for
`user`. Schema rules (`model/schema.ts`): no option applies to it.

`packages/records/src/money/` (export `./money` in `packages/records/package.json`):

| File | Exports |
| --- | --- |
| `currencies.ts` | `CURRENCIES: Readonly<Record<string, { digits: 0 \| 2 \| 3 \| 4 }>>`; `isCurrency(code): boolean`; `currencyDigits(code): number` (2 for a code not in the table) |
| `rates.ts` | `type Rate = string`; `RATE_SCALE = 12`; `isRate(text): boolean` (digits, optional point, at most 12 fraction digits, above 0, below 10^12); `invertRate(rate): Rate`; `crossRate(fromPerBase, toPerBase): Rate` (= `toPerBase / fromPerBase`); `pickRate(candidates, day)` (the rule of D8) |
| `convert.ts` | `roundHalfAway(n: bigint, d: bigint): bigint`; `convertAmount(amount: number, from: string, to: string, rate: Rate): number` (throws `RangeError` when the result is not a safe integer) |
| `fiscal.ts` | `fiscalYearOf(startMonth: number, day: string): { label: number; start: string; end: string }`; `localDay(instant: Date, timeZone: string): string` (`YYYY-MM-DD`); `isTimeZone(name): boolean` |
| `pattern.ts` | `NumberScheme` (4.4); `isScheme(autoNumber): boolean`; `parsePattern(text)`; `schemeIssues(field, type)`; `seriesOf(fieldId, scheme): string`; `scopeOf(scheme, { entityId?, day, fiscalYearStartMonth? }): string`; `formatNumber(scheme, { seq, day, entityCode?, fiscalYearStartMonth? }): string` |
| `types.ts` | `RateQuery`, `RateAnswer`, `RateSource`, `LegalEntity`, `MoneyContext` (below) |

`fiscalYearOf`: the fiscal year starts on day 1 of `startMonth`; `label` is the calendar year
in which it ends (start month 7, day `2026-08-10`: label 2027, start `2026-07-01`, end
`2027-06-30`; start month 1: the calendar year). Part 15 may replace the function's body with
its fiscal calendar; the signature stays.

`blocks`' `minorDigits` (`packages/blocks/src/fields/format.ts`) calls `currencyDigits`, so
browser and server agree whatever the browser's `Intl` data says.

### 4.2 Legal entities

`packages/records/src/store/entities.ts`, exported through `@erp/records/system`:

- `listEntities(db): Promise<LegalEntity[]>` (all, archived too, ordered by `code`),
  `getEntity(db, id)`, `defaultEntity(db)` (null when there is none).
- `ensureDefaultEntity(db, actor, { name }): Promise<LegalEntity>`: idempotent (D5, 3.3).
- `lockEntityCurrency(tx, entityId): Promise<void>`: sets `currency_locked_at = now()` when it
  is null. Nothing in this part calls it; part 15 calls it in its first posting.
- `checkEntityValues(tx, type, values, stored?)`: for every `legalEntity` field with a value
  in `values`, one `select` on `tenant.legal_entities` for all ids. An id that names no row
  of the tenant: issue `{ path: <field>, code: 'unknown_entity' }`. An archived entity that
  is newly set (create, or an update that changes the value): `archived_entity`. A value that
  stays as stored is not checked again.
- `fillDefaultEntity(tx, type, values)`: on create, a `required` `legalEntity` field without a
  value gets the id of the default entity, when there is one.

`LegalEntity` (camel case of the columns): `{ id, code, name, legalName, country: string | null,
registrationNumber, vatNumber, address, baseCurrency, rateType, fiscalYearStartMonth,
timeZone, isDefault, archivedAt: string | null, currencyLockedAt: string | null, version }`.

In `write.ts`: `create` calls `fillDefaultEntity`, then T03's `assignNumbers`, then
`validateValues`, then `checkEntityValues`; `update` calls `checkEntityValues` after
`validateValues`. Where T01B's `maintainIndex` exists, `legalEntity` joins the index types and
is stored in `v_id` like `user`.

`packages/server/src/money/entities.ts` holds the changes (each one `commitChange` on
`getTenantDb(tenantId)`, object `{ kind: 'legal_entity', id }`):

| Action | Rules | Event |
| --- | --- | --- |
| `money.entity.create` | `code` unique (else `CONFLICT`, reason `code_taken`); at most `ctx.limits['money.entities'] ?? 50` entities that are not archived (else `VALIDATION`, path `entities`, code `too_many`); currency in `CURRENCIES` (`unknown_currency`); `isTimeZone` (`invalid_time_zone`); `vatNumber` empty or 4 to 20 characters of `[A-Z0-9]` after removing spaces, dots and hyphens (`invalid_vat_number`) | `money.entity.created` `{ id }` |
| `money.entity.update` | `expectedVersion` (else `CONFLICT`, reason `version`); the rules of create; `baseCurrency` cannot change once `currency_locked_at` is set (`VALIDATION`, path `baseCurrency`, code `locked`); `code` cannot change once a row of `tenant.number_counters` has `e:<id>` in its scope (path `code`, code `locked`): two entities swapping codes would otherwise repeat a number | `money.entity.updated` `{ id }` |
| `money.entity.archive`, `money.entity.restore` | the default entity cannot be archived (path `id`, code `is_default`) | `money.entity.updated` `{ id }` |
| `money.entity.default` | the entity is not archived; the old default loses the flag in the same transaction | `money.entity.updated` `{ id }` |

Audit detail: `{ changes }` with `[old, new]` per changed column, as record writes do.

`packages/server/src/provision.ts`: `provisionRun` gains one idempotent step after the
organization exists and before the first configuration version:
`ensureDefaultEntity(db, actor, { name: signup.companyName })`.

### 4.3 Currencies and rates

`packages/server/src/money/rates.ts`:

```ts
interface RateQuery { from: string; to: string; day: string; rateType?: string } // day YYYY-MM-DD; rateType default 'spot'
interface RateAnswer { rate: Rate; day: string; source: 'same' | 'manual' | 'ecb'; stale: boolean }
interface RateSource { rateOn(q: RateQuery): Promise<RateAnswer | null> }
export function rateSourceFor(tenantId: string, deps?: { platform?: PlatformApi; now?: () => Date }): RateSource
```

`rateOn`: equal currencies give `{ rate: '1', day, source: 'same', stale: false }`. Otherwise
the candidates are: the tenant's manual row for `(rateType, from, to)` with the latest
`day <= q.day`; its manual row for `(rateType, to, from)`, reversed with `invertRate`; and,
only for `rateType` `spot`, the reference rate from `fx_rates_on('ecb', q.day)`: direct when
one side is `EUR`, otherwise `crossRate` through `EUR` with both rates of that one day.
`pickRate` takes the latest day; a manual candidate wins on equal days, the direct manual row
before the reversed one. `stale` is true when the chosen day is more than 7 days before
`q.day`. No candidate: `null`. The reference rows of one `(provider, asked day)` are cached
in the process for ten minutes; the cache key never holds a tenant and the cache never holds
manual rates. Manual rows are read through `getTenantDb` once per pair and request.

`packages/server/src/money/currencies.ts`: `usableCurrencies(db)`: the enabled codes of
`tenant.currencies` in `position` order, with the base currencies of the entities that are
not archived added in front when missing. `setCurrencies(ctx, codes)`: replaces the rows in
one `commitChange` (action `money.currencies.set`, object `{ kind: 'currencies', id: tenantId }`,
event `money.currencies.changed` `{}`); at most 50 codes, each in `CURRENCIES`
(`unknown_currency`), no duplicates (`duplicate`).

Manual rates: `setRate` upserts one row (action `money.rate.set`, object
`{ kind: 'exchange_rate', id: '<rateType>:<base>:<quote>:<day>' }`, event `money.rate.set`
`{ rateType, base, quote, day }`); `removeRate` deletes it (action `money.rate.remove`, event
`money.rate.removed`). Rules: both codes in `CURRENCIES` (`unknown_currency`), different
(`same_currency`), `isRate` (`invalid_rate`), a real day between `1990-01-01` and
`2100-12-31` (`invalid_day`), rate type matching the column check (`invalid_rate_type`).
Future days are allowed (budget rates).

### 4.4 Number schemes

`FieldDef.autoNumber` (`packages/records/src/contract.ts`) and its strict object in
`packages/config/src/format/schema.ts` gain optional members:

```ts
autoNumber?: {
  prefix?: string; digits?: number;                 // T03
  pattern?: string;                                 // at most 60 characters
  entityFieldId?: string;                           // a required legalEntity field of the same type
  dateFieldId?: string;                             // a date field of the same type
  reset?: 'never' | 'year' | 'fiscalYear' | 'month'; // default 'never'
  series?: string;                                  // ^[a-z][a-z0-9_]{0,39}$: a counter shared by several fields
  start?: number;                                   // 1 to 999,999,999; default 1
  assign?: 'create' | 'later';                      // default 'create'
}
```

A field **has a scheme** (`isScheme`) when any of the seven new members is present. The
effective pattern is `pattern`, or else `(prefix ?? '') + '{seq}'`.

Pattern: literal characters `[A-Za-z0-9 _./-]` and the tokens `{seq}` (the counter, padded
with zeros to `digits`, never cut), `{year}` (four digits), `{yy}`, `{month}` (two digits),
`{fy}` (fiscal year label, four digits), `{fyy}`, `{entity}` (the entity's `code`). Exactly
one `{seq}`.

`schemeIssues` adds these cases to the `invalid_setting` code of T03's schema rules: `pattern`
together with `prefix`; a pattern that is too long, has another character or token, or not
exactly one `{seq}`; `entityFieldId` that is not a `required` `legalEntity` field of the type;
`entityFieldId` without `{entity}` in the pattern, or `{entity}` without `entityFieldId`;
`dateFieldId` that is not a `date` field of the type; `reset: 'year'` without `{year}` or
`{yy}`; `reset: 'fiscalYear'` without `{fy}` or `{fyy}`; `reset: 'month'` without `{month}`
and a year token; `{fy}` or `{fyy}` without `entityFieldId`; `series` of the wrong shape, or
shared by fields that differ in `reset` or in having `entityFieldId`; `start` out of range.
These rules make a number unique by construction: whatever splits the counter is printed in
the number.

`packages/records/src/store/number-series.ts`, exported through `@erp/records/system`:

- `takeNumber(tx, { series, scope, start? }): Promise<number>`:
  `insert into tenant.number_counters (tenant_id, series, scope, next_value) values (..., $start + 1) on conflict (tenant_id, series, scope) do update set next_value = tenant.number_counters.next_value + 1, updated_at = now() returning next_value - 1`.
- `nextNumber(tx, { type, fieldId, entityId?, day? }): Promise<string>`: reads the scheme of
  the field, loads the entity when the scheme has `entityFieldId`, builds series and scope,
  calls `takeNumber`, returns `formatNumber(...)`. For a scheme with `reset: 'never'` whose
  counter row does not exist yet, the start is the larger of `start` and the field's
  `next_value` in T03's `tenant.record_counters` (when it has a row), so a field that moves
  from a plain number to a scheme does not repeat a number.
- `raiseCounter(tx, { series, scope, next })`: sets `next_value` when `next` is higher.

`seriesOf`: `s:<series>` when `series` is set, else `f:<field id>`. `scopeOf`: the parts that
apply, joined with `|`: `e:<entity id>` (with `entityFieldId`); then `y:<YYYY>` (`reset`
`year`), `f:<label>` (`fiscalYear`), `m:<YYYY-MM>` (`month`); the empty string when none
applies. The number's day is the value of `dateFieldId`, or else the record's creation time
as a day in the entity's `time_zone` (UTC without an entity).

In the store: T03's `assignNumbers` hands a field with a scheme to `nextNumber` and drops a
sent value as it does today. With `assign: 'later'` it assigns nothing and the field stays
locked for every user write; only `nextNumber` called by a posting step (part 15) and a
system write fill it. A number, once stored, never changes, also when the entity, the date or
the pattern changes later. T03's `fillNumbers` (job `records.number.fill`) uses `nextNumber`
for scheme fields with `assign: 'create'`, oldest record first; a record whose entity field
is empty is skipped, and `update` assigns the number in the save that leaves such a record
with an entity and an empty number field.

`packages/server/src/money/numbering.ts`: `listCounters(ctx)`: the scheme fields of the
published schema with their counter rows; `setNext` calls `raiseCounter` in one
`commitChange` (action `money.counter.raise`, object `{ kind: 'number_counter', id: '<series>|<scope>' }`,
event `money.counter.raised` `{ series, scope }`).

### 4.5 Conversion in totals

`TotalsQuery` (`packages/records/src/contract.ts`) gains
`convert?: { currency: string; day?: string; rateType?: string }` (`day` default: today in
UTC from the store's `now`; `rateType` default `spot`). `TotalsResult` gains
`conversion?: { currency: string; day: string; rates: Record<string, { rate: Rate; day: string; source: 'manual' | 'ecb'; stale: boolean }>; missing: string[] }`.
`RecordStoreDeps` gains `rates?: RateSource`.

`packages/records/src/store/convert-totals.ts`, called by `totals` only when `convert` is
set, after the rows came back:

- Checks first: `currency` not in `CURRENCIES`: `{ path: 'convert.currency', code: 'unknown_currency' }`;
  a malformed `day`: `{ path: 'convert.day', code: 'invalid_value' }`; no `deps.rates`:
  `{ path: 'convert', code: 'not_available' }`.
- It collects the currency codes of all money measures of all groups, asks `rateOn` once per
  code, and then, per group and money measure: `sum` becomes
  `[{ currency: target, amount: Σ convertAmount(sum_c) }]` followed by the entries of the
  currencies without a rate, unchanged, in code order; `avg` becomes the converted sum of the
  per-currency sums divided by the number of rows with a value in those currencies, rounded
  half away from zero, followed by the unchanged averages of the currencies without a rate.
  The per-currency row counts come from the statement; if today's statement does not return
  them for `avg`, they are selected only when `convert` is set.
- `conversion.rates` has one entry per converted currency other than the target;
  `conversion.missing` lists the codes without a rate. Number measures and `count` are
  untouched.

Without `convert` no code of this file runs and no statement changes.

API: `totalsQuerySchema` (`packages/api-contract/src/schemas/records.ts`) gains
`convert: z.strictObject({ currency: z.string().optional(), day: z.string().optional(), rateType: z.string().optional() }).optional()`;
the result schema gains `conversion`. The procedure `records.totals`
(`packages/server/src/procedures/records.ts`) fills a missing `currency` with the base
currency of the default entity. Where the request's record store is created
(`packages/server/src/context.ts` after T04), `rates: rateSourceFor(tenantId)` is passed only
when the tenant has `money.currencies`.

### 4.6 The ECB fetch

`packages/server/src/adapters/fx.ts`:

```ts
interface FxDay { day: string; rates: { currency: string; rate: string }[] }
interface FxAdapter { provider: 'ecb'; base: 'EUR'; fetchDaily(): Promise<FxDay[]>; fetchRecent(): Promise<FxDay[]>; fetchHistory(): Promise<FxDay[]> }
export function createFxAdapter(env): FxAdapter | null
```

`FX_SOURCE` chooses: `ecb` (the default when `NODE_ENV` is `production`), `fixture` (the
default otherwise: fixed rates for 30 currencies on the last five working days, from a table
in the adapter, so local work, tests and the browser suites never use the network), `off`
(`null`: nothing is fetched). The ECB adapter reads three files under `FX_ECB_URL` (default
`https://www.ecb.europa.eu/stats/eurofxref/`): `eurofxref-daily.xml`, `eurofxref-hist-90d.xml`
and `eurofxref-hist.xml`. Each holds `<Cube time="YYYY-MM-DD">` elements with
`<Cube currency="USD" rate="1.0876"/>` children, meaning 1 EUR = `rate` units. They are read
with two regular expressions, no XML package; a response that yields no day, or a day with
fewer than 20 currencies, is an error. Timeout 10 s, response at most 20 MB (the full
history), no redirect to another host. These file names and the format are written from
memory: the builder checks them against the ECB's page on the euro foreign exchange reference
rates when it can be reached, and otherwise keeps the fixture and adds the line of section 8.

`packages/server/src/money/fx-fetch.ts`: `fxFetchJob(): CronJob`, added to `jobs` in
`packages/server/src/cron.ts`. `run` ignores its tenant argument. It returns at once when
this process tried less than five minutes ago, or when the cursor `money.rates.fetch`
(`job_cursor_get`) holds an hour stamp (`YYYY-MM-DDTHH`, UTC) equal to the current hour.
Otherwise it sets the cursor, reads `fx_rates_on('ecb', today)`, calls `fetchDaily()` when the
latest stored day is at most four days back and `fetchRecent()` otherwise, and stores what it
got with `fx_rates_put`. It logs `fx.fetch` with `{ days, inserted }`. A rate of the feed
that differs from the stored rate of the same day is logged as `fx.mismatch` and not written.
A failed download is logged as `fx.fetch_failed`; the next hour tries again.

`tools/fx/load.ts`, script `fx:load` in the root `package.json`, runs with the migrator
connection: `pnpm fx:load --history` inserts the full history (`fetchHistory`, missing days
only); `pnpm fx:load --replace <YYYY-MM-DD>` replaces the rows of one day with the feed's.

### 4.7 Procedures

Contract `packages/api-contract/src/contract/money.ts` (schemas in
`packages/api-contract/src/schemas/money.ts`), server `packages/server/src/procedures/money.ts`,
both listed in the two `index.ts` files. All have scope `tenant`. Where `ProcedureMeta` has
`effect` (track T01A), "read" and "change" below set it. "Admin" means
`grant: 'customize'`.

| Procedure | Feature | Who, effect | Input | Output |
| --- | --- | --- | --- | --- |
| `money.context` | `core` | member, read | none | `MoneyContext` |
| `money.entities.list` | `money.entities` | admin, read | none | `{ entities: LegalEntity[]; limit: number }` |
| `money.entities.create` | `money.entities` | admin, change | `{ code, name, baseCurrency, legalName?, country?, registrationNumber?, vatNumber?, address?, rateType?, fiscalYearStartMonth?, timeZone? }` | `LegalEntity` |
| `money.entities.update` | `money.entities` | admin, change | `{ id, expectedVersion, patch }`, `patch` with any member of create | `LegalEntity` |
| `money.entities.setArchived` | `money.entities` | admin, change | `{ id, archived: boolean }` | `LegalEntity` |
| `money.entities.setDefault` | `money.entities` | admin, change | `{ id }` | `LegalEntity` |
| `money.currencies.list` | `money.currencies` | member, read | none | `{ enabled: string[]; usable: string[] }` |
| `money.currencies.set` | `money.currencies` | admin, change | `{ codes: string[] }` | `{ enabled: string[]; usable: string[] }` |
| `money.rates.table` | `money.currencies` | member, read | `{ base?: string; day?: string; rateType?: string }` | `{ base, day, rates: Record<string, { rate, day, source, stale }>; missing: string[] }` for the usable currencies; `base` default: the default entity's base currency |
| `money.rates.list` | `money.currencies` | admin, read | `{ rateType?, base?, quote?, from?, to?, cursor?, limit? }` (`limit` 1 to 200, default 50) | `{ rates: ManualRate[]; nextCursor: string \| null }`, newest day first |
| `money.rates.set` | `money.currencies` | admin, change | `{ rateType?, base, quote, day, rate, note? }` | `ManualRate` |
| `money.rates.remove` | `money.currencies` | admin, change | `{ rateType?, base, quote, day }` | the same four keys; `NOT_FOUND` when there is no such row |
| `money.numbering.list` | `money.numbering` | admin, read | none | `{ counters: { series, scope, nextValue, fields: { typeId, fieldId }[], sample: string }[] }` |
| `money.numbering.setNext` | `money.numbering` | admin, change | `{ series, scope, next }` | `{ series, scope, nextValue }`; `NOT_FOUND` when no scheme field of the published schema has that series; `VALIDATION` (path `next`, code `not_higher`) |

`MoneyContext`: `{ entities: { id, code, name, baseCurrency, isDefault, archived }[];
defaultEntityId: string | null; baseCurrency: string; currencies: string[];
features: { entities: boolean; currencies: boolean; numbering: boolean } }` (`baseCurrency` is
the default entity's, or `USD` when there is none; `currencies` is `usableCurrencies`).
`ManualRate`: `{ rateType, base, quote, day, rate, note, createdBy: string | null, updatedAt }`.
An id of another tenant, or an unknown id, is `NOT_FOUND`.

### 4.8 Feature keys and the limit

Added to `FEATURES` in `packages/config/src/features.ts`, in no plan, so they start off:

- `money.entities`: the `money.entities.*` procedures, the page Company, the `legalEntity`
  type in the builder.
- `money.currencies`: `money.currencies.*`, `money.rates.*`, the page Currencies, `convert`
  in totals, the block setting `convertMoney`, the converted amount beside a value.
- `money.numbering`: `money.numbering.*`, the page Numbering, the scheme options in the
  builder.

Limit key `money.entities` in the limits map (`platform.plans.limits` merged with
`platform.tenant_overrides.limits`); 50 when not set.

### 4.9 Jobs and events

No new job of `@erp/jobs`. The cron sweep gains `fxFetchJob`. Events (outbox topics):
`money.entity.created`, `money.entity.updated`, `money.currencies.changed`, `money.rate.set`,
`money.rate.removed`, `money.counter.raised`. No handler in this part.

### 4.10 Client

- **Hooks** (`packages/blocks/src/hooks.ts`): `BlockRuntime` gains the optional member
  `useMoney?(opts?: { rates?: boolean }): MoneyState`, and the exported wrapper
  `useMoney(opts?)` returns `{ status: 'ready', context: null, rates: null }` when the runtime
  has none (the pattern of `useCsv`), so the frozen `hooks.test.tsx` is untouched.
  `MoneyState`: `{ status: 'loading' | 'ready' | 'error'; context: MoneyContext | null; rates: { base: string; day: string; rates: Record<string, { rate: string; stale: boolean }> } | null }`.
  The block-level `TotalsQuery` (`packages/blocks/src/contract.ts`) gains
  `convert?: { currency?: string }`, and `TotalsState` carries `conversion` when the server
  sent it.
- **Runtime** (`packages/runtime/src/data/`): queries for `money.context` (asked the first
  time a block calls `useMoney`, kept five minutes, asked again after any `money.*` change
  made in the same browser) and `money.rates.table` (only with `rates: true` and the feature
  `money.currencies`; kept one hour). `useTotals` drops `convert` when the context says
  `features.currencies` is false. Nothing is loaded by the shell itself.
- **Field widgets** (`packages/blocks/src/fields/`):
  - `legalEntity` input: a select over the entities that are not archived, by `name`; the
    stored entity stays selectable when archived. Value: the entity's `name`; an id not in
    the context shows the catalog text for an unknown entity. `format.ts`, `printValue.ts`
    and the list block's `FilterEditor.tsx` learn the type (operators `eq`, `ne`, `in`, values
    picked from the context); group keys of this type are labelled with the name.
  - Money input: the currency of a new value is the base currency of the entity chosen in
    the form's first `legalEntity` field, else `context.baseCurrency`, else
    `DEFAULT_CURRENCY`. When `context.currencies` has more than one code, the currency is a
    select over them (plus the stored code); otherwise it stays static text as today.
  - Converted amount: with `money.currencies`, a money value whose currency differs from
    `context.baseCurrency` shows a second, smaller text "≈ amount base" in the record detail
    and under the money input (today's rate from `rates`; nothing when no rate). List cells
    do not show it.
- **Blocks**: `figure`, `chart`, `board` (`sumFieldId`) and `list` (footer) gain the setting
  `convertMoney?: boolean` (default false) in their `settings.ts`. When true the block sends
  `convert: {}` and shows one amount per money measure; currencies named in
  `conversion.missing` are shown beside it as today, and a stale rate adds the catalog text
  "rate from <day>". `docs/BLOCKS.md` gets the setting.
- **Pages** (`apps/client/src/views/settings/`, lazy routes in `apps/client/src/router.tsx`,
  entries in `shell.tsx` shown with the feature and `me.data.grants.customize`):
  `company.tsx` at `/settings/company` (list, add, edit, archive, make default; base currency
  read-only once locked), `currencies.tsx` at `/settings/currencies` (enabled currencies;
  today's rate table with its source; manual rates: list, add, remove), `numbering.tsx` at
  `/settings/numbering` (counters with a sample number; raise the next value).
- **Builder** (`packages/builder/src/schema-editor/`): `FieldForm.tsx` and `model.ts` offer
  the type `legalEntity` with `money.entities`; for a `text` field with numbering and
  `money.numbering`, a new `NumberSchemeForm.tsx` edits pattern, entity field, date field,
  reset, shared series, start and assign, shows a sample from `formatNumber`, and shows the
  catalog warning that changing reset or entity starts new counters.
- **CSV** (`packages/server/src/procedures/csv.ts`): a `legalEntity` field exports the
  entity's `code`; import accepts a code or an id of the tenant, anything else is a row error.
- **Texts**: every new text in the catalogs under `packages/i18n/locales`, keys starting with
  `money.`; logical directions only.

### 4.11 Staff-only code

None. The staff export and tenant deletion read the table list from the catalog. A staff
member switches the three keys and the limit with the override tools that exist.

## 5. Isolation, sign-in and permissions

**What changes.** Four new tenant tables. One platform table that holds public data, with
two functions the client role may run; one of them writes. A process-wide cache of public
reference rates. A record value (`legalEntity`) whose id is checked against a tenant table.
Fourteen procedures, ten of them behind `customize`. A store dependency (`rates`) that reads
tenant rows during `totals`. Sign-in does not change. No grant key, no rule evaluation and no
field-mode logic changes.

**Cases for the isolation suite (K1)**: inputs in
`packages/server/test/isolation-inputs/money.ts`, cases in
`packages/server/test/isolation/part-14.test.ts`. A is the attacker's tenant, B the victim's.

1. The four tables have row factories, so the table-driven suite proves that A can neither
   read, insert, update nor delete B's rows in each.
2. `records.create` and `records.update` in A with B's entity id in a `legalEntity` field:
   `VALIDATION` with `unknown_entity`, the same answer as for a random id; nothing written.
3. `money.entities.update`, `setArchived`, `setDefault` in A with B's entity id: `NOT_FOUND`;
   B's row unchanged.
4. `money.context` and `money.entities.list` in A list no entity of B.
5. B sets a manual rate USD to SEK of 99. `money.rates.table`, `money.rates.list` and a
   `records.totals` with `convert` in A do not show or use it.
6. The rate source is asked for A, then for B, in one process: B's answer never comes from
   A's manual rate (the cache holds reference rates only).
7. `money.numbering.list` in A shows no counter of B. `money.numbering.setNext` in A with a
   series and scope that exist only in B: `NOT_FOUND`; B's counter unchanged.
8. A and B both have a scheme with `series: 'invoice'`. Creates in A do not advance B's
   counter.
9. CSV import in A with B's entity code and with B's entity id: a row error, nothing written.
10. As the client role: `fx_rates_put` cannot change a stored rate (the second put of a
    stored day returns 0 and the row is as before); a future day, a weekend day, a rate of
    0, an unknown provider, a rate 60 % off the day before, and 5,001 items are each
    `INVALID_BATCH`; `select`, `insert`, `update` and `delete` on `platform.fx_rates` are
    refused.
11. The online step writes one entity per tenant, each with that tenant's id; a second run
    writes nothing.

**Cases for the permission matrix (K2)**: `packages/permissions/test/matrix/part-14.test.ts`
(read by `tools/kpi/k2.mjs` as T03's file is).

1. Each of the ten admin procedures, called by a member without `customize`: `FORBIDDEN`.
   Each `money.*` procedure with its feature off: `NOT_FOUND`.
2. A `legalEntity` field hidden for a role: absent from `get`, `list`, CSV export; `groupBy`
   and a filter on it are refused as for any hidden field. Read-only for a role: a sent
   value is treated as for any read-only field.
3. A required `legalEntity` field that the creator may not write: the record gets the default
   entity; the creator's answer does not contain the field.
4. A money field hidden for a role: `totals` with `convert` on it is refused exactly as
   without `convert`; `conversion.rates` names only currencies of measures the caller sees.
5. A row rule `entity in [E1]`: `list` and converted `totals` cover E1's records only.
6. A scheme number field: a sent value is dropped under every field mode; the number is
   assigned also when the field is hidden for the creator.
7. A scheme with `entityFieldId` where the role may not write the entity field: the number is
   taken in the default entity's scope; the member cannot choose another scope.
8. A field with `assign: 'later'`: no role can set it through `records.create` or
   `records.update`.

**What the independent reviewer must examine** (reviews without having seen the work):

1. The four migrations: `tenant_id` first in each key, `tenant_fn.protect` on each, the
   revoked `DELETE` on two of them, the row factories.
2. `1400_money_fx_rates.sql`: `search_path`, that no path updates or deletes, each refusal of
   `fx_rates_put`, that the table has no direct grant. The residual risk: a process with the
   client role can insert plausible wrong rates for a day not stored yet; they never
   overwrite, a tenant's manual rate wins, and `fx:load --replace` repairs a day. This goes
   into `docs/THREAT_MODEL.md`.
3. `rates.ts`: every tenant read goes through `getTenantDb(tenantId)`; the cache key has no
   tenant and the cache has no tenant data.
4. `entities.ts` (store and server): `checkEntityValues` runs in the tenant transaction;
   errors do not tell an unknown id from another tenant's id; every write is a `commitChange`.
5. `number-series.ts`: series and scope are built on the server from the published schema and
   the validated entity value, never from client input, except in `money.numbering.setNext`,
   which accepts only a series of the published schema.
6. `convert-totals.ts`: it runs after the policy shaped the result and adds no field access.
7. `procedures/money.ts`: feature, grant and effect of each procedure against 4.7.
8. The online step and the provisioning step: one tenant per transaction, idempotent.

## 6. Frozen contract clauses changed

Each change is made by the step that needs it, which runs `pnpm contract:record` and appends
its `- CONTRACT` line to `docs/DECISIONS.md`; `node tools/checks/frozen.mjs --reviewed` must
pass at the end.

| File | Clause | New wording | Why |
| --- | --- | --- | --- |
| `docs/contracts/records.md` | §2, heading and §2.1 | The count of types becomes seventeen; new row `legalEntity`: stored as `uuid`, class `id`, operators `eq ne in`, groupable. | D4 |
| | §2.2 | "`legalEntity`: the id of a legal entity of the tenant, a lower-case UUID string." | D4 |
| | §3.1 | `autoNumber` also has `pattern?`, `entityFieldId?`, `dateFieldId?`, `reset?`, `series?`, `start?`, `assign?` with the meanings of 4.4. | D11 |
| | §3.2 | `invalid_setting` also covers the scheme cases of 4.4. | D11 |
| | §6.7 | New paragraph: "`convert: { currency, day?, rateType? }` turns every money measure into one entry in `currency`, followed by the entries of currencies without a rate, in code order; `conversion` reports the day, the rate used per currency and the currencies without a rate. It needs a rate source (`{ path: 'convert', code: 'not_available' }` otherwise). Without `convert` the result is as before." | D9 |
| | §6.8 (and §6.9) | "A required `legalEntity` field without a value gets the tenant's default entity. A `legalEntity` value must name an entity of the tenant (`unknown_entity`) that is not archived when newly set (`archived_entity`). A field whose `autoNumber` has a scheme gets its number from `tenant.number_counters`; with `assign: 'later'` it stays empty and no user write sets it." | D4, D11 |
| | new §6.15 (after the clauses T03 adds; the next free number) | The side tables `tenant.legal_entities` and `tenant.number_counters`, `takeNumber`, `nextNumber`, and that a stored number never changes. | D12 |
| `packages/records/test/contract/field-types.test.ts` | `TYPES` | One row: `legalEntity: ['uuid', 'id', 'eq ne in', 'g']`. | D4 |
| `docs/contracts/configuration.md` | §2.3 | The `field` body: `type` may be `legalEntity`; `autoNumber` may have the seven new members. | D4, D11 |
| | §3.6 | `toSchemaView` passes the new `autoNumber` members through. | D11 |
| `docs/contracts/tenancy.md` | §1.4 | Two more tables with narrower grants: `tenant.legal_entities` and `tenant.number_counters` have no `DELETE`. | D3, D12 |

Not changed: `expr-cases.json`, `store-cases.json`, `sampleSchema()` (it keeps its fields; no
`legalEntity` sample field), `docs/contracts/permissions.md`, the frozen `hooks.test.tsx`,
tenancy.md §3 (the two functions enter through `client-role.extras.json`). If a frozen test
enumerates `FIELD_TYPE_KEYS` against the sample schema and fails on the new key, the step
changes that test the way T03 did for its two types, with its own record line.

## 7. What people using the app notice

With the three keys off: nothing. No screen, value or number changes; the default entity
exists unseen; `money.context` is asked only when a form with a money field opens, and the
money input behaves as today because the only usable currency is `USD`.

With keys on: an admin finds Company, Currencies and Numbering under settings. Forms show a
currency select once more than one currency is usable. A foreign amount shows its value in
the base currency beside it. Blocks convert totals only where an admin switched
`convertMoney` on. Numbers of existing records never change; a changed pattern applies to new
records.

Kept small by: no change to stored data; no interruption (the migrations add tables, the
online step inserts one row per tenant); nothing added to the shell (K6); totals without
`convert` untouched (K3).

## 8. Stand-ins and lines for `docs/HUMAN_TODO.md`

No account is needed: the ECB feed is public. The stand-in is the `fixture` rate source
(4.6), used everywhere except production.

Lines to add (the document step writes them into the sections named):

- Section 1 (owner decisions): "Decide which plans get `money.entities`, `money.currencies`
  and `money.numbering`, and add them in `tools/seed/platform.mjs`. Until then switch them on
  per tenant with a staff override."
- Section 1: "Decide whether signup asks for country and currency. Today every new tenant's
  default company starts with base currency USD and the admin changes it under Settings,
  Company."
- Section 5 (environment variables): "`FX_SOURCE` (`ecb` in production, the default there;
  `fixture`; `off`) and `FX_ECB_URL` (only to point at a mirror)."
- Section 9 (live checks skipped in the build): "Run `FX_SOURCE=ecb pnpm test:live fx` from
  the hosting region: it downloads the ECB daily and 90-day files and checks their shape. If
  it fails, the file names or the format changed: correct `packages/server/src/adapters/fx.ts`."
- Section 9: "After the first deployment run `pnpm fx:load --history` once if rates older
  than 90 days are wanted."
- Section 12 (before the first paying customer): "Read the ECB's terms for its reference
  rates. They are published for information; the product shows them as 'ECB reference rate'
  and lets every tenant enter its own rate. Decide whether that label is enough."
- Section 9, only if the builder could not reach the ISO 4217 list: "Compare `CURRENCIES` in
  `packages/records/src/money/currencies.ts` with the current ISO 4217 list."

## 9. Tests and measurements

| Suite | Proves |
| --- | --- |
| `packages/records/test/money/` | the currency table against `Intl`; `convertAmount`, `invertRate`, `crossRate` on a table of at least 40 fixed cases (0, 2 and 3 digit currencies, negative amounts, exact halves), run in Node and in the browser-like environment; `pickRate`; `fiscalYearOf`, `localDay`; pattern parsing, `schemeIssues`, `scopeOf`, `formatNumber` |
| `packages/records/test/entities/` | `checkEntityValues`, `fillDefaultEntity`, archived entities, the `legalEntity` type on both storage settings (filter, group, index when present) |
| `packages/records/test/numbering/` (T03's folder, new files) | scheme numbers per entity, year, fiscal year and month; shared series; `assign: 'later'`; the move from a plain number; 50 parallel creates in one scope give 50 different consecutive numbers; a failed create gives its number back; fill of existing records |
| `packages/records/test/totals/convert.test.ts` | `convert` for `sum` and `avg`, missing rates, groups, the refusals; the frozen store cases still pass unchanged |
| `packages/db` tests | grants, the two platform functions and each refusal |
| `packages/server/test/money/` | every procedure of 4.7 (rules, errors, audit rows, events), `rateOn` (manual, reversed, reference, cross, tie, stale, other rate types), provisioning creates the default entity |
| `packages/server/test/fx/` | parsing the three fixture files, the refusals of bad files, the fetch job (hour guard, first load, mismatch log, failure) |
| `packages/server/test/online/` | the online step: one entity per tenant, stop and resume, a second run |
| `packages/server/test/csv/` | export and import of `legalEntity` |
| `packages/server/test/live/fx.live.test.ts` | the live feed (skipped in the build) |
| `packages/server/test/isolation/part-14.test.ts`, `packages/permissions/test/matrix/part-14.test.ts` | section 5 |
| `packages/blocks`, `packages/runtime`, `packages/builder` tests | widgets, hooks, the block setting, the scheme form |
| `e2e/money-entities.spec.ts` | add a second entity, use it in a record, archive it |
| `e2e/money-rates.spec.ts` | enable a currency, enter a manual rate, see a converted figure and a converted amount |
| `e2e/money-numbering.spec.ts` | a scheme per entity and year gives the expected numbers; the counter page raises a counter |

KPIs: K1 0 leaks and K2 100 % with the new cases. K3 not worse than `main` (totals without
`convert` are untouched). K4 with the new migrations and the online step. K5 provisioning
still at most 5 s (one more write). K6 shell not above `main` by more than 3 kB gzip and at
most 350 kB (the currency table is the only addition to the shell). K7 unchanged.

Acceptance commands: `pnpm verify`; `pnpm test:e2e`; `pnpm kpi:k1 --gate`; `pnpm kpi:k2 --gate`;
`pnpm kpi:k3`; `pnpm kpi:k4 --gate`; `pnpm kpi:k5 --gate`; `pnpm kpi:k6 --gate`;
`node tools/checks/frozen.mjs --reviewed`; and
`pnpm accept:run --only verify,test:e2e,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k5,kpi:k6 --strict`.

## 10. Interfaces other parts rely on

Stable from the merge of T14. Parts 15 (invoicing), 16 (inventory), 17 (purchasing) and 18
(accounting) build on these and add their own tables in their own number blocks.

**Money.**

- A money value is `Money { amount: number; currency: string }`: whole minor units and an ISO
  4217 code (`docs/contracts/records.md` §2.2, unchanged). In a typed table it is a `bigint`
  column plus `<column>_currency text`. Amounts are never stored as decimals.
- Digits per currency: `currencyDigits(code)` from `@erp/records/money`; nothing else may
  decide them.
- Conversion: `convertAmount(amount, from, to, rate)`; rates are `Rate` strings; in the
  database `numeric(24,12)`. Rounding is half away from zero, always through `roundHalfAway`.
- A rate for a day: `rateSourceFor(tenantId).rateOn({ from, to, day, rateType? })` from
  `packages/server/src/money/rates.ts`; `null` means no rate, and the caller must ask the
  user for one (a posting never invents a rate).
- A document (the L2 mixin) stores: `legal_entity_id uuid`, `currency text`,
  `exchange_rate numeric(24,12)` (1 document currency = `exchange_rate` base currency of its
  entity, the `rateOn` answer at posting, or the rate the user typed), and each total twice:
  in document currency and in the entity's base currency, both `bigint` minor units. Reports
  of parts 15 to 18 sum the stored base amounts. `convert` in totals is for mixed-currency
  views of other data and for dashboards; it is not a ledger figure.
- Rate types: `spot` is the only one with reference rates. Part 18 may use others (for
  example `closing`) by entering manual rates of that type; no table change.

**Entities.**

- Table `tenant.legal_entities` (3.2); type `LegalEntity`; helpers `listEntities`, `getEntity`,
  `defaultEntity`, `ensureDefaultEntity`, `lockEntityCurrency` from `@erp/records/system`.
- A record type belongs to an entity through a `required` field of type `legalEntity`; in a
  typed table its column is `legal_entity_id`. Part 15 calls `lockEntityCurrency(tx, id)` in
  the transaction of an entity's first posting; from then on the base currency cannot change.
- Entities are never deleted; an archived entity cannot be newly set on a record.
- Later parts add columns to `tenant.legal_entities` only additively, or better, add their
  own tables keyed `(tenant_id, legal_entity_id, ...)`. Warehouses and branches (part 16)
  are such tables; a `{branch}` number token is then one more token in `pattern.ts`.

**Tax.** Nothing of tax is computed or stored here except two facts on the entity: `country`
(ISO 3166-1 alpha-2) and `vat_number` (the home registration, shape checked only). Part 15
owns `tax_code`, `tax_rate`, `tax_rule`, `tenant.tax_registrations` (keyed by tenant and
entity, for registrations in further countries), the VIES check of `vat_number`, tax amounts
on lines (minor units in document currency, with the base-currency amount beside them), and
the rounding rule per document. It reads the entity's `vat_number` as the registration of the
entity's own country.

**Numbering.**

- A document number is a `text` field with
  `autoNumber: { pattern, entityFieldId, reset, series?, assign: 'later' }`. Posting calls
  `nextNumber(tx, { type, fieldId, entityId, day })` from `@erp/records/system` inside its
  own transaction and writes the result with a system write. Drafts have no number.
- `takeNumber(tx, { series, scope, start? })` is the primitive for a number that belongs to
  no field (for example a journal number in part 18); `series` then starts with `s:` and the
  part's subject (`s:ledger_journal`).
- Counters live in `tenant.number_counters`; a number is consumed only when the transaction
  commits, and writers of one scope are serialised by the row lock. Gap-free numbering in L2
  therefore needs no new counter: it needs the rule that a numbered document is voided, not
  deleted, and its checks.
- `fiscalYearOf(startMonth, day)` gives the fiscal year until part 15's fiscal calendar
  replaces its body; `{fy}` in patterns follows automatically.
- Series keys, feature keys, procedures and events of this part start with `money.`; field
  type `legalEntity`.

**Events and procedures**: the topics of 4.9 and the procedures of 4.7, with their shapes.
`money.context` is the one read every client part may rely on.

**Assumed about parts not built or not merged.**

- T03: `FieldDef.autoNumber`, `tenant.record_counters`, `assignNumbers`, `fillNumbers`,
  `reconcileFieldSettings`, the job `records.number.fill`, the schema code `invalid_setting`,
  and the system-write pattern, with the names of `docs/design/part-03.md`. If a name
  differs in the merged code, the merged name is used and the behaviour of 4.4 stays.
- T04: `ctx.grants`, the seven grant keys (this part uses `customize` only), configuration
  format 2 with a strict `field` body, and the rewritten builder. If T04's schema editor has
  another file layout, the scheme form goes where the field options live.
- T01A: `ProcedureMeta.effect`; set when present. T01B: `maintainIndex`; `legalEntity` is
  indexed in `v_id` when present. T02B: `tableOf`; this part names no record table itself.
- T02A: the cron sweep still exists for platform-wide tasks (its design says so). If it is
  gone, `fxFetchJob` becomes a scheduled job on the `staff` queue with the same guard.
- Restore (the backup track): `tenant.number_counters` and `tenant.record_counters` must not
  be rewound by a restore of one tenant (decision 024); the restore tool keeps the higher of
  the restored and the current `next_value`.
- Regions (TS7B): `platform.fx_rates` is public reference data; each region fetches its own.
- Template upgrade (part 10): a template may bring `legalEntity` fields and scheme options;
  they are ordinary field bodies.
- F10: may add a variable `user.entities` for rules and a finance grant; the procedures of
  4.7 then change their `grant`, nothing else.
- F4 (formulas): a pattern may later take formula tokens; the braces grammar leaves room.

## 11. Corrections

- `autobuild/tracks.json`, T14: `steps_estimate` 6 is too low; the outline has 20 steps. One
  track (D1).
- `autobuild/tracks.json`, T14: `needs` should be `["T03", "T04"]`. T14 edits
  `packages/config/src/format/schema.ts`, `packages/builder/src/schema-editor/` and the place
  where the request's record store is created (`packages/server/src/context.ts`), all of
  which T04 rewrites, and it relies on `ctx.grants`. T04 needs nothing, so this delays
  nothing. T01A, T01B and T02B are not needed (the design adapts to each, section 10).
- `docs/plan/BUILD_ORDER.md`, part 14 "Needs first: F1": also F9's format and grants (T04),
  for the reason above.
- `docs/plan/DATA_MODEL.md`: the system column `legal_entity_id` is not built (D4);
  `numbering_scheme` is not a configuration kind (D11); `sequence_counter` is
  `tenant.number_counters`; `currency` is a table in code plus `tenant.currencies`;
  `exchange_rate` is `platform.fx_rates` plus `tenant.exchange_rates` (D6, D7).
- `docs/plan/ROADMAP.md`, L1 size (2 to 3 thousand lines of code): nearer 4 to 5 thousand
  with 3 to 4 thousand of tests, because conversion in fields and totals, three settings
  pages and the scheme editor are in it.
- The audit's note for L1 ("convert-backfill"): no stored value needs converting or
  backfilling; the only online step creates the default entity.
- Decision 024 lists `branch` among the number tokens: it waits for part 16, which owns
  branches and warehouses.
