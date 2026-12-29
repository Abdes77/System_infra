# Review of the split of K1 part 14 case 11 (the job `records.import`)

The split is sound: no assertion, precondition or power to catch a leak is lost. One older fault in case 1 of the same file was
found and repaired. Only `packages/server/test/isolation/part-14.test.ts` is changed; no product file.

## Checked by reading

- The old test imported B's code, a random code, B's id, a random id and A's own code. All five are still imported: one test for
  the code, one for the id, each beside its random value, and one for the control.
- Each refusal test keeps every check: the exact status, equal to the random one, nothing of B in it, only the import bookkeeping
  changed in A, nothing changed in B, the same imported records. Fingerprints now cover two imports instead of four, so the
  check is a little stricter. The three preconditions of `foreignCells` run in both tests.
- Order in each test: queue drained, preconditions, records read, fingerprints, imports. This is the old order.
- `beforeAll` now opens the queue harness and drains A's queue once, then empties the registries, so cases 10 and `importCsv`
  still start with empty registries in file order. A failure there fails the whole describe, so nothing is hidden.
- No timeout, retry, skip or limit was added or raised.

## Run

- The file: 34 of 34 passed. The job tests take 0.2 to 0.7 s each; the old one took 2.8 to 2.9 s.
- Each of the six tests of the describe passed alone with `-t`.
- Shuffled order: seeds 1 to 4 passed and seed 5 failed in case 1 (below). After the repair seeds 5 to 14 passed.
- `biome check` of the file passed. The project's type check does not read test files; a type check of this file by hand shows no
  error in the changed lines and one older one in case 6 (totals), where the local type `Totals` lacks `day`. It has no effect on
  the run and was left.
- Not run: `pnpm verify`, `pnpm kpi:k1`, `pnpm test:split`.

## Sabotage

Each fault was put into the product, the new and the old test were run, and the product files were restored.

| Fault | New tests that failed | Old job test |
| --- | --- | --- |
| A. The store accepts an unknown entity (`entity-values.ts`) | both of case 10 | passed |
| B. A, and the import passes an unknown id on | both of case 10, `importCsv`, job with the id | failed |
| C. Another message for B's code | `importCsv`, job with the code | failed |
| D. Another message for an id another tenant has | `importCsv`, job with the id | failed |
| E. The import refuses every company | `importCsv`, job control | failed |
| F. The job writes the refused row without its company | job with the code, job with the id | failed |
| G. The job fails every import | all three job tests | failed |

Under A alone the job tests stay green, new and old: the import looks the entity up itself before the store does. Under E the two
refusal tests stay green and only the control fails. So the control must always run with them; it is in the same describe, and
every full run of the file or of K1 includes it.

## Changed

- Case 1, "the valid item of those batches alone is stored (the control)" left its row in the table. When it ran before "a second
  put of a stored day", that test failed; the committed version of the file fails the same way (seeds 5, 6 and 7). A row left
  there would also hide a refused batch that stored it. The control now deletes its row in a `finally`. No check was changed.

## Verdict

Accepted.
