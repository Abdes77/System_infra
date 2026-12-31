STATUS: DONE

# TIMPKS02B · Fixtures: the Swedish and the mixed tables, the totals

20 Swedish tables (`sv-01` to `sv-20`) and 20 mixed ones (`mx-01` to `mx-20`), 7 of each held out, in
`packages/intake/test/fixtures/tables/{swedish,mixed}.ts` and `fixtures/held-out/{swedish,mixed}.ts`; `fixtures/index.ts`
gives all three groups; the seven totals are asserted in `fixtures.test.ts`. Seven lines in `docs/DECISIONS.md`.

Verify: exit 0
Verify time: 1538 s

Counts:

In brackets the columns with a field.

| | tables | columns | with a field | person | organisation | sale | no type |
| --- | --- | --- | --- | --- | --- | --- | --- |
| all | 61 | 606 | 369 | 20 (152) | 18 (133) | 15 (84) | 8 |
| of them held out | 21 | 218 | 137 | 7 (54) | 6 (48) | 6 (35) | 2 |
| english | 21 | 221 | 139 | 8 (63) | 6 (46) | 5 (30) | 2 |
| english, held out | 7 | 75 | 51 | 3 (23) | 2 (16) | 2 (12) | 0 |
| swedish | 20 | 191 | 113 | 6 (44) | 6 (43) | 5 (26) | 3 |
| swedish, held out | 7 | 70 | 43 | 2 (15) | 2 (17) | 2 (11) | 1 |
| mixed | 20 | 194 | 117 | 6 (45) | 6 (44) | 5 (28) | 3 |
| mixed, held out | 7 | 73 | 43 | 2 (16) | 2 (15) | 2 (12) | 1 |

| kind | all | held out | kind | all | held out |
| --- | --- | --- | --- | --- | --- |
| text | 224 | 85 | email | 47 | 18 |
| longText | 7 | 2 | phone | 41 | 15 |
| number | 53 | 16 | url | 12 | 4 |
| money | 22 | 8 | choice | 54 | 19 |
| date | 47 | 20 | multiChoice | 8 | 3 |
| dateTime | 14 | 4 | identifier | 51 | 17 |
| boolean | 19 | 5 | empty | 7 | 2 |

Lists of people under a bare `Name`: 3 (1 held out); under a bare `Namn`: 3 (1 held out, 1 with `Företag`).

Fixture findings: none. Nothing in the targets, the scorer or the English tables was found wrong or changed.

## Done when

- `pnpm verify` exits 0: the last run, to its end: `Test Files 1359 passed | 26 skipped (1385)`,
  `Tests 50216 passed | 46 skipped (50262)`, `verify: ok in 1537.5 s`, `exit 0`. The 26 and 46 skipped are the numbers of
  TIMPKS02's report; none is in this package. It took five starts, see `Verify notes:`.
- `fixtures.test.ts` passes with the seven `count:` titles and those of TIMPKS02: the step's label check prints
  `28 tests passed, every label counted`; `pnpm test packages/intake/` prints `Tests 50 passed (50)`.
- `Counts:` and `Fixture findings:` above.
- The step's other checks (typecheck, lint, check, the file list, the numbers check): exit 0 each, before the full verify.

Verify notes: no failure was in this package, and nothing was changed between the runs (no test, limit or timeout).
1. Stopped by SIGTERM after 383 s when the machine was restarted; no test had failed.
2. Three failures: `packages/server/test/request-path/request-path.test.ts` (5 s timeout),
   `packages/db/test/change-feed.test.ts` (deadlock detected), `packages/db/test/feed-roles.test.ts` (lock timeout).
3. Two failures in `packages/server/test/isolation/print.test.ts`: the first a 5 s timeout, the second "what of tenant B
   changed". Read in the code, the second follows from the first: the timed-out test ends by running tenant B's own print
   job, and the tables named are those such a job writes. That is a reading, not a reproduction. The first test
   took 4.7 s and 4.9 s of its 5 s in two other full runs.
4. One failure: `packages/server/test/connectors/call.test.ts` ("takes an exclusive lock…", deadlock `40P01`).
5. exit 0. Before it the coordinator had restarted PostgreSQL with fsync, synchronous_commit and full_page_writes off.

Each named file passes when run alone. Different tests failed each time, all by time or locks, so I take it for load on this
machine; the owners of those tests may want to look at them, because they can fail again in another step's full verify.

## What the mixed group holds

Headers in capitals and with trailing spaces (mx-01, mx-05, mx-09, mx-14), abbreviated (mx-05, mx-07), without a header
(mx-03, mx-08, single ones elsewhere), repeated (mx-02, mx-05, mx-15), misspelt (mx-02, mx-10, mx-14, mx-16), two languages
in every table but the header-less mx-03; two date orders (mx-02, mx-09, mx-15, mx-20); an order that cannot be told (mx-06,
mx-10, mx-18); both decimal signs (mx-05, mx-12); codes and signs (mx-06, mx-11); an open comma (mx-10, mx-20) and an open
dot (mx-19); plain amounts, all different (mx-09); a colleague's address (mx-01, mx-06, mx-09, mx-15); zero-padded numbers
(mx-05, mx-12, mx-17); look-alike headers (`Contact date`, `Phone type`, `Phone date`, `Stage date`).

Rule 14: not searched. Fixtures are specific to this product; nothing was copied, no dependency added. Headers, value pools
and expectations are written by hand, the cells come from a throwaway seeded script outside the repository. The rules of
TIMPKS03 and TIMPKS05 were not read.

Deviations:
- `fixtures.test.ts` also got two conditions the brief does not name, both stricter: a column that expects `thousands` has a
  grouped cell, and amounts grouped by a space without a decimal sign expect `decimal: '.'`.
- The rest follows the brief.

For the reviewer, where a careful person could see it otherwise (the choices are in `docs/DECISIONS.md`):
- `125 000 kr` as `decimal: '.'` with `thousands: ' '` (sv-05, sv-16, sv-18, mx-16, mx-18); sv-18 groups with a no-break space;
- fields for columns without a header, told from the cells (mx-03, mx-08);
- `Handled by` with e-mail addresses as `owner` of a sale (mx-09);
- `Avser` as the name of a sale (sv-19); members of an association are not its employees (sv-08).
- Known limits: no percent signs, no 1/0 for yes and no, no `:-`, no web addresses without `www.` or `https://`; the kinds
  `longText` and `empty` have only two held-out columns each.

Skipped: none.
