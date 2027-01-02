# TWS3S05 · Where, and the answer

## Outcome

A visitor can say yes, a part of it, or no, with and without script; only then, or where no law asks, a visitor exists. The same answer sent twice, late or from two tabs never leaves a visitor nobody can take back.

## Read

- autobuild/SPEC.md: "Contracts" (the answer, `GivenAnswer`, Locks), Q45.302, Q45.304, Q45.314, Q45.318
- docs/HOWTO.md, "Add a public endpoint to sites", in full; packages/server/src/sites/door/index.ts (the head, `openDoor`, `askAgain`); door/counters.ts (head, `DoorRule`, `partOf`, `passedNetworks`); door/rules.ts; packages/server/test/sites/door/drivers.ts and rules.test.ts
- packages/server/src/sites/consent/** (S01, S04); packages/site/src/render/consent.tsx (S03); sites/routes.ts (the ticket's route), serve.ts from `SiteRoute` on, headers.ts (`sealAnswer`); apps/site/server/routes/index.ts
- packages/db/src/command-log.ts (`claimCommand`, `completeCommand`)

## Owns

- packages/server/src/sites/consent/ answers.ts, page.ts, routes.ts (new), given.ts (the list `onConsent`); apps/site/server/routes/consent.ts (new) and one line in routes/index.ts
- packages/server/src/sites/door/rules.ts (`consent`, `consent-back`, `unasked`; `young` must be that of the line), counters.ts (the field `young?: true` of `DoorRule` with its comment, nothing else), index.ts (one condition: `ticket.young` asks again unless the rule is `young`; nothing else); index.ts of sites (exports)
- packages/server/test/sites/consent/ answers.test.ts, answers-order.test.ts, routes.test.ts (new); packages/server/test/sites/door/drivers.ts (three drivers), door.test.ts (added cases for `young`, none changed); packages/server/test/isolation/sites.test.ts (added cases); docs/DECISIONS.md (end)

## Interfaces

From the steps before: store `tokenHash(token)` of consent/visitors.ts; `visitorToken` throws without `SITES_SIGNING_KEY`, where there is no ticket either. consent/given.ts holds the list and its keys, not yet a function that runs it: it comes here, with its first caller. The comment above `visitorNow` in sites/visitor.ts does not yet name the case "not asked": add it.

From the steps before: `renderConsentPage` (S03) throws a `RangeError` for a language the site does not list: read `language` from the query of `/_s/c`, check it against the document and keep it in the 303. Pass the document with only the sections that are switched on, as `makePage` does.

1. **`GET /_s/where`**: `needs: 'live'`, no feature key (off: `nothing`), a limit like `TICKET_LIMIT`, `no-store`, no cookie read or set, no database of the company.
2. **`GET /_s/c`**: `no-store`, the site's look, the language of the link that led here (checked against the document, else the site's first), the present answer read from the two cookies and `standingOf`.
3. **`POST /_s/c`**: `goesOn: true`, no feature key. The rule of the door is chosen before the body is read: `unasked` for the address with `?for=unasked`; else `consent-back` with a well-formed visitor's cookie, else `consent`. The body is that of "Contracts"; anything else in it is ignored; a wrong `what` is 400, and so is `unasked` under another rule or another `what` under `unasked`. For `all`, `stats` and `unasked` the ticket's version must be live or one that may be shown, with its page; a refusal does not ask that. The script gets JSON `{ "do": … }`, a person without script a 303 to `/_s/c`; `confirm` and the refusals are pages of our own.
   - With a refusal signal `all` and `chosen` are a yes by hand: basis `yes_over_signal`, cookie `over`; `none` and `unasked` are a refusal (basis `signal`). `unasked` where the law asks (`asksHere`): 409 `{ "do": "ask" }`, nothing stored. In the mode `pages` or without the feature: a refusal only; else 403 `site_presentation_only`.
   - A refusal of somebody who has a visitor is S06's: until it is built, answer 503 and change nothing, never a "refused" that is not true. A refusal without a visitor writes one consent row without one, up to the cap; above it only the cookie is set.
4. **`giveAnswer`** is one `commitChange` (actor without a person, action `site.consent`, object the site; audit and event with ids and codes only: no visitor id, no token, no landing, no country). It claims `ticket.command` with the object ``{ kind: 'site.sending', id: `${siteId}:${ticket.digest}` }`` (head of door/index.ts, 1), never the command alone; `key_reused` → `reused`, and the route answers `askAgain(site, sent)`: JSON by `doorRefusal`, a person gets the page with the question once more. `command_log.result` stays without the visitor's id. A new visitor's token is `visitorToken(site, ticket.command)`. A refusal never carries a token, whatever was stored for its ticket. A replay of a yes: the row of that token is there → the same token again, nothing written; it is gone → the refusal, no yes cookie. An answer of somebody known changes the row (purposes, basis) and adds a consent row; the token stays as it is. `onConsent` runs in it for `stats` and `all`, also for `unasked`.
5. **Who may add a visitor**: not a `suspect` sending, and none above a cap (`countDoor`, Q45.304: `unasked` and a yes counted apart). Then nothing is stored and no cookie set; the script gets `quiet`, a person the page "could not be saved, try again later". The numbers are constants in one place, with a test of their relation: half of `perSite.max` and what one /48 may have above it is below the cap of the site. An answer of somebody known and a refusal never need this.
6. **Orders of arrival**, each a case: a yes and a no of two tabs that both began without a cookie; the yes sent again after the no took it back; two yeses at the very same moment (two visitors, one cookie; the lonely one is S11's); an answer whose first reply was lost and which is sent again word for word; **refuse, Back, accept** with the same form: asked again, then the yes; **accept, its reply lost, Back, refuse** with the same form: asked again, no yes cookie at any moment, then the refusal (the visitor of the lost yes is taken back by S06).

## Done when

- `pnpm test packages/server/test/sites packages/server/test/isolation/sites.test.ts packages/server/test/request-path` passes. Among the cases: each `what` from a country that asks, one that does not, an unknown one, an own domain, with the signal; name and attributes of every cookie set, letter for letter; no `Set-Cookie` on any other address of the site app; the same ticket twice, at once and later: one visitor, one token; every cap and the one above it; a flood of `unasked` that fills its rule while a yes by `consent` and a withdrawal by `consent-back` still pass; **one /56 that floods with solved sums, and a /48, each until the door marks it: a stranger from elsewhere still becomes a visitor**; a `suspect` yes, by script and without: nothing stored, no cookie; a ticket of 0 s passes for `unasked` and is asked again for `consent`, `consent-back` and a rule without the field; a refusal and a yes with the signal; the door closed, slow, too many: nothing stored; the audit row, the event and the row of `command_log` of each answer read whole.
- Every test of packages/server/test/sites/door that was there passes unchanged: without `young` the door does what it did.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass.

## Lines for docs/DECISIONS.md

- `/_s/c` and `/_s/where` have no feature key: a refusal must work after the feature was switched off.
- three rules of the door for one address: automatic "not asked" answers must never use up what a person needs to say yes or no. The automatic one is named in the address, for the rule is chosen before the body is read.
- `DoorRule.young` lets a rule take a ticket of under two seconds, and only `unasked` has it: nobody types there, and those two seconds would lose the visit's beginning and its advertisement.
- a sending the door calls `suspect` adds no visitor: 20,000 new ones an hour a site, 60,000 a company, and no single network can use that up.
- an answer is claimed with its words, not by the ticket alone: whoever goes back and answers otherwise is asked again.
- the visitor's token is made from the ticket's command and never changed: a repeated answer finds the same visitor instead of leaving one behind.

## For the reviewer

You did not see the work and try to break it. Get a visitor without a yes from Sweden: forge the header, the cookie, the body, the ticket's place, the mode. Make two visitors with one ticket, or a visitor no browser holds. Turn a no into a yes by order, repetition, Back or delay. Use up the cap from one line, so that somebody else's yes is lost. Does the field `young` change anything for a rule without it? Fill the company's audit log from outside. Read what a log, an error report, an audit row and an event say after each.

## Out of scope

Taking back (S06), the script (S08), beacons (S07).

## Do not change

packages/server/src/images/**, packages/server/src/knowledge/**, packages/server/src/auth/**, packages/server/src/middleware/stage.ts, packages/server/src/sites/door/** (but what "Owns" names), tools/kpi/sites.mjs, tools/build/site-script.mjs, docs/contracts/**: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. TWS1 (steps S11 to S13) and TWS8 (forms) are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- **Never start `pnpm verify`, as builder or as reviewer.** "Keep `pnpm verify` passing" in your instructions means: break nothing it checks. The orchestrator runs it once, after the review.
- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of autobuild/reports/TWS3S01.md names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S05: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.
- The reviewer runs the step's tests, follows each new function to all its callers, and lists what was run and what was only read. If anything outside autobuild/ and docs/ was changed, the first line of the review report says so.

## After the review

Run once by the orchestrator after the review ended, on the final code (autobuild/SPEC.md, "Gates"): `bash autobuild/handoff/TWS3/after-review.sh TWS3S03 TWS3S04 TWS3S05`, one shared run of these steps when the last of them is reviewed (order 1214), always with the whole `pnpm verify` in place of the package tests below. **Neither builder nor reviewer runs these or writes their line `Verify: …`**; of the tests of other packages they run what their change can reach.

  - `pnpm verify`
  - `KWS_STEP=TWS3S05 node tools/kpi/sites.mjs --only KWS9 --gate`
