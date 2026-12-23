# Plan review, track TADO

## Decided by the planner

- **Free: TADOS02, TADOS03, TADOS04**, as the spec's writer held, each judged again against `main` of 23 December 2026.
  - TADOS02: cases are data; the permissions `advertising.*` stand in them as text and are not in the staff matrix before TADOS14.
  - TADOS03: the migrator applies every file that is not recorded yet, whatever its number, and `check:migrations` knows no order; the
    foreign keys go to `platform.tenants` only; `RESTORE_OUTSIDE` is compared with the catalog, which then has the tables.
  - TADOS04: a pure function of facts whose shape stands in `autobuild/steps/TADO-contract.md`, section 4.
- **TADOS06 is not split** into the three wires that are in `main` and the two that are not. The later half would edit the same two files
  and the same dependency lines, with a second builder, review and full verify for about 100 lines, and nothing waits for the first half.
- **Nothing else is split off as free.** The numbers of a stop come from one SQL query, so a function beside it would be a second
  implementation; contracts without handlers fail the staff coverage test; cursors alone are too small to be a step.
- **TADOS05 and TADOS06 come after TADOS01**, as asked; by their own needs they could start when TADH, or TADG and TADB, are in `main`.
- **TADOS01 has kind `integrate`**, not `docs` as in the spec's outline: only then does the run stop for its "Plan changes needed", and a
  builder may not edit a brief itself.
- **The gate**: `autobuild/steps/tado-checks.mjs` (`save` runs the full verify and writes the line only after exit 0; `verified` fails
  without the line, on a red or partial run and when code changed after it). Tried on each of these states with a stand-in for `pnpm verify`, not yet with a real full run. The acceptance step's
  gate runs `pnpm verify` itself, as a check with 3,600 s, because the plan's 1,000 s are too short on four processors
  (TADFS15: 1,735 s, green). The limit itself is unchanged.
- **Fable** only for the reviews of TADOS11 and TADOS14, as the spec's outline says; the chain session wrote TADOS10 and TADOS13, and the
  Fable reviews cover these two steps as well.

## Warnings of validate

None: `node autobuild/ab.mjs validate` reports no error and no warning.
