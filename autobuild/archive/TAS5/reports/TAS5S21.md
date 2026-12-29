STATUS: DONE

A shared copy is mailed only when every list, record, label and formula on it was read. An error that is neither a limit nor a refusal now
leaves `loadPrintCtx` unchanged when the page is given, so the job comes again. `send.ts` was right already and is untouched. Every list on
paper also skips a record it read already on an earlier page. No migration, no new dependency, no screen, no frozen file changed.

Verify: exit 0 in 2725 s

`Test Files 2639 passed | 34 skipped (2673)`, `Tests 114523 passed | 63 skipped (114586)`: the 16 tests more than TAS5S12r are this step's; it
adds no skipped test. Nothing under `packages`, `docs` or `tools` changed after that run started.

Mutation: red

## Done when

- **`pnpm test packages/server/test/share/wired.test.ts`** passes (29 tests) with `describe('a list that cannot be read')`, 5 tests.
  Each failing run is `shareSendRun` by hand with the real `cutForSender` and a `db` of the test (`listFails` in `send-support.ts`) that throws at
  the SQL statement of the list. Each asserts that the run rejects with that very error, that exactly one such statement failed, and that the cut
  had answered with nothing removed before it. The screen also names one deal, so the cut really reads the database. The next run goes through the queue.
  - `TenantBusyError`: no mail, no PDF, share and recipient `queued`, nobody told; the next run sends a PDF with the rows.
  - The same on the last attempt: the same outcome.
  - `Error('connection lost')`: the run fails, nothing is mailed, the next run sends the rows.
  - The same on the last attempt: `failed`, `copy_failed`, the sender told (`screens.share.not_sent`), no mail.
  - The second of two lists fails after the first was read (asserted): no mail; the next run sends both.
- **`packages/server/test/share/copy.test.ts`**: one case more in `describe('the copy')`: a board whose read fails; `makeScreenCopy` rejects with
  that very error and nothing is rendered.
- **`load.test.ts` and `given-page.test.ts`**: `describe('a read that fails')`, 9 tests (7 and 2).
  - With the option: a list, a record (also one behind a reference), the labels and a formula each throw the error on; an error of the formula itself
    stays an empty value; a limit and a refusal give the same result with and without the option.
  - Without it: a list, a record, a label and a formula print empty as today.
  - A given page fails and the same page by its id prints; a list the guard stopped is counted on both.
  - Outside that `describe`: a record that moves to the second page between two reads is in the result once, 300 rows of 300, and a list with a
    maximum of 250 holds 250 different rows.
- **Mutation** (the line `failOnReadError: isGiven` taken out of `buildReport`, then put back): all 5 new cases of `wired.test.ts` are red, and
  so are the new case of `copy.test.ts` and the first of `given-page.test.ts`. One older case of `wired.test.ts` ("is the address of the workspace")
  was red too, because the failed case before it left a job in the queue.
- **`pnpm test packages/server/test/share packages/server/test/print packages/server/test/reports`**: exit 0, `Test Files 38 passed | 2 skipped (40)`,
  `Tests 556 passed | 2 skipped (558)`. No case of today is edited. Two things around the cases changed: the helper `load` of `load.test.ts` takes an
  optional last argument, and the workspace of `given-page.test.ts` has one stored page more.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: each exit 0.

`cutForSender` and `trimScreen` (read in the code, no test added): `readableOf` calls `store.getMany` with no catch around it, and `cut.ts` has none,
so an error of the store comes out of both. Nothing to repair.

For the chain session: none.

Rule 14: no search; everything here is specific to this product or small glue.

Reuse: `whyEmpty`, `runContext`, `sendWorkspace` and the helpers of the share suites. New: the wrapper `watchReads` in `load.ts`, the test helper `listFails`.

Deviations: none from the brief. One choice, in `docs/DECISIONS.md` with the three lines the brief gives: `evalOnRecords` throws errors of reads and
of formulas alike, so `loadPrintCtx` hands it a store that keeps what its reads threw, and only such an error stops the load.

Limits of this step, both outside a given page today:
- An image that cannot be loaded still prints empty (`print/images.ts` catches it), also with the option. No block of a given page asks for one.
- A formula stopped by a limit or a refusal is empty and not counted, as before. No block of a given page asks for a formula of a record.

Skipped: none.
