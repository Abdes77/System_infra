# T15IS01b: the types `invoice`, `invoice_line`, `invoice_tax` in the CRM template

Built on the rehearsal of merge 2b (`864ec137c`, T15D `89ce83e24`); local commit `e84c00ca7` in `t15i-side-02a`, never pushed.

**Files here:** `t15i-side-T15IS01b.patch` (apply with `git apply --3way --index`), `side-T15IS01b.lines` (for `docs/DECISIONS.md`), and two optional patches: `t15i-side-T15IS01b-number.patch` and `t15i-side-T15IS01b-admin-read.patch`.

## Open, before this step can pass its gate

1. **The number waits for T15DS09** (`autoNumber.at`). The format refuses `at` today, so `number` is a plain text field and a draft has no number. After T15DS09: `git apply t15i-side-T15IS01b-number.patch`. It adds the `autoNumber` of the brief, its test, and the entry in `field-options.test.ts`. Tried here: it applies, and the document is refused because of `at`, as expected. Not tried with T15DS09.
2. **Without any role rule, an admin no longer "reads all of every type".** Two tests of `packages/server/test/procedures/audit.test.ts` ("audit.list: counts of records") fail: `audit.list` then holds back counts from an admin. The brief wants no rule before T15IS14 and also wants the type list of `crm-roles.test.ts` to gain the names; both cannot hold. I followed "no rule". **My advice:** apply `t15i-side-T15IS01b-admin-read.patch` with this step (admin may read the three types; `crm-roles.test.ts` gains the names; `crm-product-upgrade.test.ts` leaves the rules out). Tried in a clone: `crm-template`, `crm-template-reach`, `packages/config` and `audit.test.ts` pass with it (1552 tests). Before the T15IS14 patch take it back with `git apply -R`. Or release T15IS01b and T15IS14 together.

Nothing else waits for T15D. Store writes (T15DS06) are enough for the draft test.

## Report lines

- `Changed tests:` `packages/server-admin/test/crm-upgrade.test.ts` sends the template to `templates.draftApply` in calls of at most 200 operations (`DRAFT_OPS_MAX`), because the CRM now has more objects than one call takes; its assertions are untouched. By an added name only: `packages/config/test/templates/templates.test.ts` (sixteen types; each type's storage and table is now pinned, was "all json"), `packages/config/test/format/field-options.test.ts` (two delete rules). Also `packages/config/test/templates/crm-product-upgrade.test.ts` now judges the document without the later types, because an invoice line points at `product`; its assertions are untouched. `crm-roles.test.ts` is unchanged (point 2).
- `Settled details:` columns ending in `_id` have the keys `legal_entity`, `customer`, `credits`, `invoice`, `product`. Labels say "Tax" for amounts and rates. `invoice_line.product` has no index (the design names none). No system field has a required mark. Texts of `supply` and `unit` options are those of the checks in SQL and of `product`.
- The registry and the design agree on every column; nothing had to be settled between them.

## Checks

| Check | Result |
| --- | --- |
| `pnpm typecheck`, `pnpm lint` | exit 0. Test files are not type-checked by the repository; I checked mine by hand |
| `pnpm seed:templates`, twice | published, then unchanged |
| `crm-template`, `crm-template-reach`, `packages/config` | 1527 passed, on the commit alone |
| `procedures`, `inbox`, `packages/builder`, `packages/print`, `tools/seed` | 3088 passed, 3 failed: the two of point 2, and `packages/print/test/escape.test.ts`, out of memory. It fails the same way before the merge: `side-tools/env.sh` replaces the session's `NODE_OPTIONS`, and with it the 8 GB heap. With that heap: 189 passed |
| `builder-grants`, `crm-upgrade` | pass (30), run with T15IS14 on top |

`crm-template.test.ts` proves: no issue in the stack; each column of `typedTable(name)` mapped by exactly one field of a fitting kind, `posted_tax_code` among them, and no field without a column; `documentTypeOf`; keys, targets and defaults; options equal to the checks read from the database; a draft with a line whose sent number, status and total are dropped, with today's issue date and `services`; a tax row refused.

Not run: full `pnpm verify`, `pnpm check` on this commit alone, K1, K2, K4, K6, browser suites.

## For the reviewer

Tombstone tried by script (not a test): a tenant that removes `number`, `buyer_vat_number`, `posted_at` or `note` gets `invalid_column` on the type, for `number` also `invalid_label`.
