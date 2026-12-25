# TIMPVNS04 · Review

All fixes are in `packages/server/src/intake/sources/notion-cells.ts`, each with a test in `packages/server/test/intake/sources/notion-cells.test.ts`.

## Found and fixed

1. **High: a property whose id is `page` lost its second column.** Own columns were known by the start `page:`, so the end of a date (`page:end`) and the currency of an amount (`page:currency.EUR`) were taken for ours and stayed empty, counted `value_not_read`. Own columns are now known by their whole key.
2. **High: an empty cell without a count where the list was cut.** A relation with `has_more: true` and no links, or a rollup of 25 empty values, gave an empty cell, no gap and no notice. Both now give the gap and its notice. `fill` closes the gap with an empty cell when all items are there and none holds a value; before, it left the row as it was.
3. **Medium: a cut list inside a rollup array was not counted.** An entry with 25 people or 25 mentions now makes the rollup an unsure gap, as such a list does in the row itself (before, only relations with more links did). Line in `docs/DECISIONS.md`.
4. **Medium: a file's address could pass as its name.** The host was compared in lower case with the name as written, so `Example.COM/w/a.pdf` and `bücher.example/a` reached the cell. The comparison now ignores case and also uses the host as it is written in the address.
5. **Low: a date with an end but no readable start** left the end column empty without a count. It is now counted `date_not_read` for that column too.
6. **Low: a formula `{type: "unsupported", unsupported: null}`**, or of an unknown type with `null`, read as "no value". It is now counted `value_not_read`.
7. **Low: an option with an empty id** became an option with the value "". It is now left out, as one without an id already was.

## Checked, no change needed

- Keys and column names of odd, equal and `__proto__` names; the 500 fields and the groups left over; the bounds on properties, options and joined text.
- Times: 30 February, hour 25, a gap of summer time, the first and last year, an unknown zone.
- A second reading of fields by the runner's rules (`judgePage`, `noticesOf`, `fieldOf`); no notice holds a value.
- No existing expectation was removed or loosened. One existing test input got a third option (an empty id), with the same expected result.
- No frozen contract file and no path outside the step was changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Commands, after the last code change

- `npx vitest run packages/server/test/intake/sources`: 14 files, 1032 tests passed.
- Type check of the test file with a temporary config, since removed: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (`check` again after the line in `docs/DECISIONS.md`).
- No full `pnpm verify`: the brief's gate note leaves it to TIMPVNS07.
