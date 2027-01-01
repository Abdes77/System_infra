# TIMPU3S03B · Review

## Found and changed

1. **Serious: an entry at the top of a band got another entry's value.** `above` named every column without sides. The answer
   gives a heading's column no sides, but also none to a phone number, an amount or a name in a list. The builder asked about it.
   - Decision: **carry headings only.** `unsure` is no sufficient guard: every cell of a picture is marked, so a wrong phone number
     stands among many marked cells, while an empty cell is seen.
   - The schema and the system texts stay as they are; what is there is enough. Both texts of the first look (text and picture)
     ask for the heading's column **first**. In all made-up documents a column that is a heading stands first and is repeated.
   - picture-answer.ts: `above` holds at most the first column of the table, only without sides, only in a band.
   - join.ts: a first column can also be a name, cut off by the edge or not readable. So a value is carried on only when the
     column divides the entries: somewhere in the table two neighbouring rows of one piece have the same value in it. The other
     reading of the same entry is still asked first and needs no such sign.
   - Measured with 38 tables of the text, scan and handwritten documents, cut in two at every row, no column with sides:

     | | before | now |
     | --- | --- | --- |
     | cells with another entry's value | 131 | 0 |
     | name of the entry before given to a nameless one | 256 | 0 |
     | headings lost at the cut | 0 of 270 | 1 of 270 |

     A script outside the repository gave these figures. The bands had no overlap; with it the loss should be smaller (not measured).
   - types.ts: the comment of `above`. Its type and every signature are as before.
2. **Small, repaired with it:** a new heading column whose name one answer wrote in two ways of letters was not found in the
   table; the names are now compared with `sameName`.

Tests added: `picks: only the first column of the table can be one of headings, and only without sides`; `heading: a column that
divides no entries is none, and its cell stays empty`; `heading: that a column divides the entries may show only after the piece`.

Tests corrected: only tests this step itself had added, because the rule they hold has changed.
- packages/server/test/intake/documents/join.test.ts: seven `heading:` tests and one `marks:` test got more rows, so that two neighbours share a heading.
- packages/server/test/intake/documents/picture-answer.test.ts: in the test of cards the column looked at is the first one.

No path under `protect` was changed. docs/DECISIONS.md has two new lines, `TIMPU3S03B: (review)`.

## Checked, no change needed

- The part taken out of `checkPiece`: read line by line against the old code, the same in what it does; its tests are unchanged.
- The four texts as sentences, boxes and edges, the four turns, the sides of columns, repeated rows, names out of
  `Object.prototype`, limits of tables and columns.
- The joining: overlap by pixel rows, half of the smaller, best pairs first, edge and tie, any order of rows, the limit of 50.
- The order by page and the marks. No unfinished code, nothing copied, nothing logged.
- Leaving out `above` for a whole picture, against the brief, is right for the same reason as point 1.

## Checks

All checks of this step were run after the last change to code and docs/DECISIONS.md: exit 0 each, 546 tests passed. The full
`pnpm verify` was not run again, as the brief says of the reviewer; the next builder's covers these changes. The work counted is
within the limits, whose figures were not raised: 20,000 rows on overlapping bands `code` 59 (52), `builtIn` 1.15 (1), `memory` 69
(58); at one height 74 (72), 1.3 (1.3), 86 (86). The table under `Work:` in the builder's report has the older figures, and its
section "Whether carrying a value on is right" describes the rule before this review.

## For TIMPU3S04

- No signature changes. Rows have to keep `at` and `above` between runs, and `joinPictures` needs all rows of the document at
  once: the sign that a column divides the entries may stand in a later band.
- A heading in a band that ended `unread` is not known, so the entries after it can get the heading before it, `unsure`. The
  `unread` entry is what tells the person.

## For TIMPU3S05

- The perfect eye has to give a heading's column no sides (`left` and `right` null) and put it first in the look, as the texts ask.
  With sides nothing is carried on.
- Worth a case: a list over two bands whose first entry in the lower band has no phone number, and one without a name. Both stay
  empty.
- A heading's column that is first met in a later piece is added at the end of the table, so it is never carried on: the first
  entries of a band then have an empty cell. If a document shows that, it is a line under `Ceiling:` or a reason to look at the
  order of the columns, not at the rule on other columns.

## Risk

- A first column that is no heading but has equal neighbours, such as a firm with two contacts, still counts as one: an entry
  without a firm at the top of a band gets the firm before, `unsure`.
- Whether a live model leaves out the sides and puts headings first as asked is not measured: there is no key.
