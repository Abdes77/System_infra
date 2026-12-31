# Project rules

Short rules for every builder. What the owner wants is docs/REQUIREMENTS.md (it wins over every other document); open owner questions are docs/OPEN_QUESTIONS.md. The MVP spec is docs/SPEC.md; the built design is docs/ARCHITECTURE.md; what comes next is docs/plan/ROADMAP.md. Map of all documents: docs/README.md.

## Commands

- Run `pnpm verify` before you report a step; it must exit 0.
- Start the local database with `pg_ctlcluster 16 main start` before any database command.
- Create local roles and databases with `pnpm db:setup`; it is safe to run again.
- Run browser suites with `pnpm test:e2e`; never run `playwright install`.
- Stop every server you start (`pnpm dev:stack`) before you finish.

## Data

- Tenant data only through `getTenantDb(tenantId)`; never open a raw connection for tenant rows.
- Writes only through `commitChange`, which writes the audit row and outbox entry in one transaction.
- Record data only through the record store. Any copy of record data elsewhere is keyed by tenant, type and record id, and is returned only after the record store re-checked the ids and removed hidden fields. A total kept in memory is shared only between callers with the same access rule and hidden fields, per tenant and record type, for at most 60 seconds.
- No SQL joining platform and tenant schemas.
- Every tenant table starts its primary key with `tenant_id` and is protected with `tenant_fn.protect`.
- Ids come from `newId()`; never build ids by hand.
- Money is stored in minor units with a currency code.
- Times are stored in UTC.
- Filters and conditions are JSON, never code.
- Migrations are additive and run with `pnpm db:migrate`.

## Code

- No `eval`, `new Function` or dynamic import from data.
- Blocks get data only through the hooks of `@erp/blocks`.
- Blocks first (docs/REQUIREMENTS.md section 4.2): a screen is a configured page of existing blocks. Before a new block, add a setting to an existing one. A new block is general: named for what it does, never for its module, with settings, offered in the builder. A hand-coded page needs its reason in the step's report (`NOT FROM BLOCKS: <screen>: <reason>`).
- A module's settings go in the settings registry (`@erp/settings-registry`): no new settings table and no hand-built settings form for values it can hold.
- Every block and API procedure names a feature key; new feature keys start off.
- Keep staff-only code in the four staff packages only: blocks-staff, api-contract-admin, server-admin and apps/admin.
- No CRM-specific code outside `templates/crm`.
- Fix the code, never weaken a test or a check to get a pass.
- A change to tenant isolation, sign-in or permissions ships only after an independent Claude review that did not see the work (docs/REQUIREMENTS.md section 12).
- A frozen contract test (`test/contract`) may change when the work needs it (the owner's standing consent, docs/DECISIONS.md); record the clause and the reason in docs/DECISIONS.md, and have it independently reviewed.

## Text and layout

- Built-in text comes from a catalog; labels are language maps.
- Use logical directions: `start/end` never `left/right`.
- Colours come from design tokens (`packages/ui/src/styles.css`, packs in `@erp/config/design`); `pnpm check` runs `design-colors`.

## Licences

- Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub or Medusa (SPEC section 4 is the rule and the full list).
- Use only MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense and PostgreSQL code; MPL-2.0 is for development tools only.
- Record every copied file in `THIRD_PARTY.md`.

## More

- Accounts and keys the owner already gave (Vercel, Neon, Resend, Stripe, Render, Sentry, Better Stack): `docs/ACCOUNTS.md`. Never ask the owner for them again or list them as owner work.
- How to add a block, record type, feature key, migration, online step or check: `docs/HOWTO.md`.
- Several chains build at once: `autobuild/COORDINATION.md` is the rule between them (in force since 22 December 2026). Never ask the owner for permission, nor whether to commit, push, merge, release or anything else technical: do what makes sense. What only the owner can answer goes on the board as `QUESTION FOR THE OWNER` and is asked in the one conversation for it, in plain words.
- Asked how much is left: run `node autobuild/coord.mjs progress` and answer from it.
- The owner tells you a rule, a change of plan or a new feature that concerns more than your own task: record it first, `node autobuild/coord.mjs order "<the owner's words>" --chain owner` (a chain session uses its own letter; `--feature` for a new feature), then act. Every chain reads it within the hour (`autobuild/COORDINATION.md`, section 5).

