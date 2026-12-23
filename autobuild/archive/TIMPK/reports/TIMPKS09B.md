STATUS: DONE

# TIMPKS09B · 2,000 generated tables (KIMP9) and the readings command

Verify: exit 0
Verify time: 1350 s

KIMP2a: all tables 100 % (606 of 606), held-out tables 100 % (218 of 218); met
KIMP2b: all tables right 71.2 % (263 of 369), wrong 0 % (0), type 77 % (47 of 61, MISSED, limit 80 %); held-out tables right 61.3 % (84 of 137), wrong 0 % (0), type 66.6 % (14 of 21, MISSED)
KIMP2b fresh: missed on the fresh set: right fields 33.3 % (42 of 126, limit 60 %) and right types 47.6 % (10 of 21, limit 80 %); wrong 1.6 % (2, limit 2 %)
KIMP9: 0 exceptions and 0 bad shapes over 5,000 generated rows and 2,000 generated tables
Repaired: none

## Done when

- `pnpm verify` exits 0: run once, in the background, after the last change: "Test Files 1378 passed | 26 skipped (1404), Tests 52042 passed | 46 skipped (52088)", "verify: ok in 1349.4 s", "exit 0".
- `generated-tables.test.ts`: `pnpm exec vitest run packages/intake/test/generated-tables.test.ts`: 21 tests passed (20 `tables: seed …`, 1 `same seed: …`). "KIMP9 tables: 2000, objects 928, fields 5218, values 44665, exceptions 0, bad shapes 0". The fewest objects of one seed are 43 (at least 25 asserted).
- `tools/kpi/test/intake.test.ts`: `pnpm test tools/kpi/test/intake.test.ts`: 6 passed, in the groups `print:`, `write:` (2), `gate:` (2), `flags:`.
- `pnpm exec tsx tools/kpi/intake.ts --print --gate`: exit 0. Its last line:

READINGS {"KIMP2a":100,"KIMP2aHeldOut":100,"KIMP2b":{"right":71.2,"wrong":0,"type":77},"KIMP2bHeldOut":{"right":61.3,"wrong":0,"type":66.6},"KIMP2bFresh":{"right":33.3,"wrong":1.6,"type":47.6},"KIMP9":0}

  and its other lines:

    KIMP2a: all tables 100 % (606 of 606), held-out tables 100 % (218 of 218)
    KIMP2b: all tables right 71.2 % (263 of 369), wrong 0 % (0), type 77 % (47 of 61); held-out tables right 61.3 % (84 of 137), wrong 0 % (0), type 66.6 % (14 of 21)
    KIMP2b fresh tables: right 33.3 % (42 of 126), wrong 1.6 % (2), type 47.6 % (10 of 21)
    KIMP9: 0 exceptions, 0 bad shapes over 5000 generated rows and 2000 generated tables
    MISSED KIMP2b all type: 77 %, limit 80 %
    MISSED KIMP2b held-out type: 66.6 %, limit 80 %
    MISSED KIMP2b fresh right: 33.3 %, limit 60 %
    MISSED KIMP2b fresh type: 47.6 %, limit 80 %

- The lines `KIMP2a:`, `KIMP2b:`, `KIMP2b fresh:`, `KIMP9:`, `Repaired:` are above.

Also run before the full verify: the step's checks for typecheck, lint, check, `pnpm test packages/intake/` (1870 passed), the counted titles, 200 tables of another seed (20261221) and the browser bundle of the package: all exit 0.

## The generator, for the reviewer

Counted once with a throwaway copy over the 2,000 tables: the values read include about 1,000 references, 1,400 amounts (some with a currency column), 2,000 dates, and new fields of every kind (some under keys made from hostile headers); rows with hostile and very long cells reach `applyPlan`, and issues of email, phone, date, number, money, URL, boolean, range and unknown currency occur.

## Existing code (rule 14)

No search: the generator builds on `test/generate.ts` and the fixtures' targets, the command on the scorers and on `writeReading` and `logRow`; all of it is specific to this product. No new dependency, no copied file.

Deviations:
- The tables headed by a target's labels also get, now and then, one column under a header of the pools and a `Currency` column beside an amount (docs/DECISIONS.md).
- `kpi:` no `package.json` script, as the brief says; the command makes `docs/` under its root before it appends to the log (a temporary root of the tests has none).
- `autobuild/state.json` showed as modified before this step began; it was not touched.

Skipped: none. No UI in this step.
