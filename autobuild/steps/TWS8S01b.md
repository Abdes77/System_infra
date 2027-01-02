# TWS8S01b · A form on a page, sent and stored

## Outcome

The thinnest real path: a page of an example website shows a form; what a person types goes through the door, is stored once, and the person sees a page that thanks, with script and without. The page never says anything of a lead.

## Needs

S01a.

## What is there already (1 January 2027)

S01a is merged (`storeEntry`, `phoneForms`, the key `sites.forms`). The half of this step in packages/site is built and committed, with its tests: **build the server half** and repair the part only where the server shows a fault in it. autobuild/handoff/TWS8/NOTES-B.md has the rulings.

- `@erp/site` exports `FORM_ANSWER` ('form.answer'), the types `FormAnswer`, `FormContent`, `FormField`, `FormErrorCode`, `formFieldsOf(content)`, `FORM_FIELDS`, `FORM_REQUIRED` (name), `FORM_EITHER` (email, phone; `one_of_two` goes on `email`), `FORM_LIMITS` (UTF-16 units), `FORM_HIDDEN` (also `from`) and `FORM_ERROR_CODES`. Use them; repeat none of them. `values` of `form.answer` is one string a field, the door gives lists. An unknown code or a wrong type makes the part show the ordinary form, without the words typed: a test holds the server's codes against the schema's.
- The server sets `site.mode` in the data of `renderPage` itself (`pages` wins over every answer) and passes `base.version`. Keep the other pages in the copied document, else the link to the privacy page is missing (`PartSite.privacy`, an optional seam in part.ts and render/clean.ts, files of TWS7: name it in the report).
- A textarea sends CRLF: bring it to LF before the limit is counted. Values are shown without the characters `isCleanText` refuses; `bad_text` says so.
- `too_many` shows no form and points to the browser's way back.
- After the sending the part shows the thanks without the form's title and intro: see that the page still has its one `h1`, and say in the report what stands there.
- `questions` is no member of the content yet: S02 adds it. Point 2 and the "Done when" are read that way.
- Three tests of TWS7 (packages/site/test/attack.test.ts, check/examples.test.ts, parts/conformance.test.ts, with support/test-parts.tsx) were changed by a ruling of the chain session, by an agent who did not build the form. **The builder does not change them.** The reviewer reads exactly these changes against their old versions (`git diff 569abe3a6b -- packages/site/test/attack.test.ts packages/site/test/check packages/site/test/parts/conformance.test.ts packages/site/test/support`) and may refuse them.
- S01a's review still runs; packages/server/src/sites/entries/{store,keys,answers}.ts are not yours. A fault there goes into the report.
- Independent groups of tests may run at the same time, at most two heavy things at once. Anything longer than a minute or two is started detached with its output in .tmp/. PostgreSQL may have stopped: `pg_ctlcluster 16 main start`.

## Read

- autobuild/SPEC.md Q45.802, Q45.803, Q45.811; autobuild/handoff/TWS8/DIFFERENCES.md (all lines on the ticket, the mode, the preview)
- packages/server/src/sites/door/index.ts: "What a caller owes", points 1 to 9, each of them; docs/HOWTO.md from "TWS8's form (Q45.811)" (about line 3010) to the end of that part
- packages/server/src/sites/serve.ts (`SiteRoute`, `aroundSite`), pages.ts (`readDoc`, `mayBeShown`, `SITE_MODE_KEY`, `HTML_TYPE`), addresses.ts (`siteBase`, `siteOrigin`, `findPage`, `pagePath`, `contentHash`), headers.ts (`contentPolicy`, `plainAnswer`, `sealAnswer`), assets.ts; packages/site/src/part.ts, parts/contact/, parts/index.ts, examples/samples.ts, render/kit.tsx
- packages/server/test/sites/door/drivers.ts and rules.test.ts; tools/kpi/sites/kws9-double.ts

## Existing code first

`openDoor`, `askAgain`, `doorRefusal`, `ticketPlace` (door/index.ts); `claimCommand`, `completeCommand`, `commitChange` (@erp/db); `visitorOf`; `readDoc`, `mayBeShown`, `siteBase`, `renderPage` of @erp/site; `normalizeValue` of @erp/records/model for e-mail and phone. No second way to render a page, to count strangers or to remember a sending.

## Owns

- packages/server/src/sites/entries/{form,place,fields,answer-page}.ts and their tests in packages/server/test/sites/entries/
- apps/site/server/routes/form.ts (new) and one line in apps/site/server/routes/index.ts
- packages/site/src/parts/form/{index.tsx,sample.ts,style.ts,texts.ts} (new), the part's test in packages/site/test/parts/; one line each in packages/site/src/parts/index.ts and examples/samples.ts; the words in packages/site/locales/{ar,en,sv}.json; one section in the example `consultancy`
- one line in packages/server/src/sites/door/rules.ts (`DOOR_RULES`) and one driver in packages/server/test/sites/door/drivers.ts (TWS18's lists)
- TWS1's packages/server/src/sites/serve.ts, **the body of the refusal `site_presentation_only` alone** (point 6; TWS1 agreed), packages/server/src/sites/entries/closed-page.ts and its case in packages/server/test/sites/order.test.ts
- e2e/sites.spec.ts, one word: `sites.forms` in its `FEATURES`
- docs/DECISIONS.md (end)

## Do not change

Files of the other tracks, beyond the lines named under "Owns": TWS1 (packages/server/src/sites/*.ts and its tests, apps/site/server/*.ts, packages/api-contract/src/contract/sites.ts, packages/server/src/procedures/sites.ts), TWS7 (packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs), TWS18 (packages/server/src/sites/door/**, packages/server/src/images/**). A fault there, or a name that is missing, goes into the report under `For the chain session:` with a way to repeat it; it is never copied and never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/middleware/stage.ts, tools/checks/**, autobuild/plan.json, the briefs and reports of TWS1, TUI02 and TUI09. Nobody changes a check of its own step.

## Interfaces

1. **The rule**, in `DOOR_RULES`: `{ name: 'form', perAddress: { window: 3600, max: 10 }, perSite: { window: 3600, max: 2000 }, proofAfter: 30, usedBy: 'caller' }`. `CALLER_KEEPS` names `form` already. The driver sends to the real route and counts rows of `tenant.site_entries`.
2. **The part `form`**, feature `sites.forms`, `script: null` until S02, variant `simple` (S02 adds the second). Content: `title`, `intro` nullable, `message` boolean, `button`, `thanks` nullable, `questions: []` (S02 opens it). Fields `name`, `contact` split into `email` and `phone` (one of the two must be filled), `message`. Each field has a `<label>`, a `name`, `autocomplete`, `aria-describedby` for its error, `required` where it is; the empty trap field `_more` of the door, out of sight for people and screen readers by a class; `_version`, `_page`, `_section` hidden; the link to the privacy page (`frame.privacy`); no tick box for consent. `method="post" action="/_s/form"`. A ticket is **never** in a page.
   - `input.data['site.mode']` is `open` or `presentation`: the form is drawn. `pages`: no form; the title, the intro and the sentence "This form takes no messages at the moment." from the catalog (`form.closed`), with the ways to reach the company if the profile is there. It is also the sentence for the refusal `site_presentation_only`, whose code comes from `aroundSite` before the route runs.
   - `base.preview`: the same form, disabled (`fieldset disabled`), without `action`, with a sentence that a preview sends nothing.
   - Data `form.answer`, given only by the answer page: `{ values, errors: { field, code }[], ticket, place, state: 'confirm' | 'errors' | 'too_many' | 'sent' }`; values are escaped by React and never stand in an attribute a browser runs.
3. **`POST /_s/form`** (`needs: 'live'`, feature `sites.forms`, no `goesOn`), in this order:
   1. `openDoor(request, site, FORM_RULE)`. `DoorUnavailable`: 503 without `x-door`, nothing stored. Refused: for `Accept: application/json` `doorRefusal(sent)`; for a person a page: `confirm` shows the form again with what was typed, the ticket in `_ticket` and `place` in its three fields; `too_many` says so and leaves the way back to the filled form.
   2. The place: the version is the live one or `mayBeShown`, belongs to this site, and its page has this section with the part `form`. Else 404: the same answer for a wrong, a foreign and a gone place.
   3. The fields (`fields.ts`): only those of the section; unknown names are dropped, never stored and never echoed; each error `{ field, code }`; 422 as JSON, or the page with the errors beside the fields, `aria-invalid`, and the first one focused by a link. The ticket was not used up, so the same one goes with the corrected words. A date is a real day, a choice one of the document's.
   4. The visitor: `visitorOf`, null today. `landingUrl` is the `Referer` when its host is the site's own, else null; when its path is `/_s/form` (a second sending from the answer page) the hidden field `from` of that page, held to the same rule. `visitorNow` in `storeEntry` cuts it.
   5. One `commitChange`: `authorize` claims (`claimCommand` with `commandId: ticket.command` and `object: { kind: 'site.sending', id: `${siteId}:${ticket.digest}` }`), `apply` is `storeEntry` and `completeCommand`. Replay: the first answer again, nothing written. `key_reused`: `askAgain(site, sent)`, never "sent".
   6. The answer: 303 to `GET /_s/form/sent?p=<page key>&l=<language>`; JSON: 200 `{ "state": "sent" }`. Identical for every person, for `suspect` too, and nothing after the commit can turn it into an error.
   **No lead is looked for in the request**: neither the words nor the time of the answer depend on whether one exists.
4. **`GET /_s/form/sent`**: the page of the document with the form's words of thanks; `p` and `l` are looked up in the document and otherwise the first page and the main language are taken; nothing of the address is shown. Every page made here is `no-store`, `noindex`, has the referrer policy of the other pages (not `no-referrer`: the browser would send `Origin: null` and the door would refuse), and the content policy of `contentPolicy`.
5. **`answer-page.ts`**: `readDoc` → a copy of the document whose page holds only the form's section → `renderPage` with the data of point 2 and `siteBase`. pages.ts is not changed and its memory not asked.
6. **A site that takes nothing** (`siteMode` `pages`; serve.ts, `onlyLookedAt`): today a person without script reads `{"code":"site_presentation_only"}`. Only the BODY changes: a request whose `Accept` names `application/json` (the site's script), or does not name `text/html`, gets the JSON of today, byte for byte; one that names `text/html` and not `application/json` gets a page: the site's frame, the catalog's sentence `form.closed` and the way back. Both are 403 and `no-store`, at the same place in the order (after the feature, before the limit), with the headers every page of the site has (`contentPolicy`, `sealAnswer`), the page `noindex`. It says nothing about why, and nothing of what was sent, which is not read. It holds for every `POST` that is refused there, a form's or not. The page is made once for a version and a language and kept in the process (a bounded memory as pages.ts has), because this refusal comes before any limit. A site without a version to draw: `plainAnswer(403)`.

## Done when

- The new tests pass, over the real app of `createSiteApp`: sent with and without a ticket; twice the same ticket and words (also 20 at once, also with the answer lost): one entry, the same answer; the same ticket with corrected words: asked again, then two entries; a place of another site, another tenant, another version, a page without a form: 404 each, the same bytes; every field wrong in every way; a preview and the mode `pages` store nothing.
- In the mode `pages` two cases in order.test.ts: `Accept: application/json` gives the bytes of before; a browser's `Accept` gives the page, in the site's language, 403, `no-store`, with the usual headers and none of the words sent; the case that is there stays as it is.
- `pnpm test:e2e e2e/sites.spec.ts` passes: the example `consultancy` now has a form, so the test's tenant needs `sites.forms`.
- A test measures nothing of time but proves by counting: the statements of a sending are the same for an address a lead has and one it has not.
- A marked value from each field, the `Referer` and the query is found in the entry alone, and never in a header.
- `pnpm test packages/server/test/sites packages/site packages/server/test/isolation/sites.test.ts packages/server/test/isolation/site-entries.test.ts` passes; `node tools/kpi/sites.mjs --only KWS2 --gate` passes with the new part.
- Side by side with the real stack once (`pnpm dev:stack`, http://<name>.sites.localhost:3103): form, confirm page, thanks, in a browser without script. Stop it.

## For the reviewer

You did not see the work and try to break it. Read "What a caller owes" and go through its nine points against the code. Then: can a stranger make the page show his words to somebody else (a link with a query, a form on a foreign page that posts here)? Can he store an entry for another site, for a version nobody agreed to, for a page without a form? Read the change in serve.ts line by line: is anything but the body different, and does the page say why, or anything of what was sent? Can he tell from status, bytes, headers or the number of statements whether a lead exists, or whether he is suspect? Press the button twice, go back and correct, lose the answer. Run the step's tests, follow each new function to ALL its callers, and list what you ran and what you only read. You never run a whole verify (order 1007). If you change anything outside autobuild/ and docs/, say so in the first lines of your review report.

## Proving it

- **A refused command.** When a permission check refuses a command, stop: do not make the same change with another tool, in smaller parts or by a script. Report what was refused in your report under 'Refused:' and end; the track session decides. Edit source files with the edit tool from the start.
- `pg_ctlcluster 16 main start` before any database command. Your own experiments use the database `erp_test`, never `erp_dev`. Fixtures are made-up people and companies under `.example.test`; nothing is sent to a real address, nothing goes online, nothing is bought, nobody is asked anything. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation and permission files.
- **Side by side** (4 CPUs, at most two heavy things at once): typecheck or lint beside a small group of server tests. A timed run, a browser run and the package tests run alone.
- **The package tests are in the gate** (order 1263), in 8 parts of about 8 minutes: `pnpm test packages/site packages/server apps/ tools/ --shard <n>/8`. You do not run them all yourself: run every test you wrote, every test that names a file you changed (`git grep -l <name> -- '*.test.ts*'`), and the parts in which something of yours is likely to be red. Never wait longer than ten minutes for one command: start it detached (`setsid nohup … > .tmp/TWS8S01b-<n>.out 2>&1 &`) and read the file.
- Red now and then and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts, the row-version test of server-admin, prune-test-tenants.test.ts at 120 s, packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts "50 tables of 500 columns", inbox/ai/kpi.test.ts KINB9 (name the line: 215 is time, 166 a missing answer). Run such a file alone on a pruned database and write both results. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS8S01b: `. The report (autobuild/reports/TWS8S01b.md) begins with `STATUS: DONE` or `STATUS: BLOCKED` and has `Used:` (which existing code or installed package each thing rests on), `Deviations:`, `Refused:` ("none" when nothing was), `Other tracks' files:` (each line you added in a file of TWS1, TWS7 or TWS18) and `For the chain session:`.
- **The repository is public.** A way past a limit that is still open never goes into a file, a test name or a commit message, the report included: write `One point for the track session, told in the final message` and tell it there.
- Do not commit or push; the gate does that. Stop every server you started. Take every mutation out again.

## Out of scope

Questions, script, second variant, example sites (S02); the lead (S03); the day's limit and the notices (S04).
