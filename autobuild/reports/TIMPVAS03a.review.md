# Review of TIMPVAS03a · The pure part: columns and cells

Two problems in the code, both repaired, and five rules no test held. No frozen contract file is touched, nothing is copied from elsewhere, and there are no stubs.

## Found and changed

1. **Notices named fields that have no column (medium).** The brief: "A notice for a field without a column has no `column`, only the count."
   `field_left_out` (button, manualSort) and `field_broken` carried the field's name, one notice a field, and two tests asserted it; the builder's report did not list it as a deviation.
   Now both are only counted. Those two tests were wrong against the brief and are corrected, a third has cases for named fields added; the test of the notice limit used 3,000 buttons, which now make one notice, so it uses 3,000 percent fields and also checks `too_many_fields`.
2. **Values lost in columns that hold objects of their own (medium).** The forms "AI text" (`state`) and "barcode" (`text`) were looked for in every column.
   A type that is new to us with `{ "state": "open", "city": "X" }` gave an empty cell and `ai_not_ready`; `{ "text": "t", "lang": "en" }` gave only `t`. The table asks for the JSON text.
   A file, person or link with an added member `state` was emptied the same way, and Airtable's page says new members may come at any time.
   Now the two forms are not looked for in columns of type `other`, `user` and `reference`. `{ error }` and `{ specialValue }` without `state` still count as `error_cells` in any column. Two tests added.
3. **Rules without a test (low).** Taking each of these out stayed green: a cell counts once for a code; an id with `:`; an id over 200 characters; `isValid: false` on the field itself; a currency symbol with spaces round it. Three tests added; each removal is now red.

## For DECISIONS

To be carried over by TIMPVAS03 with the lines of the builder's report:
- the forms `state` (AI text) and `text` (barcode) are not looked for in columns of type `other`, `user` and `reference`: those hold objects of their own, whose members are Airtable's to add.

## What I ran

- The step's tests: 117 passed, none failed, skipped or todo (the builder's report says 112, the number before this review). The gate's `tsc` line: exit 0. Typecheck and lint side by side: exit 0. Check: exit 0. No full `pnpm verify`, as the gate note says.
- 26 planted faults, one at a time: 21 red at once, the other five are point 3 and red with the new tests. Among them: the made columns before `createdTime`, the place of an unknown person dropped, the name judged by `column`, `$` read as USD, `in` for `Object.hasOwn`, a loading AI text shown, the code without an amount.
- A probe with shapes the brief does not name: new types with `state`, `text` and nulls, lookups of checkboxes, percents, times, currencies and unknown types, `{}` as a person, a list of amounts, `1e21` and `1e-9`, U+0000 in an option.
- Speed with ten types mixed (people, selects, links, files, AI text, amounts), 100 records of 500 fields on a loaded machine: 180 ms of CPU cold, 106 ms after that. The test in the file has text columns only; the mixed case holds the 200 ms, but cold with little room.

## What I read

The brief, the diff, `define.ts`, `cells.ts`, `table.ts`, `run.ts` lines 415 to 680 (`fieldOf`, `noticesOf`, `judgePage`), the design's section 4, the review's section 1, the steps TIMPVAS03 and TIMPVAS03b where they use this file, and Airtable's field-model page.

## Left as it is

- A lookup of times keeps Airtable's own text, not `isoTime`: the saved type is `text`, so the row cannot know. The builder's report says so.
- A lookup of checkboxes writes a given `false` as `false`, for the same reason.
- "Nothing throws" holds for everything JSON can hold, which is all `ctx.call` returns. An object with a getter that throws would still throw; it cannot come from there.
