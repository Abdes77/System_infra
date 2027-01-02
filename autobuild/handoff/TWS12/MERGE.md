# The merge of `main` into TWS12 (rehearsed twice in the worktree `j`: with 5a021f0f7d, then with a068347301)

**The one that counts is the second**: 394c24964b, parents 4756f4f0b3 and a068347301 (bundle 7, which holds 5a021f0f7d whole). Its tree is that of the first, 07d8378c9f, joined with bundle 7: section "Bundle 7". Everything between here and that section was written of the first and holds for the second as well.

**Since it was written**: `gate.mjs merged` no longer asks for `autobuild/archive/TWS1`, but for TWS1's code (HANDOVER.md, "The merge of `main`"), so the lines below that it refuses this `main` are past. The real merge is made with `merge.sh` from the rehearsed commit: 549007c45a50cc287d8c1c0e7979dd56746727be.

Ours: 4756f4f0b3 (S01 to S14). Base: 213ab6694f (TWS1's reviewed commit). Main: 5a021f0f7d (5,343 files changed since the base; ours changed 324).

`git merge --no-ff --no-commit origin/main`: 27 conflicts (4 of them "deleted here, changed there"), and 38 more files that both sides changed and Git joined by itself. All of them are below. How "nothing is lost" was checked: for each file both sides changed, the lines main added and took off since the base were compared with those of the merge against our side, and ours with those of the merge against main. What differed is exactly what is named here. No file of main is missing, none that main deleted is back.

## Conflicts

| File | Main wanted | We wanted | Now |
| --- | --- | --- | --- |
| `.env.example` | `SITES_RISK_CHECK=stand-in` counts only where APP_ENV and VERCEL_ENV say so by name | empty: the real look decides, its limit, AUTH_SECRET | one text with both: main's condition, and "the real look decides" in the place of "no website goes online" |
| `autobuild/plan.json`, `state.json`, `SPEC.md` | TWS1's run, further on | TWS12's run | ours, byte for byte; main's are in `autobuild/handoff/TWS1/run/` (next section) |
| `autobuild/steps/TWS1S11b.md`, `TWS1S12.md`, `TWS1S13a.md`, `TWS1S13b.md` | changed | deleted (a384bd3a6b) | main's |
| `autobuild/FABLE_OWED.md` | list sorted anew, rows taken off, new rows | our section at the end | main's list, then our section |
| `autobuild/FINDINGS.md` | TWS1-F1, F2, F4 to F8 | TWS12-F1 to F4 | both, main's first |
| `autobuild/kpi.json` | K1 with 5,408 cases and readings of other tracks | K1 with 5,151 cases, KWS23 | main's, and KWS23 behind it. K1 has to be measured anew |
| `docs/KPI_LOG.md` | 354 rows | two rows KWS23 | both |
| `docs/DECISIONS.md` | 60 lines | our lines | both, main's first; then the merge line for tenancy.md |
| `docs/ARCHITECTURE.md` | `siteDomains` in two rows (`list`, `remove` with `core`); the row `views.*` with its text; `applies.list`, `decide`, `undo` in the rows `tests_*` | who gives the main domain, in the row `siteDomains`; the rows `staff.sites.*`; `sites_read`, `sites_write` | main's two rows with our half sentence in the second; our rows of the table before main's row and text; main's `tests_*` and our `sites_*` |
| `docs/THREAT_MODEL.md` | invoices, assistant, TUI02, websites (WS-1 to WS-10) | the look, the reports, the staff side attacked | both, main's first, so ours stand behind TWS1's websites. In our first paragraph "outside production" became "asked for and allowed (WS-10)", which is the rule now |
| `docs/contracts/tenancy.md` (frozen) | 1.7: migrations 3002 and 3011; §3: `hostnames_leaving`, `hostnames_connected` | 1.7: `site_domain_give_main`; §3: five functions | main's 1.7 with our words in it; all seven functions |
| `packages/api-contract-admin/src/contract.ts` | import `views` | import `sites` | both |
| `packages/db/src/contract.ts` | four functions for names | five functions for websites | both; the opening of one comment, which both used, is there twice |
| `packages/db/test/platform/staff-roles.test.ts` | comment: `databases.*` | comment: the four of TWS12 | both |
| `packages/server-admin/src/fleet/alert-rules.ts` | `jobsQueueOf` alone from `procedures/jobs.ts`, seven rules about tests, staff without an authenticator | eight rules of websites | main's imports and ours; the list has all 33 |
| `packages/server-admin/src/fleet/locales/en.json` | `staff_not_enrolled` | eight texts | both |
| `packages/server-admin/src/procedures/payments.ts` | a company that is gone counts as a closed one (`CLOSED_OR_GONE_SQL`) | `assertFresh` moved to `procedures/fresh.ts` | both: main's import of `CLOSED_OR_GONE_SQL`, no import that only the moved function needed |
| `packages/server-admin/test/fleet/alert-rules.test.ts` | reads also `rule`, leaves out the rules about tests | our eight rules | main's text with our rules. **`units: 25` stood on both sides and so was no conflict; true is 33** (17 before, 8 of main, 8 of ours) |
| `packages/server-admin/test/lifecycle/alert-rules.test.ts` | 40 | 36 | 48 = 33 of `FLEET_RULES` and 15 of `LIFECYCLE_RULES`, counted in the code; main's comment with our eight |
| `packages/server/src/sites/register.ts` | the stand-in only where `standInAllowed()` | the real look everywhere else | both: `standInAllowed()` in the place of `refusalApplies()`, and the real look in every other case, also when the stand-in was asked for and refused |
| `packages/server/test/isolation/client-functions.test.ts` | two functions | five functions | all seven |
| `tools/contract-frozen.json` | four files | tenancy.md | by `pnpm contract:record`; only tenancy.md is another than main's. Its merge line is at the end of DECISIONS.md |

## TWS1's run files

TWS1's code is in `main`; `autobuild/archive/TWS1/` is not (the closing follows). We had deleted its steps and reports at the start of TWS12, so a plain merge would have deleted them in `main` too, without a conflict.

- Steps, reports, the failed patch, `handoff/TWS1`, `specs/TWS1`: 100 files, where `main` has them, byte for byte.
- `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`: ours stay in `autobuild/`; main's are copies in `autobuild/handoff/TWS1/run/`, with a README.
- Not put into `autobuild/archive/TWS1/`: that folder means "TWS1 is merged and closed" (COORDINATION section 2, `coord.mjs`).
- **`gate.mjs merged` refuses a merge of 5a021f0f7d**, because it asks the merged `main` for `autobuild/archive/TWS1`. So either the real merge waits for TWS1's closing, or `main` is merged a second time when it is in. In the first case the four commands of HANDOVER.md, point 4, hold as written, `autobuild/handoff/TWS1/run/` is not made, and TWS1's steps and reports are taken away where `main` has moved them.

## Joined by Git, both sides changed

Read against both sides; each has all lines of both, unless a note says more.

| File | Main | Ours | Note |
| --- | --- | --- | --- |
| `autobuild/PLAN_REVIEW.md` | unchanged | ours | not a joined one; main's text (TWS1's) is in `handoff/TWS1/run/` |
| `docs/HUMAN_TODO.md` | many items | the condition SR-7 | |
| `e2e/README.md`, `e2e/db.ts` | the portal suite; a comment | one line; helpers for websites | |
| `packages/api-contract-admin/src/index.ts`, `src/roles.ts`, `test/contract.test.ts` | `databases.*`, `views` | `sites.*` | our four stay the last of `STAFF_PERMISSIONS`, as the case asks |
| `packages/api-contract/src/contract/sites.ts` | comment: 30 saves a minute | comments: the look's refusals | both can answer `rate_limited`, main's with the minute, ours with the hour |
| `packages/db/src/platform-api.ts`, `src/schema/platform.ts`, `test/client-role.extras.json` | functions and tables of other tracks | ours | no migration number twice |
| `packages/i18n/locales/en.json`, `ar-XB.json` | other texts | `admin:sites.*` | no key twice |
| `packages/server-admin/src/audit.ts`, `fleet/tick.ts`, `procedures/index.ts`, `restore/outside.ts` | other tracks | our lines | |
| `packages/server-admin/src/lifecycle/delete.ts` | the deletion largely written anew, with the phase `names` | three deletes of platform rows | ours stand after `site_domains`, before the tenant's own row, in the same transaction |
| `packages/server-admin/test/` `coverage`, `experiments/tick`, `export-delete/export-delete`, `gate/gate`, `overrides/no-record-data`, `playbooks/work`, `staff-roles/matrix`, `tenant-access/logged` | their lists | our entries | lists by name, no number left to correct |
| `packages/server/src/automations/exceptions.json`, `src/index.ts`, `src/jobs/index.ts` | other jobs | our three jobs | |
| `packages/server/src/notifications/kinds.ts`, `render.ts`, `locales/en.json` | `titleKeyOf`, `bodyKeyOf`, new kinds | `bodyDetail` gets the language and is asked for a notice about no record too | main's new `inbox.unanswered` can be about no record: then `meetingForMember` is asked now. It answers null without a booking id, so nothing more is told |
| `packages/server/src/sites/store.ts` | 30 saves a minute for a site; only a person puts something online | our line in `look`, the events of `stopSite` | see the repair below |
| `packages/server/test/isolation-inputs/definer-functions.ts`, `platform-api.ts`, `test/isolation/world.ts` | other tracks | ours | |
| `packages/server/test/sites/store.test.ts`, `yes.test.ts` | the limit of a minute | our events and the check that refuses by itself | |
| `tools/seed/platform.test.ts` | `databases.*` | `sites.*` | |

## Changed beyond the two sides

What one side's change made untrue in the other's file, with no conflict to show it:

1. `packages/server/test/sites/risk-look.test.ts`: three cases save 31, 61 and 200 versions of one website at once; main's new `SAVE_LIMIT` takes 30 a minute. They go through `saveMany`, which moves the clock of the process on by a minute, as main's own `store.test.ts` and `yes.test.ts` do. What they expect is unchanged; the look's limit counts by the clock of the database.
2. `apps/admin/test/sites-one.test.tsx`: main's sign-out waits until the server has said that the session ended. The faked server of this file answered 404 to it, so "an old sign-in" would never reach the sign-in page. It answers 200 to the sign-out now.
3. `apps/admin/src/routes/sites/site/queries.ts`: for the same reason the sign-out is no longer passed over when it fails, and its comment is right again.
4. `tools/checks/blocks-first-allow.json`: `admin /sites` and `admin /sites/$tenantId/$siteId`, `"track": "TBLK12"`, `"added": "TWS12"`; the ceiling of `route` from 72 to 74.

## Bundle 7 (`main` a068347301)

What came: loading an import (track TIMPS, 212 files with its tests), ten repaired chance tests, the short gate of `autobuild/ab.mjs`. No migration, no schedule, no alert rule, no function of the client role. Checked as the first merge was: for each of the ten files both sides changed, the lines each added and took off are all there, and no other line is.

Conflicts, each of them two additions at one place:

| File | Main wanted | We have | Now |
| --- | --- | --- | --- |
| `autobuild/kpi.json` | KIMP5 | KWS23 | both, main's first |
| `docs/DECISIONS.md` | one line of TIMPS | our lines | both, main's first |
| `packages/server/src/notifications/kinds.ts` | `INTAKE_FINISHED`, `INTAKE_FAILED` | `SITE_STOPPED`, `SITE_STOP_ENDED`, `SITE_CLEARED` | all five |
| `packages/server/src/notifications/locales/en.json` | the eight texts of the two | our texts | both |

Joined by Git, both sides changed, nothing but additions on both sides: `.env.example`, `autobuild/FABLE_OWED.md`, `autobuild/FINDINGS.md`, `docs/ARCHITECTURE.md`, `docs/HUMAN_TODO.md`, `docs/KPI_LOG.md`.

`autobuild/ab.mjs` is main's; this branch never changed it. What is counted, counted anew in the code: alert rules 33 and 48, schedules that may wait 6 (`packages/jobs/test/sleep.test.ts`), the seven client functions, all as before; jobs are two more (`intake.load`, `intake.preview`) and notification kinds two more, both in lists by name that main brought with them.

## Doubtful, or left for S14b and S16

1. **TWS1's closing** (above): `gate.mjs merged` refuses this `main`.
2. `docs/THREAT_MODEL.md`, TWS1's part, now says two untrue things: "The look at suspicious websites is not built here. Until it is, no website goes online" and, in WS-8, "six routes under `/_s/`, `GET` only" (the report adds a `GET` and a `POST`). Not changed: it is another track's text.
3. **The main domain and a deletion.** `hostnames_leaving` (4503) names every `custom` name of a company that is being deleted, and the job `domain-release` takes it off the hosting. The two names of `site_domain_give_main` are such names: if the company that has them is deleted, the platform's own main domain is taken off the hosting project of the websites. Read, not run. Probably right for a website that goes, but nobody decided it.
4. **Time of the browser suites.** `test:a11y` went from 67 to 85 tests in `main` and has the same 566 s; our journey adds 12 to 13 s. `test:e2e` went from 269 to 297 in 2,400 s. S11 measured "as good as full" before that. To be measured; no limit was changed.
5. `SAVE_LIMIT` (30 a minute for a website, in each process) now stands before the 60 looks an hour. Both answer `rate_limited`; a person is told the same words for a wait of a minute and one of an hour.
6. K1 in `kpi.json` is main's reading, without our functions, tables and jobs.
7. Guard code that is another than in S14's review: `packages/server/src/sites/register.ts` (when the real look is used) and `store.ts` (main's part). S14b's line `Guard code changed after S14:` has to name them.

## Checks on the result

Merge commit of the first rehearsal: 07d8378c9f3e64d5031cba4b824668608041d9ac (parents 4756f4f0b3, 5a021f0f7d); these checks were made on it. The second is checked by S14b.

| Command | Result |
| --- | --- |
| `pnpm install` | exit 0, lock file unchanged |
| `pnpm typecheck` | exit 0, 66 of 66 |
| `pnpm lint` | exit 0 |
| `pnpm check` | every check passes but `deploy-build`, which was **not run**: it makes and migrates a scratch database |
| `blocks-first` | ok, route 74 |
| `pnpm i18n:test-language`, `pnpm api:openapi` | change nothing |
| `vitest --project browser --project browser-isolated apps/admin/test packages/site/test packages/i18n/test` (these projects have no database) | 103 files, 3,352 passed |
| with a configuration without the global setup and with database addresses that lead nowhere: `packages/api-contract-admin/test`, `packages/api-contract/test`, `tools/checks/test/blocks-first.test.ts`, `tools/kpi/test/kws23.test.ts`, `packages/server/test/sites/risk.test.ts`, `packages/server-admin/test/sites/words-agree.test.ts` | 22 files, 783 passed |
| on the merge commit: `frozen.mjs` and `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, `blocks-first.mjs`, `migrations.mjs` | exit 0: 54 frozen files, all reviewed; 372 migration files |

The change in `risk-look.test.ts` is checked by types and lint alone: it needs the database.

## To run after the real merge

| What | Why |
| --- | --- |
| `packages/server-admin/test/fleet/alert-rules.test.ts`, `packages/server-admin/test/lifecycle/alert-rules.test.ts` | the numbers 33 and 48, conflicts |
| `packages/server/test/sites`, `packages/server/test/procedures/sites.test.ts` | main's store, gate, limits and attacks with our look, report and measures; `risk-look.test.ts` was changed; `register.test.ts` and `attacks.test.ts` (question 10) for the stand-in |
| `packages/db/test` | migrations of both sides together, `site-*`, `sites-*`, `platform/staff-roles`, `contract/` |
| `packages/server-admin/test/sites`, `coverage`, `gate`, `overrides`, `staff-roles`, `tenant-access`, `playbooks`, `automations/part`, `revenue/daily`, `experiments/tick` | lists both sides added to; the source scan of `logged.test.ts` |
| `packages/server-admin/test/export-delete`, `lifecycle` (with `names`, `refunds`), `restore`, `payments-cancel.test.ts` | our deletes in main's new deletion; `payments.ts` joined by hand |
| `packages/server/test/isolation`, alone, then `pnpm kpi:k1 --gate`, alone | both sides' functions, tables and jobs; main's K1 hands its connections on |
| `packages/server/test/notifications`, `packages/server/test/email/union.test.ts`, `packages/server/test/background`, `packages/server/test/jobs`, `packages/jobs/test/sleep.test.ts` | `render.ts` and `kinds.ts` joined; jobs of both sides |
| `tools/seed/platform.test.ts`, `packages/server/test/domains` | permissions of both; names and the main domain |
| `apps/admin/test`, `packages/site/test`, `packages/i18n/test`, `packages/api-contract/test`, `packages/api-contract-admin/test`, `tools/kpi/test`, `tools/checks/test` | passed here in part; once more on the real commit |
| `node tools/checks/deploy-build.mjs` | left out here |
| `e2e/sites.spec.ts`, `e2e/a11y/staff-care.spec.ts`, `e2e/admin/signin.spec.ts`, each alone | main's new sign-in and sign-out of the console; the time of the suites |
| `pnpm db:migrate` on a database at `main` and on one at this branch | S14b, point 3 |

