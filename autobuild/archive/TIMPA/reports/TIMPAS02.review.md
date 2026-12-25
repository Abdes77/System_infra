# Review of TIMPAS02

One problem found and repaired. No frozen contract file was changed by the step or by this review, and no file was copied from elsewhere.

## Found and changed

1. **Minor, correctness: a question about a reference could lose the tables it asks about.** When the file's block was too large, names of context were cut from the last, and `otherTables` (the tables a reference may point to) stood last. For a table with several hundred columns the question was then still asked, and counted as asked for good, without any table the answer could name.
   Changed in `packages/server/src/intake/ai-map-request.ts`: the room for names goes to those tables first, then to the names of the asked table's other columns. New test: `size: the tables a reference may mean stay when names of other columns are cut`. One line in `docs/DECISIONS.md` (`TIMPAS02 (review)`).

## For later steps (nothing changed)

- **TIMPAS03, TIMPAS06:** a rules' new date field whose day and month cannot be told apart is asked with the question `field`, not `date_order`. The model sees `dateAlternatives` in its `format`, but is not asked to choose. If its answer is another new field, the merge drops it and the date order stays open for the person.
- **TIMPAS03:** `asked.values` holds the values as shown, cut to 80 characters. A cell longer than that has to be compared by its cut form.
- **TIMPAS06:** other tables are named only for a `reference_unresolved` question. In a table whose type is open, a column that turns out to be a reference can only point to a table that is in the same request.

## Checked

- **Withholding with `none`:** read each member that is sent. No count, example, row, format, choice key, constant, joiner or name of the plan leaves; the ranking of the types uses names and kinds only. What the plan settled can still be seen, as the brief asks and the report says.
- **Blocks:** the escape of `<` and of the line separators, lone surrogates, the cut at a pair, names such as `__proto__`; nothing of the file or the targets is outside its block.
- **What is askable:** compared with rule O8 as built in `propose.ts` of track TIMPK (label, `identifier` as `text`, no new field for a source id or a currency column); it agrees.
- **Hidden fields:** a settled key or type that is not in `targets` does not leave; read-only fields are not offered.
- **Size and going on:** a throwaway test (removed) of 1,500 random files with hostile names and cells, before the repair, at all three settings: every request at most 60,000 characters, each marker once, at most 12 columns, each askable column asked exactly once or in `never`, `from` never smaller.
- **Tests:** they assert what their titles say; none is weakened.

## Commands, after the change

- The step's test file: 45 tests passed; the step's check on the counts by title exits 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. The step's checks on the report, the decisions and the verify log: exit 0.
- The full `pnpm verify` was not run, as the brief tells the reviewer. The log of the builder ends with `exit 0`, for the code before this change.
