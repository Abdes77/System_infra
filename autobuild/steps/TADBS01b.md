# TADBS01b · Read Microsoft's pages: creating, changing, places, figures, results

## Outcome

`docs/research/advertising-wire-microsoft.md` is complete: the remaining 23 operations and the open points on which money or personal
data depends.

## Read

- autobuild/SPEC.md (whole)
- autobuild/specs/part-41/wire.ts.txt (the contract); the contract's rules: `sed -n '/^.src.index.ts. exports/,/^### 14.3/p' docs/design/part-41.md`
- docs/research/advertising-wire-microsoft.md: what TADBS01a wrote (its form is yours; add to it, correct it where a page says so)
- **How to read** (whole pages would fill your context): download with `curl` as under "Rules", read the
  REST part. `guides/operation-error-codes` is 277 KB: only `grep -n -A8 'Numeric Code\*\* <n>$'`.
  Write each `### <operation>` section as soon as its page is read, before you open the next.
- For names only, the MIT-licensed Python package `msads` may be read on GitHub
  (`BingAds/BingAds-Python-SDK`); do not install or run it. When a page cannot be read, try its source,
  `github.com/MicrosoftDocs/Advertising`, folder `advertising/bingads-13`

## Owns

- docs/research/advertising-wire-microsoft.md; your lines in docs/DECISIONS.md

## Do not change

- Everything else: no package, no test, no other document.

## Interfaces

- **Form**, because the gate and the later steps look for it. Under each `### <operation>`, lines that begin `Page: https://learn.microsoft.com/…`,
  `Read: YYYY-MM-DD`, `Confirmed: yes` or `Confirmed: no, <what>`, `Request: <METHOD> <address>` (one
  line per address where an operation has several); then the fields sent (exact spelling, type,
  allowed values), the fields read, the limits, the error codes the page names, and one short invented
  JSON example of request and answer. An open point is `### Open: <name>` with lines `Answer: …` and
  `Confirmed: yes` or `no`. "The page does not say" is an answer.
- `## Operations`, added: `submitReport`, `pollReport`, `downloadReport`, `createCampaign`, `createAdGroup`,
  `createAd`, `createKeywords`, `addNegativeKeywords`, `setStatus`, `setBudget`, `setEndDay`, `setBid`,
  `uploadImage`, `listConversions`, `createConversion`, `sendResults`, `setTargets`, `readTargets`,
  `setIntent`, `placesFileUrl`, `placesFile`, `createPhone`, `attachPhone`. For each `PUT`: what happens
  to a field that is left out.
- `## Open points`, added:
  - `### Open: answer of a change`: what a `200` holds when all went well (`PartialErrors` as `[]`, `null`
    or missing). Every pause and budget cut is judged by this.
  - `### Open: location intent`: the guide `guides/show-ads-target-audience` says the wide default is added
    with the first criterion "whether or not you tried to explicitly set" one; does another page say
    otherwise, and which id has the intent row?
  - `### Open: campaign time zone`: `TimeZone` is "deprecated" and yet "Add: Required"; in whose zone does
    an ad group's end day end?
  - `### Open: report time zone` (whose days a daily report has); `### Open: leads column`
    (`ConversionsQualified` against the deprecated `Conversions`, at each of the five levels)
  - `### Open: e-mail normalisation`; `### Open: duplicate results` (the page names click id and time; what
    of entries with only a hash?); `### Open: click id tagging` (the default of
    `MSCLKIDAutoTaggingEnabled`; TADB2 sets it)
  - `### Open: image size`; `### Open: places file` (its size against our 8,388,608 bytes, its host against
    `*.blob.core.windows.net`, GZip, its columns, the word for an active row)
- `## Sensitive categories`: Microsoft's rule on personal traits, place among them, for housing,
  employment, credit and the like, with its page.

An unreachable page stops nothing: the shape is then `Confirmed: no`. Write what a page says in your own
words; no long quotations.

## Rules

- **No call to an advertising platform**, no account, no app, no real credential, no sandbox token.
  Microsoft's documentation may be read, one page at a time and only its REST part:
  `curl -s "https://learn.microsoft.com/en-us/advertising/<path>?view=bingads-13&accept=text/markdown" -o <scratch>/<name>.md`,
  then `sed -n '/zone pivot="rest"/,/zone-end/p'` or `grep -n`. The scratch folder is `.tmp/ms/`. Test values are invented: ids like `9000000101`, addresses under
  `example.com`, telephone numbers from the 555-0100 to 555-0199 range.
- **Existing code first** (builder rule 14): an installed package, then npm, then GitHub; licences
  MIT, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL only; a copied file gets its row in
  `THIRD_PARTY.md`; nothing from n8n or a project of `docs/SPEC.md` section 4; no vendor SDK. The
  report says under `Rule 14:` what was used.
- **No screen, no migration, no procedure, no feature key, no Fable, no commit.** Files outside
  "Owns" are other tracks' ground.
- A choice you had to make gets one line: `printf '%s\n' '- TADBS01b: …' >> docs/DECISIONS.md` (TADBS01a
  made the heading; look with `tail -n 5`; the file has 2 MB, never open it or print a search of it).

**Reviewer:** open again, and compare address, method, field names, types and limits
for `createCampaign`, `createAdGroup`, `setStatus`, `setBudget`, `setEndDay`, `setBid`, `setTargets`, `readTargets`, `setIntent` and `sendResults`, every row marked `Confirmed: no`, and the open points. The other operations get their second
look in the reviews of the fixtures. Correct the document.

## Done when

- `node autobuild/checks/tadb-checks.mjs research all` passes
- `pnpm check` exits 0 (only documents changed, so no full `pnpm verify` in this step)
- the report has a line `Unconfirmed:` naming every operation and open point marked `no`, and names each
  page that could not be read

## Out of scope

- Fixtures, code, `docs/HUMAN_TODO.md` (TADBS15).
