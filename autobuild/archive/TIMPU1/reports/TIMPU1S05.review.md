# Review of TIMPU1S05 · E-mail

Four problems found and repaired, each with a case in `packages/intake-docs/test/email.test.ts`. Each was first shown by reading such a message in a reading process.

## Found and repaired

1. **High: wrong cells and lost text, because the text parts of a body were joined before reading.** (`src/email.ts`, `src/html.ts`)
   - A table without its end tag took the text of the next HTML part into its last cell (`7\nSent by the list`). The same happened with the parts Apple Mail writes around an attachment.
   - Two plain parts in one `multipart/alternative` became one table, with the second header as a row.
   - An open comment dropped all later parts without a notice; an open hidden element, or a `<style>` of another part, hid them.
   - Now each part is read for itself. `giveHtml` takes a list of pages; table names stay unique and `maxElements` holds over neighbouring HTML parts together. `src/html.ts` is outside "Owns"; the change is this parameter, its loop and a count of elements. `readHtml` gives the same as before and its tests are unchanged.
2. **High: hidden text given as lines (D8) when a blank line stands before the first header.** `kindOf` looks past blank lines and answers `eml`, but the parser took the whole message for a plain body, with the source of the HTML and its hidden text as lines. The blank lines are now dropped, only when `kindOf` takes what follows for an e-mail.
3. **Medium: a message saved in UTF-16** was also answered as `eml` and came out as lines of NUL characters. It is now turned into UTF-8 first.
4. **Low: a plain body of only zero-width characters** won over an HTML body without a table, so the text was lost. It now counts as blank.

Three lines `- TIMPU1S05 (review):` in `docs/DECISIONS.md`.

## Seen and left

- A message in UTF-16 with an 8-bit part that names another character set than UTF-8 comes out with wrong letters; its original bytes cannot be known.
- `kindOf` (TIMPU1S04) does not take a file that begins with the mbox line `From x@y Mon ...` for an e-mail: without the hint `eml` it is read as text, the source of its HTML included. For TIMPU1S11 or S12.
- `kindOf` answers `eml` for a message whose lines end in a lone CR; the parser needs LF, so the answer is `empty`. No wrong text comes out.
- HTML parts with a plain part between them are separate readings: two tables with the same heading can then have the same name, and `maxElements` counts anew.
- HTML of 20 MB ends as `unpacked_too_large` or `time`, in an e-mail as in an HTML file (measured side by side): a matter of the HTML reader, for TIMPU1S11.
- The design gaps in the builder's report are right as described.

## Checked without a finding

Options and limits of the installed `postal-mime` 4.2.1 against its source, `textMap` included; attached messages stay unopened; names, media types, the limits of 50 and `maxBytes`; `corrupt` and `empty`; no text of the document in an error; the test that ends the process on network use, with its control; `giveText` in `src/text.ts`. No file was copied, no made-up document and no frozen contract file changed.

## Commands, after the changes

- `node autobuild/steps/timpu1-checks.mjs guard TIMPU1S05`: exit 0, `nothing out of bounds`
- `node autobuild/steps/timpu1-checks.mjs tests TIMPU1S05`: exit 0, 603 tests in 11 files, `Test time: 12.9 s of 100 s`; `email.test.ts` 35 tests in 640 ms
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `node autobuild/steps/timpu1-checks.mjs report TIMPU1S05`: exit 0 (run before this file was written)
- Full `pnpm verify`: not run by this review. The gate note asks for it only when a review changes a file outside `packages/intake-docs`, `docs/` and `THIRD_PARTY.md`; none was.
