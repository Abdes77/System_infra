# TWS1S13b · The documents

## Outcome

The next tracks can build on the website server from the documents alone; what they say about speed and safety is what S13a measured on the final code.

## Needs from TWS7 and TWS18

Nothing new. The report says which commit of each track is in the branch and which of their steps were still open then (TWS7S11, S13a, S13b; TWS18S11 to S16 on 23 December 2026), so that the chain session knows what has to come before this track lands.

## Read

- autobuild/SPEC.md, "What changes for people using the app", "Decisions taken by default", the requirement titles
- docs/ARCHITECTURE.md: its headings, and the section on the portal as a model; autobuild/reports/TWS1S13a.md; docs/KPI_LOG.md and autobuild/kpi.json (the rows of KWS4 to KWS7, K1, K2, K4); apps/site/server/routes/index.ts; `SiteRoute` and `aroundSite` in packages/server/src/sites; register.ts
- docs/HUMAN_TODO.md lines of 12.TWS1-1 and 12.TWS1-2; docs/HOWTO.md "Add a portal procedure" (the form of a recipe); the entry of the last track in docs/BUILD_REPORT.md
- the parts `Deviations:`, `For the chain session:` and the lines for UI_DEFERRED.md in autobuild/reports/TWS1S*.md

## Owns

- docs/HOWTO.md ("Add an address to sites"), docs/HUMAN_TODO.md (the two items only), docs/RUNBOOK.md, docs/BUILD_REPORT.md, docs/THREAT_MODEL.md (lines for the websites), docs/ARCHITECTURE.md (a new section "Websites (track TWS1)"), docs/DECISIONS.md (end), .env.example comments
- **autobuild/UI_DEFERRED.md: new rows at its end** (this brief names the file, so rule 11 allows it)

## Do not change

packages/**, apps/**, tools/**, e2e/**: a fault found there is `STATUS: BLOCKED` with the command and its output, not a repair here. No other track's text in a shared document

## Interfaces

1. **docs/ARCHITECTURE.md**: tables and functions, the yes and who proves what, the order, what is kept and for how long, the limits of the database, the seams with one line each for TWS2, TWS3, TWS6, TWS8, TWS10, TWS12 and TWS17, the app and its variables. State of the code, no history.
2. **docs/HOWTO.md, "Add an address to sites"**: a `SiteRoute` with its feature key and limit; one line in `apps/site/server/routes/index.ts`; why it cannot go round the order; `no-store` and what may be kept; `siteMode` and the answer `site_presentation_only`; a loader with `registerSiteLoader` and its line in register.ts; a source for the headers in `PART_SOURCES`; consent (`visitorNow`, `onConsentBack`, `eraseSitePerson`); the tests to extend (order.test.ts, isolation/sites.test.ts, register.test.ts).
3. **docs/HUMAN_TODO.md**, items 12.TWS1-1 and 12.TWS1-2 only: what is true now of the variables (`SITES_DOMAIN`, `HOSTING_SITE_PROJECT_ID`, `SITES_SIGNING_KEY`, the object store, the keys that must **not** be there), what `/api/health` answers, and the check before the first site goes live: that the hosting network keeps pages with these headers, a wildcard domain and thousands of own domains (design section 18). `SITES_RISK_CHECK` stays unset in production. And: the function of the client app needs 1 GB of memory before `sites.edit` is switched on for anybody, because it decodes pictures.
4. **docs/RUNBOOK.md**: switching one tenant, one site and all off, and how long each takes; what a 503 of the app means. **docs/BUILD_REPORT.md**: the track in plain words and its numbers from docs/KPI_LOG.md.
5. **autobuild/UI_DEFERRED.md**: the rows the reports collected, each with track, step, what the screen must do and its procedures: *your website* (proposal, yes, what should change, pause) and *address*.
6. **Your report** has, each with its text on the same line: `Deploy:` (migrations 4500 to 4508, a new hosting project, no DNS done, 1 GB for the client app's function), `Deleted files:` (from the report of S13a), and `For the chain session:` with below it at least: TWS9's one line in `tenant-payments/seams.ts` (`isActiveSiteAddress`), written by whichever track lands second; `putSitePicture` before `addSiteImage` for TWS4 and TWS11; what TWS12 finds (`setRiskCheck`, `flagVersion`, `stopSite`, `site_switch`); a place for the mode in `SiteBase` for TWS2 and TWS10; the row in FABLE_OWED.md; TWS7 and TWS18 land first.

## Done when

- `node tools/checks/report.mjs --extras`, `node tools/checks/owner-docs.mjs`, `node tools/checks/runbook.mjs`, `node tools/checks/claude-md.mjs` exit 0.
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
