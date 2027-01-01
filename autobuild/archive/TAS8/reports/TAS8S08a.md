STATUS: DONE

Verify: exit 0 in 1762.6 s

That is the fourth full run on the same code; the first three exited 1 on tests outside this step. See "Full verify, all four runs".

## Done when

- **The table's test.** `pnpm test packages/server/test/assistant/decide-table.test.ts`: exit 0, `Test Files 1 passed (1)`, `Tests 30 passed (30)`. The file itself takes 0.4 s (`endTime - startTime` in the JSON report). The whole command takes 8.3 s of wall time, because the repository's global database setup needs about 6 s before any test file (the neighbour `mode.test.ts`: 7.5 s). I read "under 5 s" as the test file's own time; measured on the whole command it does not hold, and no test file here can meet it.
- **No import of `src`.** `grep -nE "from '" packages/server/test/assistant/decide-cases.ts packages/server/test/assistant/decide-expected.ts` shows two lines: `'../../../ads-signals/test/random.ts'` and `'./decide-cases.ts'`.
- **The three phases.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (39.6 s, 6.5 s, 132.6 s). The typecheck phase does not cover `packages/server/test` (its tsconfig includes `src` only), so I also ran `tsc --noEmit --strict --noUncheckedIndexedAccess` on the test and what it imports: exit 0.
- **Full `pnpm verify`.** Exit 0, `Test Files 1589 passed | 26 skipped (1615)`, `Tests 62592 passed | 48 skipped (62640)`. Log: `.tmp/verify-TAS8S08a.log`.

## Full verify, all four runs

No file of the repository changed between the runs.

| Run | Result | What failed | Log |
| --- | --- | --- | --- |
| 1 | exit 1, 2295.1 s | `tools/kpi/test/kpi.test.ts` (10 s hook limit), `tools/db/prune-test-tenants.test.ts` case (d) (120 s limit) | `.tmp/verify-TAS8S08a.first.log` |
| 2 | exit 1, 2015.4 s | `packages/server/test/isolation/schedule.test.ts`: `schedule.book` answered 422 `schedule_slot_unavailable` while the test world was built | `.tmp/verify-TAS8S08a.second.log` |
| 3 | exit 1, 2300.3 s | the two of run 1, and `packages/server/test/request-path/request-path.test.ts`, "a locked tenant answers 402 on every procedure" (5 s limit) | `.tmp/verify-TAS8S08a.third.log` |
| 4 | exit 0, 1762.6 s | none | `.tmp/verify-TAS8S08a.log` |

- None of these files uses anything of this step, and each passed when run alone afterwards. The three of run 3 are the same three that failed in the first run of TAS8S02.
- Before run 4 I cleaned the local test database: `prune-test-tenants.mjs --all` (2,427 closed test tenants deleted) and `vacuumdb --full erp_test` (590 MB to 79 MB). Each full run leaves about 2,500 test tenants. Run 4 passed after that, but one run does not prove the database size was the cause. **These tests can fail again**, in the gate too.
- Run 2 is another kind of failure: a wrong answer, not a time limit. My guess, not proven: the first free slot ran out between `schedule.slots` and `schedule.book` in `packages/server/test/isolation/world.ts`. That is for whoever owns that file.

## What was built

- `packages/server/test/assistant/decide-cases.ts`: `kasCases()`, 12,000 cases, seeded. First all 1,024 combinations of the settings, then every variant with every class 50 times, then 7,376 at random. The two sides share no list or money object, and money sometimes has its members in the other order, so comparing with `===` or `JSON.stringify` gives wrong answers.
- `packages/server/test/assistant/decide-expected.ts`: `coveredBy`, 13 `rows`, `expectedOf`. The `design` text of a row names the section and follows its sentence; some are shortened, and "the 21st asks" is the brief's wording.
- `packages/server/test/assistant/decide-table.test.ts`: 30 tests. It lists the differences between change and permit entry and compares them with what the variant's name promises.
- `docs/DECISIONS.md`: two lines.

Answers in the list:

| Class | run | ask | refuse |
| --- | ---: | ---: | ---: |
| `read` | 1,610 | 0 | 476 |
| `write` | 548 | 4,056 | 1,156 |
| `always` | 0 | 1,039 | 1,035 |
| `never` | 0 | 0 | 2,080 |

The least used row of the table decides 55 cases.

Extra check, in a scratch file that is not in the repository: a strict comparison written for this agrees with `coveredBy` on all 12,000 cases. Ten versions with one fault each (ignoring `used`, the kind, the type, the record, a missing record or a missing field; comparing with `===`, with JSON, by deep equality only, or loosely) each give between 348 and 2,209 wrong answers.

## Doubts between two readings

- **`no_record`.** In half of the cases the permit's entry names no record either. Two missing names could be read as "the same record"; the table says not covered, the stricter way. `permitCovers` has to refuse an update without a record explicitly.
- **`other_kind`.** "The rest equal" means that both sides hold the same record id, so in some of these cases a create names a record. Where the change is a create, half name none on both sides.
- **`permit.source`.** It is drawn at random and no row reads it: D7 sends a file's save through `decide` "as any other unasked save".

Deviations:

- Half of the random part is a `write` for which nearly everything says "run". The brief says "drawn at random"; with even chances I estimate about ten unasked saves in the list, too few to measure the permit with. Now there are 548.
- 12,000 cases instead of 10,000, and three constants (`CLASSES`, `MODES`, `VARIANTS`) and the type `FieldValue` are exported for the test.

Reused: the seeded generator `packages/ads-signals/test/random.ts` is imported, not copied (rule 15; other tests here import test helpers across packages too). No search for outside code: the step is platform-specific (rule 14).

Not looked at: `decide.ts`, `permit.ts`, `runAction`, or the brief of TAS8S08br. `autobuild/state.json` was already changed when I started; I did not touch it.

Skipped: none.
