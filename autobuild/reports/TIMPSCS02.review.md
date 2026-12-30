# Review of TIMPSCS02: `proposeField` and `intake.plan.suggest`

No changes needed in the code. One line was added to `docs/DECISIONS.md` (finding 1). No frozen contract file was changed by the step or by this review.

## Findings, none of them a fault to correct here

1. **Low, for S06a. A column the rules filled can come back as `cannot: not_readable`.** `proposePlan` gives a column headed "Email", "Webbplats" or "Phone" its field by the header alone, also when no cell holds an address, a link or a number; `proposeField` then says it cannot be read. Seen with 600 pairs of made-up tables: 62 of 5,589 fields, all of these three kinds, and no other difference. No case file and no fixture has such a column, so KIMP60 is rightly 100 %. The answer is the better one (every value would be passed over), so it stays; the page must expect it for a column that is already in the plan. Now in `docs/DECISIONS.md`.
2. **Low, for S06a. A question no answer settles.** Where the cells hold two ways of writing in like parts (half ISO dates, half `dd/MM/yyyy`; `€1.50` beside `$2.75`), `date_order`, `signs` or `currency` is asked again after every answer. The brief asks for that ("gives the question again, never a field") and the builder wrote it down. The page should say that the cells rule the answer out, and offer text or leaving the column out.
3. **Low, a test that could say more.** In case 6 of `packages/server/test/isolation/intake-cases/suggest.ts` two pairs of answers are held equal without the answer they should be (named already in the review of S01). I put in `expect(…).toMatchObject({ status: 200, data: { ask: 'reference' } })` for the answer to the made-up table and for both answers with the made-up type. The gate's `cases` and `kpi:k1` were green with it, so the behaviour is right. I took it out again: S03 may not change `packages/server`, so a change of that file would ask for another full run of an hour and a half. Exact change on the line `For S04 or S10:`.

For S04 or S10: `intake-cases/suggest.ts`, case 6: after `[theirs, none]` add `expect(none, PATH).toMatchObject({ status: 200, data: { ask: 'reference' } });`, and the same for each entry of `unknown`.

## Faults planted

Each alone, with `propose-field`, `suggest`, `suggest-refusals` and `open` (104 tests); all taken out, `git diff` of `packages` is empty.

| Fault | Red | One test that saw it |
| --- | --- | --- |
| a hidden or unknown field answered as `field_not_writable` | 3 | suggest-refusals: a hidden one is as unknown as any |
| every ready table read | 2 | suggest: only the table and, for a reference, the tables of its type |
| `newField.key` made anew | 2 | propose-field: is written as given, its key above all |
| the first date pattern taken without asking | 3 | propose-field: with two readings are a question |
| a write of `touched_at` | 2 | suggest: nothing is written |
| a circle answered as a field (column) | 2 | propose-field: one that would close a circle is asked |
| a circle answered as a field (table) | 1 | suggest: is left out of a table and stands open |
| a `sourceId` claimed from a part of the rows | 1 | suggest: claims no own id but the one the plan has |
| the list emptied by the save that names a new field again | 1 | open: the save that answers the last question |
| the list emptied by a change of another column | 2 | open: a change of another column keeps the list |
| the exception left out: the last answer keeps the list | 1 | open: the save that answers the last question |
| a settled new field allowed another try | 2 | open: no other try of one that is settled |
| `object_stale` before the refusals of the project | 1 | suggest-refusals: when nothing can be changed |

`touched_at` took three tries. The first broke the call itself, so its 22 reds proved nothing. The second was green because row security let the planted statement change no row. The third, with the workspace set, is the one in the table. A hidden **type** answered as `field_not_writable` I did not plant; the builder's report has it.

## Also tried, with made-up tables and a script that is not in the tree

- 3,000 whole tables given another type beside a plan of three, 30 % of them as not wholly read: every answer put into the plan passes `planSchema` and `planIssues` without an error, no key stands twice in a table, and every column with data is used or open. References to a retyped table were taken out first, as the page has to.
- 8,000 single columns with random targets and random answers, wrong ones among them: each of the 3,699 fields that came back passes the same two checks.

## Read and found right

- The order of refusals; hidden types and fields are not in `targetsFor`, and `referenceTo` is given only for a type the person may import into and read, so no reference leads to a hidden one.
- The reader is limited to the project, the named keys and `ready`, within `TURN_BYTES_MAX` and 5,000 rows a table, in a read-only transaction. No refusal holds a text of the file.
- `savePlan`: turns and the job give `toAsk` themselves, so the new rule touches only a person's save. Another try joins nothing to `open` and settles nothing.
- `proposePlan` without its two new inputs takes the same path as before.
- `Outside Owns` and `Deviations` of the builder's report are true, and the switch is gone from code and `.env.example`. No copied file, no new dependency.

## Run

- `packages/intake/test` with `suggest`, `suggest-refusals`, `codes`: 37 files, 2380 tests, `KIMP60 fields=439 same=439`.
- `open`, `settled`, `plan`: 3 files, 120 tests.
- `suggest.slow.test.ts`: 2 tests, `KIMP62` p95: column 216 ms, reference 243 ms, table 269 ms; at the cap at most 630 ms.
- The line of `procedures`, `procedures-valid`, `assistant`, `billing-stage`, `api-contract`: 51 files, 2649 tests.
- The gate's `cases`, `owns TIMPSCS02`, `untouched`, `owed`: ok. `kpi:k1 --gate`: 0 leaks, 4863 cases.
- `tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0, with the line in `docs/DECISIONS.md`.
- `lint`, `cases` and `kpi:k1` ran while the lines of finding 3 were in; the file is now as it was committed.
- `pnpm verify` as a whole was not run by me: `autobuild/steps/_common.md` keeps it from a reviewer who leaves no code file changed. The step's own run is green (`TIMPSCS02.verify.json`: exit 0, 162352 tests).
