STATUS: DONE

Package tests: exit 0 (GitHub run 53174001342, commit 9b9ad219ab93eca4827d2c06fe9371a07c13f0e7; code 3595530a09c4cc757ac6906d; autobuild/handoff/TWS12/runs/TWS12S14b.verify.json)
Verify: exit 0 (GitHub run 53174001342, commit 9b9ad219ab93eca4827d2c06fe9371a07c13f0e7; code 3595530a09c4cc757ac6906d; autobuild/handoff/TWS12/runs/TWS12S14b.verify.json)

Merge: 549007c45a50cc287d8c1c0e7979dd56746727be

# TWS12S14b · After the merge of main

`main` a068347301 came in by 549007c45a, whose code is that of the rehearsal 394c24964b. A second, small merge stands on it: 406d36dd79, `main` e7a127663d (pull request 387, platform migrations 6003 and 6004). Its three conflicts, `autobuild/FINDINGS.md`, `docs/DECISIONS.md` and `tools/contract-frozen.json`, keep both sides, and tenancy.md has its merge line. This step stands on 406d36dd79. The tests ran on a PostgreSQL of this step's own, in a network namespace of its own, so nothing reached the machine's server.

## What the merge had broken, without a conflict

Six places. None is a fault of either side; each side's tests had been right alone.

| Where | What `main` changed | Repaired |
| --- | --- | --- |
| `packages/server/test/sites/risk-look.test.ts` | 30 saves a minute for a website (`SAVE_LIMIT`) | in the merge itself; point 11 below |
| `apps/admin/test/sites-one.test.tsx`, `apps/admin/src/routes/sites/site/queries.ts` | the console's sign-out waits until the server has said that the session ended | in the merge itself: the faked server answers the sign-out; a sign-out that fails is no longer passed over |
| `packages/server/test/sites/main-domain-apart.test.ts`, cookies | every cookie of ours begins with `__Host-`, and the hand-over sets `erp.browser` too | the prefix is taken off the name as `__Secure-` was; the hand-over's second cookie is in the list. That no cookie has a `Domain` is asked as before, of one cookie more |
| the same file, "from its own page" | a sign-out ends the session a hand-over came from as well | the hand-over case signs in for itself, so the later cases keep their session |
| the same file, `GET` | no procedure has an address for anything but `POST` (SR-7): 404, where it was 405 | 404 asked for; and, as 404 alone says less than 405, the same call by `POST` has to succeed beside it |
| `packages/server/test/sites/staff-attacks.test.ts`, question 3 | `resume` and `back` ask for a person before they look at the site | staff and a job get `site_not_a_person`, a person `site_stopped`; before, every one of the nine was only asked for the second, and `approve` for no code at all |

No limit was raised, no test loosened, nothing of `main` changed beyond the seam of point 8 and the sentences of point 9.

## Nothing lost (point 2)

Counted in the code, not in the tests: 33 alert rules of the fleet, 48 with those of the data lifecycle; 6 schedules that may wait; no migration number twice. Each file of MERGE.md was compared line by line, by script, with what each side added and took off since the base: nothing is missing and nothing is there that neither had, but for what MERGE.md names. Of S11's list:

| File | `main` had | We had | Now |
| --- | --- | --- | --- |
| `packages/server/src/sites/store.ts` | `SAVE_LIMIT`, `onlyAPerson` in `approve`, `resume`, `back` | the first line of the `catch` in `look`; `site.stopped` in `stopSite` | both |
| `pages.ts` | unchanged | `reportLink`, `shown` | ours |
| `preview-pages.ts` | 600 answers a minute below private links | nothing | `main`'s |
| `index.ts` | unchanged | the exports of six files, `YES_HOLDS`, `changeSite`, `WAITS_FOR_STAFF` | ours |
| `door/rules.ts` | unchanged | the rule `report` | ours |
| `register.ts` | the stand-in only where `standInAllowed()` | the real look | both: the stand-in where it is asked for and allowed, the real look everywhere else |
| `host.ts` | unchanged | `kept`, `keptSiteHost` | ours |
| `domains.ts`, `health.ts`, `routes.ts`, `serve.ts`, `stand-in.ts` | hardening of TWS1S12 | nothing | `main`'s |
| `apps/site/server/index.ts`, `routes/index.ts` | unchanged | `measured`, `REPORT_ROUTES` | ours |
| `packages/site/src/index.ts`, its three catalogs | unchanged | `dirOf`, `siteText`, `report.*` | ours |
| `packages/api-contract/src/contract/sites.ts` | the limit of a minute, in a comment | the look's refusals, in comments | both, and point 10 |
| `packages/server/src/jobs/index.ts` | jobs of the assistant and of invoicing | our three | all |
| tests of TWS1 and TWS18 | `store`, `yes`, `health`, `domains`, `unpaid`, `door`, `request`, new `attacks`, `names-change-hands` | the helpers and cases S11 names | both; all pass |

TWS1's measuring and hardening after 213ab6694f is there (`tools/kpi/sites/` `kws4`, `kws5`, `kws6`, `kws7`, `cache`; its tests are in the groups below). The files of MERGE.md beyond this list stand as MERGE.md says; bundle 7 has a section of its own there.

## Duties after the merge (point 3)

- `pnpm install` changes nothing. `pnpm contract:record` prints nothing.
- Migrations: a database that stood at `main` e7a127663d (370 files) takes our 4, one that stood at this branch before the merges (306) takes `main`'s 68; both then have 374, a second run applies none, and the two schemas are the same, line for line (51,723 lines of `pg_dump`).
- `deploy-build`, which the rehearsal had left out, passes inside `pnpm check`.

## Blocks first (point 4)

Both reasons in `blocks-first-allow.json` are true; the ceiling of `route` is 74. The makers of staff views are in `main` (`packages/server-admin/src/module-views`), the rest is not: no view of a website is in the catalogue, the console gives the page runtime no client before TBLK11 (`apps/admin/src/module-call.ts` says so), and no staff page draws a list or a summary from a view. To build the two addresses from blocks it would take: the views `sites.all` and `sites.reports` (`staffListView` over `list.ts` and `reports.ts`; both read platform rows only), `sites.one` and `sites.waiting` (`customerSqlView` or `staffOneView`, each with the company's row of access), eight operations with their questions and reasons, and a block that shows text with what was found in it, which none does today. TBLK12 has it.

## KWS23 behind TWS1's stand-in (point 7)

`startCache` and `askOver` of `tools/kpi/sites/cache.mjs` took the place of `startNetwork` and `getFrom`; `kws23-cache.mjs` and the block "the stand-in of the network" went, no other case. TWS1's stand-in has its own cases in `tools/kpi/test/sites-server.test.ts`. Measured once, alone: the last page 65.9 s after a stop of one website and 66.7 s after the switch for all, 38,278 and 38,258 of some 39,600 pages before it out of the stand-in's memory; the list of 10,000 at p95 24.4 ms. Target met; the last reading behind the other stand-in was 67.2, 66.7 and 18.7.

## The main domain when its company is deleted (point 8)

Today, shown by two cases that were red before the seam: the job took both names off the hosting, and `staff.sites.giveMainDomain` then answered `not_connected` for the next company.

Now `domain-release.ts` leases the name as every other (migration 6003, so that one run at a time has it), ends the row with that lease and asks neither the hosting nor the note, for a name of a website that is exactly the main domain or its `www.`, while APP_DOMAIN is a hostname. Nothing in the code speaks against it: the deletion waits for the rows alone, and a stranger cannot get the names, because `reserved()` refuses them on all three surfaces (`packages/server/test/sites/main-domain-apart.test.ts`, "each of the three surfaces refuses it and all below it"). The job `domain-notes` may have noted the names while the company had them; that note stays and hinders nobody, for `site_domain_give_main` asks no note.

- `packages/server-admin/test/lifecycle/names.test.ts`: the two stay connected without a new note, while a name under the main domain, `www.` before such a name, `www.www.`, and two that only end like it go as before; so do the two as names of a workspace or a portal, and every name while APP_DOMAIN is empty, blank or no hostname; the deletion ends and no row is left.
- `packages/server-admin/test/sites/main-domain.test.ts`: the names show nothing after it, and the next company with the right gets them at once.

`docs/HUMAN_TODO.md` 12.TWS12-2 says that taking them off the hosting is done by hand. The same item said "not before SR-7 and SR-8 are in `main`": they are, so it says that now, and our row in `docs/THREAT_MODEL.md` too.

## Two sentences of TWS1 (point 9), two limits (point 10)

- `docs/THREAT_MODEL.md`: the look is TWS12's, in the next section, and where none is set nothing goes online; WS-8 names `/_s/report` beside the six routes.
- The code stays one, `rate_limited`. The comments of `packages/api-contract/src/contract/sites.ts` name both waits and say that a text has to be true for both.

## `risk-look.test.ts` (point 11)

Three cases save more than 30 versions of one website. They go through `saveMany`, which moves this process's `Date` on by a minute before each further lot, as TWS1's own `store.test.ts` and `yes.test.ts` do.

- "what was looked at when it was saved is not looked at again at its yes": 31 saves. Expected as before: 31 looks, none more at the 30 yeses, the 31st yes refused at `siteId`.
- "the 61st new document runs nothing and writes nothing": 1 and 60 saves. As before: 60 looks, the next three refused, 61 versions. Those three saves run on the real clock in a minute of their own, so they are refused by the look's limit and not by the minute's: the minute's would have let them through.
- "of 200 yeses to versions no process has kept, 60 run the look": 200 saves with no look set. As before: 60 looks, 140 refusals.

The look's places are counted in `platform.door_marks` by the clock of the database, which nobody moved.

## Checks

**On this very code** (this patch on 406d36dd79), each under the machine's lock:

| What | Result | Seconds |
| --- | --- | --- |
| group 1 by `side.sh` | 76 files, 2,062 passed; typecheck, lint, check (with `deploy-build`) exit 0 | 275 |
| groups 2 and 3, the websites in two halves | 24 files, 454 passed; 24 files, 582 passed | 88, 79 |
| group 5, export, deletion, restore | **red by `main`'s own limit, see below**: 69 files, 1,002 passed; 3 files did not start, and each of the three is green alone (13, 9 and 4 passed) | 442; 25, 61, 20 |
| `names.test.ts`, `main-domain.test.ts`, `packages/server/test/domains`, the 48 alert rules, `ended-cost.test.ts` | 12 files, 173 passed | 60 |
| `e2e/a11y/staff-care.spec.ts`, alone, twice | passed; the test itself 57.6 and 58.6 s of its 120 | 91, 91 |
| `e2e/admin/signin.spec.ts`, alone | 6 passed | 57 |
| KWS23, alone | target met: one website 65.9 s, all 66.7 s (at most 90); list p95 24.4 ms (at most 300) | 179 |
| `pnpm db:migrate` from `main` and from this branch | above | 7 |

**On the rehearsal 394c24964b with this step's work**, before pull request 387 came in, so without its two migrations and its `domain-release.ts`:

| What | Result | Seconds |
| --- | --- | --- |
| group 4, database, jobs, notices | 318 files, 6,875 passed, 1 skipped by its own condition | 389 |
| group 6, isolation, alone | 96 files, 5,716 passed | 578 |
| group 7, pages and tools | 193 files, 6,226 passed | 364 |
| `pnpm kpi:k1 --gate`, alone | 0 leaks in 5,716 cases; 181 tables, 432 procedures, 96 jobs, all covered | 303 |
| `e2e/sites.spec.ts`, alone | passed | 112 |

**The three red files** are `packages/server-admin/test/restore/` `dry-run`, `kept-again` and `role-definitions.test.ts`: "out of shared memory", "increase max_locks_per_transaction". Each copies the whole test database with `pg_restore --single-transaction` (`tools/tenant-restore/capture.ts`), which holds some 6,200 locks; PostgreSQL's default leaves room for two such copies at once and not for three. Tried with schemas alone: of `main` e7a127663d by itself, without anything of this track, two at once pass and three at once all fail, twice each; the joined schema (6,294 locks for 6,234) does the same. So it is not the merge's, it comes when three such files start in the same moment, and it can come in the gate's run of group 5. Nothing was changed for it: the file is not this track's.

Those five were not run again here: the gate runs the step's whole list on this code. Two browser files were red once before that and are explained: `signin.spec.ts` because my namespace had no network card but its own loopback, so the browser called itself offline (it has one now), and `staff-care.spec.ts` once, when the machine stood still for some ten seconds under other work (statements of the queue took up to 10.5 s in the server's log); alone it is green twice.

Guard code changed after S14: packages/server/src/domain-release.ts (this step), packages/server/src/sites/register.ts (joined by hand), packages/server/src/sites/store.ts, packages/server/src/sites/domains.ts, packages/server/src/sites/health.ts, packages/server/src/sites/preview-pages.ts, packages/server/src/sites/routes.ts, packages/server/src/sites/serve.ts, packages/server/src/sites/stand-in.ts, packages/server/src/custom-domains.ts, packages/server/src/domain-proof.ts, packages/server/src/middleware/route-limiter.ts, packages/server-admin/src/procedures/payments.ts (joined by hand), packages/server-admin/src/gate.ts, packages/server-admin/src/audit.ts, packages/server-admin/src/lifecycle/delete.ts, packages/server-admin/src/restore/outside.ts, packages/server-admin/src/fleet/tick.ts, packages/server-admin/src/fleet/alert-rules.ts, packages/api-contract-admin/src/contract.ts, packages/api-contract-admin/src/roles.ts, packages/db/src/platform-api.ts, packages/db/src/contract.ts (joined by hand), packages/db/src/schema/platform.ts, packages/server/src/jobs/index.ts, packages/server/src/notifications/kinds.ts (joined by hand), packages/server/src/notifications/render.ts, packages/server/src/notifications/notify.ts, packages/server/src/automations/exceptions.json, docs/contracts/tenancy.md (joined by hand)

These are the files of S14's list, and those this track rests on, whose text is another one now. Where nothing stands behind a name, it is `main`'s change, reviewed there; what has to be read once more is how the two fit. No definer function of ours changed.

Frozen files: `docs/contracts/tenancy.md` alone is another than `main`'s, by the merge, with its merge line; this step changed none.

Plan changes needed: none.

## Deviations:

- The list ran on the code of this patch on 406d36dd79; what had run on the rehearsals before is not counted.
- The tests ran on a cluster of their own inside a network and mount namespace, on port 5432 there, not by changed env files: nothing in the tree had to be changed for it, and the machine's server cannot be reached from there. Shown before the first test: with no server of its own, every way to a database failed there, by TCP and by socket, while the machine's answered outside.

## Skipped:

None.

## Used:

- `startCache`, `askOver` (`tools/kpi/sites/cache.mjs`, TWS1), `appDomain`, `isHostname` (`packages/server/src/domain.ts`), `connect`, `look`, `release` of `names.test.ts`, `twoRegions`; no package added, no file copied.

## For the chain session:

- **TWS3**: the text for `rate_limited` of a website has to be true for a wait of a minute and for one of an hour: "Wait a while and try again", never "a minute".
- **TWS1**: two sentences of its part of `docs/THREAT_MODEL.md` were made true (point 9). Its finding list may close what S14's review asked of it: `/_s/preview/<token>` has a limit for an address now.
- **Three captures at once are one too many for a default PostgreSQL** (above, `main`'s own). The smallest repair: `captureFakeSnapshot` takes a lock of the test server around its copy, as `TEST_LOCKS` of `tools/db/lib.mjs` has others, so that no more than two run at once.
- **The main domain can leave the hosting in two other ways**, as designed in S04 and not changed: an administrator of the owner's company removes the name in the workspace, or the hourly check gives it up after its DNS was wrong for too long. Both call the hosting, as for any own name.
- The browser suites: `staff-care.spec.ts` took 54.5 s when S11 measured it and 57.6 and 58.6 s now. What the two whole suites take is seen in GitHub's run; no limit was changed.

Browser jobs: green, GitHub run 53174001342 on 9b9ad219ab93eca4827d2c06fe9371a07c13f0e7: browser (1), browser (2), browser (3), second-factor and portal (added by the orchestrator after the run).
