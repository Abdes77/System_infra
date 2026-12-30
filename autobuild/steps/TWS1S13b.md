# TWS1S13b · The documents

## Outcome

The next tracks can build on the website server from the documents alone; what they say about speed and safety is what S13a measured on the final code.

**Corrected on 25 December 2026, after the merge of main 9d38f8b310 and TWS18 ef5a4e4d43; this wins over what stands below:** TWS18 goes on at `origin/claude/final-build-tws18-e`; its head ef5a4e4d43 is in the branch and only its acceptance TWS18S16c was open there. `report.mjs --extras` was red on main 9d38f8b310 itself with one line (kpi:k1), not eight. The `Deploy:` line also names platform migrations 4578 and 4579 if TWS18 is not deployed before.

**Corrected on 30 December 2026, after the merge of main 4117a99956 (autobuild/reports/TWS1-merge-4.md); this wins over everything else here:** `report.mjs --extras` is green on this branch, so no line may be left. `Deploy:` names platform 4500 to 4502 and tenant 4502 to 4508 (4578 and 4579 are main's). TWS18 has landed, its papers are under autobuild/archive/TWS18; KWS9 is its work, not claimed here. The payments' address question was filled by S08d. The staff setting of order 977 (S08d) is documented. The website domain is `vanyresites.com`. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). A reviewer never runs a full verify (order 1007).

## Needs from TWS7 and TWS18

Nothing new. TWS7 is complete in `main`. The report says which commit of TWS18 is in the branch and which of its steps were still open then (at 18d94bb5c: TWS18S13b, S13c, S14, S14b, S15, S16), so that the chain session knows what has to come before this track lands.

## Read

- autobuild/SPEC.md, "What changes for people using the app", "Decisions taken by default", the requirement titles
- docs/ARCHITECTURE.md: its headings, and the section on the portal as a model; autobuild/reports/TWS1S13a.md; docs/KPI_LOG.md and autobuild/kpi.json (the rows of KWS4 to KWS7, K1, K2, K4); apps/site/server/routes/index.ts; `SiteRoute` and `aroundSite` in packages/server/src/sites; register.ts
- docs/HUMAN_TODO.md lines of 12.TWS1-1 and 12.TWS1-2; docs/HOWTO.md "Add a portal procedure" (the form of a recipe); the entry of the last track in docs/BUILD_REPORT.md
- the parts `Deviations:`, `For the chain session:` and the lines on owed screens in autobuild/reports/TWS1S*.md; the line `restore_swap:` in TWS1S12.md

## Owns

- docs/HOWTO.md ("Add an address to sites"), docs/HUMAN_TODO.md (the two items only), docs/RUNBOOK.md, docs/BUILD_REPORT.md, docs/THREAT_MODEL.md (lines for the websites), docs/ARCHITECTURE.md (a new section "Websites (track TWS1)"), docs/DECISIONS.md (end), .env.example comments
- autobuild/reports/TWS1S13b.md; not autobuild/UI_DEFERRED.md: no new row goes there (RULES.md, rule 16)

## Do not change

packages/**, apps/**, tools/**, e2e/**: a fault found there is `STATUS: BLOCKED` with the command and its output, not a repair here. No other track's text in a shared document

## Interfaces

1. **docs/ARCHITECTURE.md**: tables and functions, the yes and who proves what, the order, what is kept and for how long, the limits of the database, the seams with one line each for TWS2, TWS3, TWS6, TWS8, TWS10, TWS12 and TWS17, the app and its variables. State of the code, no history.
2. **docs/HOWTO.md, "Add an address to sites"**: a `SiteRoute` with its feature key and limit; one line in `apps/site/server/routes/index.ts`; why it cannot go round the order; `no-store` and what may be kept; `siteMode` and the answer `site_presentation_only`; a loader with `registerSiteLoader` and its line in register.ts; a source for the headers in `PART_SOURCES`; consent (`visitorNow`, `onConsentBack`, `eraseSitePerson`); the tests to extend (order.test.ts, isolation/sites.test.ts, register.test.ts).
3. **docs/HUMAN_TODO.md**, items 12.TWS1-1 and 12.TWS1-2 only: what is true now of the variables (`SITES_DOMAIN`, `HOSTING_SITE_PROJECT_ID`, `SITES_SIGNING_KEY`, the object store, the keys that must **not** be there), what `/api/health` answers, and the check before the first site goes live: that the hosting network keeps pages with these headers, a wildcard domain and thousands of own domains (design section 18). `SITES_RISK_CHECK` stays unset in production. And: the function of the client app needs 1 GB of memory before `sites.edit` is switched on for anybody, because it decodes pictures. And: `sites.core` stays off for everybody until tenant migrations 3811 to 3814 are in `main` together, because until then a staff connection can put a site online without a person's yes (`tenant_fn.restore_swap`); are they there and S12 found the way closed, say that instead.
4. **docs/RUNBOOK.md**: switching one tenant, one site and all off, and how long each takes; what a 503 of the app means. **docs/BUILD_REPORT.md**: the track in plain words and its numbers from docs/KPI_LOG.md.
5. **The screens this track owes**, a list in your report under `Screens owed:`, from the reports: each with step, what the screen must do and its procedures: *your website* (proposal, yes, what should change, pause) and *address*. They are not reported as done.
6. **Your report** has, each with its text on the same line: `Deploy:` (migrations 4500 to 4508, a new hosting project, no DNS done, 1 GB for the client app's function, `sites.core` off until tenant migrations 3811 to 3814 are in `main` together), `Deleted files:` (from the report of S13a), and `For the chain session:` with below it at least: TWS9's one line in `tenant-payments/seams.ts` (`isActiveSiteAddress`), written by whichever track lands second; `putSitePicture` before `addSiteImage` for TWS4 and TWS11; what TWS12 finds (`setRiskCheck`, `flagVersion`, `stopSite`, `site_switch`); a place for the mode in `SiteBase` for TWS2 and TWS10 (until then `data[sectionId]['site.mode']`); pages with `contact` or `hours` are not kept until TWS4 registers `profile.current`; the owed screens; the row in FABLE_OWED.md; TWS18 lands first (TWS7 is in `main`).

## Done when

- `node tools/checks/report.mjs --extras`, `node tools/checks/owner-docs.mjs`, `node tools/checks/runbook.mjs`, `node tools/checks/claude-md.mjs` exit 0. The first was red on `main` itself on 24 December 2026, with eight lines on rows of docs/BUILD_REPORT.md that are not this track's. Compare: `mkdir -p .tmp/main && git archive origin/main docs autobuild/kpi.json tools/accept/suites.json | tar -x -C .tmp/main`, then `node tools/checks/report.mjs --extras .tmp/main`. No line may be there that `main` does not have; what is left is `main`'s, is put into the report word for word and into `For the chain session:`, and is never made to look repaired.
- `grep -q '^## Add an address to sites' docs/HOWTO.md && grep -q '^## Websites (track TWS1)' docs/ARCHITECTURE.md`; every path and name in the new text exists (say how you checked).
- `git status --short` shows no file outside "Owns".
- `node tools/verify.mjs --only check` passes; the report has the lines `Deploy:`, `Deleted files:` and `For the chain session:`.

## Lines for docs/DECISIONS.md

- the defaults of the spec, one line each: without `SITES_DOMAIN` the app answers 503 and says why; a paused site is a 404; 60 seconds in the network in the place of purging; three sites a tenant until staff raise it.

## For the reviewer

You did not see the work. Read every claim in the new text against the code, and the recipe as somebody who has to follow it. Did a line of another track disappear?

## Proving it

No full `pnpm verify` here: S13a ran it on the code, and nothing but documents changes. docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S13b: `. docs/ARCHITECTURE.md and docs/HOWTO.md: the heading levels of their neighbours.

## Out of scope

Code, a deployment, merging `main`, the pull request, the owner's messages.
