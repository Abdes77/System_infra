# TIMPC · review of the closing (repair c2aa25caa7, merges 66dd27bd80 and c10db0091f)

Verdict: **ready. No changes needed.** No fault of this track found in the repair or in the two merges; no product code and no test was changed by this review. Every command asked for exits 0. No frozen contract file was changed.

Left in the working tree: `autobuild/kpi.json`, written by `kpi:k1` and `kpi:k2`.

## Found and repaired

Nothing. What was seen and left is under "For the chain session".

## Checked: A, the repair

**The rule (`roomIn`: no new option for a choice field with a `column`).**

- Against the migrations: the writable choice fields with a column are `unit`, `supply` and `service_place` of `invoice_line`, and each has a check on its values (1512, 1516). The other choice columns of the template (`kind`, `status`, `payment_state`, `render_state`, `delivery_state` of `invoice`) also have one and are the server's. So in the CRM template the rule hits exactly the fields whose table refuses a new value. `product` has no typed table: its `unit`, `kind` and `service_place` still take options.
- In one case it is stricter than the database must be: a typed column without a check. Only the sample table `rt_sample` has such columns. The effect there is a field of its own, not a loss.
- Every place that counts room was read (`match.ts`, `ops.ts`, `stages.ts`, `setup-wishes.ts`): all go through `roomIn`. A field that a set-up makes has no `column`, so new fields keep their 200.

**Tried through the API with a throw-away test (removed again):**

| Tried | Result |
| --- | --- |
| Units Pallet and Hour for invoice lines, as proposed | own field `x_unit`, note `too_many_options` |
| The person maps that column to `unit` and asks for the options (`order: 'last'`) | saved; the view and `ops` both say `too_many_options`, state `not_ready`; no operation |
| `settle` called all the same | settled, `unit` keeps its options, Hour is `HUR`, Pallet stays a new option in the plan and `needs.options` is 1 |
| Five rounds in one workspace: Hour; Pallet; Pallet and Box; Hour and Box; Day | `unit`; `x_unit` made; `x_unit`; `x_unit`; `unit`. One `x_unit` in the end, `unit` unchanged, `needs` 0 each time |

So nothing is left out silently: it is in a note, in a problem of `ops`, in `needs` or in `passedOver`. A mapping the person chose without `order` adds nothing, as for every field (by reading).

**The tests.**

- The repair was taken out (`roomIn` without the column) and put back. 13 tests failed: the two for invoice lines in `setup-existing.test.ts`, one each in `fields.test.ts` and `setup-wishes.test.ts`, and nine groups of KIMP40. The two for products pass either way; they guard the use of `product`, not the repair.
- KIMP40's model is corrected, not loosened. A field in a column still counts as a doubled one while it has every wished option, which is what the table accepts, and `lostThings` is stricter: the options of such a field may not change at all.
- The other changed tests change only the example (Product to Boiler). Counts, limits and assertions are the same; the words forbidden in an audit entry are one more.

**Roles and hidden things.** The repair touches no role. `problemsOf` still judges by what the person sees, so a field hidden from them gives the code of an unknown id, not `too_many_options`. By reading, and by the isolation suites below.

## Checked: B, the merges

- Of the 15 files both sides changed in each merge, every line added by either parent was looked for in the result. Missing are only lines that had to change: the counts of `tenant-tables.test.ts` (71 restore, ten transient, right by the test), and the older readings in `kpi.json` and `suites.json`. The shared documents keep both sides. Headings that stand twice in `DECISIONS.md` and `BUILD_REPORT.md` come from `main`.
- Against chain F's head this track adds only its own lines in `packages/db/src`, `packages/server-admin/src`, the assistant rules, `intake-sweep.ts` and the `intake` index files.
- **Assistant:** all six `intake.setup.*` have their row, class `never`. The new turns go through the same rules. `builder.rollback` by the assistant now needs the version the person saw; the client's way back sends it already.
- **Publishing:** the new refusals (`role_still_held`, `field_cascades`, links to a type a role gives more of) do not meet this track by reading: a set-up adds no role, makes no link that deletes along, and no rule of a role can follow a link to a type that is only now made. The whole way, the cuts and the way back pass on the merged tree.
- **Previews:** no new kind. `context.ts` only got `runtimeNow` and a comment.
- **Migrations:** none changes an intake table. The deletion proof (3002) and the restore changes were covered by the runs below.
- **Types:** the new field type `legalEntity` becomes a text in a set-up, and has a test.

## Commands

| Command | Result |
| --- | --- |
| `pnpm test packages/server/test/intake/` | exit 0; 138 files, 7,597 tests |
| `pnpm test` with `intake-setup`, `isolation/intake.test.ts`, `isolation/intake-setup.test.ts` (added), `server-admin/test/restore/intake-setup.test.ts`, `db/test/tenant-tables.test.ts`, `db/test/restore`, `server/test/assistant` | exit 0; 77 files, 3,216 tests; KIMP40: 200 set-ups, 0 role changes, 0 doubled fields, 0 operations on a second run |
| `pnpm kpi:k1 --gate` | exit 0; 0 leaks, 5,185 cases, tables 172 of 172, procedures 394 of 394, jobs 87 of 87 |
| `pnpm kpi:k2 --gate` | exit 0; 28,214 of 28,214 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0; 54 files |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0; 0 exceptions |

Not run: `typecheck`, `check` and `lint` (no code or test changed), `pnpm verify` as a whole and the browser suites. A real load does not exist yet (track TIMPS); records were written with `records.create`.

## For the chain session:

1. `autobuild/kpi.json` holds the K1 and K2 readings of the merged tree: commit it. `docs/acceptance/suites.json` is chain F's reading, not one of this tree.
2. **T15I, not repaired:** the builder still lets a person add an option to `invoice_line.unit`, `supply` or `service_place`, and every record with it is then refused. An import matches that option by its name and uses the field, so its lines would fail too. The cure belongs in `packages/config` or the registry of typed tables.
3. **T15I, to think about:** `product.unit` takes a new unit and `invoice_line.unit` does not. An imported product can have the unit "Pallet" that no line for it can have. Nothing in the server copies the unit to a line today; whoever builds that screen has to know.
4. **TIMPS and the screens:** `settle` does not refuse a set-up for which `ops` says `not_ready` with `too_many_options`; the option stays new in the plan (`needs.options`). That is as `setup-settle.ts` says and older than the repair, but the load must leave such values out and say so.
5. Point 2 of `TIMPC-merge-t15i.md` stands: who has `customize` but fewer rights than `admin` learns only at publishing that the set-up is refused.
