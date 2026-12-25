# Review of TIMPPS04b

Four problems found and repaired. None touched a check, a test or a protected file.

| Problem | How serious | Change |
| --- | --- | --- |
| Zoho ids had 20 digits, although the helper is named `number19`: more than an id of 64 bits can hold, so no real export has one | should fix | `make/zoho-crm.ts`: one digit fewer, on both sides of every link |
| The new list `PROSPECTS` shared four telephone numbers with unrelated people of `PEOPLE`: later work on duplicates would find pairs nobody meant | should fix | `make/people.ts`: their numbers start at 240 instead of 200. Only this step's own list changed; no number is shared any more |
| The four lines of the step in `docs/DECISIONS.md` stood at the end of part 46, not at the end of `## Final build, track TIMPP` (TIMPP-DETAILS A) | minor | moved there unchanged; one line added on the first two repairs |
| `ExpectedRevenue` / `Expected Revenue` of sales in JPY was a hundred times too small, since JPY has no smaller unit. The column fills no field | minor | both makers take the amount as written |

The two zips and the two `expected` files were written again with `write.ts`. The earlier exports are byte for byte the same.

No test was added: the repairs are to fixture data, and `tools/**`, which holds the test of the fixtures, is under "Do not change". The three data repairs were proven with throwaway scripts (below).

## What was checked

- **Expected values against the real code.** A throwaway plan made from each column's `to` ran through `planSchema` and `applyPlan` of `@erp/intake` on every row of both exports. 4,041 values of `salesforce` and 3,892 of `zoho-crm`, with every issue and source id: no difference, before and after the repairs. The stage of `salesforce` depends on an override that such a plan does not hold, so its 42 rows were read by hand against `StageName`, `IsWon` and `IsClosed`: all right.
- **The brief:** the ids and their beginnings, the converted leads with their three links, parents and `ReportsToId`, tasks and notes on each kind of parent, the opt-outs, own stages, ids with and without `zcrm_`, the forms of the dates, the customer's own columns, and the tables left out.
- **The zips with another program:** opened again with Python's `zipfile` and `csv`; all 16 tables equal the generator's cell by cell.
- **README:** the headers from memory and those marked [M] agree with the notes and with the list.
- **The step's checks, after the repairs:** typecheck, lint and check exit 0; the three `crm-exports` test files 76 passed, none failed or skipped, every title counted; `timpp-noted.ts fixtures` exit 0; the `tsc` of the plan exit 0; 1,121,951 bytes of written files. The full verify was not run, as TIMPP-DETAILS A tells reviewers.
- No file was copied from elsewhere, no frozen contract file changed, no secret and no real person, number or domain is in the files.

## Left as it is

- `MasterRecordId` is filled on one account that is not deleted; a real export fills it only on deleted rows. The column fills no field, and the cell gives it data.
- `assemble` stands in `make/salesforce.ts` and `make/zoho-crm.ts` imports it from there: `make/frame.ts` is not among the files the step owns.
