# TIMPCBS05 · Review

Two faults found in `packages/server/src/intake-setup/match.ts`, both repaired with a test.

## Found and changed

1. **High: a doubled field (KIMP40).** Repair 2 counts how many fields of a type must be created before wider ones are used. Two types that fit into one wider type
   (text and URL into long text, e-mail and phone into text) were counted while both still competed for the same wider fields, and the count could only grow.
   When one type then got its own fields, the other created one field too many beside a free wider one. The 200 fixed seeds do not reach it. Measured on the
   step's code: 1 of 2,000 further seeds of the same generator (seed 6544), and 92 of 8,000 set-ups made only of these types and two names. So the
   builder's "12,000 further seeds, no doubled field" is true for that mix only.
   Repaired: a field created early that stands beside a wider one that none of its users needs lowers the count, and the count does not grow there again, so the loop ends
   (`Findings.capped`, `Matching.lower`). Afterwards: no fault in 20,000 of the dense set-ups and 6,000 further generator seeds.
   Test: `makes no field that is not needed once another type that fits into the wider one has its own`.
2. **Middle: a wish that is left out still counted.** When a person sets `leave` and the item keeps the `mapTo` it had (what `{ ...item, choice: 'leave' }` gives), its stages still decided
   whether those of other wishes go to won or lost: a won stage went to a new open option. This was so for the role `stage` before this step, and the new `guests` did the same.
   Now such an item uses no field and has no `optionIds`. Test: `counts nothing of a wish that is left out and still names the field it had`; the
   random choices of `generated.test.ts` now send half of the `leave` items with their old members.

Both new tests fail on the step's `match.ts`. Two lines were added at the end of `docs/DECISIONS.md`. No test was loosened and no frozen contract file changed.

## Checked without a change

- The checks of `generated.test.ts` against rules 1 to 9 of the brief, and the `generator:` counts. The deviations in the report (reading of "doubled", two exceptions for draft issues, big
  set-ups left out of the "third") are stated and reasonable.
- Confirming about a third of the items unchanged alters another item in 32 of 6,000 dense set-ups (69 before the repair) and in 0 of 2,000 generator seeds. This is the report's known limit; it remains.
- The repeated matching ends and stays fast: up to 10,000 wishes of one name, competing types, and stage guests take under 0.5 s in `proposeSetup`.
- `generated.test.ts` alone takes 8.3 to 8.7 s (7.9 to 8.4 s before), limit 10 s.
- I did not repeat the eleven rules the builder broke on purpose.
- Nothing copied from elsewhere, no new dependency, no file outside "Owns" changed.

## Commands

- `timpcb-checks.mjs tests 165 ...` with all texts of the brief: 304 tests passed, exit 0; `types`, `pure`, `expected` ok
- `pnpm test packages/builder/test/schema-editor/intake-type-ops.test.ts`: 20 passed
- Full `pnpm verify` on the final code: `verify: ok in 1304.5 s`, 51,064 tests passed, 46 skipped; it includes typecheck, lint and check

Verify: exit 0
