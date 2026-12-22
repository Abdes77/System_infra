# TADLS01 · Read the vendor's pages

## Outcome

`docs/research/advertising-wire-linkedin.md` says, for each of the 28 operations and for the lead
notification, exactly what LinkedIn's own documentation of version `202611` says on the day you read it.
Every later step writes its fixtures and requests from this file, so a wrong field name here becomes
wrong code. It also names what this repository already has for the track. You write one document; no code.

## Read

- autobuild/steps/TADL-contract.md
- autobuild/SPEC.md: all of it (the requirements say which shapes are needed; "Facts read on 21 December
  2026", line 506 to the end, is the list of pages and where you start)
- docs/research/advertising-apis-social.md lines 189 to 258 and docs/research/advertising-managed-accounts.md
  section 5 (lines 226 to 238): a start, not the truth
- docs/design/part-41.md section 13.1 and 13.2 (lines 1121 to 1162); packages/egress/src/request.ts
  lines 20 to 35 (the gate's limits)
- the vendor's pages: `https://learn.microsoft.com/en-us/linkedin/<page>?view=li-lms-2026-11` for every
  page the spec's table names. They answer 200 from here. There are about 30 pages of up to 90 kB of text: **save
  each with `curl -sS <address> -o .tmp/<name>.html`, turn it into text once with a small filter script in
  `.tmp/`, list its headings, and print only the headings' parts you need (about 100 lines at a time). Never print
  a whole page.** Write each section of the document as soon as its page is read. `.tmp/` is not committed.

## Owns

- docs/research/advertising-wire-linkedin.md (new)
- docs/DECISIONS.md: the heading `## Final build, track TADL` at the end of the file, with `- TADLS01:`
  lines for what you settled

## Do not change

- Everything else. Call no address of `api.linkedin.com`; make no account or app.

## Interfaces

Review: open the vendor page named in each section and compare method, address, field names, enum words and success
status; list the pages opened in the review report under `Pages opened:`.

The document has these second-level headings (the plan checks them), in plain, short English:

1. `## What this package reuses`: a table "need, code or package used". At least: SHA-256, HMAC and hex
   (`@noble/hashes` 2.4.0, used as in packages/records/src/rollup/match.ts); constant-time comparison
   (look in `@noble/hashes/utils.js`; say what you found); package shape (packages/stock); the import test
   (packages/country-packs/test/imports.test.ts); seeded generator (`mulberry32` in
   packages/stock/test/generate.ts; `fast-check` is not in the catalog of this branch); contract file
   (autobuild/specs/part-41/wire.ts.txt); the gate's limits (packages/egress/src/request.ts); Rest.li
   addresses; decimal text to minor units; the table from languages to locales (look at LinkedIn's own list and
   at `Intl`). For the last three make the track's **one** search under builder rule 14 (installed packages,
   npm, GitHub; stop at the first good fit), only to compare with: the package takes no second dependency, and
   `linkedin-api-client` has a licence outside the list. Later steps do not search again; they name these rows.
2. `## Common to every request`: headers, versions and their last days, paging styles (`pageToken` with
   `metadata.nextPageToken`; `start` and `count`), `x-restli-id`, the error body with an example, 401, 403,
   404, 409, 426 and 429, `retry-after`, day limits, length limits and query tunnelling, encoding.
3. One third-level heading per operation, named exactly as in the wire (`### listAccounts`, manager
   operations `### manager.createAccount`), and `### leadHook`. Each says: method and address; headers;
   fields sent, with a sample request; fields read, with a sample answer; success status; error answers
   the page names; limits; then three lines of their own, which the plan checks: `page: <full address>`,
   `read: <YYYY-MM-DD>`, `confirmed: yes` or `confirmed: no, <what is not confirmed>`. The sample is short and made of made-up values, not a copy of the vendor's page.
4. `## Settled questions` answers, with the sentence and the page: `WEBSITE_VISIT` or `WEBSITE_VISITS` (the
   spec takes the first); may a lead form be created as `PUBLISHED`, or does it need a second request; is
   `distribution` required in the post of `createInline` (and the words of `feedDistribution`: we would send `NONE`, so
   that an ad never appears as a post on the customer's Page); the URN form of **each** facet
   (`jobFunctions` is `urn:li:function:22`, `staffCountRanges` `urn:li:staffCountRange:(2,10)`, `locations` has several forms),
   as a table; does the finder of creatives and of LinkedIn
   campaigns have an order; the exact form of `BATCH_PARTIAL_UPDATE` for LinkedIn campaigns and its answer;
   the nested patch of `runSchedule`; which fields of an image's address hold its id; the forms of an
   organization's URN in page roles; the numbers LinkedIn writes larger than a safe integer; the exact
   rules of `CAP_COST_AND_MAXIMIZE_LEADS`; the 31 currencies; the locales of `interfaceLocales`; the
   question fields of a lead form; the member's id form; the words of `servingHoldReasons` and statuses.
5. `## The challenge of LinkedIn's notifications`: its rules in five lines (out of scope for the code).
6. `## Not confirmed`: every shape no page shows, one line each. A page that does not answer stops
   nothing: note its status here.

Where a page contradicts the spec, write both down in "Settled questions". The spec's text is followed
by the builders unless the page makes the request impossible; say so plainly there and in the report.

## Done when

- `node autobuild/steps/tadl-checks.mjs research` and `scope` pass
- every address was fetched today; the report lists each under `Addresses:` with its HTTP status
- the report has `Spec differs:` (each point where a page contradicts the spec, or "none") and
  `Not confirmed:` (the operations concerned)
- `node tools/verify.mjs --only check` exits 0 (this step changes documents only: no full `pnpm verify`)

## Out of scope

- Any code, fixture or package file; docs/HUMAN_TODO.md (TADLS15).
