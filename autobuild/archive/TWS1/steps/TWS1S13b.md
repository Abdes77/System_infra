# TWS1S13b · The documents

## Outcome

The next tracks can build on the website server from the documents alone; what they say about speed and safety is what S13a measured on the final code.

## Needs from TWS7 and TWS18

Nothing new. Both are in main; TWS18's papers are under autobuild/archive/TWS18. KWS9 is its work: it is not claimed here, and its part (e) is not counted. The report says whether tenant migrations 3811 to 3814 and platform migration 5990 are in the branch, so that the chain session knows what has to come before `sites.core` is switched on.

## The state since 1 January 2027, 12:20 UTC (it wins over everything below)

- TWS1's code **is in main** (5a021f0f7d, pull request 359, GitHub run 53133594869, every job green); these documents land with the chain session's next bundle. The required reviews of isolation, sign-in and permissions are done and say "may merge" (`autobuild/reports/TWS1-isolation.review.md`, `TWS1-merge-14.review.md`, `TWS1M15.review.md`, the last with its patch, which is in): no review is owed any more, write that under `For the chain session:` in place of the first item there.
- Migrations: platform **4500 to 4503 and 6001**, tenant 4502 to 4508. 4503 gives the hosting back the names of websites when a workspace is deleted (order 1409); 6001 is the keeper's job that notes connected names, with the websites' names added. Tenant 3811 to 3816 and platform 5990 to 5999 are in main. `platform_api.workspace_end` is asked in serve.ts: item 7 is built.
- Since S12 there is a limit on saves of a website (`SAVE_LIMIT`, 30 a minute for each tenant and website in one process, answer `rate_limited`, packages/server/src/sites/store.ts). It belongs in docs/ARCHITECTURE.md's new section.
- Item 3 also names two secrets that must not be on the website server: `HOSTNAME_HASH_KEY` and `DATABASE_DISPATCH_SECRET_KEYS` (read packages/server/src/sites/secrets.json), and `HOSTING_SITE_PROJECT_ID` on the client project too, else the deletion of a workspace waits for a website's name.
- KWS7's timing is **missed** and is written as missed everywhere; condition before `sites.core` (docs/HUMAN_TODO.md 12.TWS1-3, which stays as it is).
- The repository is public: a fault that is still open is not described with its steps.

## Read

- autobuild/SPEC.md, "What changes for people using the app", "Decisions taken by default", the requirement titles
- docs/ARCHITECTURE.md: its headings, and the section on the portal as a model; autobuild/reports/TWS1S13a.md; docs/KPI_LOG.md and autobuild/kpi.json (the rows of KWS4 to KWS7, K1, K2, K4); apps/site/server/routes/index.ts; `SiteRoute` and `aroundSite` in packages/server/src/sites; register.ts, settings.ts, secrets.json
- docs/HUMAN_TODO.md lines of 12.TWS1-1 and 12.TWS1-2; docs/RUNBOOK.md "The website of a company that does not pay (track TWS1)"; docs/HOWTO.md "Add a portal procedure" (the form of a recipe) and "Add a public endpoint to sites" (it goes with the new recipe; do not say it twice); the entry of the last track in docs/BUILD_REPORT.md
- autobuild/handoff/TWS1/NOTES.md, "For other tracks" (both lists), "`Deploy:` line", "Lines for docs/HUMAN_TODO.md"; the parts `Deviations:`, `For the chain session:` and the lines on owed screens in autobuild/reports/TWS1S*.md; the lines `restore_swap:`, `workspace_end:` and `Address question:` in TWS1S12.md

## Owns

- docs/HOWTO.md ("Add an address to sites"), docs/HUMAN_TODO.md (the two items only), docs/RUNBOOK.md, docs/BUILD_REPORT.md, docs/THREAT_MODEL.md (lines for the websites), docs/ARCHITECTURE.md (a new section "Websites (track TWS1)"; in sections 1 and 2 the line of `apps/site`, if it is missing), docs/DECISIONS.md (end), .env.example comments
- autobuild/reports/TWS1S13b.md; not autobuild/UI_DEFERRED.md: no new row goes there (order 79)

## Do not change

packages/**, apps/**, tools/**, e2e/**: a fault found there is `STATUS: BLOCKED` with the command and its output, not a repair here. No other track's text in a shared document; docs/acceptance/** and autobuild/kpi.json are readings and are never written by hand

## Interfaces

1. **docs/ARCHITECTURE.md**: tables and functions, the yes and who proves what, the order, what is kept and for how long, the limits of the database, the three modes of `siteMode` (`open`, `presentation`, `pages`) and `goesOn`, the staff's setting `sites.unpaid.website` and where it is asked, a company that cancelled (item 7), pictures (only those a version with a yes names, the 20 newest, four widths), what the role check of `/api/health` refuses, the seams with one line each for TWS2, TWS3, TWS6, TWS8, TWS10, TWS12 and TWS17, the app and its variables. State of the code, no history.
2. **docs/HOWTO.md, "Add an address to sites"**: a `SiteRoute` with its feature key and limit; one line in `apps/site/server/routes/index.ts`; why it cannot go round the order; `no-store` and what may be kept; `siteMode`, `goesOn` for a sending that only ends or gives back, and the answer `site_presentation_only`; a loader with `registerSiteLoader` and its line in register.ts; a source for the headers in `PART_SOURCES`; consent (`visitorNow`, `onConsentBack`, `eraseSitePerson`); the tests to extend (order.test.ts, isolation/sites.test.ts, register.test.ts). Where a document lists the refusals of `siteImages.add`, `site_image_gone` belongs in it; the section a loader gets is `SiteSection` of `@erp/site`.
3. **docs/HUMAN_TODO.md**, items 12.TWS1-1 and 12.TWS1-2 only: what is true now of the variables (`SITES_DOMAIN` is `vanyresites.com`, order 990, and lies apart from the domains of the app, the workspaces and the portals, vanyre.ai and vanyre.app, orders 979 and 973; `HOSTING_SITE_PROJECT_ID`, `SITES_SIGNING_KEY`, the object store; the database addresses only under their plain names and only of `erp_client`; `APP_ENV` and `APP_REGION`; the keys that must **not** be there), what `/api/health` answers, and the check before the first site goes live: that the hosting network keeps pages with these headers, a wildcard domain and thousands of own domains (design section 18). One hosting project for each region. `SITES_RISK_CHECK` stays unset everywhere online, and `APP_ENV=production` is set on the worker too. The hosting company's request log holds the address of a private link with its token: who may read it. And: the function of the client app needs 1 GB of memory before `sites.edit` is switched on for anybody, because it decodes pictures. And: `sites.core` stays off for everybody until tenant migrations 3811 to 3814 are in `main` together, because until then a staff connection can put a site online without a person's yes (`tenant_fn.restore_swap`); are they there and S12 found the way closed, say that instead. Nothing is bought, deployed or changed at a DNS by this step.
4. **docs/RUNBOOK.md**: switching one tenant, one site and all off, and how long each takes; what a 503 of the app means and what each `problems` word of `/api/health` asks for. The section on a company that does not pay is there: it gets what item 7 says, nothing is written twice. **docs/BUILD_REPORT.md**: the track in plain words and its numbers from docs/KPI_LOG.md.
5. **The screens this track owes**, a list in your report under `Screens owed:`, from the reports: each with step, what the screen must do, its procedures and the existing blocks it could be a page of (RULES.md, rule 17): *your website* (proposal, yes, what should change, pause) and *address*. They are not reported as done. The staff's setting has its place already: the presets of the admin app.
6. **Your report** has, each with its text on the same line: `Deploy:` (platform migrations 4500 to 4503 and 6001 and tenant 4502 to 4508, before the new build, additive; a new hosting project; the variables of item 3; no DNS done, nothing deployed; 1 GB for the client app's function; `sites.core` off until tenant migrations 3811 to 3814 are in `main` together), `Deleted files:` (from the report of S13a), and `For the chain session:` with below it at least:
   - the required review on Fable before the merge, its row in FABLE_OWED.md and the list of files in the brief and report of S12, health.ts among them;
   - who adds the question of a cancelled company (item 7), if it is not in yet;
   - every line of "For other tracks" in NOTES.md that is still true, by track: TWS2 and TWS10 (the mode in `data[sectionId]['site.mode']` until `SiteBase` has a place), TWS4 (`profile.current` is not registered: pages with `contact` or `hours` are not kept; two tests need another way then), TWS4 and TWS11 (`putSitePicture` before `addSiteImage`), TWS3, TWS6, TWS7 (its section in docs/ARCHITECTURE.md, the row `image(id, width)` and the numbered list below it, and the comment at `image` in packages/site/src/part.ts still say that any width from 1 to 1,920 is answered; only 480, 960, 1440 and 1920 are), TWS8, TWS12 (`setRiskCheck` with a time limit of its own, `flagVersion`, `stopSite`, `site_switch`, no function yet clears a flag or ends a stop), TWS17, TWS18, T12I, TUI08;
   - whoever replaces `platform_api.provision_tenant` starts from 4502; the owed screens; the time of `test:e2e`, from S13a.
   TWS9 is owed nothing: S08d filled its question about an address.
7. **A company that cancelled** (ruling of 30 December 2026): its website is offline from the end of its paid time, also where staff chose `keep`; that choice is for a company that does not pay. In the code it is one question in packages/server/src/sites/serve.ts, only at `shut` with `keep`: `platform_api.workspace_end(tenant).cancelled` (track TUI26, platform migration 5990), true is `closed`. Write it as built only when it is in the branch (`git grep -n workspace_end packages/server/src/sites`); else write what the code does today and name the track that adds it.

## Done when

- `node tools/checks/report.mjs --extras`, `node tools/checks/owner-docs.mjs`, `node tools/checks/runbook.mjs`, `node tools/checks/claude-md.mjs` exit 0.
  **The first is red on `main` itself**: read on 31 December 2026 without running it, main ac70546eec has four such lines (`test:e2e`, `test:pwa`, `kpi:k1`, `kpi:k2`), this branch three (without `test:e2e`). It compares the first row of each suite in docs/BUILD_REPORT.md with the last record in docs/acceptance/suites.json: main's records say `fail` for the last three, each stopped at its time limit, and the rows above say `pass`. So nothing is wrong with a measure of this track; a row is behind its record. You own docs/BUILD_REPORT.md; do as the tracks before did (rows 103 and 104 there): put one new row **above** the older ones of that suite, its result the record's own word, `fail` where it says so, with the time of the record, "stopped at its limit, no result", and beside it the complete run if there is one (S13a's K1 and K2 with `--gate`); the older rows stay. Never write `pass` over a record that says `fail`, never edit a record, the check or its list. Your report names each row and says that it was main's.
  See first which lines are main's: `mkdir -p .tmp/main && git archive origin/main docs autobuild/kpi.json tools/accept/suites.json | tar -x -C .tmp/main`, then `node tools/checks/report.mjs --extras .tmp/main`. A line `main` does not have is this track's fault and is repaired at its cause. A line that no true row can settle is put into the report word for word and into `For the chain session:`, and the step is `STATUS: BLOCKED`.
- `grep -q '^## Add an address to sites' docs/HOWTO.md && grep -q '^## Websites (track TWS1)' docs/ARCHITECTURE.md`; every path and name in the new text exists (say how you checked).
- `git status --short` shows no file outside "Owns" (autobuild/state.json is the orchestrator's).
- `node tools/verify.mjs --only check` passes; the report has the lines `Deploy:`, `Deleted files:` and `For the chain session:`.

## Lines for docs/DECISIONS.md

- the defaults of the spec, one line each: without `SITES_DOMAIN` the app answers 503 and says why, and no site can be made; a paused site is a 404; 60 seconds in the network in the place of purging; three sites a tenant until staff raise it. A line that is there already is not written again.

## For the reviewer

You did not see the work. Read every claim in the new text against the code, and the recipe as somebody who has to follow it. Did a line of another track disappear? Does a row of docs/BUILD_REPORT.md say more than its record?

## Proving it

No full `pnpm verify` here: S13a has it on the code, and nothing but documents changes. The four checks of "Done when" may run side by side. docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S13b: `. docs/ARCHITECTURE.md and docs/HOWTO.md: the heading levels of their neighbours. A push that changes only documents carries `[skip ci]` in its last commit's message (order 1113); that is the orchestrator's.

## Out of scope

Code, a deployment, merging `main`, the pull request, the owner's messages.
