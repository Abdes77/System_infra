# Plan review, track TSI1

Round 1, 23 December 2026: three critics on Opus, high (A architecture, B step design, C model, effort, cost). Every claim was checked against the code before it was applied; none of the 42 was wrong. "Contract" is `autobuild/steps/TSI1-contract.md`, "checks" `autobuild/steps/tsi1-checks.mjs`, P numbers `autobuild/steps/TSI1-decisions.md`.

## A: completeness and architecture

1. MUST, applied: `returnedBases` holds every returned, refused or set-aside version whatever its origin; a put-back sets aside also the version `automations.base` names (contract A, B, E; P6; tests in S03, S05, S10). Checked in `choose.ts`, `sameCode`.
2. MUST, applied: the job computes the days of units by `updated_at`; index `(tenant_id, key, updated_at)` in 4402; every write sets it; cases in S07, old units in KSI 3 (S12).
3. MUST, applied: credit only for facts stored by the version itself, no value where that cannot be told (S08 rule 6, P22).
4. MUST, applied: the memory only when the state itself was not read; a missing content goes to the kernel with the fresh state (S06 rules 1 and 2, P23).
5. MUST, applied with B7: `Summary.lastEvent`, `events` by `number`, names of staff in the reads, a read `tenantSwitches` with every key and its `rev` (contract F, P25). Not applied: `CONFLICT` carrying the current switch row, because `conflictDataSchema.current` is a record row of the tenant contract and the page reads `tenantSwitches` again anyway.
6. MUST, applied: `min(value, 10)` once in the results job (S07 rule 2, P11, the recipe). Checked: design 5.4.
7. SHOULD, applied: `noteRun` in a savepoint, a lost touch is stored afterwards (S06 rules 6 and 8).
8. SHOULD, applied: `seq` counts quiet reasons; they are in the property test (S06 rule 7).
9. SHOULD, applied: column `last_run`; in doubt it is written again (S06 rule 8, P20).
10. SHOULD, applied: a lower `format` puts the parent back, `base_seen` is format and content (S05 rules 3 and 5, P14, P24).
11. SHOULD, applied: `last_in_use_at`, and `number` and `detail.from` fixed for every move (contract A, E; P19).
12. SHOULD, applied: the rules for `p_totals` stand in contract B, one case each in S03.
13. SHOULD, applied with B11: the table in S08 rule 3; `instruction` is not asked (P21).
14. SHOULD, applied: an unknown key answers `NOT_FOUND` (S10 rule 5).
15. SHOULD, applied: `log` and `readings` write and ask for `TSI1-unreadable`, `TSI1-builds`, `TSI1-browser`.

## B: step design

1. MUST, applied: every new test file is named in a check; `tests` reads vitest's report and fails on a missing file, no passed test, a skipped or todo one. In a named folder the files the track did not touch keep their skips (`test/live`, `jobs.test.ts`: 8 today, by design).
2. MUST, applied: `fixtures` compares the three files with the last commit of S02 in the gates of S02 to S13, reviews included; the hash of the checks stands in `plan.json`, which is guarded in both phases.
3. MUST, applied: `fixtures` counts 200 cases, all different, and asks for each kind of input.
4. MUST, applied as C3: K1 and K2 run directly with 900 s; `log` writes their rows. Not applied: a `timedOut` entry that counts, because K1 is not run through the accept suite at all.
5. MUST, applied: `full` stamps the real run with the hash of the code and the counts, `verified` and `readings` compare it; suites must be newer than the last commit; a missed KSI needs `Not met:` in the report and prints "not finished". Not applied: the `verify` entry of `suites.json` as a condition (C3: it is not run there). After a review the builder's stamp stands for the commit it built: a second 25 minutes per step would buy what S13's run proves.
6. MUST, applied: common rules, "Rows that every test shares".
7. MUST, applied with A5.
8. SHOULD, applied: S10c's helper registers version 1; `.env.e2e` does have `FLEET_TICKS=off`.
9. SHOULD, applied: S10c depends on S08.
10. SHOULD, applied: `remake-dbs`, tried here (6 s); the migrator does refuse a changed file.
11. SHOULD, applied with A13.
12. SHOULD, applied: fake timers, one case with the real clock, the file under 10 s.
13. SHOULD, applied: `split` in S10.
14. SHOULD, applied: `browser TSI1S10c` asks for the stamp when `apps/` or `packages/` changed.

## C: model, effort, cost

1. MUST, applied: S06 is reviewed on Opus, high; Review F with S08 covers S03, S04, S06, S08; S10 depends on S08.
2. MUST, applied: 4402 in S08's Review F, S07's three files in S10's, S11's review on Fable when it repaired product code (PLAN_NOTES, action 3; the gate asks for the line `Repaired:`).
3. MUST, applied: `verify` and K1 directly and timed in S13 (P26). This deviates from the spec's outline, which names `accept:run --only verify`.
4. MUST, applied: S08's gate migrates and runs the tests of S03, S04 and S05, also on split databases.
5. MUST, applied: PLAN_NOTES, action 2.
6. SHOULD, applied: slow suites are marked **(gate)**. K1 stays in S03's gate, as the outline says and the orchestrator decided.
7. SHOULD, applied: one call for the three measurements, in the gate and in each of the builder's readings.
8. SHOULD, applied: S12 directly after S11.
9. SHOULD, applied: no separate `test:a11y` in S13; its entry and floor come from S10c's gate; one merge of `main` before S13 (PLAN_NOTES, actions 4 and 5).
10. SHOULD, applied in part: S10c's line is enforced; S09 stays without a full run, because its own gate runs the check, its fixtures and its one test file, and S10 follows with a full run.
11. SHOULD, applied: decisions in a file of their own, six clauses of tenancy.md for S11, two mockups each for S10a and S10b.
12. SHOULD, applied: S14 is reviewed on Opus, limited to the recipe and the runbook page.
13. SHOULD, applied: "20 to 30 minutes", when it may start, and that it runs once.

## Warnings of `ab.mjs validate`

Two, both answered in `autobuild/PLAN_NOTES.md`.

## Tried

- `fixtures`: complete and wrong files, a file changed before and after the last commit of S02, in a throw-away clone. `tests` and `split`: passing, skipped, todo, missing, a whole folder. `record`, `verified`: no run, other code, no line, green, code changed afterwards. `log`, `readings`: made-up stamps in a clone, met, missed without and with `Not met:`, code changed. `static`, `remake-dbs`: run here. `docs`, `browser`: only that they fail today; the JSON form `browser` reads was seen with another spec file. `full` was not run (25 minutes); it is `record` with the counts of `.tmp/verify/vitest.json`.
