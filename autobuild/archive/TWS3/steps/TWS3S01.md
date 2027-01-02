# TWS3S01 · What exists, the closed lists and the pure rules

## Outcome

Every rule both sides must know alike stands once, pure and tested: the words of a beacon, the form of the answer's cookie and how long it holds, the countries where the law asks, where a request's country comes from. The report names for every need of the track the code that meets it, so that nobody writes it a second time.

## Read

- autobuild/SPEC.md: "Changed after the spec", "Contracts of this track", Q45.303, Q45.305, Q45.313, Q45.314, "Honest weak points"
- packages/site/src/client/ticket.ts (head: what a browser file may hold), packages/site/src/index.ts, packages/site/src/limits.ts (`KEY_PATTERN`, `ID_PATTERN`), packages/site/test/imports.test.ts, tools/checks/site-script.mjs (`PLACE`)
- packages/server/src/middleware/client-ip.ts (`edgeHeader`, `HEADER_NAME`: the pattern for a header named by the deployment), .env.example near `CLIENT_IP_HEADER`, tools/checks/env-example.mjs
- packages/server/src/adapters/speech.ts near line 129 (how `VERCEL` is read)

## Owns

- packages/site/src/client/words.ts, packages/site/test/client/words.test.ts (new); packages/site/src/index.ts (the re-export)
- packages/server/src/sites/consent/laws.ts, country.ts (new); packages/server/test/sites/consent/laws.test.ts, country.test.ts (new)
- .env.example (`CLIENT_COUNTRY_HEADER`), docs/HUMAN_TODO.md (only items 12.TWS3-1 and 12.TWS3-2, text below), docs/DECISIONS.md (end)

## Interfaces

Provides `words.ts`, `laws.ts` and `country.ts` exactly as in "Contracts of this track"; every later step builds on them.

1. **words.ts** has no import, no clock and no DOM: today comes in as a parameter. `readAnswer` takes the first cookie of that name and judges its form alone; any other shape, an impossible day, `stats`/`all` with the basis `no`, or `none` with another basis is null; `over` is a yes like `yes`. Whether a day lies in the future is `standing`'s to say. It also has `eventOf(text)`: `{ kind, ref }` or null for one event text, by the closed forms of the spec and `ID_PATTERN` (copied as a pattern, a test holds it equal), at most 80 characters, the place of a link 1 to 50; the server uses the same function.
2. **`standing`**: a table of cases by day is the test: day -400, -2, -1, 0, 182, 183, 364, 365, 399, an older wording, each basis, with and without `signal`: a yes from more than a day ahead is `none`, a refusal from ahead is `stale`. A refusal is never `track` and never `none`. With `signal` only `over` that still holds is `track`; no answer, `yes`, `unasked`, a refusal and an `over` that ran out are all `quiet`.
3. **laws.ts**: `NOT_ASKED` has the one line `US`. `ASKS` has a line for each country the spec names, with the full name of the law. For each line try to read the source at its official address (WebFetch); `read` is the day only if you read the sentence yourself, else null with a `note`. Known on 31 December 2026: eur-lex, leginfo.legislature.ca.gov and legislation.gov.uk gave no text to an automatic reader that day. A failure to read never frees a country. Freeze both objects.
4. **country.ts**: `CLIENT_COUNTRY_HEADER` when it is a header name as `HEADER_NAME` has it and none of `x-forwarded-for`, `forwarded`; unset: `x-vercel-ip-country` when `VERCEL` is `1`; else no header is read. The host counts as the spec says: an own domain that is not `direct`, and any header of `PROXY_HEADERS`, give null. A value that is not exactly two letters A to Z after trimming (`XX`, `T1`, a list, lower case) is null. No default country anywhere.

## The two items of docs/HUMAN_TODO.md

- 12.TWS3-1, in place of the present text: "(**owner**, before `sites.tracking` is switched on) **Read the consent question and the privacy text and decide** (order 983: your yes is the approval; nothing waits for another lawyer)." Then, in plain sentences: where the question is asked and by which list; the suggestion (ask in the EU, EEA, United Kingdom, Switzerland and wherever we are not sure; not in the United States); the risks the spec names under "Honest weak points" (an EU company stays bound by the GDPR for visitors from everywhere; health and children's sites in some US states; the country is that of the address); the sentence on the `utm` values kept after a refusal, unchanged; and one question with its default: "A browser can say by itself that its owner does not want to be tracked. Today that counts as a refusal everywhere, unless the person says yes on the site by hand. Shall it stop only advertising, and not statistics, in countries where nothing is asked? If you say nothing, it stays a refusal everywhere." The `Confirm:` line stays.
- 12.TWS3-2, new, after it: "(Claude, after 12.TWS1-2) **See that the hosting network writes the visitor's country itself**": the command `curl -s -H 'x-vercel-ip-country: US' https://<a site>/_s/where` from a computer in the EU must answer `{"do":"ask"}`; from the United States without the header `{"do":"track"}`; if the first answers `track`, a visitor can only change his or her own question. Then the same on an own domain with and without a customer's proxy before it, and a look at which of `PROXY_HEADERS` the hosting itself writes on a direct request (there must be none). Only then do staff mark, company by company, that its own domains reach us directly (setting `sites`, `visits.ownDomainsDirect`); until then everybody is asked there, the owner's website on its own domain included. Note the result in docs/DECISIONS.md.

## Done when

- `pnpm test packages/site/test/client packages/site/test/imports.test.ts packages/server/test/sites/consent` passes. The cases of laws.test.ts: every two-letter code but `US` asks, also `null`, `''`, `us`, `XX`, `__proto__`, `constructor`; no code is in both lists; every line names law and source; the 27 states are there. country.test.ts: unset and not on Vercel gives null whatever headers are sent; a forged second header changes nothing; each proxy header and an unmarked own domain give null.
- `pnpm build:site-script` runs and `node tools/checks/site-script.mjs` exits 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass.
- The report has the table **Used:** need, what exists, where: counting strangers, keeping by key, lists of tracks (`keyedList`; it throws when empty, so the two lists TWS6 fills later are read by their keys first), reading a form body, the origin check, address limits, click ids (`parseLanding` of `@erp/ads`), landing cut (`cutLanding`), visitor seams, once by a command (`claimCommand`), jobs and schedules, the tenant lock (`pg_advisory_xact_lock` in money/), the shell entry and page frame, the script's build and size, the KPI harness. One line each, with "built new because" where nothing fits.

## Lines for docs/DECISIONS.md

- order 983 (4) and 1272 (4): consent is asked only where the law asks; design D11 of part 45 and open point C45-3 fall. Only a country in `NOT_ASKED` is free; everything else asks, an unknown country too.
- `NOT_ASKED` starts with the United States alone; Australia, Canada, Japan and New Zealand were looked at and ask, because no text was read that frees them.
- the visitor's cookie and the yes live equally long, 365 days; a refusal is remembered 400 days, the longest a browser keeps a cookie.
- behind a customer's own proxy the country is the proxy's: an own domain asks until staff marked it, and a request with a header of a known proxy asks everywhere. The names are those of Vercel's page on reverse proxies.
- the browser's refusal signal is a refusal everywhere, as the design says; only a yes given by hand on this site afterwards wins over it. Whether it should stop advertising alone where nothing is asked is put to the owner (12.TWS3-1).
- the country comes from one header the deployment names; without one it is unknown and the question is asked.

## For the reviewer

You did not see the work and try to break it. Find a country, a spelling or a header by which somebody whose law asks is not asked. Read the reasons in `NOT_ASKED` as a sceptical lawyer would: is a law named that does not say it? Find a cookie value that makes a refusal look like a yes, or a yes from before the signal look like one given in spite of it. Change `standing` at each border by one day and see a test turn red.

## Out of scope

Tables, routes, the script's behaviour.

## Do not change

packages/server/src/images/**, packages/server/src/knowledge/**, packages/server/src/auth/**, packages/server/src/middleware/stage.ts, packages/server/src/sites/door/** (but what "Owns" names), tools/kpi/sites.mjs, tools/build/site-script.mjs, docs/contracts/**: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. TWS1 (steps S11 to S13) and TWS8 (forms) are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of autobuild/reports/TWS3S01.md names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S01: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.
- The reviewer runs the step's tests, follows each new function to all its callers, and lists what was run and what was only read. If anything outside autobuild/ and docs/ was changed, the first line of the review report says so.

## After the review

Run once by the orchestrator after the review ended, on the final code (autobuild/SPEC.md, "Gates"): `bash autobuild/handoff/TWS3/after-review.sh TWS3S01`. **Neither builder nor reviewer runs these or writes their line `Package tests: …`**; of the tests of other packages they run what their change can reach.

  - `pnpm test packages/site packages/server packages/server-admin apps/admin apps/client apps/portal apps/site apps/worker apps/workspace tools`
