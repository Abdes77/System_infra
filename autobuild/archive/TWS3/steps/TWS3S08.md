# TWS3S08 · The script: it asks, and then it tells

## Outcome

On a page of a site with `sites.tracking` on, the script knows whether it may tell anything, asks where the law asks, is silent after a refusal, also one given in another tab a second ago, and after a yes, or where nothing is asked, tells which page and version was shown, where the visitor came from, which parts were seen, how far the page was read, which links were followed and which forms were begun and sent. Never a word a person typed, never a text of the page.

## Read

- autobuild/SPEC.md: "Contracts" (words, one event, what the script asks before it tells, the message, the answer, addresses), Q45.302, Q45.303, Q45.305, Q45.311, Q45.314, Q45.318, "Honest weak points"
- packages/site/src/client/ words.ts, index.ts, modules.ts, menu.ts, ticket.ts (head and `doorClient`); packages/site/src/render/ consent.tsx, frame.tsx, page.tsx (`id="s-<section>"`), kit.tsx (`Link`, `Action`)
- packages/server/src/sites/consent/routes.ts and visits/route.ts, message.ts (what they answer and take)
- packages/site/test/client/ index.test.ts, menu.test.ts, attack.test.ts; packages/server/test/sites/door/browser.test.ts

## Owns

- packages/site/src/client/ consent.ts, visit.ts (new), modules.ts (one line, `visits`)
- packages/site/test/client/ consent.test.ts, visit.test.ts, tabs.test.ts (new); docs/DECISIONS.md (end)

## Interfaces

From the steps before: above 20 changed answers an hour the script gets `quiet` and no cookie although the visitor is still there. The refusal the script sends BY ITSELF for the browser signal must not take back a yes given by hand over that signal: read the cookie directly before it is sent and send nothing when it is such a yes; a case with two tabs (S06 and its review).

From the steps before: a ticket of `consent-back` is asked again once the visitor cookie has ended (the rule is then `consent`), and `doorClient` then sends the same words again with a new ticket: a yes whose reply was lost would become a new yes after a no in another tab. Read the cookie again before any repeat and drop the yes when it is a refusal; a case with two tabs. A yes of the script that may not be stored gets `quiet` without a cookie (S05).

From the steps before: once `visits` is in the script, it asks `GET /_s/where` on the pages of KWS1 and KWS2, whose server (tools/kpi/sites/lib.mjs) answers 404, which KWS2 takes for a broken page: this step owns that one answer too, `{ "do": "nothing" }`. The privacy text (`legal.visits.*`, three catalogs) promises that nothing is kept with the browser signal; a step that changes what it promises changes the text.

**It asks** (`consent.ts`; the module `visits` starts on the hidden section):

1. `standing(readAnswer(document.cookie), today, signal)`, where signal is `navigator.globalPrivacyControl === true`. With it: a cookie that says `yes` or `unasked` → send the refusal once; `over` that holds → tell; else no question and no request. In every case: `quiet` → nothing; `track` with the basis `yes` or `over` → tell; `track` with the basis `unasked` → ask `where` first, once a page, and tell only on `track`; on `ask` show the question; `none` or `stale` → `where`, with `credentials: 'omit'`: `ask` → show the section; `track`, only for `none` → send `unasked`, then tell; `nothing`, `track` for `stale`, an answer it does not know, an error, no network → nothing.
2. **The ticket.** Of a question that is shown: fetched at the first pointer or focus inside it, or in the section the footer link opened; before that `where` is the only request. For `unasked`: fetched right after `where` said `track`, for the door `unasked`, and sent at once to `/_s/c?for=unasked` (`doorClient` with a `wait` that does not wait; ticket.ts is not changed). For a person's answer the door is `consent-back` when the cookie says yes, over or unasked, else `consent`.
3. **Sending** goes through `doorClient`, with `fetch` and `keepalive`, and with the fields of "Contracts"; `fresh` is 1 while no field was typed in and the page was never scrolled past its first screen. Answers of all tabs one after the other (`navigator.locks`, one name), and the cookie is read again inside the lock. The section says "saving" until the answer is there. `ask` (409): show the question. `refused`, an error, or no answer: the section stays with "try again later", and nothing is told. `plain`: submit the form the ordinary way.
4. The footer link opens the section in place, also with the signal (then with its sentence, and "Accept" is a yes by hand that wins over it), with the present answer ticked and the focus on its heading; Escape and an answer close it and give the focus back. Without the section it is an ordinary link.
5. Never `localStorage`, `sessionStorage` or a cookie written by the script; nothing read of the device but the cookie, the language of the page and the signal. No text in the script.

**It tells** (`visit.ts`):

6. **Before every message, also the last one of a page**, it reads signal and cookie again: `standing` is not `track` → what waits is thrown away and nothing is sent any more. The same on `pageshow` with `persisted`, which is a new view, and after an answer in this page.
7. `view` goes at once by `fetch` with `keepalive`, with the source when `document.referrer` is not of this host (with advertising path and query and the referring address, else path and `utm_*` only). `{ "do": "ask" }` stops everything and shows the question. The rest is collected and sent with `navigator.sendBeacon` when the page is hidden, when 20 wait, and before a link leaves the page.
8. `seen:<section>`: once, when half of it, or as much as fills half the window, was visible for a second. `depth`: each quarter of `main` once; a page shorter than the window is 100 at once. `click:<section or ->.<n>.<to>`: a click or a key on `a[href]`, `n` its place among the links of its section, above 50 not told; `to` from the address: this host `page`, `mailto:` `mail`, `tel:` `phone`, else `web`. `form:<section>`: the first `input` in a form of a section; `sent:<section>`: its `submit`, listened for on the document while it is captured, so the form of TWS8 needs to know nothing of it. The question's own controls are not told.

## Done when

- `pnpm test packages/site/test/client packages/site/test/imports.test.ts` passes. consent.test.ts: the time from `track` to the sent `unasked` is one ticket and no pause; a visitor with the signal: nothing by itself, then the footer link and "Accept": tracked, also on the next page; a yes from before the signal: taken back once and not again; a table over signal × cookie (each standing and basis) × answer of `where` × answer of the post, with the exact list of requests (address, method, body, credentials) and what is visible; where the law asks, the list before a yes and after a no holds at most the one `where`, and a ticket only after the first touch. tabs.test.ts: two pages with one jar of cookies: a no in one while messages wait in the other (none leaves), both answer at once, a yes and a no in each order, with and without `navigator.locks`; a page from the browser's memory after a no; `unasked` that meets a country that asks: nothing is sent before `where` answered. visit.test.ts: the exact bytes of each kind; a form filled with a marked word whose letters are in no request; a link whose address holds an e-mail address; hidden and shown three times: nothing twice; 100 clicks; no `sendBeacon` or `IntersectionObserver`: no error, less is told.
- `pnpm build:site-script`, `node tools/checks/site-script.mjs` and `KWS_STEP=TWS3S08 node tools/kpi/sites.mjs --only KWS1 --gate` exit 0; the report says the size before and after (limit 15,000 bytes gzip; `doorClient` alone is about 2,400, and TWS8 brings it too).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass.

## Lines for docs/DECISIONS.md

- the answer of `where` is not remembered in the browser: that would store something before a yes. A visitor who has not answered, or was not asked, costs one small request a page.
- order 1271: tracking covers source, parts seen, depth, clicks, forms begun and sent, and the version, named by ids the document has, never by a text. Given up is worked out, for a closed page cannot be trusted to say so.
- the ticket of a question is fetched when somebody touches it, not when it is shown: before that the page asks the server only where it is.

## For the reviewer

You did not see the work and try to break it. Find a path on which something is stored or sent before the yes where the law asks: an error, a slow `where` that comes after a refusal, a clock wrong by a year, two tabs, the back button. Get a typed character, a text of the page, a click id without advertising or an address with personal data into any request. Is a refusal ever shown as done when it is not? Is the page slower on a phone?

## Out of scope

The server; the part `form` (TWS8).

## Do not change

packages/server/src/images/**, packages/server/src/knowledge/**, packages/server/src/auth/**, packages/server/src/middleware/stage.ts, packages/server/src/sites/door/** (but what "Owns" names), tools/kpi/sites.mjs, tools/build/site-script.mjs, docs/contracts/**: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. TWS1 (steps S11 to S13) and TWS8 (forms) are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- **Never start `pnpm verify`, as builder or as reviewer.** "Keep `pnpm verify` passing" in your instructions means: break nothing it checks. The orchestrator runs it once, after the review.
- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of autobuild/reports/TWS3S01.md names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S08: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.
- The reviewer runs the step's tests, follows each new function to all its callers, and lists what was run and what was only read. If anything outside autobuild/ and docs/ was changed, the first line of the review report says so.

## After the review

Run once by the orchestrator after the review ended, on the final code (autobuild/SPEC.md, "Gates"): `bash autobuild/handoff/TWS3/after-review.sh TWS3S06 TWS3S07 TWS3S08`, one shared run of these steps when the last of them is reviewed (order 1214), always with the whole `pnpm verify` in place of the package tests below. **Neither builder nor reviewer runs these or writes their line `Verify: …`**; of the tests of other packages they run what their change can reach.

  - `pnpm verify`
