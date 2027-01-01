# TWS1S08c · Pictures only of versions that may be shown

## Outcome

The public address of a picture answers only while a version that visitors may see names it. A picture that only a version without a yes names is seen below its private link and nowhere else, so the end of the link ends what the link showed (finding TWS1-F1).

## Needs from TWS7 and TWS18

Nothing new. From S08a3: `siteImage` refuses other widths before it asks anybody; a test that states the fault, which this step turns round.

From main 4117a99956, merged before this step:

- **Regions (TS7B).** The tenant's database is the one the registry names for it, and `@erp/db` refuses one that another region serves (`WrongRegionError`) in a process of the role `client`. The store is the one of the process (`FILES_S3_BUCKET`), whatever the tenant: `objectStore()` knows no region. So `shownPictures` and `siteImage` take the tenant's database with `getTenantDb(site.tenantId)` and `objectStore()` as now, and choose nothing themselves. The gate reads the site's row in the same database first, so a site of another region ends there and reaches neither. A reading that is refused is an error like any other: it rejects, is never "no such picture", and is not kept. What the site app answers then (`hosting.ts` has `wrongRegionRefusal`, a 404, for the APIs) is not this step's.
- **The customer's export** (packages/server-admin/src/lifecycle/export-columns.ts) names every table and column of a tenant; export-secrets.test.ts is red for one that is not named. This step adds none, so it changes nothing there. Is that test red over the `site_…` tables, the merge left it so: report it, do not repair it here.
- **Test files.** A file that mocks a module, changes the environment or moves the clock gets a process of its own unless it starts and ends with fresh modules (`vi.hoisted(() => vi.resetModules())` at the top, `vi.resetModules()` in the last hook; one that writes `process.env` as `FRESH_MODULE_REASONS` in vitest.config.ts says). The new shown-pictures.test.ts does so if it does any of these; vitest.config.ts stays. tools/test/count-baseline.json is compared by file and full name; of the sites it holds the door's files only, so the renamed case of S08a3 is not missed there, and the file is not changed by hand.

## Read

- autobuild/FINDINGS.md, TWS1-F1; autobuild/SPEC.md, Q45.103, Q45.107, Q45.109, Q45.110
- packages/server/src/sites/ routes.ts, pages.ts (`mayBeShown`, `byteMemory`, `onceAtATime`), serve.ts (`readSite`, `inOrder`, the times), preview-pages.ts (`fileOf`), `siteImage` in images.ts, `flagVersion` and `approveVersion` in store.ts
- packages/db/migrations/tenant/4503, 4504, 4508 (the indexes)

## Owns

- packages/server/src/sites/ shown-pictures.ts (new), routes.ts, pages.ts (only to share the condition of `mayBeShown`)
- packages/server/test/sites/ shown-pictures.test.ts (new), routes.test.ts, preview-pages.test.ts; packages/server/test/isolation/sites.test.ts (append); docs/DECISIONS.md (end)

## Do not change

packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs (track TWS7); packages/server/src/sites/door/**, packages/server/src/images/** (track TWS18): no change, no copy, no stand-in. A name that is missing there is reported under `For the chain session:` with what it stops, never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

`shownPictures({ now? }): (site: LiveSite, id: string) => Promise<boolean>`, one memory for each call. `siteRoutes` makes one and takes `now` for tests; `BASE_SITE_ROUTES` has the one of the process. `siteImage` keeps its signature and its own question for the row. The route below a private link does not use any of this and stays as it is.

1. **Which versions.** The live one as the gate reads it (a valid yes; **also with an open flag**: what is online stays online until staff stop it, and its page is shown), and every other one `mayBeShown` allows: a valid yes of any purpose, no open flag. The condition stands once in the code. A paused, stopped or new site never gets here: the gate answers 404 for all its public pictures, those of the version that was live too.
2. **At most 20 versions**: the live one, the previous one (`previous_approval_id`), then those with the newest yes. The number of versions with a yes has no limit, a document has up to 400,000 bytes. Beyond the 20 a picture is a 404; the report tells TWS6 that a version its picker shows must be among them.
3. **One statement** reads the ids of those versions and, for the versions whose ids are not known from the reading before, their pictures: every string of the document that has the form of a UUID, the rule of a preview (an id that stands anywhere as a whole value). The database takes them out, no document travels: `jsonb_path_query(v.doc, 'strict $.** ? (@.type() == "string" && @ like_regex "...")')`, tried on PostgreSQL 16: 0.13 s for 20 documents of 380 kB in memory. A version never changes, so its ids are read once; the usual reading is small.
4. **Kept for 20 s, not 60.** Q45.107 wants a taken-back picture gone in 90 s and the network keeps it 60 s from the end of the answer: 60 + 60 = 120 breaks it, 20 + 60 = 80 holds it. The 20 s run from the **start** of the reading, and the question is put once more after the file came from the store, as `inOrder` does with the gate, so a slow store adds nothing. The price is three small readings a minute for each site asked, in each process, instead of one.
5. **A miss.** An id in a reading younger than 20 s is served. Everything else (not in it, or too old) is decided by a reading that **began after the request came in**, so a yes given a moment ago is seen. Readings of one site never run side by side and begin at least 250 ms apart; all who wait share the next one. So a stranger with made-up ids causes at most four readings a second for a site and process, however many he asks for, and no question of `siteImage`; each waits a quarter of a second and the reading. A reading that fails is a 5xx for those who wait, never a 404, and is not kept.
6. **Memory**: `byteMemory` of 16 MB, the key tenant **and** site, ids only, an id counted as 100 bytes; what was not asked for longest goes. The largest entry (20 documents of about 5,000 pictures) fits. Whoever waits gets the reading itself, so an entry that was put out changes no answer.
7. **A page the network still keeps after its version was replaced** (10 s of the gate, 60 s, up to ten minutes more while we answer errors) keeps its pictures without a rule of time: the replaced version still has its yes and is the previous one. **Not when it is flagged or its yes is withdrawn**: then its pictures go within 80 s though such a page may be kept a little longer. The two promises cannot both hold there, and the end of what may not be shown wins; the page shows the pictures' texts.
8. **No query on a file's address.** The network keeps an answer under the whole address, query included, so `?x=0` to `?x=24` on one picture cost 25 reads of the store, round the limit of four (one for each width). No address that is made has a query: `pictureAddress`, `styleAddress`, `scriptAddress`, the fonts in the style sheet (`url("fonts/…")`), and packages/site takes them as they are given. So `fileRoute` in routes.ts, the one function behind style, fonts, script and pictures, answers the plain 404 when `request.url` has a `?`, also with nothing behind it (`new URL(…).search` is empty then): after the gate, before `shownPictures`, the database and the store. The style has the same way round, one or two reads of the database each time and none of the store; script and fonts come from memory and get the rule because it is the same line. **Not** pages, `robots.txt`, `sitemap.xml` (an unknown query changes nothing there, Q45.107), nor `/_s/ticket`, whose question is its query. **Below a private link nothing changes**: those answers are `no-store`, so each request reads the database, and for a picture the store, with or without a query; the rule would save nothing. That a private link has no limit of requests is named in the report for S12.

## Done when

- `pnpm test packages/server/test/sites/shown-pictures.test.ts` passes, times on a clock of the test, readings counted: the live version, flagged too; a yes for a test; no yes, withdrawn, flagged, cleared again; the previous one after a new yes and after "back"; the 20th and the 21st; a yes given right after a reading began: served, no 404; withdrawn and flagged: gone at 20 s, also when the store takes 30 s; 200 pictures of a page at once: one reading; 1,000 made-up ids at once: at most two readings, and no more than one each 250 ms when they come one after another; the second reading takes no known version's document; a failed reading: rejected, and the next one works; the memory's limit; a document of 400,000 bytes full of pictures, inside 2 s.
- `pnpm test packages/server/test/sites/routes.test.ts packages/server/test/sites/preview-pages.test.ts` passes: a picture only a draft names, or no version, is the plain 404 at `/_s/i/` and answers below its link with `no-store` and `X-Robots-Tag: noindex, nofollow`; after the link's 7 days neither address answers; after the yes both do; every address the public page and the preview name answers; an address of a picture, the style, a font and the script with `?x=0` to `?x=24`, with `?` alone and by `HEAD`: the plain 404, no read of the store and, beside the gate's, none of the database; the same addresses without it as before; no address of a file in a page, in its style sheet or in a preview has a `?`.
- `pnpm test packages/server/test/isolation/sites.test.ts` passes, with a new case: two tenants whose site, version and picture have the same ids, the picture named with a yes in one and only by a draft in the other; two sites of one tenant; asked in turn and at once: never the other's.
- `pnpm test packages/server/test/sites/order.test.ts packages/server/test/sites/headers.test.ts packages/server/test/sites/images.test.ts packages/server/test/sites/app.test.ts packages/server/test/sites/keep.test.ts` passes unchanged.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; docs/DECISIONS.md has the lines below; the report has `Verify: exit 0`.

Old tests that change, for this ruling only; the report lists each: S08a3's case of the draft's picture (200 becomes 404); in routes.test.ts the pictures the cases ask for must now be named by their site's document (`addPicture` takes the id), the expectations stay.

## Lines for docs/DECISIONS.md

- (Q45.110) the public address of a picture answers only while a version that may be shown names it, not for every picture of the site: a private link's end must end what it showed.
- (Q45.107) which pictures may be shown is kept 20 s, not the 60 s of the ruling: with the network's 60 s a withdrawn picture would last 120 s and not 90.
- a flagged or withdrawn version's pictures go at once, even when a kept page still names them; at most 20 versions of a site count.
- (Q45.106) a file's address with a query is the plain 404: the network would keep each query apart, and each would read the store again.

## For the reviewer

You did not see the work and try to break it. Look for a picture of a draft at a public address; for one that outlives its yes by more than 90 s, with a slow store too; for a 404 of a picture a public page names, right after a yes, a "back" or a second yes; for a way to force readings or fill the memory, by a query or another way to write the same address too; for another tenant's or site's id. 

**Read the merge of main too** (0e755460c4 and the seven commits after it; autobuild/reports/TWS1-merge-4.md): an independent review is owed for platform migration 4502 (`provision_tenant`: the region of the signup and the website name, both at once), for the region line in packages/server/src/sites/serve.ts (a site of another region's tenant is an unknown host) and for the new line of `NEVER_REACTS` in tools/checks/assistant-actions.mjs (docs/HOWTO.md asks for it). Say of each: read, tried, result. **You never run a full verify** (order 1007): you repair a small fault, run the chosen tests, typecheck, lint and check, and say so.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts).
- One full `pnpm verify` to its end when all code is final. It lasts about 65 minutes and nothing runs beside it (no test, build, server or browser). Before it: drop the database `erp_test`, `pnpm db:setup`, `pnpm db:migrate`, and `pnpm test apps/client/test/page-data-settings.test.tsx` until it is green (a cold cache turns it red). Then in the background: `mkdir -p .tmp; nohup setsid sh -c 'pnpm verify; echo "VERIFY EXIT $?"' > .tmp/verify-TWS1S08c.out 2>&1 &`, then repeat `timeout 580 sh -c 'until grep -q "^VERIFY EXIT" .tmp/verify-TWS1S08c.out; do sleep 10; done'; tail -n 40 .tmp/verify-TWS1S08c.out`. The report carries the line `Verify: exit 0 in <n> s`, at the start of a line and only when it is true; the gate asks for it. Code changed afterwards: run it again.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', inbox/ai/kpi.test.ts KINB9, schedule.test.ts 'TSCH attack 10', tools/db/prune-test-tenants.test.ts. Run such a file alone, name it in the report, run the full verify again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S08c: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

The style of a version (it asks `mayBeShown` each time already); previews; deleting pictures no version names; the picker (TWS6); the folder apps/site (S08b).
