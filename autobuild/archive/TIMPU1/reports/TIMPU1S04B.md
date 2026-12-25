STATUS: DONE

# TIMPU1S04B · HTML, and what of it a person can see

## Done when

- **`html.test.ts`**: `pnpm test packages/intake-docs/test/html.test.ts`: 77 passed, 2.1 s with its hooks, one reading process. It has:
  - spans both ways, a `rowspan` that ends with its section, a `colspan` of a million (3 columns, `merged_cells`), a table in a table, a layout table (a cell of 504 characters gives lines, one of 499 stays a table);
  - 28 hiding styles, each on the element and by a rule for its tag, class and id, and 24 further forms (`hidden`, `<font color>`, `<body text>`, white in white in black, wrongly nested tags); each: nothing of the text in a line, table or notice, and the count exact;
  - 14 styles that do not hide, white text on a dark ground, visible text inside a hidden element, print rules and combined selectors not applied;
  - broken markup, 100,000 nested elements, 299,999 elements (read) and 300,001 (`too_large`).
- **Made-up documents of format `html`**: `clean-09` and `clean-10` are found whole, with names, columns, rows and places equal to the expected ones. `text-23` and `text-24` have no found table, so no wrong cell, and every expected value stands at its line and characters.
- **Gate commands**, each exit 0: `guard` (nothing out of bounds), `tests` (Test time: 12.2 s of 100 s for 10 files), `verify --only typecheck`, `lint`, `check`.

Verify: exit 0 in 1474.2 s

Its test part: 51,302 passed, 46 skipped (none in this package). The code did not change after it began.

## Measured by hand, not tests

- **Against Chromium**: 32,000 random pages with wrong tags and styles, words seen compared with `getComputedStyle`, columns of found tables with the places of the cells on the page. 131 pages differ (0.4 %). I looked at a part of them, not all. The ones seen were combined selectors, table parts without a table, the browser's heading sizes, and end tags out of order. On 12,000 pages without table parts, 2 whose styles have no combined selector gave a hidden word, both from an end tag out of order.
- **Large and hostile pages** (25 MB or 300,000 elements, real reading process): 0.2 to 3.9 s. One of 24 million `<` signs takes over 5 s and answers `time`.

## For TIMPU1S05

`giveHtml(html, collect, limits)` of `src/html.ts` takes decoded HTML and a `Collector`. It answers `{ lines, tables, hidden }`, or `null` for more than `maxElements` elements. It gives its own notices, may `send` on its way, and leaves the last `send` and the page to its caller. To know whether a body holds a table before anything is given, pass a collector whose `emit.part` keeps the parts.

Deviations:
- Files: `html.ts` (reader), `html-table.ts` (spans and judgement), `html-tree.ts` (nesting), `html-style.ts` (style rules), `html-colors.ts` (names of colours).
- Only the tokenizer of `htmlparser2` is used. The nesting of its `Parser` lets `</div>` in a cell end the table and puts a `<td>` inside an unclosed hidden `<span>`.
- The counting pass keeps nothing. The `<style>` rules are gathered in a pass of their own after it, because a rule also holds for what stands above it.
- More is hidden than the brief lists: `opacity` near 0, an element under 2 points high or wide that cuts off its content, and what browsers never show (`noscript`, `iframe` and others). Text in the colour of any background around it is hidden, not only of its own element's.
- `aria-hidden`, which the pattern in packages/knowledge skips, hides nothing here: a person sees such text.
- Tables, beyond the words of 10.1: rows and columns without text are left out; a title row above a marked header is a line; a table in which every row begins with a `<th>` followed by a value is lines with `table_uncertain`. An inner table without visible text does not count.
- Each choice has its line in `docs/DECISIONS.md` (13 lines).

Design gaps:
- 10.1 names no code for `maxElements`: `too_large`.
- 10.1 does not say what `hidden_text` counts: characters without white space, as the brief of TIMPU1S07 has it for a PDF.
- 10.1 does not say what names a table without a header: its first row with text does, as in a text table. The caller must show the names to the person. In a header of two rows the second one is a row.
- A page in another encoding named only in `<meta charset>` is read as UTF-8, else as windows-1252 with `encoding_guessed` (Q40.407): wrong letters for an old Arabic page, for example.
- Hidden text not found (D8 has the first): combined selectors, `*`, conditions other than `screen` and `all`, linked style sheets, `var()`, text moved off the page or covered.
- White text whose dark background comes from a combined selector is seen by a person and left out here; the notice counts it.

Skipped: none.

Rule 14: searched the installed packages, no registry search. `htmlparser2` (MIT) finds the tags. No CSS parser is a dependency of this package, whose list is fixed at eight, and the few declarations needed are read in `html-style.ts`. The colour names are copied from `color-name` 2.1.1 (MIT), with a row in `THIRD_PARTY.md`. From packages/knowledge/src/html.ts only the idea was taken (a stack, whole declarations), no code, so it has no row.
