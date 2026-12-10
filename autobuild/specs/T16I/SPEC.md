# Spec of track T16I: invoices take goods out of stock

Part 16 of `docs/plan/BUILD_ORDER.md`, work group M3 of `docs/plan/ROADMAP.md`: when a legal
entity's setting asks for it, a posted invoice creates, and optionally posts, a stock issue for its
goods lines. The design is `docs/design/part-16.md` (D18, sections 3.2, 4.8, 5, 6, 8, 9); it holds
the exact names and this spec points at them. Step ids are `T16IS01` to `T16IS08`. Migration:
tenant `1620_inventory_settings.sql`. No online step. Branch `claude/final-build-t16i`. Needs:
T16C (stock in warehouses, which brings T15I and its event `invoicing.document.posted`).

Words: an *issue* is a stock move of kind `issue`; the *source* of a move is the document that
caused it (`source_type_id`, `source_id`; lines `source_line_id`); *admin* means a member holding
the grant `customize`.

## Where the track starts

- From T16C: `inventoryTypes`, `createStockMove`, `postStockMove` (`InventoryCtx` with
  `person: false` for a job), `warehouseSettings`, the unique source index of `rt_stock_move`,
  `packages/server/src/procedures/inventory.ts` and its contract, the settings page
  `apps/client/src/views/settings/inventory.tsx`, the K1 and K2 files of part 16.
- From T15I: the event `invoicing.document.posted { typeId, id, kind, legalEntityId }`; the invoice
  type on `rt_invoice` (`issue_date`, `number`, `kind`), lines on `rt_invoice_line` (`product_id`,
  `supply`, `quantity`); `templates/crm/objects/invoice.json`.
- From T02A: `defineJob`, `onEvent` with a topic, `runJobsUntilIdle`, a K1 case per job. From T03:
  `claimCommand`.
- The planner compares every name above with the merged code; where one differs, the merged name
  is used and the behaviour of the design stays.

## Requirements

- **Q16.31 Settings.** `1620_inventory_settings.sql` as design 3.2, Drizzle, factory, extras;
  tenancy.md §1.4 with a record line; `packages/server/src/inventory/settings.ts`;
  `inventory.settings.get` and `.set` (design 4.8) with `not_warehouse`, `entity_mismatch`,
  `CONFLICT` on version; audit action `inventory.settings.set`; feature key `inventory.invoicing`
  in no plan.
- **Q16.32 The invoice's warehouse.** `invoice.json` gains the field `warehouse` (orgUnit, no
  column, stored in `extra`); the template stays sound and `pnpm seed:templates` publishes it; a
  posted invoice's `warehouse` cannot change (the document guard covers `extra`).
- **Q16.33 The issue job.** `packages/server/src/inventory/invoice-issue.ts` and the job
  `inventory.invoice.issue` (design D18, 4.8): returns at once for a credit note, an entity whose
  setting is `off`, or a tenant without `inventory.invoicing`; goods lines only; the warehouse
  from the invoice, else the default; the audit rows `inventory.invoice.issue_skipped` (reason
  `no_warehouse`) and `inventory.invoice.issue_failed` (the posting's issues); with `post`, the
  issue posted; a second delivery of the event creates and posts nothing more; registered in
  `registerServerJobs()`; permissions.md §6.1 and §6.2 and `system-importers.allow.json` with the
  file, with a record line.
- **Q16.34 Settings page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: A section per legal entity on `/settings/inventory`: "Take goods out of
  stock when an invoice is posted" (off, as a draft, posted) and the default warehouse.
- **Q16.35 Isolation and permissions.** K1 case 9 and K2 case 7 of design section 5; reviewer
  item 4 examined by an agent that did not see the work.
- **Q16.36 Documents.** `docs/ARCHITECTURE.md` (inventory: invoices and stock), `docs/RUNBOOK.md`
  (an issue left as a draft: where to see why), `docs/HUMAN_TODO.md` (the owner-decision line of
  design section 8 names `inventory.invoicing`; nothing new), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KI3 issue once | 100 runs of a repeated event per invoice: exactly one issue per invoice, posted once | `pnpm test packages/server/test/inventory/invoice-issue.test.ts` |
| K1 isolation leaks | 0; `inventory_settings`, `inventory.settings.*`, job `inventory.invoice.issue` covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |
| KA browser suite | 100 % pass (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |

## What changes for people using the app

At the release: nothing, until `inventory.invoicing` is on and an admin changes the setting.
Then: an invoice can name the warehouse its goods leave from; a few seconds after posting, a stock
issue appears in Stock moves, posted or as a draft as the setting says.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §1.4 (`inventory_settings`: no `DELETE`) | T16IS01 |
| `docs/contracts/permissions.md` | §6.1, §6.2 and `system-importers.allow.json` (`invoice-issue.ts`) | T16IS04 |

Each with a `- CONTRACT` line and the review report of its step naming the file.

## Out of scope

- Receipts from credit notes (a person posts a receipt with reason `return`).
- Issues at a draft invoice; reservations; a warehouse per invoice line.
- Notifications of a failed issue (a template workflow on `stock_move` can add one later).

## Decisions taken by default

- The issue is made after the invoice's posting, by a job, as the system (design D18).
- The invoice's warehouse is a field in `extra`, not a column (no migration on `rt_invoice`).
- One issue per invoice, guarded by command ids and the unique source index.
- Default setting `off` for every entity.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T16IS05, T16IS07 | Section per legal entity on `/settings/inventory`: "Take goods out of stock when an invoice is posted" (off, as a draft, posted) and the default warehouse; `e2e/inventory-invoice.spec.ts` | `inventory.settings.get`, `inventory.settings.set` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T16IS06 → T16IS05, T16IS08 → T16IS06, T16IS09 → T16IS07, T16IS10 → T16IS08; removed: T16IS05, T16IS07.

## Step outline

Tier and effort are suggestions. T16IS04 writes records as the system from an event and T16IS05
proves isolation and permissions; their review is by Fable at `high`, an agent that did not see the
work. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T16IS01 | Table and key | build | `1620`, Drizzle, factory, extras, tenancy.md §1.4 with its record line; `inventory.invoicing`. Proven by `pnpm db:migrate`, `pnpm test packages/db` | sonnet, high | opus, high | Q16.31 |
| T16IS02 | Settings | build | `settings.ts`, the two procedures (contract, schemas, handlers), `settings.test.ts`. Proven by `pnpm test packages/server/test/inventory/settings.test.ts` | sonnet, high | opus, high | Q16.31 |
| T16IS03 | The invoice's warehouse | build | The `warehouse` field in `invoice.json`; the template test. Proven by `pnpm test packages/server/test/crm-template.test.ts`, `pnpm seed:templates` | sonnet, medium | opus, medium | Q16.32 |
| T16IS04 | The issue job | build | `invoice-issue.ts`, the registration, permissions.md §6.1/§6.2 and the allow list with a record line, `invoice-issue.test.ts` (each setting, skipped lines, no warehouse, a refused post, a repeated event: KI3). Proven by the test, `pnpm test:contract` | opus, high | fable, high | Q16.33 |
| T16IS05 | Isolation and matrix | test | K1 case 9 (the job case included) and K2 case 7. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q16.35 |
| T16IS06 | Integration and harden | integrate | The flow invoice → issue → reversal through the API; repairs of reviews left open. Proven by `pnpm verify`, `node tools/checks/frozen.mjs --reviewed` | opus, high | opus, high | all |
| T16IS07 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`; KI3 in the report; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T16IS08 | Documents | docs | The lines of Q16.36. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q16.36 |

Order: T16IS01, then T16IS02; T16IS03 any time after T16IS01; T16IS04 after T16IS02 and T16IS03;
T16IS05 after T16IS04; then T16IS06 to
T16IS08 in order.
