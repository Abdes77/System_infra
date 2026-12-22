# TADBS01a · Read Microsoft's pages: common part, errors, accounts, structure, manager

## Outcome

The first half of `docs/research/advertising-wire-microsoft.md`, the one place where later steps look up a request or an answer of
Microsoft Advertising's REST interface, version 13: what holds for all operations, the error codes,
and the eight operations that read accounts and structure and manage our own account. It also names
the code or package this track uses for each thing it needs (`autobuild/CHAIN_E.md` difference 5).

## Read

- autobuild/SPEC.md (whole)
- autobuild/specs/part-41/wire.ts.txt (the contract); the contract's rules: `sed -n '/^.src.index.ts. exports/,/^### 14.3/p' docs/design/part-41.md`
- docs/design/part-41.md, sections 3.1 (Microsoft), 11 from "Notes for tracks", 13.1, 13.2
- docs/research/advertising-apis-search.md section 2; docs/research/advertising-managed-accounts.md
  section 3 (a start, not the truth)
- autobuild/specs/part-41/platform-reuse.md: only the headings and what fits a pure package
- **How to read** (whole pages would fill your context): download with `curl` as under "Rules", read the
  REST part. `guides/operation-error-codes` is 277 KB: only `grep -n -A8 'Numeric Code\*\* <n>$'`.
  Write each `### <operation>` section as soon as its page is read, before you open the next.
- For names only, the MIT-licensed Python package `msads` may be read on GitHub
  (`BingAds/BingAds-Python-SDK`); do not install or run it. When a page cannot be read, try its source,
  `github.com/MicrosoftDocs/Advertising`, folder `advertising/bingads-13`

## Owns

- docs/research/advertising-wire-microsoft.md; docs/DECISIONS.md: add the heading `## Final build, track TADB` at its end
  (`printf '\n## Final build, track TADB\n\n' >> docs/DECISIONS.md`), then your lines

## Do not change

- Everything else: no package, no test, no other document.

## Interfaces

- **Form**, because the gate and the later steps look for it. Under each `### <operation>`, lines that begin `Page: https://learn.microsoft.com/…`,
  `Read: YYYY-MM-DD`, `Confirmed: yes` or `Confirmed: no, <what>`, `Request: <METHOD> <address>` (one
  line per address where an operation has several); then the fields sent (exact spelling, type,
  allowed values), the fields read, the limits, the error codes the page names, and one short invented
  JSON example of request and answer. An open point is `### Open: <name>` with lines `Answer: …` and
  `Confirmed: yes` or `no`. "The page does not say" is an answer.
- `## Common`: hosts, headers, id form, `TrackingId`, how a fault and a partial error look, dates.
- `## Operations` with `listAccounts`, `getAccount`, `listObjects`, `getObject`, `findByMarker`,
  `findTargets` (`User/Query`), `createAccount`, `findAccounts`. Say for `listObjects`: every campaign type,
  every ad type (`AdTypes` is required), the additional fields for lifetime budgets and bid strategies, and
  that `DailyBudget` holds the **lifetime** amount under `LifetimeBudgetStandard`. For `createAccount`: which of
  `Customer.CustomerAddress`, `Account.BusinessAddress` and `BusinessName` takes the address and the legal
  name, that phone and website have no field, whether the role is needed ("typically an aggregator",
  "now generally available"), and which market and language fields are required.
- `## Open points`: `### Open: fault body` (the JSON of a refused request), `### Open: partial errors` (is
  that answer `200`), `### Open: status of refusals` (does a refusal with a known code come as `400` or
  `500`), `### Open: payment codes`.
- `## Error codes`: the table of Q41.805, each code with its symbolic name; codes found beyond it. A
  code that does not mean what the spec says is corrected here.
- `## Time zones` and `## Languages`: the page and the full list of Microsoft's names, each with its IANA
  name or its BCP 47 tag; which languages search campaigns take.
- `## Insertion orders`: the pages only (TADB2 writes the code).
- `## What this track uses`: a table "need, code or package, licence, where". At least: opening
  connections (none; `@erp/egress` sends), hashing, telephone numbers, unpacking, CSV, dates, money,
  the pattern of a pure package (`packages/stock`). No other `@erp` package may be imported; say why
  `@erp/money` is not.
- `## Corrections to the spec`: each fact of autobuild/SPEC.md a page contradicts, with the page. Later
  builders follow this section over the spec, and the contract over both.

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
- A choice you had to make gets one line: `printf '%s\n' '- TADBS01a: …' >> docs/DECISIONS.md` (TADBS01a
  made the heading; look with `tail -n 5`; the file has 2 MB, never open it or print a search of it).

**Reviewer:** open again, and compare address, method, field names, types and limits
for `listObjects` and `createAccount` and the codes of Q41.805, every row marked `Confirmed: no`, and the open points. The other operations get their second
look in the reviews of the fixtures. Correct the document.

## Done when

- `node autobuild/checks/tadb-checks.mjs research first` passes
- `pnpm check` exits 0 (only documents changed, so no full `pnpm verify` in this step)
- the report has a line `Unconfirmed:` naming every operation and open point marked `no`, and names each
  page that could not be read

## Out of scope

- The other 23 operations (TADBS01b); fixtures; code.
