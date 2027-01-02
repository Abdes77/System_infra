STATUS: DONE

# TWS3S19 · The documents

The documents were drafted ahead. This step tried what they tell a person to do, corrected what was wrong, and filled in the readings of TWS3S18. The step changes `docs/`, `autobuild/FINDINGS.md`, `autobuild/specs/TWS3B/`, this report, and deletes two handoff files that held old copies of the draft; no product code, test or contract.

**One fault in the draft mattered.** The SQL for "Website visitors after a restore of a whole database" could not run on a database set up as `docs/HUMAN_TODO.md` 3.1 says: `erp_migrator` may make no temporary table there. It failed with `permission denied to create temporary tables` for every company, and the loop went on past it. It is rewritten and tried.

## Done when

- `node tools/checks/owner-docs.mjs`: `owner-docs ok`, exit 0.
- `node tools/checks/report.mjs --extras`: `report: ok`, exit 0.
- `node tools/checks/runbook.mjs`: `runbook ok: docs/RUNBOOK.md has 8 sections`, exit 0.
- `node tools/checks/frozen.mjs --reviewed`: `frozen ok: 54 frozen files match the manifest and are reviewed`, exit 0.
- `node tools/verify.mjs --only check`: `verify: pnpm check ok`, exit 0.
- `git grep S18-READING`: no mark is left. The two handoff files that still held it, `autobuild/handoff/TWS3/S19-draft.patch` and `S19-notes.md`, are deleted; only this report names the mark.

The four checks and `verify --only check` above ran on these documents in the builder's worktree. In this tree `report.mjs --extras` was run again with this report, and `git grep` was run.

## 1. The recipes

| Command, as `docs/HOWTO.md` has it | Result |
| --- | --- |
| `pnpm test packages/server/test/sites` | 71 files, 1,696 tests passed |
| `pnpm test packages/site/test/client packages/server/test/sites/visits` | 18 files, 906 tests passed |
| `pnpm test packages/server/test/sites/consent` | 12 files, 324 tests passed |
| `pnpm test packages/server/test/sites/visits/steps.test.ts` | 47 tests passed |
| `node tools/checks/site-script.mjs` | `site.js 7130 of 15000 bytes gzip` |
| `node tools/kpi/sites.mjs --only KWS11 --gate` | 0 misses, 27 of 27 planted faults, target met, 458 s |

All exit 0. The last was a trial: the rows it wrote to `docs/KPI_LOG.md` and `autobuild/kpi.json` were put back. Both code fragments were compiled once in a throw-away file under `packages/server/src` (removed). The first did not compile (`'seen' is possibly 'undefined'`); two guard lines were added and it does. The order of locks stands first in "Keep a visitor's trace", with its three lines for a job.

## 2. Numbers in the privacy text, clause 5.1 and the code

Read side by side (`packages/site/locales/en.json`, `legal.visits.*`):

| Said | In the code |
| --- | --- |
| answer cookie 365 days, 400 if refused; visitor cookie 365 | `YES_DAYS`, `REFUSAL_SECONDS` (`sites/consent/routes.ts`) |
| a page view at most 25 hours (also clause 5.1) | `BEACON_KEPT_MS` 22 h plus `LATE_MS` 3 h |
| visit 90 days, 400 if it led to something; number at most 400; answer 25 months | `KEPT` (`sites/visits/keep.ts`), trigger of 4521 |
| pages, parts seen, how far read, links, forms begun and sent | `EventKind`: `view`, `seen`, `depth`, `click`, `form`, `sent` |

`keep.test.ts` compares the times and passed in the runs above.

## 3. Build report

Every `S18-READING` is replaced. KWS12's time is NOT MET with both readings (180.0 s now, 84.1 s before) and the sentence that the cause of the slower one is not proven. Added: visits over midnight were not measured, and no whole KWS9 covers the merged code. What waits for TADI is named.

## A person asks to be forgotten, tried

`pnpm test:e2e e2e/site-visits.spec.ts` passed (1 passed, 1.2 min). A temporary browser test, removed afterwards, then used the screen as the paragraph says: a lead with a trace written by `seedOutcome`, and one without.

- Seen: "1 visitor was forgotten, with all visits."; "No visit belongs to this record, so there was nothing to delete."; the question shows e-mail and phone of the record; `on_request` is written; the lead stays; the forgotten browser's next page sets `none.no`, is not asked and makes no visitor.
- Corrected in the paragraph: the entry is under *Administration*; a lead has no page to link to from the question; the two answers of the page; what happens to the person's browser; "trying out another role" is not a thing of platform staff.
- Read in the code, not tried: the refusal in a support session and in a role preview (`onlyThePerson`), and that the menu has no entry without *Customize*.

## Restore of a whole database, tried

The case: two made-up companies in `erp_test`; visitors made by `giveAnswer`, each with two visits, a waiting page view, an outcome and a step. A copy (`pg_dump`, `pg_restore`) was the earlier state, owned by another role and with TEMP taken from everybody. Then, on the newer state, by the server's own `giveAnswer` and `forgetVisitorsOf`: one refused, one took back advertising alone, one was forgotten on request, one did nothing, one refused and said yes again, one went to statistics and back to all, one of the other company refused. The three code blocks of the RUNBOOK were then run as written, only `MOMENT` set to the case's moment.

- Printed for the first company `3 | 2 | 7` (deleted, advertising ended, answers put back), for the other `1 | 0 | 1`; a second run `0 | 0 | 0` twice.
- Every row of `site_visitors`, `site_visits`, `site_beacons`, `site_outcomes`, `site_steps`, `site_consents` and `site_days` was compared before, after and with the newer state. The untouched visitors of both companies are as they were; the proofs equal those of the newer state.
- Against `takeBack` and `forgetVisitorsOf`: the same visitors gone, the same rows cleared, the same click marks removed, the same `marketing`. It differs in two ways, both deleting more, and the text says so: waiting page views are deleted where the server cuts them, and the arrival address of visitor and outcome is emptied where the server keeps the campaign.
- The second way, deleting everything where no newer database can be read, was run for one company; the other's rows did not change.
- Added to "Restore a backup or a point in time", step 4: one sentence that leads here.

Not proven: nothing ran on a hosted database; one tenant database only; no workspace closed for deletion was in the case; `site_days` had no rows (neither the SQL nor the server changes it at a withdrawal).

## Also not proven

The times "within about 90 seconds" (switch off) and "within a minute" (own domains) come from the cache times; the steps in the admin app were not clicked. TWS3-F5 is weighed by reading. Whether `main` has TADI by now was not fetched; the local `origin/main` is the track's merge base.

`docs/THREAT_MODEL.md`, "Consent and visits on websites", is unchanged: what it names as remaining are limits of a closed design with their sizes, not steps to follow (`docs/DECISIONS.md`).

Deploy: tenant migrations 3818 and 4520 to 4525, additive, in the order of their numbers, before the new servers; no platform migration of this track; the worker runs the new build (three new jobs: `sites.visits`, `sites.visit-outcome`, `sites.visits-clean`); one new variable, `CLIENT_COUNTRY_HEADER`, set only off Vercel; no new secret (`SITES_SIGNING_KEY` as before); `pnpm seed:platform` for the feature key `sites.tracking`, which stays off. TWS3-F6 is settled before `sites.tracking` is given to any company (`autobuild/FINDINGS.md`). Also before anybody switches it on: the owner's yes of `docs/HUMAN_TODO.md` 12.TWS3-1, then Claude's live check 12.TWS3-2.

Deleted files: `autobuild/handoff/TWS3/S19-draft.patch` and `S19-notes.md`, this track's own, which `main` never had; so `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing. `autobuild/plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md` show as modified: they hold this track's run in place of T12I's for now, and `autobuild/steps/` holds ours beside T12I's; all are put back at the closing.

For the chain session:
- **A person asks a company to be forgotten:** `docs/RUNBOOK.md`, "Website visitors: switching off, marking own domains, forgetting a person". The screen works; until a part of a website writes outcomes it finds nobody.
- **TWS15 adds one step**: a job in tenant one for each signup of a company, whether it came by the website or not, with `siteId` and `visitorId` from the token TAB5 reads at `signup.start` when there is one, else null; and one job on the platform's own events that records `first_use`, `payment`, `renewal` and `cancelled` with the id of the event as `sourceId` and the new company as `subjectId`. On `signup_missing` the job comes again; it never ends as done. Never inside the signup or the payment itself. It runs the signup job a few minutes after the signup; the visitor's id comes from `visitorOf(request, site)`, never from a field of the request. Until it is built, signup, first use, payment, renewal and cancelling are NOT tracked.
- **TWS13 adds one line** to its figures: steps by version, campaign and day, with amounts by currency, read from `tenant.site_steps` beside `site_visits`; it extends `siteVisitors.figures` instead of a second procedure. A new member of the answer is read for `told`, never for the chosen days.
- **TWS8, TWS2, TWS10, TWS17**: order of locks: visitor first; a job reads its row without a lock, calls `visitorNow`, then locks and reads the row again (`docs/HOWTO.md`, "Keep a visitor's trace on a website"). A table naming a visitor needs its line of `onConsentBack` and its part in `agedVisitors`. Each runs its consent cases against the real visitor when it merges. `form:` and `sent:` need nothing from a form.
- **TWS8** (and whoever changes that restore function next): start from the newest body (3818), under a number above 3818.
- **TWS6**: finds `onConsent`, `onVisitsFolded`, `stage`, `skipped`. "Only statistics" from a page whose version is no longer shown gets 400; changing that means `onConsent` runs with an unchecked page.
- **TWS10, TWS2, whoever writes outcomes, and T12I**: T12I calls `eraseSitePerson` before the record is deleted (or in the same change; `sites.forget` empties what leads to the visitors), and no new outcome of that record may be written while it runs.
- **TBLK12**: converts *Website visitors* (line `client /websites/visitors` in blocks-first-allow.json).
- **packages/blocks, ui, templates/crm**: `RecordPicker` and the forget question show a record's name alone where it has no e-mail or phone, and the CRM template has no page for a lead; `Table` of `@erp/ui` (TWS3-F2).
- **Websites screens**: `sites.get` gives `stoppedCode`, which only staff have words for; `common:websites.rate_limited` is not quite right after 30 approvals or withdrawals in an hour; figures by "the last N days" of the server (TWS3-F3).
- **Whoever writes a script for a hosted database** (`docs/RUNBOOK.md`): `erp_migrator` may make no temporary table there.
- **Chain A (`packages/jobs`)**: TWS3-F1, visits later than 5 s (2 bulk jobs a process, 10 s tick, queued one by one), or another target; every worker asks `among` before one claims the tick; a killed worker's jobs wait until they expire. A reading of KWS12 on one machine of the same size, before 12:00 UTC, would tell the machine from the code and would measure midnight.
- **The owner's own website on its own domain asks everybody** until 12.TWS3-2 is done.
- **Open for the owner**: 12.TWS3-1 (texts, countries, legal ground where nobody is asked, the browser signal).
- **Contract**: clause 5.1 of `docs/contracts/tenancy.md` (TWS3-F4): needs a step whose plan allows `docs/contracts`, a CONTRACT line and its own reviewer.
- **Tools and builds**: a whole KWS9 has little time to spare with six endpoints in part (d), its reading in `kpi.json` is `main`'s, without ours, and none covers the merged code; KWS12 starts before 12:00 UTC and a run whose own process dies leaves workers and database; the browser suite is at its 2,400 s limit (S14); `sites-visits.test.ts` takes 50 to 95 s; who adds a free country also adds it to `kws11-law.ts`; who rewrites a place with a planted fault writes the fault anew; `packages/server-admin/test/lifecycle/archive.test.ts` is red in the last hours of a month.
- **Low, left open by decision** (see the named review reports): consent answers (S05, S06, S08, S11, S14), figures (S12), `referrer_host` and the sentence on `/_s/c` without script (S17).
- **TWS3B**: `autobuild/specs/TWS3B/` (S20, S21), waits for TWS3 and TADI in `main`.

Used: nothing new. `psql`, `pg_dump`, the server's own functions and test helpers, and the helpers of `e2e/`. No outside search: nothing was built.

Deviations: `docs/RUNBOOK.md`'s restore SQL is not the drafted one (above), and the section gained the statements that delete everything where there is no list. For the experiments `erp_test` was dropped and created empty again, and a database `erp_docs19_restore` was made and removed; `erp_dev` was not touched.

- `e2e/README.md`: the brief asks for one line there on `e2e/site-visits.spec.ts`, but the file is protected for this step and the gate refused it, so the line is not part of this step. The orchestrator adds it as a commit of its own after the gate, and the independent reviewer judges it too.

Skipped: nothing of this step needs an account. `pnpm verify` was not started, as the brief says. The live check of the websites stays with `docs/HUMAN_TODO.md` 12.TWS3-2.
