# Review of TIMPU1S02B

No fault in the code, the files or the expected values. Three rules in data files were incomplete or wrong; all three are minor and repaired. No made file and no expected file changed.

## Found and changed

1. Minor, `documents/data/text-10.json`: the rule did not say why "a metre", "a sheet", "a bundle" and "each" are in no column, although the step's own line in `docs/DECISIONS.md` says the `rule` names such words. Added.
2. Minor, `documents/data/text-18.json`: the motel wants "Mondays and Thursdays", the expected day is "Mondays". The text supports it, but the rule did not explain it. Added.
3. Minor, `documents/data/text-20.json`: the rule placed Frau Yıldız in the last paragraph; she stands in the one after the list. Corrected.

No test was added: a rule is an explanation for people and changes no behaviour.

## Found and left

- `documents/files/text-20.eml`: the `From` line is 83 characters long; RFC 2047 allows 76 for a line with an encoded word. Python's `email` parser reads it without a defect.
- The boxes in PDFs are not looked at by `documents.test.ts` beyond their shape, only by the script (`--check`), as the step's report says.
- A value wrapped inside a paragraph has a box that also holds other words (seen in `text-01`, `-03`, `-08`). It follows from one box a `Place`, and is recorded in `docs/DECISIONS.md`.

## Checked

- The changed scripts and the test were read; the content of all 24 data files was compared with the expected rows.
- Boxes of all 10 PDFs, with a second tool: the text `pdftotext` finds in each box was compared with its value. Differences were only neighbouring punctuation, and the wrapped values named above. All pages were also looked at as pictures with the boxes drawn: nothing cut or overlapping.
- The five Word files as printed by LibreOffice; `text-16`, `-17`, `-19`, `-20` decoded with Python's `email` package (no defects); `text-18` and the four pasted files as text.
- The counts and cases of the brief. No frozen contract file changed; nothing was copied, so `THIRD_PARTY.md` needs no row.

## Commands, after the changes

- `node packages/intake-docs/tools/make-documents.mjs --check`: exit 0, `36 documents as committed`
- `timpu1-checks.mjs` `guard`, `docs`, `tests`, `report`: exit 0 each
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each

No full `pnpm verify`, as the gate note allows: the review changed only files in `packages/intake-docs`, and this report.
