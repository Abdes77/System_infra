# Spec of track T14E: legal entities, currencies and rates in a workspace

Part 14 of `docs/plan/BUILD_ORDER.md`, third piece of work group L1 of `docs/plan/ROADMAP.md`.
The design is `docs/design/part-14.md` (D3, D5 to D10, D13, D14, D16, sections 3.2, 3.3, 4.2,
4.3, 4.4, 5, 6, 8, 9, 10); it holds the exact names and this spec points at them. Step ids are
`T14ES01` to `T14ES12`. Migrations: tenant `1410_money_legal_entities.sql`,
`1411_money_currencies.sql`, `1412_money_exchange_rates.sql`; online step
`1415_money_default_entity`. Branch `claude/final-build-t14e`. Needs: T14P (`@erp/money`) and
T14R (`platform.fx_rates`, `fx_rates_on`).

Words: a *legal entity* is one company of a tenant; its *base currency* is the currency its books
are kept in. A *manual rate* is a rate a tenant entered for a day and a *rate type* (`spot` by
default). A *reference rate* is the ECB's, stored by T14R. *Admin* means a member holding the
grant `customize`.

## Where the track starts

- From T14P: `@erp/money` with `CURRENCY_CODES`, `currencyDigits`, `isRate`, `invertRate`,
  `crossRate`, `convertAmount`, `pickRate`, `isStale`, `convertEntries`, `isTimeZone`,
  `localDay`; the import rules already allow `records`, `blocks`, `runtime`, `builder`,
  `server` and `config` to import it.
- From T14R: `platform.fx_rates`, `PlatformApi.fx_rates_on('ecb', day)`, the fetch in the cron
  list, the `fixture` source by default outside production (so local and test databases get rates
  when the cron route runs; tests insert their own rows through `fx_rates_put`), the K1 file
  `packages/server/test/isolation/part-14.test.ts` and inputs file
  `packages/server/test/isolation-inputs/money.ts`.
- Money values are `{ amount, currency }`; the money input (`packages/blocks/src/fields/FieldInput.tsx`)
  uses `DEFAULT_CURRENCY = 'USD'` or the stored code; `minorDigits` asks the browser's `Intl`.
  `records.totals` returns money per currency (`packages/records/src/store/totals.ts`).
- Settings pages live in `apps/client/src/views/settings/` (`domain.tsx`, `members.tsx`), with
  routes in `apps/client/src/router.tsx` and menu entries in `views/shell.tsx`. Procedures name a
  feature key and may name `grant: 'customize'` (`packages/api-contract/src/meta.ts`).
- Tenants are made only by `provision` (`packages/server/src/provision.ts`): signup, the staff
  console and the seed all call it.
- Other tracks may have merged first and grown the checks: T01A (`effect` on every procedure),
  T03 (K2 reads `packages/permissions/test/matrix/*.test.ts`), T02A (a K1 case per job). After
  merging main, satisfy what they ask (rule 10 of `autobuild/CHAIN.md`).

## Requirements

- **Q14.20 Tables.** The three migrations of design 3.2 exactly: columns, checks, keys, the
  unique code, the one-default index, the default-not-archived check, `tenant_fn.protect` on each,
  `DELETE` revoked on `tenant.legal_entities`. Drizzle descriptions, row factories, extras lines
  (`"SELECT, INSERT, UPDATE on tenant.legal_entities"`, default grants for the other two).
  `pnpm db:migrate` passes twice; the migration check passes.
- **Q14.21 Entity helpers.** `@erp/records/entities` (new subpath; `packages/records/src/entities.ts`
  re-exporting `store/entities.ts`) with `LegalEntity`, `listEntities`, `getEntity`,
  `defaultEntity`, `entitiesIn`, `ensureDefaultEntity`, `lockEntityCurrency` as design 4.2.
  `ensureDefaultEntity` is idempotent and safe when two calls race (the unique index decides; the
  loser reads the winner's row). Not exported through `@erp/records/system`.
- **Q14.22 Every tenant has a default entity.** Provisioning creates it named after the signup's
  company (design 4.2). Online step `1415_money_default_entity` creates it for existing tenants
  as design 3.3, can be stopped and resumed, and a second run writes nothing. Provisioning stays
  within K5.
- **Q14.23 Entity changes.** `packages/server/src/money/entities.ts`: the four actions of design
  4.2 with every rule, error code, audit detail and event listed there; every write one
  `commitChange`; an unknown id or another tenant's id is `NOT_FOUND`; an empty stored name is
  returned as `ctx.tenant.name`.
- **Q14.24 Currencies and manual rates.** `usableCurrencies`, `setCurrencies`, `setRate`,
  `removeRate` as design 4.2, with their rules, actions and events.
- **Q14.25 The rate source.** `rateSourceFor(tenantId, deps?)` as design 4.2: same currency,
  manual direct, manual reversed, reference direct, reference through the euro, the tie rules of
  D8, `stale`, `null`; reference rows cached ten minutes per provider and day with no tenant in
  the key; manual rows read through `getTenantDb(tenantId)`. Exported from `@erp/server`.
- **Q14.26 Procedures.** The twelve procedures of design 4.3 in
  `packages/api-contract/src/contract/money.ts`, `schemas/money.ts` and
  `packages/server/src/procedures/money.ts`, with exactly the feature, grant, effect (when the
  meta has it), input and output of the table; `MoneyContext` and `ManualRate` as written there.
  Feature keys `money.entities` and `money.currencies` in `packages/config/src/features.ts`, in no
  plan; limit key `money.entities` read as `ctx.limits['money.entities'] ?? 50`.
- **Q14.27 Totals in one currency.** `TotalsQuery.moneyCounts` and `MoneyTotal.count`, `sum` in
  the record store as design 4.2, with no change to any statement when `moneyCounts` is absent
  (a test compares the SQL text with and without it); `convert` and `conversion` in the API
  schemas; `convertedTotals` in `packages/server/src/money/convert-totals.ts` called by
  `records.totals` with the defaults and refusals of design 4.2. Every frozen store case passes
  unchanged (`pnpm test:contract`).
- **Q14.28 Client data.** `minorDigits` returns `currencyDigits`. `useMoney` and `MoneyState` in
  `packages/blocks/src/hooks.ts` as an optional runtime member with the fallback of design 4.4;
  the frozen `hooks.test.tsx` passes unedited. Runtime queries for `money.context` and
  `money.rates.table` as design 4.4; `useTotals` passes `convert` only with `money.currencies`.
  The shell loads neither query (K6).
- **Q14.29 Money values on screen.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept
  for the screens built later: The money input's currency rule and currency select, and the
  converted amount beside a foreign value, as design 4.4.
- **Q14.30 Blocks.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: `convertMoney` in the settings of `figure`, `chart`, `board` and `list` (where it
  totals money) as design 4.4; settings without it render as before; `docs/BLOCKS.md` documents
  it.
- **Q14.31 Pages.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: `/settings/company` and `/settings/currencies` as design 4.4, lazily loaded,
  shown in the menu only with the feature and `customize`; every text in the catalog namespace
  `money`; logical directions only; both pages pass the accessibility scan.
- **Q14.32 Isolation and permissions.** K1 cases 3 to 9 and K2 cases 1 and 2 of design section 5;
  isolation inputs for every new procedure; the reviewer items 2 to 7 of design section 5 examined
  by an agent that did not see the work.
- **Q14.33 Documents.** `docs/ARCHITECTURE.md` (a section "Legal entities, currencies and rates":
  the tables, the default entity, the rate rule, conversion in totals), `docs/contracts/` as
  changed, `docs/BLOCKS.md`, `docs/RUNBOOK.md` (the online step; what to do when a tenant has no
  default entity), `docs/HUMAN_TODO.md` (the T14E lines of design section 8), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; three more tenant tables and twelve more tenant procedures, all covered; cases 3 to 9 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, cases 1 and 2 of design section 5 included | `pnpm kpi:k2 --gate`; `pnpm test packages/permissions/test/matrix/part-14.test.ts` |
| K3 list page and grouped total | not worse than at the start (no statement changes without `moneyCounts`) | `pnpm kpi:k3` |
| K4 requests failed during an upgrade | 0 of at least 5,000, with the three migrations and the online step | `pnpm kpi:k4 --gate` |
| K5 provisioning | at most 5 s, with the default entity | `pnpm kpi:k5 --gate` |
| K6 navigation and shell size | not worse than at the start | `pnpm kpi:k6 --gate` |
| KE1 exact conversion end to end | a converted `sum` and `avg` over 1,000 records in four currencies equal the expected minor units exactly | `pnpm test packages/server/test/money/convert-totals.test.ts` |
| KA browser suite | 100 % pass, none skipped (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |
| KB accessibility | 0 serious or critical findings (existing screens) | `pnpm test:a11y` |

## What changes for people using the app

At the release: nothing. Every workspace gets an unseen default company in US dollars; money
inputs behave as before. With `money.entities` on, an admin finds Settings, Company: several
companies, each with its base currency, fiscal year start, time zone, country and tax number.
With `money.currencies` on: Settings, Currencies, where an admin picks the currencies forms offer
and enters rates; forms then show a currency select, a foreign amount shows its value in the base
currency beside it, and a builder can make a figure, chart, board or list total show one converted
amount.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §1.4 (`tenant.legal_entities` without `DELETE`) | T14ES01 |
| `docs/contracts/records.md` | §6.7 (`moneyCounts`) | T14ES08 |

Wording: design section 6. Each with a `- CONTRACT` line in `docs/DECISIONS.md` and the review
report of its step naming the file. Expected to pass unchanged: `store-cases.json`,
`store-totals.test.ts`, `hooks.test.tsx`, `client-role.test.ts`, `rls-catalog.test.ts`. A needed
change is recorded the same way and named in the step report.

## Out of scope

- The field type `legalEntity` and anything in records that points at an entity (T14F).
- Number patterns per entity and fiscal year, the Numbering page (T14N).
- Fiscal periods, period locks, documents, tax (part 15).
- Converting each row at its own date; converting in lists or exports.
- A finance grant; limiting members to some entities (F10).

## Decisions taken by default

- Entities are a tenant table written through `commitChange`, not records or configuration
  (design D3); never deleted, archived instead.
- The default entity is `MAIN`, base `USD`, January, `UTC`; existing tenants get an empty name
  shown as the workspace name (design D5) (owner: whether signup asks for a currency).
- Management needs `customize`; reading names, usable currencies and rates is open to members
  (design D13).
- Conversion happens in the server after the store's per-currency sums; the store gains only
  `moneyCounts` (design D9).
- At most 50 entities and 50 enabled currencies per tenant; staff raise the entity limit per
  tenant.
- "Today" for a conversion without a day is the UTC day.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T14ES10 | Money input: currency rule and currency select; the converted amount beside a foreign value in the input and the detail block (`money:converted`, `money:staleRate`) | `useMoney` → `money.context`, `money.rates.table` |
| old T14ES11 | `convertMoney` setting in `figure`, `chart`, `board` and `list` (where it totals money); `docs/BLOCKS.md` | `useTotals` with `convert`, `money.rates.table` |
| old T14ES12 | Client `/settings/company` (legal entities, the default entity), lazy, menu entry with the feature and `customize`; `e2e/money-company.spec.ts`; accessibility scan | `money.context`, `money.entities.*` |
| old T14ES13 | Client `/settings/currencies` (enable currencies, enter manual rates), lazy, menu entry; `e2e/money-currencies.spec.ts` (enable a currency, enter a rate, a figure with `convertMoney`, a converted amount in a form); accessibility scan | `money.currencies.*`, `money.rates.list`, `money.rates.*` (manual rates), `money.rates.table` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T14ES14 → T14ES10, T14ES15 → T14ES11, T14ES16 → T14ES12; removed: T14ES10, T14ES11, T14ES12, T14ES13.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review by an agent that did
not see the work. Steps that change isolation or permissions have a Fable review. No step builds
on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T14ES01 | Tables | build | The three migrations; Drizzle; row factories; extras lines; tenancy §1.4 with its record line. Proven by `pnpm db:migrate` (twice), `pnpm test packages/db`, `pnpm test:contract`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | fable, high (isolation) | Q14.20 |
| T14ES02 | Entity helpers | build | `packages/records/src/store/entities.ts`, `src/entities.ts`, the `./entities` export; `packages/records/test/entities/`. Proven by `pnpm test packages/records/test/entities` | opus, medium | opus, medium | Q14.21 |
| T14ES03 | Default entity | build | The provisioning step; `packages/db/online/1415_money_default_entity.ts`, `tools/money/default-entities.ts`; `packages/server/test/online/1415_money_default_entity.test.ts` (stopped after the first tenant and resumed; a second run); a provisioning test; K1 case 9. Proven by the tests, `pnpm db:online`, `pnpm kpi:k5 --gate`, `pnpm kpi:k4 --gate` | opus, high | fable, high (isolation: a write per tenant as the migrator) | Q14.22 |
| T14ES04 | Entity changes and procedures | build | `packages/server/src/money/entities.ts`; `money.context` and `money.entities.*` in the contract, schemas and handlers; the two feature keys; isolation inputs; `packages/server/test/money/entities.test.ts`; K1 cases 4 and 5; K2 case 1 for these procedures. Proven by the test, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high (permissions) | Q14.23, Q14.26 |
| T14ES05 | Currencies and manual rates | build | `currencies.ts`, `manual-rates.ts`; `money.currencies.*`, `money.rates.list`, `set`, `remove`; isolation inputs; tests; K1 case 8. Proven by `pnpm test packages/server/test/money`, `pnpm kpi:k1 --gate` | opus, medium | fable, high (isolation) | Q14.24, Q14.26 |
| T14ES06 | Rate source | build | `packages/server/src/money/rates.ts`, `index.ts`, the export from `@erp/server`; `packages/server/test/money/rates.test.ts`; K1 case 7. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | fable, high (isolation: a process cache beside tenant reads) | Q14.25 |
| T14ES07 | Rate table procedure | build | `money.rates.table`; its isolation input; tests; K1 case 6 (the table part). Proven by `pnpm test packages/server/test/money`, `pnpm kpi:k1 --gate` | sonnet, high | opus, high | Q14.26 |
| T14ES08 | Totals in one currency | build | `moneyCounts` in `packages/records/src/contract.ts` and `store/totals.ts`; `packages/records/test/totals/money-counts.test.ts` (both storage settings, the SQL text unchanged without it); the API schemas; `convert-totals.ts` and the `records.totals` handler; `packages/server/test/money/convert-totals.test.ts` (KE1); K1 case 6 (the totals part); K2 case 2; records.md §6.7 with its record line. Proven by the tests, `pnpm test:contract`, `pnpm kpi:k3`, `pnpm kpi:k2 --gate` | opus, high | fable, high (permissions: the totals path) | Q14.27 |
| T14ES09 | Client data | build | `minorDigits` on `currencyDigits`; `useMoney` and `MoneyState`; the block-level `TotalsQuery.convert` and `TotalsState.conversion`; runtime queries and invalidation; `packages/blocks/test/money/hook.test.tsx`, `packages/runtime/test/money/queries.test.ts`. Proven by the tests, `pnpm test:contract`, `pnpm kpi:k6 --gate` | opus, medium | opus, medium | Q14.28 |
| T14ES10 | Harden | harden | Every K1 case 3 to 9 and K2 case 1 and 2 present and passing; `docs/THREAT_MODEL.md` lines (the rate cache, the default entity); repairs of what the reviews of T14ES01 to T14ES08 left open. The review reads the finished paths end to end. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | fable, high | Q14.32 |
| T14ES11 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k5,kpi:k6 --strict`; `pnpm kpi:k3` and `pnpm kpi:k7` compared with the start; KE1 in the step report; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T14ES12 | Documents | docs | The added lines of Q14.33. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q14.33 |

Order and dependencies: T14ES01, then T14ES02. T14ES03 and T14ES04 after T14ES02 (T14ES04 does
not need T14ES03). T14ES05 after T14ES04 (the contract file and feature keys). T14ES06 after
T14ES05 (manual rows). T14ES07 and T14ES08 after T14ES06. T14ES09 after T14ES07 and T14ES08.
 T14ES10 after every build step; T14ES11, then T14ES12, last. Each frozen file
is changed in the step named above and nowhere else.
