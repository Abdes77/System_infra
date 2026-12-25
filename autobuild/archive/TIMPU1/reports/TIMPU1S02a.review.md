# Review of TIMPU1S02a

## Found and changed

1. **Minor, test too loose (fixed).** The check in `packages/intake-docs/test/documents.test.ts` that web addresses are invented looked for `example` anywhere in the whole string. A real host such as `www.example-shop.se`, `https://shop.test/example`, or one standing beside an invented one passed. No present document has such an address, but TIMPU1S02B adds 24 documents under the same test. It now takes each host out and holds it to the rule used for e-mail addresses (`example.com` or `.example`). A new case, `finds a web address that is not free`, proves it.

## Found and left

- Cosmetic: two gross prices of `clean-05` are one cent under the usual rounding of net plus 19 % (`M 4125` 225,50 for 225,505; `M 4230` 261,20 for 261,205). The file and its expected result agree and nothing adds the prices up.

## Checked

- The script, its writers and the search for places; the testing entry, the list of exports and both test files; the data of all documents except the full row lists of `clean-01` and `clean-02`.
- Pages drawn with the expected boxes on top: one or more of each of the six `clean` PDFs (Arabic and both LibreOffice ones included) and page 25 of both border PDFs; page 26 of both without boxes. Boxes sit on their values, wrapped cells included; nothing cut or overlapping. The other pages were not looked at again.
- `border-02`: the header and the first data row are the last two rows of page 25.
- No copied file, no new dependency, no frozen contract file changed.

## Commands, after the change

- `make-documents.mjs --check`: `12 documents as committed`, exit 0 (also before the change)
- `timpu1-checks.mjs guard`, `docs`, `tests`: exit 0 each
- `tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each

No full `pnpm verify`: the brief replaces it, and the review changed only a file inside `packages/intake-docs`.
