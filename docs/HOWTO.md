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

## Add a limit key

A fair-use number of a tenant (part 4's four are `config.objects`, `config.rolesPerItem`,
`config.pageNodes`, `config.navDepth`):

1. Add the member, its default and its key in `packages/config/src/limits.ts` (`ConfigLimits`,
   `DEFAULT_CONFIG_LIMITS`, `CONFIG_LIMIT_KEYS`), or in a file beside it for another package.
   The key starts with the subject of the work group.
2. Read it only through `ctx.limits` (`configLimitsOf(ctx.limits)`) where the tenant writes,
   never when a stored document is read, so nothing already stored is refused. Refuse with
   `VALIDATION` `too_large` and name the key in the message.
3. Add it to the list of `apps/admin/src/views/tenants/plan.tsx`, so the plan tab shows it with
   its default; staff raise it per tenant with the override (`overrides.setLimit`).
4. Test the default, a raised override and the refusal (`packages/config/test/limits.test.ts`).

## Add a builder grant

A grant is a permission of the builder held through a role.

1. Add the key to `GRANT_KEYS` in `packages/permissions/src/contract.ts` (an edit grant also to
   `CONFIG_EDIT_GRANT_KEYS`, so that `customize` implies it in `grantsOf`). The grant lists
   of the merge (`packages/config/src/merge.ts`) and the builder (re-exported by
   `@erp/config`) follow.
2. Give each object kind it opens to it in the kind table of `builder.draftApply`
   (`grantOfKind`, `packages/server/src/procedures/builder.ts`), and name it in the `grant` of
   the procedures it opens (`packages/api-contract/src/contract/builder.ts`).
3. Give the builder section its grant (`packages/builder/src/sections.ts`) and the roles editor
   its label and hint (`builder:roles.grant.<key with dots as underscores>` in every catalog
   file).
4. Change `docs/contracts/permissions.md` §1.2 and every frozen test that compares a whole
   grants object, with their record lines in `docs/DECISIONS.md` (the form of
   `docs/design/part-00.md`; `pnpm contract:record` writes them where it exists).
5. Extend `packages/server/test/permissions/builder-grants.test.ts` (every procedure and every
   operation kind against each grant). A grant is a permission change: it ships only after an
   independent review by an agent that did not see the work (CLAUDE.md).

## Change the theme's members

The theme is one object of kind `theme` (configuration.md §2.9).

1. Change the body in the format: `ThemeBody` in `packages/config/src/contract.ts`,
   `themeBodySchema` in `packages/config/src/format/schema.ts` and in
   `packages/api-contract/src/schemas/config.ts`; add or extend a fixture under
   `packages/config/fixtures/v2/` (`tenant-theme-modal.json`) and record the frozen clause.
   A member is optional, so stored themes keep opening.
2. Give the member its unit in the unit table of the merge (`MEMBERS.theme` in
   `packages/config/src/merge.ts`: `whole`, or `colors` for a map merged per key) and run
   `pnpm test packages/config/test/merge-laws.test.ts`.
3. Read it in `brandingOf` (`packages/server/src/branding.ts`), falling back to the stored
   branding, and wherever it is shown (the manifest route, `install-meta.ts`).
4. Edit it in the theme editor (`packages/builder/src/theme-editor/`), with catalog text.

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
| `pnpm exec tsx tools/config/storage.ts --to-rows\|--to-patches\|--to-documents\|--check rows\|--check patches [--tenant <id>]` | moves one tenant's configuration between storage 1 and 2, converts its overrides to patches, or lists the tenants not done (part 4) |

Browser suites share ports, the `erp_e2e` database and `apps/client/dist`: run them one at a
time, never while `pnpm dev:stack --target e2e` runs. Stop every server you start.
