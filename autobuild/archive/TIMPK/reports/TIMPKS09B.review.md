# TIMPKS09B · review

Verify: exit 0
Verify time: 1305 s

## Found and changed

1. Minor (honest tests): the generated tables should show that detection and proposal always give the declared shapes, but
   the `format` of a column profile and the `open` list of `proposePlan` were never looked at, so a wrong one would have
   counted as no bad shape. Both are now checked (`isProfileOf`, `isOpenItemOf` in `packages/intake/test/generate-tables.ts`).
   All 2,000 tables still give 0 exceptions and 0 bad shapes, so `src` needs no repair.
2. Minor (honest tests): nothing showed that the check of a profile refuses anything. New test `the shape checks refuse what is
   no answer of detectColumns or proposePlan` in `packages/intake/test/generated-tables.test.ts` (11 wrong profiles, 4 wrong
   open items). The file now has 22 tests, not the 21 of the builder's report.
3. One line in `docs/DECISIONS.md` for these checks, which go beyond the breaches the brief names.

No figure moved: the `READINGS` line is still the one in the builder's report.

## Checked, no change needed

- The generator, measured with a temporary copy (removed): 928 objects, all with rows; 114 reference fields (85 by id, 29 by
  column) with 1,073 values; 1,464 amounts, 48 money fields with a currency column; 1,871 dates; 1,065 users. About 1,060 hostile
  cells and 9 very long ones are read by a field in `applyPlan`; 72 fields come from odd or hostile headers. Only 2 of the 928
  objects come from tables of the pools, so those tables test mostly detection and the choice of a type.
- The command: rounding and limits come from the scorers; `pass` of KIMP2b needs all three figures of all three sets; the gate
  fails for exactly the figures the brief names; `--print` writes nothing; a wrong flag exits 2 before anything is computed.
  It prints figures only, no header, id or miss of a held-out or fresh table.
- `autobuild/kpi.json` and `docs/KPI_LOG.md` are unchanged. No frozen contract file changed, no copied file, no new dependency.
- The step's checks all exit 0 after the last change, then the full verify (run twice, the second after the container restart).
