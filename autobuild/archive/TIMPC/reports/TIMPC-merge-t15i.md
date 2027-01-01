STATUS: DONE

# TIMPC · repair after the merge of main a2562ec47d (T15I)

All 29 failures had one cause, and there the product was right: the tests used "Product" as a record type the workspace lacks, and the CRM template has it now. Judging the product against T15I's types showed one real fault in TIMPC's own code, in another place; it is repaired with tests that fail without the repair.

## The cause of each failure

Read from a run of the three files before any change (29 failed, 30 passed), by the message and the difference of each.

| Tests | What failed | Why |
| --- | --- | --- |
| `setup.test.ts`, 3 of "the whole way" | `x_product is not published` | the set-up used `product`, so no `x_product` was made |
| `setup.test.ts`, 16 "cut" and 3 "colleague" | the end is not equal to that of the uncut way | the only difference is the `objectId` of the two items "Product" and "Name". They say `map` now, so their own id is used for nothing and has no name to compare by. Everything else of the end was equal |
| `setup-back.test.ts`, 1 | the id of `x_product` is undefined | as the first row |
| `setup-back.test.ts`, 2 "load stands" | `records.create` with no `typeId` | as the first row |
| `setup-ids.test.ts`, 4 | `nothing` instead of `ready`; "gives no operations" twice; `state` not `ready` | all four the same: the plan's "Product" or the colleague's own found the template's type, so there was nothing to make |

With another name for the example and no other change to these checks all 29 pass (run with the repair below in place).

## Is the product right? What was tried through the API

| Tried | Result |
| --- | --- |
| Products as the administrator, with one unit and one column the template lacks | `product` is used; one field and one option added; no role touched; settled; the way back works |
| Products as `finance` (may write products, may not change the workspace), nothing missing | settled without the builder, and taken back |
| Products as `sales` (reads products only) | proposed as new, `not_allowed` with the missing grants: as designed for a target one may not write |
| A role with `customize` and the builder's grants that only reads `product` | a second "Product" is proposed, as designed; publishing is refused with `exceeds_own_rights` at the role `admin`. The same with "Lighthouse", which the template never had: not from this merge, see below |
| Invoices with Number, Total, Status and Kind (the server writes these) | not used and not told of; fields of their own are made; published and settled |
| Invoice lines with the unit "Box" and the supply "Rental" | **a fault, below** |

- **Hints** (`templates/crm/intake/setup.json`): still right. `product`, the invoice types and the new fields of `company` have no stage, tags or owner field a person may write (`status` of an invoice is the server's). Not changed.
- **Roles:** `setupOps` adds a rule only for record types of its own `create` items and only to roles with `customize`; the new case checks that no role changes when `product` is used.
- **Required fields** that no column fills are a warning of the plan (`required_not_mapped`) and stop no settling.

### The fault, repaired

An import of invoice lines could add an option ("Box") to `invoice_line.unit` or `supply`. It was published and settled, but the table has a check on its values, so the store answers each record with that option 422 `unknown_option`. Shown before the repair: a line with `HUR` was written, the same line with the new option was refused.

Cause: the matching took every choice field with fewer than 200 options as one that takes more. Repair: `roomIn` (`intake-setup/fields.ts`) gives a field with a `column` no room; `match.ts`, `ops.ts` and `setup-wishes.ts` use it in the place of their own counts. With all its options there such a field is used. A new column with another one gets a field of its own beside it, with the note `too_many_options`; where the plan names the field itself the item is left out with that note. No new code, so the API contract is as it was.

## The tests

Changed, example only ("Product"/`x_products` is "Boiler"/`x_boilers`); no assertion removed, skipped or loosened, no timeout raised, and no test looks up whether the template has the type:

- `setup-client.ts`: the table, label and key of the first type of the old system; still 3 types with 3 fields each and two pipelines of 12 stages.
- `setup.test.ts`, `setup-back.test.ts`, `setup-ids.test.ts`: the keys and labels that follow from it.
- `setup-support.test.ts`: the words that may not stand in an audit entry have `boiler` besides `product`: stricter.

Changed in substance, **please look at this one**: `intake-setup/generated.test.ts` (KIMP40). Its own model of "a field that would have fitted" said that any choice field with room fits; after the repair two seeds (146, 192) were counted as doubled fields for `x_unit` beside `unit` and `x_supply` beside `supply`. The model was wrong by the proof above: such a field fits only while it has every wished option. To keep the test as strict, it now also requires that the options of a field in a column never change. Against the code before the repair this new rule fails in 10 seeds.

New:

- `intake/setup-existing.test.ts` (4 tests): products use the template's `product`, no second one, only what is missing is added, published, settled, a second round adds nothing, the way back takes back only that and the record stays; the same for `finance`; and two for invoice lines. The two for invoice lines failed before the repair.
- one test each in `intake-setup/fields.test.ts` and `intake/setup-wishes.test.ts` for the repair; both fail against the old code.

## Commands

| Command | Result |
| --- | --- |
| `pnpm test packages/server/test/intake/setup packages/server/test/intake-setup packages/server/test/isolation/intake.test.ts packages/server-admin/test/restore/intake-setup.test.ts` | exit 0; 25 files, 650 tests passed. `KIMP44: 3 types, 10 fields, 13 options, 17 cuts, 0 open, 0 doubled`; `KIMP40 200 set-ups: 0 role changes, 0 doubled fields, 0 operations on a second run` |
| `pnpm test packages/server/test/intake/` | exit 0; 126 files, 7,262 tests passed |
| `pnpm kpi:k1 --gate` | exit 0; 0 leaks, 5,146 cases, tables 171 of 171, procedures 388 of 388, jobs 86 of 86 |
| `pnpm typecheck` | exit 0 |
| `pnpm lint` | exit 0 when run alone; beside the other two it was killed for lack of memory (137) |
| `pnpm check` | exit 0 |

Documents: `docs/ARCHITECTURE.md` (new part "What the template has already", limits, proof), `docs/BUILD_REPORT.md`, two lines in `docs/DECISIONS.md`, one KIMP44 row in `docs/KPI_LOG.md`.

Deviations: none. Skipped: none. Not run: `pnpm verify` as a whole, K2 and the browser suites. A real load into `product` or `invoice_line` was not tried: records were written with `records.create`.

NOT FROM BLOCKS: no screen.

## For the chain session:

1. **T15I (or the track of the typed tables):** the builder accepts an option added to `invoice_line.unit`, `supply` or another choice field whose column has a check. It is published, and every record with it is refused (`unknown_option`). The registry (`packages/records/src/model/typed-tables/`) does not say which columns have fixed values, and `packages/config` does not refuse it. Not repaired here; the import does not do it any more.
2. **Older than the merge, not repaired:** a person with `customize` and the builder's grants, but with fewer rights than the role `admin`, is given operations for any new record type that `builder.publish` then refuses (`exceeds_own_rights`), because the set-up adds the rule to every role with `customize`. Nothing is changed, but the draft stays open and the set-up does not say beforehand that it will be refused.
3. The change of KIMP40's model above deserves a look in the review.
