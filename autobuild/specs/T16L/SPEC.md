# Spec of track T16L: stock moves in the general ledger

Part 16 of `docs/plan/BUILD_ORDER.md`, work groups M3 and M5 of `docs/plan/ROADMAP.md`: every
posted stock move becomes a journal entry through part 18's automatic posting. The design is
`docs/design/part-16.md` (D21, sections 4.10, 5, 6, 8, 9, 10 "For part 18"); part 18's design
(`docs/design/part-18.md` D16, 4.1, 4.3, 10) defines what this track plugs into. Step ids are
`T16LS01` to `T16LS06`. No migration, no online step. Branch `claude/final-build-t16l`. Needs:
T16C (stock entries and the event `inventory.move.posted`) and T18A (automatic posting, which
brings T18L and T18P).

Words: an *account role* is a named purpose (`inventory`, `cogs`, `stock_adjustment`, `grni`:
goods received, not invoiced) that each legal entity maps to one of its accounts; a *source* is a
kind of document part 18's job `ledger.autopost` turns into journal entries; a *posting rule* is a
pure function from a document's figures to entry lines.

## Where the track starts

- From T16C: `rt_stock_move` (`kind`, `reason`, `number`, `legal_entity_id`, `move_date`,
  `status`), `rt_stock_entry` (`move_id`, `kind`, `entry_type`, `reason`, `value`), the event
  `inventory.move.posted { typeId, id, kind, legalEntityId, reversesId }`, `inventoryTypes`,
  `readSystemRows`.
- From T18P: `packages/ledger` (`@erp/ledger`) with `AccountMap`, `RuleResult`, `EntryLine`,
  `mergeLines`, `ACCOUNT_ROLES` holding `inventory`, `cogs`, `stock_adjustment`, `grni`, and
  `src/rules/` with one file per source.
- From T18A: `defineLedgerSource` and `packages/server/src/ledger/sources/index.ts`, the job
  `ledger.autopost`, `tenant.ledger_postings`, `loadAccountMap`, the "Unposted documents" page,
  `ledger_entry.json` with its `kind` choice; from T18L, `createSystemEntry` (called by the job).
- The planner compares every name above with the merged code; where one differs, the merged name
  is used and the behaviour of the design stays.

## Requirements

- **Q16.41 The posting rule.** `packages/ledger/src/rules/stock.ts` with `StockPostingInput` and
  `stockEntry` (design 4.10), exported from the package's index: the counter role of every kind,
  reason and entry type as the design lists it; sums per role; one line per role whose sum is not
  zero, on the side its sign gives; `account_missing` with the role when a role is unmapped; no
  lines for a transfer inside one entity.
- **Q16.42 The source.** `packages/server/src/ledger/sources/stock.ts` (`key: 'stock'`, topic
  `inventory.move.posted`) and its line in the sources index (design 4.10): `load` with system
  reads of the event's move and its entries, `null` without inventory types or for a move that is
  not posted; date `move_date`; entry kind `stock` added to `ledger_entry.json`'s `kind` choice;
  source reference the move's number; description from the catalog; `skip` `no_value` for an
  entry without lines; the sweep member when the merged interface has one.
  permissions.md §6.1 and §6.2 and `system-importers.allow.json` with the file, with a record line.
- **Q16.43 Booked once and exactly.** A repeated event books nothing more (part 18's posting row);
  a reversal's entry is the exact opposite of its original's; an unmapped role leaves a `failed`
  row that Retry books once the role is mapped.
- **Q16.44 Isolation.** K1 case 11 of design section 5; reviewer item 6 examined by an agent that
  did not see the work.
- **Q16.45 Documents.** `docs/ARCHITECTURE.md` (inventory and the ledger), `docs/RUNBOOK.md` (a
  stock move on "Unposted documents": map the role, Retry), `docs/HUMAN_TODO.md` (the T16L line of
  design section 8), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KL1 stock and ledger agree | after a mixed sequence (every kind, a reversal, a revaluation), the `inventory` account's movement per entity = Σ entries' `value`, to the minor unit | `pnpm test packages/server/test/ledger/sources/stock.test.ts` |
| K1 isolation leaks | 0; the stock source covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % (unchanged) | `pnpm kpi:k2 --gate` |

## What changes for people using the app

With `inventory.core` and part 18's automatic posting on: each posted stock move appears in the
general ledger a few seconds later (stock against goods received not invoiced, cost of goods sold or
stock adjustments), or on "Unposted documents" with the reason, for example an account role that is
not mapped.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/permissions.md` | §6.1, §6.2 and `system-importers.allow.json` (`sources/stock.ts`) | T16LS02 |

With a `- CONTRACT` line and the review report of its step naming the file.

## Out of scope

- Stock accounts per warehouse (one `inventory` role per entity); matching cost of goods sold to
  each invoice line; price variances against purchase invoices (part 17).
- New account roles (part 18 lists the four used here).

## Decisions taken by default

- Stock is booked by part 18's job after the stock posting, never inside it (design D21).
- Counter roles by kind, reason and entry type as design 4.10 lists them.
- A transfer inside one entity books nothing.

## Step outline

Tier and effort are suggestions. T16LS02 adds a file that writes as the system from an event and
T16LS03 proves isolation; their review is by Fable at `high`, an agent that did not see the work.
Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T16LS01 | Posting rule | build | `rules/stock.ts`, its export, `packages/ledger/test/rules/stock.test.ts` (every kind and reason, revaluation, transfer, reversal signs, unmapped role). Proven by `pnpm test packages/ledger` | opus, high | opus, high | Q16.41 |
| T16LS02 | The source | build | `sources/stock.ts`, the index line, the `kind` option, catalog keys; permissions.md §6.1/§6.2 and the allow list with a record line; `stock.test.ts` (load, skip, repeated event, retry after mapping, KL1). Proven by `pnpm test packages/server/test/ledger/sources/stock.test.ts`, `pnpm test:contract` | opus, high | fable, high | Q16.42, Q16.43 |
| T16LS03 | Isolation case | test | K1 case 11 with its inputs. Proven by `pnpm kpi:k1 --gate` | opus, high | fable, high | Q16.44 |
| T16LS04 | Integration and harden | integrate | A receipt, a transfer, an issue from an invoice (when T16I is merged), a count and a reversal through the API with the ledger's automatic posting on; the trial balance; repairs. Proven by `pnpm verify`, `node tools/checks/frozen.mjs --reviewed` | opus, high | opus, high | all |
| T16LS05 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2 --strict`; KL1 in the report | sonnet, medium | none | all |
| T16LS06 | Documents | docs | The lines of Q16.45. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q16.45 |

Order: T16LS01, then T16LS02; T16LS03 after T16LS02; then T16LS04 to T16LS06 in order.
