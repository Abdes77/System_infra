# Review of TIMPVGS09

Two low errors found and repaired, both in the builder's own repairs of findings 8 and 9. Open at high: 0. `cleanData` was not changed.
No frozen contract file and no path of the protected list was changed, by the step or by this review.

## Found and repaired

1. **Low: leading zeros lost without a word** (`google-sheets-cells.ts`, `keptForm`; finding 9). A number whose shown form has over 1,000 characters lost its leading
   zeros or `+`, with no notice, and the step's test held that as right. The limit was not needed here: 100,000 characters take under 6 ms. It is taken out for this
   search, so the shown form is kept at any length. The test's last two lines, which expected the loss, are replaced by "the leading zeros of a number are kept, however
   long its shown form is" (red with the old limit).
2. **Low: finding 8 was closed in part only** (`knownZone`). The runtime also takes an offset alone (`+01:23`) as a zone. There are 2,879 of those, so they still filled the
   1,000 places kept for the whole process. Such a zone is now written `GMT+01:23`, which is reckoned without that memory; the times stay the same. The test "time zones
   nobody knows" now also reads 1,100 offsets (red without the repair). As with finding 8, it needs a Google that sends such zones.

## The four points of the chain session

1. **A format of over 1,000 characters.** A currency cell with such a pattern or shown form gives its number (`5`), an empty currency and the notice `currency_not_read` with the
   column and the count: said, not lost. A new test shows it through a whole page. A shown form over 1,000 characters of any other number was the silent case; it is repaired (1 above).
   No new notice code was needed. The longest pattern in the fakes and tests has 23 characters (`[$kr-41D]0;-0 [$kr-41D]`), leaving out the long ones made on purpose. The longest shown form seen in
   `google-sheets.test.ts` has 88. No real sheet was ever seen, so 1,000 is a judgement.
2. **The moved row: no cheap guard closes it.** The header and the last row handed on are compared already, so a row moved from below to above is seen when nothing else changes. It is missed only when another row
   above goes too. A hash of more rows already read costs no call, but sees only changes that reach those rows. To see all, every row above must be read again: at least one more call a page, growing with the sheet.
   The version of a file is in the Drive API, which needs another permission and one more call (from memory). Left as it is. For the person who runs the import:
   > If someone moves or deletes rows in the sheet while it is being imported, a row can be missing without a message; do not edit the sheet during an import, or run the import again afterwards.
3. **The three medium repairs, each taken out by itself** (four Google test files, 440 tests):

   | Taken out | Red |
   |---|---|
   | finding 1, the number of rows in the search cursor | 1: H5 "a header that moves up among the rows a search has passed" |
   | finding 2, fewer rows than asked for | 2: H4 "a number of rows that is missing or below those asked for", "every member of every answer" |
   | finding 6, each id once | 1: H7 "an id twice on one page is one row" |

   Finding 9, which the builder had not taken out: 1 red, H6 "no currency is looked for in over 1,000 characters".
4. **`cleanData`, 1.7 million empty texts**, the function alone, 5 readings each, nothing beside it:

   | Mark | One secret of one character | Three secrets, about 200 characters together |
   |---|---|---|
   | not cut | 0.70 to 0.89 s | 0.46 to 0.66 s |
   | cut once | 1.30 to 1.85 s | 1.41 to 1.84 s |
   | cut twice | 2.56 to 3.19 s | 2.68 to 2.82 s |
   | cut three times | 11.1 to 15.3 s | 117.9 to 129.9 s |
   | the old function, cut once (1 reading) | 14.0 s | 100.9 s |

   The time of the last step grows with the length of the secrets, which may be why the builder had 9.3 s and the review before 35 s. So 35 s is no upper limit. TIMPVG-F2 has these numbers in place
   of the 35 s; the entry stays open for its owner. With one private-use character three cut marks come about once in 500 million calls (reckoned, not measured).

## The two reviewer paragraphs

- **`cleanData` side by side.** The function of `6007dd8d2`, the new one and a plain cleaning text by text, on 100,000 generated answers, half with random and half with planted marks, with and without
  `numbers`: 0 differences. Marks drawn: one 97,867 times, two 845, three 1,288. A first run was thrown away: it had read `call.ts` while a planted fault was in it.
- **Planted faults** in `call.test.ts` (49 tests): "one draw only" 9 red, "a cut result is taken" 13 red (the builder had 12).
- **Tried to break the sheets source**, with a throwaway test (deleted): 2,500 made-up sheets with blank rows, titles above the header and answers that are too large, at five page sizes, against a plain
  reading of the same rows. All 2,495 that have a header were read whole, which means below the row the source takes for the header (**corrected by TIMPVGS10b:** a title row with two filled cells was not among the sheets; it is taken for the header, the real header becomes a record, and that was said nowhere until `header_not_sure`). Then one edit between two calls (a row deleted, added, moved or changed) in 2,403 reads: 779 stopped with a known code, and
  of those that went on only one left a row out: a row pushed past the end by an added one, said by `rows_added`.
- **Who can call.** Read `who can call` in google-connectors.test.ts, which passes: a workflow step on a colleague's sign-in is answered (the known gap until TIMPVH), a data source is refused.
- **Read:** the brief, the whole diff, both sources, the connector, `cleanData` and its tests, all of google-harden.test.ts.

## Left as it is

- Low: a row deleted between the two calls of a first page gives `bad_answer`, though the sheet only changed. Nothing is lost; the import has to be started again.
- Finding 9 in the builder's report and one line in `docs/DECISIONS.md` still say that a long shown form is not read. Three new `- TIMPVGS09: (review)` lines at the end of DECISIONS correct that.

## Checks after the changes

- `packages/server/test/intake/sources` and `packages/server/test/connectors`: 35 files, 1737 passed, 0 failed.
- Type check of google-harden.test.ts, typecheck, lint and check: exit 0.
- No new full run: only `intake/sources` changed (src and test), and the gate note asks for none then. The full run in `.tmp/google-verify-TIMPVGS09.json` (89,622 passed, 0 failed) was made before these two repairs.

Changed: `packages/server/src/intake/sources/google-sheets-cells.ts`, `packages/server/test/intake/sources/google-harden.test.ts`, `autobuild/FINDINGS.md` (TIMPVG-F2), `docs/DECISIONS.md`.
`autobuild/state.json` is changed too, by the step tool and not by me.
