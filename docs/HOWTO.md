# How to

Short recipes for the common changes. Every change ends with `pnpm verify`.

## Add a block

Follow `docs/BLOCKS.md`: a folder under `packages/blocks/src/blocks/<type>/`, one line in
`packages/blocks/src/standard.ts`, a feature key written as a string literal. Staff-only blocks
go in `packages/blocks-staff`. Blocks get data only through the hooks of `@erp/blocks`.

## Add a record type to the CRM template

1. Add `templates/crm/objects/<type>.json` next to `company.json` and `deal.json`: fields, with
   labels as language maps, and the type's permissions.
2. Add it to `templates/crm/objects/roles.json`, `navigation.json` and `pages.json` where
   people should reach it.
3. Run `pnpm seed` and `pnpm test`. Publish the template as a new version in the admin app;
   customers move to it through Upgrades. CRM code lives only under `templates/crm`.

## Add a feature key

Add `{ key, description }` to `FEATURES` in `packages/config/src/features.ts`, then name the key
from a block or procedure. A new key starts off: no plan has it until you give it one in the
admin app (plans, or an override per customer). `pnpm check` runs `feature-keys`.

## Add a migration

Add the next numbered, additive `.sql` file under `packages/db/migrations/platform` or
`packages/db/migrations/tenant`. A tenant table starts its primary key with `tenant_id` and is
protected with `tenant_fn.protect`; add its row factory to `packages/db/test/tenant-rows.ts`.
Run `pnpm db:migrate`. Never edit a migration that was applied.

## Add an online step

Work done tenant by tenant (filling a new column, say) goes in `packages/db/online/NNNN_name.ts`
(see `0001_example.ts`). It must be resumable; use `forEachTenant(fn)` for each tenant's context.
Run `pnpm db:online`; progress is kept in `meta.online_steps`. Release the migration first.

## Add a check

Add `tools/checks/<name>.mjs` that takes an optional root folder as its first argument and ends
with `finish(name, errors, summary)` from `tools/checks/lib.mjs`. Add its name to
`tools/checks/index.json` and a fixture folder under `tools/checks/fixtures/<name>/` so
`pnpm check:selftest` proves it fails when it should. Run `pnpm check`.

## Commands

| Command | Does |
| --- | --- |
| `pnpm verify` | installs if needed, database check, typecheck, lint, `pnpm check`, fast tests |
| `pnpm check` | every check of `tools/checks/index.json` and the self-test of each |
| `pnpm test`, `pnpm test:contract <paths>`, `pnpm test:collect <paths>` | fast tests; frozen contract tests including pending ones; collection only |
| `pnpm test:contract:indexed <paths>` | the same with every sample field marked `indexed` |
| `pnpm test:split` | the database tests with platform, tenant and one tenant in three databases |
| `pnpm test:e2e` | Playwright suite of `e2e/` except pwa and perf, accessibility scans included |
| `pnpm test:a11y` | only the accessibility scans |
| `pnpm test:pwa`, `pnpm test:perf` | installable-app tests and navigation timing on a production build |
| `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:online`, `pnpm seed` | local roles and databases; migrations; online steps; templates, plans and a demo tenant |
| `pnpm dev:stack [--target <t>] [--no-seed] [--client preview]` | both apps with their APIs on `*.localhost` and the Stripe stand-in |
| `pnpm preview:client` | builds the client app for production and serves it |
| `pnpm kpi:k1` to `pnpm kpi:k7`, `pnpm kpi` | one KPI reading each; all of them |
| `pnpm kpi:k1:selftest` | plants three leaks and requires the isolation suite to fail on each |
| `pnpm accept:run [--extras]` | runs every suite and records the result in `docs/acceptance/suites.json` |
| `pnpm perf:seed`, `pnpm rehearse:upgrade`, `pnpm rehearse:restore` | volume data; rehearsals |
| `pnpm contract:export`, `pnpm bundle:report` | API export; gzipped client shell size |
| `pnpm i18n:test-language`, `pnpm test:live <name>` | regenerates `ar-XB` from `en`; one live check |

Browser suites share ports, the `erp_e2e` database and `apps/client/dist`: run them one at a
time, never while `pnpm dev:stack --target e2e` runs. Stop every server you start.

## How to add a formula function

1. Create `defineFunction({...})` in `packages/formula/src/functions/` (the file of its group)
   and add one line to `packages/formula/src/functions/all.ts`. The function is pure, or
   `volatile: true` when it reads the clock or the user; it never reads data (rollups are
   plan nodes, not functions).
2. Set the flags it needs: `money` (accepts money), `options` (names an option field), `label`
   (takes `LABEL` pairs), `volatile`, `lazy` (arguments are evaluated only when needed).
3. Add its text `formula:fn.<NAME>` to `packages/i18n/locales/en.json` and run
   `pnpm i18n:test-language`.
4. Add corpus examples under `packages/formula/test/corpus/` and add the name to
   `FUNCTION_NAMES`; `pnpm test packages/formula` shows what is missing.
5. What the flags mean (`FunctionDef` in `packages/formula/src/types.ts`; this corrects step 2):
   `money: 'rounds' | 'keeps'` says how a money result feeds the rounding rule;
   `options: 'in' | 'switch'` makes the arguments after the first options of the first
   argument's choice field; `label: true` makes the checker append that field's option id and
   label pairs (as `LABEL` uses). `FUNCTION_NAMES` is in `packages/formula/test/corpus-format.ts`.

## How to use a formula in a new place

1. Call `planFormula(text, formulaEnv(schema, typeId, ...), purpose, { vars, expect })` from
   `@erp/records/formula/server` with the purpose that fits the place and the `vars` it offers.
   Show the issues it returns; a refused formula is never saved.
2. Evaluate with `evalOnRecords` under the caller's record store, never a raw connection. In the
   browser use `rowContext` with `evaluatePlan` from `@erp/formula/eval`.
3. For a list filter use `toExpr(plan)` and give the result to the store as a condition; a
   formula that is not filterable (`not_filterable`) is evaluated on records instead.
4. Store the formula text only, never the plan.
5. Run the strict measurements with `FORMULA_KPI=1` (`pnpm test packages/formula`, then
   `node tools/checks/kpi-log.mjs KF1`).
6. Correction to step 1: the call is `planFormula(schema, typeId, text, purpose, { vars,
   expect })`; it builds `formulaEnv(schema, typeId, ...)` itself, and the purpose decides
   whether money rounding is checked. `tools/checks/kpi-log.mjs KF1` measures nothing: it only
   checks that docs/KPI_LOG.md has a KF1 row; the readings come from the tests run with
   `FORMULA_KPI=1`.
