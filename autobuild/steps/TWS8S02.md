# TWS8S02 · The part `form`, whole

## Outcome

The form a company can really use: up to eight questions of its own, errors beside the field in three languages, a script that sends without leaving the page, two looks, and it works as well without script.

## Needs

S01b (the part with its fixed fields, the route, the answer page). S03 may already be there; nothing of it is used.

## What is there already (1 January 2027)

S01b is closed and reviewed (4de466cc8a), S01a's last commit is merged. autobuild/handoff/TWS8/NOTES-B.md has the rulings, autobuild/reports/TWS8S01b.md and TWS8S01b.review.md what was seen in a browser.

- `questions` is not in the content yet: this step adds it to the schema, to `formFieldsOf`, to `SAMPLES` and to the server's `fields.ts`. `@erp/site` exports `isBlank`: the one rule for "not filled in", for a question too. A textarea sends CRLF; the server brings it to LF before the limit counts.
- The thanks are already drawn on the ordinary page, `hidden`; draw the errors the same way. An answer page has the hidden field `from` and the field `_ticket`.
- Only `consultancy` has a form. `craftsman` and `restaurant` get one each, so the tests that save them with no feature on may be refused: collect such tests and say so under `For the chain session:`; do not change them. `docOf` in packages/server/test/sites/store-support.ts leaves the form out already.
- **Three tests of TWS7 are not the builder's**: packages/site/test/attack.test.ts, test/check/examples.test.ts, test/parts/conformance.test.ts (with test/support). Another agent, who does not see the questions' code, adds `q1` to `q8` and the forbidden question to them while this step is built. Should they still be red for that reason alone, name it in the report and do not call the step blocked. Repair the part where they are right.
- **One sentence changes** (agreed with the track's first machine). The page that asks once more says "Nothing has been sent yet". That is not true for a person who sent, went back, reloaded and sent again, and the server cannot know it: no database read before the door counts. Give it words that are true in both cases, such as "Check what you wrote and press the button to send it", in ar, en and sv, with a test. packages/server/src/sites/entries/form.ts belongs to this step where it needs it.
- Known and accepted, to be named in the report: on a page with two forms the thanks are those of the first. The same words sent again on purpose are a second entry.
- For mutations run vitest with `SANDBOX_NODE_STARTUP` empty, else an earlier configuration may be kept and the mutation is not applied. Take the KWS runs' extra rows in docs/KPI_LOG.md as they are, one for each run that counts.

## Read

- autobuild/SPEC.md Q45.802 and "A part works without script …"; autobuild/handoff/TWS8/DIFFERENCES.md
- packages/site/src/parts/form/ and packages/server/src/sites/entries/{form,fields,answer-page}.ts as S01b left them
- packages/site/src/client/{index,modules,menu,ticket}.ts; packages/site/client-packages.json; tools/build/site-script.mjs, tools/checks/site-script.mjs
- packages/site/src/fields.ts, limits.ts, check/; parts/legal/topics.ts; examples/{craftsman,restaurant,consultancy}.ts; packages/site/test/parts, test/client, test/imports.test.ts

## Existing code first

`doorClient` (client/ticket.ts) is the whole conversation with the door: the module only calls `touch` and `send`. The field builders of fields.ts are the only way to a string in a schema. `PRIVACY_TOPICS`, `CatalogText`, `T`, `SectionTitle`. No new package.

## Owns

- packages/site/src/parts/form/** (client.ts new); packages/site/test/parts/form.test.tsx, packages/site/test/client/form.test.ts
- one line in packages/site/src/client/modules.ts; one entry in parts/legal/topics.ts; the words in locales/{ar,en,sv}.json; a form in each of the three example sites, so that both variants are in them; `SAMPLES`
- packages/server/src/sites/entries/{fields,answer-page}.ts and their tests, only for the questions
- docs/DECISIONS.md (end)

## Do not change

Files of the other tracks, beyond the lines named under "Owns": TWS1 (packages/server/src/sites/*.ts and its tests, apps/site/server/*.ts, packages/api-contract/src/contract/sites.ts, packages/server/src/procedures/sites.ts), TWS7 (packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs), TWS18 (packages/server/src/sites/door/**, packages/server/src/images/**). A fault there, or a name that is missing, goes into the report under `For the chain session:` with a way to repeat it; it is never copied and never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/middleware/stage.ts, tools/checks/**, autobuild/plan.json, the briefs and reports of TWS1, TUI02 and TUI09. Nobody changes a check of its own step.

## Interfaces

1. **Questions**: `questions`, at most 8, each `{ kind: 'text' | 'longText' | 'choice' | 'yesNo' | 'date', label: Text, required: boolean, options: Text[] | null }`; 2 to 12 options for a choice and only there. The form's names are `q1` to `q8` in the order of the document. A choice is stored in the words of the language shown.
2. **What the check refuses.** There is no kind for a password, a card number, a national identity number or a file. A question whose words ask for one is refused too: a list of words in ar, en and sv in the part's own folder, in the part's schema (`superRefine`), code `form_question_forbidden`. If `fieldsOf` or `checkSite` does not take a refinement, say it under `For the chain session:` and do the check in the server's `fields.ts` as well as here; packages/site/src/check stays as it is. What the list cannot catch goes to the track session in the final message, not into a file.
3. **The module `form`** (parts/form/client.ts, `script: 'form'`): takes the place from `<body data-version data-page>` and the section's id, calls `touch` on the first focus, takes the sending over, and shows
   - `answered` with 200: the thanks in the place of the form, focus on it, `role="status"`; the button stays disabled, so there is no second click after the first answer;
   - 422: the errors beside the fields, from the same words as the server's page (the part draws them hidden, so the script brings no text of its own);
   - `refused`: `too_many` and `site_presentation_only` in their sentences, every other code the general one; the words stay in the fields;
   - `plain`: the ordinary submit; `send` that rejects: "no answer came, try again", the same words go with the same ticket.
   It does nothing when the form already holds a field `_ticket` (the answer page of the door) and nothing in a preview. It writes nothing to storage, no cookie, no `style`, no HTML from text.
4. **Size.** All scripts together stay at or below 15,000 bytes gzip (`doorClient` with altcha-lib adds about 2,400). The report names the bytes before and after. Over the limit: stop, report, raise nothing.
5. **Looks**: `simple` and `card`, classes in style.ts, only the site's colour variables, logical directions, targets of at least 44 px, visible focus, no horizontal scrolling at 320 px.
6. **The privacy text**: a topic `form` in `PRIVACY_TOPICS`, shown when the site has a form: what is stored, what for, that the company answers, after what time an enquiry without a customer goes (12 months), and how to have it deleted. In all three languages. The sentence on when the company usually answers appears only when a fact says so (SPEC, "Decisions taken by default"); there is no such fact yet, so it is not there.

## Done when

- The tests pass: every kind, required and not, in three languages, right to left too; each error with its words beside its field and `aria-describedby`; the script against a stand-in of the door for every state of `DoorAnswer`; the page without script does the same; axe finds nothing in either variant, in the error page and in the thanks.
- `pnpm test packages/site packages/server/test/sites/entries` passes; `node tools/checks/site-script.mjs` exits 0; `node tools/kpi/sites.mjs --only KWS1,KWS2,KWS3 --gate` passes (KWS1 only if it runs here without a network; else say why not).
- The report has the three pictures' paths of a form at 320, 768 and 1,280 px in `.tmp`, looked at.

## For the reviewer

You did not see the work and try to break it. Fill the form with a keyboard and with the script off. Try hostile words in every label, option and value, in the page and in the script (`<`, quotes, right-to-left marks, 10,000 characters, U+0000). Change the document between showing and sending: is a choice that is gone refused, are answers ever stored under the wrong question? What gets past the list of words is told to the track session in your final message, not in the report. Run the step's tests, follow each new function to ALL its callers, and list what you ran and what you only read. You never run a whole verify (order 1007). If you change anything outside autobuild/ and docs/, say so in the first lines of your review report.

## Proving it

- **A refused command.** When a permission check refuses a command, stop: do not make the same change with another tool, in smaller parts or by a script. Report what was refused in your report under 'Refused:' and end; the track session decides. Edit source files with the edit tool from the start.
- `pg_ctlcluster 16 main start` before any database command. Your own experiments use the database `erp_test`, never `erp_dev`. Fixtures are made-up people and companies under `.example.test`; nothing is sent to a real address, nothing goes online, nothing is bought, nobody is asked anything. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation and permission files.
- **Side by side** (4 CPUs, at most two heavy things at once): typecheck or lint beside a small group of server tests. A timed run, a browser run and the package tests run alone.
- **The package tests are in the gate** (order 1263), in 8 parts of about 8 minutes: `pnpm test packages/site packages/server apps/ tools/ --shard <n>/8`. You do not run them all yourself: run every test you wrote, every test that names a file you changed (`git grep -l <name> -- '*.test.ts*'`), and the parts in which something of yours is likely to be red. Never wait longer than ten minutes for one command: start it detached (`setsid nohup … > .tmp/TWS8S02-<n>.out 2>&1 &`) and read the file.
- Red now and then and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts, the row-version test of server-admin, prune-test-tenants.test.ts at 120 s, packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts "50 tables of 500 columns", inbox/ai/kpi.test.ts KINB9 (name the line: 215 is time, 166 a missing answer). Run such a file alone on a pruned database and write both results. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS8S02: `. The report (autobuild/reports/TWS8S02.md) begins with `STATUS: DONE` or `STATUS: BLOCKED` and has `Used:` (which existing code or installed package each thing rests on), `Deviations:`, `Refused:` ("none" when nothing was), `Other tracks' files:` (each line you added in a file of TWS1, TWS7 or TWS18) and `For the chain session:`.
- **The repository is public.** A way past a limit that is still open never goes into a file, a test name or a commit message, the report included: write `One point for the track session, told in the final message` and tell it there.
- Do not commit or push; the gate does that. Stop every server you started. Take every mutation out again.

## Out of scope

The lead, the notices, uploads, conditions between questions, several steps in a form.
