STATUS: DONE

# T15I repairs 1

## 1. A line's net outlived its price: true
- The case: a draft with more than 1,000 lines (the line limit, not a limit of an amount). Line 10 x 6,000 = 60,000; the draft grows to 1,001 lines; the price becomes 100: totals and tax rows were emptied, the line kept 60,000, S, 25 %.
- Cause: `recalc.ts` took no line at all of a draft that is too long (`tooMany ? [] : ...`), so nothing was written on them. It was a written rule of T15IS08 ("the lines are left as they are"), with a test that asserted it. That test is replaced, because the rule let a wrong amount stand.
- Limits of the fault: the totals, the tax rows, `calculate` and the posting (refuses `too_many_lines`) were right; the first save back at 1,000 lines or fewer repaired the line.
- Repair: such a draft loses net, category and rate on every line that holds one (`linesHolding` in `rows.ts`), up to 1,000 rows a write. Once empty, nothing more is written.
- Red on the old `recalc.ts`, green now (`packages/server/test/invoicing/recalc.test.ts`): "are empty above 1,000 lines, on every line too, and come back below" (through the queue; the way back by one run of the handler), "are taken from every line of a draft that is too long, also when more than 1,000 hold one" (1,203 lines, one run of the handler).

Neighbours, tried through the queue, green before and after the repair, tests kept: a line beyond the largest amount, only the document beyond it, tax that waits, a rate no column holds, an unknown code; each from good to bad and back to another good figure, for net, tax rows and totals. Base amounts are empty on every draft (asserted). `value_not_stored` and `value_not_ready` had such a case already ("worked out only when shown, or not stored yet").

Read for the same thought, nothing found:
- `calculate.ts`: works a draft out anew; too long gives no lines and no totals.
- `post.ts`: refuses a document that is too long and writes all figures and base amounts in one change; a base amount out of range refuses it whole.
- `credit.ts` (`createCreditDraft`): copies the net, category and rate of a posted invoice, which are right for the copied line; the job follows.
- `payments.ts`: adds up the stored payments anew on a posted invoice.

## 2. The chance red: an amount looked for among random ids
- `textWithoutIds` (`test/invoicing/support.ts`) takes out whole UUIDs only; every other value and name stays. The log's `nextCursor` (base64 of a time and an id) is checked to be just that and left out.
- Used in `payments.test.ts` (the case named), `post.test.ts` (12500 in the answer of a refused posting) and the matrix `part-15-invoicing.test.ts` (seven-digit amounts, among them in the whole log).
- Planted in `procedures/audit.ts` and taken out again: the unmasked detail, the amount in `staffName`, the amount in a name of the detail: the payments case and the matrix's log case red each time. With 4321 in every `requestId` (a UUID) both stay green.
- Looked at, no such weakness: `isolation/part-15-invoicing`, `part-15-documents`, `part-15`, `matrix/part-15-documents`, `matrix/part-15`, `credit.test.ts`, `card.test.ts`: they look for whole ids, words, or numbers in a text without random ids.

## Checks
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0. After the last edit of `recalc.test.ts`: typecheck of the server package, biome on the changed files and `check:frozen` again, green.
- `pnpm test packages/server/test/invoicing` with the matrix and isolation files `part-15-invoicing`: 18 files, 495 passed, 1 skipped, exit 0. No full verify, as asked.
- `docs/DECISIONS.md`: line "T15I repairs 1". No search for existing code: nothing generic here.

Deviations: none.
Skipped: none.
Open: a draft that is too long today keeps its old line figures until it is saved once; nothing corrects it by itself.
Open: crossing 1,000 lines writes up to 1,000 lines and as many `record.updated` events, once each way (as the first figures of 1,000 lines do); each starts a job that ends at once, about 20 ms by the T15IS08 reading. Not measured here.
