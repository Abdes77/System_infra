STATUS: BLOCKED

**Blocked by one check alone:** the gate as planned asks for `--only KWS5,KWS7 --gate`, and KWS7's timing is missed after two counted runs. The brief says that this is BLOCKED with the numbers. The chain session decided on 1 January 2027 how the step closes (below); the plan is changed for it by the runner's own `replan`.

**KWS7's timing is missed.** Two counted runs, both below. The step closes with KWS5 and the bundle half of KWS7 as its gated checks, by a decision of chain F's chain session of 1 January 2027 (docs/DECISIONS.md); the reviewer may object to it. The timing stands as missed in docs/KPI_LOG.md, autobuild/kpi.json and here, and is an open condition before `sites.core` is switched on for any company (docs/HUMAN_TODO.md 12.TWS1-3). Target, measurement and check are unchanged.

**After the independent review** (`TWS1S11b.review.md`; it read a snapshot of this step and its four repairs are in the code the verify and the gate ran on): the bundle half compares all 187 files a browser may ask for, not only the 181 of `dist/assets`; the English text catalog, which grew by 450 bytes packed, is named and told, not judged; a silent platform database is asked anew within seconds; a caller refused because of another's unanswered statement gets a 503. "0 of 181 files" below is the reading before this; since then it is 0 of 187. Both counted runs of KWS5 were made before the change to the platform's pool; the gate measures it again.

Verify: exit 0 in 4747 s (`autobuild/handoff/TWS1/verify-S11b.txt`, 176,641 passed, on the code after the review)

**For the reviewer:** the step changes `packages/db/src`, which every tenant read passes. The new part since the first report is `database-ids.ts`: it decides in which database a tenant is looked for. By `CLAUDE.md` this needs the independent review.

## The counted run so far (1 January 2027, 00:30 to 01:08 UTC, alone, exit 1)

It ran on the code before the two changes described next.

| KWS5 | Reading | Target |
| --- | --- | --- |
| known pages, p95 | 3.7 ms | 50 ms |
| new pages, p95 | 15.5 ms | 250 ms |
| errors | 0 of 150,000 | 0 |
| database connections | 4 | 5 |

KWS5 had 5,051 companies, 10,101 websites, 101,010 pages and 503 MB; the app used 593 MB at the end. **Passed.**

| KWS7, ratio of the p95 | Reading 1 | Reading 2 | Reading 3 |
| --- | --- | --- | --- |
| `records.list` with the websites | **1.383** | 1.243 | 1.341 |
| `records.list` with the control | 1.184 | 1.022 | 1.154 |
| home page with the websites | **1.268** | 0.995 | 1.098 |
| home page with the control | 1.114 | 0.920 | 1.108 |
| `quietRatio` (at most 1.05 to count) | 0.741 | 1.115 | 1.051 |

Target 1.05; only reading 1 counts. First load 17 bytes more. **Missed.**

## The second counted run (1 January 2027, 03:21 to 04:00 UTC, alone, on the final code, exit 1)

KWS5 **passed**: known pages 3.5 ms, new ones 14.2 ms, 0 errors of 150,000, 4 connections. One silent database of five: the other four 18.9 ms, 0 errors. The door waiting: new pages 14.1 ms. A page that waits for the company's data (no target): 54.1 ms, after 8.2 in the first run.

| KWS7, ratio of the p95 | Reading 1 | Reading 2 | Reading 3, counts |
| --- | --- | --- | --- |
| `records.list` with the websites | 1.522 | 1.156 | **1.204** |
| `records.list` with the control | 1.143 | 0.918 | 1.073 |
| home page with the websites | 1.355 | 0.803 | **1.029** |
| home page with the control | 1.151 | 0.709 | 0.979 |
| `quietRatio` | 0.792 | 0.960 | 0.947 |

`records.list` **missed** (target 1.05), the home page within it; the control misses the list too. All three readings were quiet enough to count; the rule takes the middle one. Bundle half met: 17 bytes more with the three keys, 0 of 181 files differ without them. 1.14 statements a request, 1.41 before the repair. No third run, as ordered.

## Job 1: the bundle half, as the chain session decided

- The client app is built three times: at the merge base, now, and now without the keys this track registered. The keys are read from the diff of `packages/config/src/feature-keys.ts` against the merge base and taken out in an unpacked copy of this tree. The working tree is not touched.
- Without the keys, all 181 built files must have the text they had at the merge base, also those loaded later. Only names of files and their mention may differ. A byte less is red too.
- **Both numbers:** with the keys 342,599 bytes against 342,582, 17 more. Without them 342,582, and 0 of 181 files differ. 0 of 4,737 inputs are of packages/site.

`node tools/kpi/sites.mjs --only KWS7 --part bundle --gate` (23 s), each fault planted in `apps/client/src/main.tsx` and taken out again; the file has the same SHA-256 as before:

| State | Exit | What it said |
| --- | --- | --- |
| as it stands | 0 | passed |
| one extra line in the client app | 1 | 1 file differs: `index-*.js` 55,593 bytes, 55,571 before |
| a pattern of packages/site used in the client | 1 | 1 file differs, and `packages/site/src/limits.ts` is in the client |
| the same file imported, nothing of it used (0 bytes more) | 1 | `packages/site/src/limits.ts` is in the client |

14 new cases in `tools/kpi/test/sites-load.test.ts`: keys read from a diff, a key that only moved, a changed, added, removed and moved file, a changed name alone.

Documents: one line in `docs/DECISIONS.md` in place of mine, one line under the table of `docs/design/part-45.md` section 11, the KWS7 row in `autobuild/SPEC.md` and `autobuild/specs/TWS1/SPEC.md`. My standing rules keep steps out of the last three; the coordinator ordered these edits by name.

## Job 2: where the timing loss comes from

### The statements (from the server's log, own trial database, 10,000 websites, 30 s)

| | Requests | Statements a request, before | After the repair | Server time, before | After |
| --- | --- | --- | --- | --- | --- |
| known pages | 14,250 | 0.306 | 0.302 | 952 ms | 875 ms |
| new pages | 750 | 14.0 | 13.0 | 2,673 ms | 2,357 ms |

- So 5 % of the requests cause about 70 % of the statements and of the server time.
- A new page before the repair: 2 `begin`, 4 `set_config` (two of them with `hosting.enter`), 2 `commit`, 2 `tenant_runtime`, and one each of `site_host`, `billing_state`, the site's row, the document.
- Known pages ask only when a kept answer ran out. I saw no question asked twice: 761 reads of the site's row in 30 s, where 300 websites and 10 s allow 900.
- The counted run has 1.41 a request because each turn of 10 s begins with kept answers that ran out.

### One real waste, repaired

`tenant_runtime`, the dearest statement, was asked **twice for each new page**: once for the state of the company, once by `@erp/db` for the name of its database, which stands in the same answer. Now every answer is noted for both (`packages/db/src/database-ids.ts`).

- Nothing is kept longer: 60 s as before, now from the question and not from the answer. An older answer never replaces a newer one. The database still refuses a company that moved, and then it is asked anew.
- Case "whoever just read the state of a tenant opens its database without asking again" in `packages/db/test/hosting/retry.test.ts`: red with the line taken out (2 questions, not 1), green with it. Four more cases in `packages/db/test/database-ids.test.ts`.

It saves about 12 % of the server time of new pages. **That is too little to reach the target.**

### The rest is work, and the set-up puts it on the client API's core

**1. The control does less work than the websites.** It sends as many statements, but each is `select 1`. Processor time of the database processes, per second of load: websites 164 to 186 ms, control 20 to 23 ms. This is why the websites cost the list more than the control in all three readings. The control shows what the number of statements costs, not their work.

**2. The database runs on the client API's core too.** Two runs with every second round changed (12 rounds of 10 s each, order swapped in the second; 1,296 lists and 324 home pages for each state; not the counted rules). In the changed rounds the database could use every core but the API's:

| p95 over the quiet turns | Database on any core, as measured | Not on the API's core |
| --- | --- | --- |
| `records.list`, websites | 2.00 | 1.26 |
| `records.list`, control | 1.38 | 1.33 |
| home page, websites | 1.34 | 1.05 |
| home page, control | 1.03 | 1.10 |
| the API's own wait for its core, websites | 189 to 202 ms a second | 61 to 102 ms a second |

So about three quarters of the list's loss and nearly all of the home page's come from database processes on the API's core. What is left is as large as with the control.

**How sure this is:** the direction was the same in both runs. The sizes are rough; this machine swings a lot. Two single readings with the database processes held on fixed cores contradicted each other (list 0.904, then 1.431), so I drew nothing from them. The cores do not slow each other down (tested with fixed work).

**Finding, nothing changed for it:** in production the database is a hosted service on other machines, so its processes cannot take the API's core. The measurement contains a cost production does not have. Cores, rates, lengths, limits and margin are as they were. Whether the target is measured another way is not mine to decide.

### Seen and not done, because it is not small

- `site_host` and `tenant_runtime` take about 0.5 ms each, of which the query itself needs 0.03 to 0.04 ms; the rest I take for planning, as these SQL functions are planned at every call. For new pages that would be about a third of the server time. It needs a migration of two functions every app uses.
- A new page reads the site's row and the document in two transactions. Joining them would save five statements, but the two are read in different layers, with the second question about the yes in between.
- No plan showed a missing index.

## Done when

| Item | State |
| --- | --- |
| The gate exits 0 | `--only KWS5,KWS7 --gate`: **no**, exit 1 twice. By the decision above the gate runs `--only KWS5 --gate` and `--only KWS7 --part bundle --gate` |
| `pnpm test tools/kpi/test/sites-load.test.ts` | passed, 68 cases |
| Database dropped and processes ended, also after `SIGINT` | as in the first report: `SIGINT` in a KWS5 trial gave exit 130 and left nothing. After the last trials: no process, no `erp_kws*` database. Not tried: a signal during a build |
| Rows in `docs/KPI_LOG.md` | four, two from each counted run |
| typecheck, lint, check | each exit 0 on the final code |

## What I ran on the final code

| Command | Result |
| --- | --- |
| `vitest run packages/db` | 5,531 passed |
| `vitest run packages/server packages/server-admin packages/jobs` with the touched files | 41,881 passed, 84 skipped (I skipped none), 56 min |
| `packages/db/test/hosting`, `database-ids.test.ts`, `sites-load.test.ts` once more | 146 passed |
| KWS5 trial, `--sites 20 --seconds 5` | passed: 3.4 ms known, 6.7 ms new, 4 connections; one silent database of five: the others 22.6 ms, 0 errors |
| KWS7 trial, `--sites 1000 --seconds 40` | missed: list 1.216 (control 1.640), home 1.080 (control 1.722), 1.17 statements a request (1.41 in the counted run) |

Browser suites were not run; no screen changed. `tools/accept` and `tools/checks/test` (800 passed) ran for the first report, not again.

## From the first report, still true

Repaired in the code written ahead (all in `packages/db/src` unless named):

1. A database that fell silent in the middle of a transaction held its connection for 12 s in the test. Now statements, commit and rollback have the limit of a statement and 100 ms; then the transaction fails as `NO_ANSWER`, never as "try again".
2. The test of one silent database could end another one's; each question now has its own mark.
3. A healthy database waited for the close of somebody else's connection.
4. A cancel in the moment of its turn was lost in `shareOf`.
5. A transaction that was given up can no longer start.
6. KWS5: a "new" page is now of a company not asked for in the last three minutes.
7. KWS5: a count of no connections is a miss.

Limits that stay:

- While a database falls silent with both connections, callers of others in the first 100 ms can be refused, and later ones wait up to about 2 s, once.
- A silent database is tested for about 2 s of every 3, on one of the two outer connections.
- A database that came back waits until the test of another silent one has ended (2 to 4 s).
- A slow, living database asked for more than about one page a second can still fill both connections, as before.

Existing tests changed: `packages/server/test/sites/health.test.ts` (the door now holds exactly one connection, and all three pages must come while it waits), `packages/db/test/write-path/exports.test.ts` (`platform-share.ts` in the list, with its reason), `packages/db/test/hosting/retry.test.ts` (one case added). `tools/accept/suites.json`: `minPassed` of `test:e2e` is 270, as ordered.

## Deviations:

- The repairs lie in `packages/db/src`, not in `packages/server/src/sites`, because their causes do. No exported signature two other tracks build on was changed, nor any file under `sites/door/` or `images/`.
- Price of the door's share: the website server counts one stranger at a time instead of two.
- The paired runs took about 8 minutes each, longer than the minute set for measuring scripts of my own: shorter ones contradicted each other.
- Once I started tests of packages/db without the repository's settings. One test then looked up a made-up company in `erp_dev`, a read; nothing was written. The full run followed the right way.

## Skipped:

None. No check here needs an account or a key.

## Used:

`kws9-plan.mjs`, `kws9-ratio.mjs`, `kws9-awake.mjs`, `lib.mjs`, `server-base.mjs`, `cache.mjs`, `tools/bundle/report.mjs`, `tools/rehearse/lib.mjs`, `tools/seed`, the package `postgres`. No new dependency, nothing copied. No search for other code: what is new is glue to our own processes and limits.

## For the chain session:

- Decided on 1 January 2027 (above): the timing half of KWS7. As it is set up, it measures the websites' database work on the client API's own core, which production does not have.
- The text catalog `packages/i18n/locales/en.json` grew by 1,760 bytes with this track. It is not a part of the JavaScript and CSS that KWS7 counts. I did not check when the client app loads it.
- Tracks that build on the website server: a transaction whose database falls silent fails there as `NO_ANSWER` after about 2.1 s.
- `autobuild/handoff/TWS1/HANDOVER.md`, `autobuild/state.json` and `autobuild/steps/TWS1S12.md` are changed in the tree, not by me.
