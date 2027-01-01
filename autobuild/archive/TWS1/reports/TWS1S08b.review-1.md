# Review of TWS1S08b "The app apps/site: entry, build, health, local stack"

Reviewed on 30 December 2026, the working tree against ef19f18a19. Three faults found and repaired in code, two of them in the list of foreign secrets. **No full verify covers this code yet**: I ran none, as ordered, and I changed code after the builder's fourth run. The step's status stays as the builder's report says until the verify after the merge of main.

## Found and changed

1. **A hosted function with an unsafe database role went on serving pages** (medium). Interface 2 and tenancy.md 4.3 name that as the one reason to refuse. Only `start()` did, and a hosted function never calls it. The built bundle under `erp_migrator` or `erp_admin` answered `/` and a private link with 200; only `/api/health` was a 503. Now every address is a 503 once the role is found unsafe. The first request of a process starts the check and does not wait for it, **so the first answer of each new process still goes out**: seen on the bundle with owner, admin and superuser, 200 first and 503 afterwards. Once found safe, no visitor's request asks again; while the database is away it is asked at most once a minute. If the chain wants the first answer held back too, each cold start pays for the check. The client and portal functions do not refuse either; I left them alone.
   Changed: `packages/server/src/sites/health.ts`, a comment in `apps/site/server/hosted.ts`. New case in `health.test.ts`, which goes red when the refusal is taken out. This touches tenant isolation (it only adds a refusal), so by CLAUDE.md it is owed a look by someone who did not write it.
2. **Three secrets of `.env.example` were not refused** (medium): `OAUTH_AIRTABLE_CLIENT_SECRET`, `OAUTH_GOOGLE_CLIENT_SECRET`, `OAUTH_JOBBER_CLIENT_SECRET`. They stand there as comments, and the test read only lines without `#`. Health was 200 with all three set. Added to `secrets.json`; the test now reads commented lines too.
3. **Addresses of the operator's roles were not refused** (medium): `BACKUP_DATABASES`, `BACKUP_PLATFORM_URL`, `BACKUP_SCRATCH_URL`, `STANDBY_URLS`, `STANDBY_SOURCE_URLS`, `STANDBY_REPLICATOR_URLS`, `BACKUP_DATABASE_URL_<ID>`. They hold passwords, of a role with BYPASSRLS among others, and no word in the name says so. The first six are in `secrets.json` (group `operators`), the last in `foreignDbUrls` (`packages/db/src/env.ts`); both tests extended.
4. **Tests and erp_dev** (small). `health.test.ts` gives its process the plain names of the test database. Had those been missing, `commandEnv` would again have taken `erp_dev` without a word; the file now stops with an error instead. That guards this file, not every future test: the silent fallback in `@erp/db` is still there.

Also added: a case in `packages/server/test/assistant/setting-card.test.ts` (see below) and two lines at the end of `docs/DECISIONS.md`. No frozen contract file changed, no test or limit loosened, no file of TWS7 or TWS18 touched.

## What I ran

| What | Exit | Result |
|---|---|---|
| The four files of the step, as handed over | 0 | 4 files, 54 tests |
| The same four, with my changes 1 to 3 and an earlier wording of 4 | 0 | 4 files, 55 tests |
| `test/sites`, `tools/build/test`, the two `@erp/db` files, as handed over | 0 | passed |
| Those, plus tests naming the health route or `databaseKeysMissing`, `test/automations`, `tools/checks`, both settings files | 0 | 81 files, 1,703 tests |
| Final code: `test/sites`, `tools/build/test`, the two `@erp/db` files, both settings files | 0 | 43 files, 736 tests |
| `verify.mjs --only typecheck`, `--only lint`, final code | 0, 0 | lint shows warnings and infos, no errors |
| `verify.mjs --only check`, final code | 0 | deploy-build among it; self-test 294 fixtures of 48 checks |

All vitest runs were without `--project`. `erp_dev` had 5 tenants and no row written before and after a run of the four files.

## The built function, in an empty folder under plain node

- **Nothing set:** starts, every page 503 `no-store`, health `sites_domain_missing`. On this machine it then asked `erp_dev` a harmless question (the fallback above); no row was written.
- **Payment, sign-in, advertising, finder, admin address:** health 503 naming each; no value in any answer. Pages go on.
- **Wrong password, unreadable address, database away:** 500 or 503, `no-store`, health `database`.
- **Hosts:** two `Host` headers, an empty one, none with HTTP/1.0, a second host in the address, `user@host`, `host/x`, `host#x`, a port that is none: 400, `no-store`. None with HTTP/1.1 is Node's own bare 400. `X-Forwarded-Host` changes nothing.
- **Addresses:** `.`, `..`, `%2e` as a part of the path and a backslash: 400, `no-store`. `%2f..` and `%252e` are a plain 404.
- **Files with `?x=1`, a bare `?`, `#` or `%73`:** 404, kept by the network for a minute under that address.
- **One website under another:** not possible in what I tried. A's style and private link are a 404 on B; 200 requests at once to two hosts and two on one connection never mixed. The script is the same file for all by design. What Vercel's network does was not tried: there is no project.
- **Bundle:** no file of `auth`, `billing`, `procedures`, the sign-in library, staff or admin packages. It does hold the schemas of `@erp/api-contract` (through `middleware/hosting.ts`, from before this step): shapes only, no handler.

## The checks of the three other apps

I read the diffs. deploy-config: the loop of the three is untouched. deploy-build: only `site` was added to the portal's rule. functions.test.ts: the cases of the three are the same, `site` is taken out of the loop. dependency-cruiser: the same closed folders, with `apps/site` named beside them. I ran each of the 19 new fixtures by hand: each is caught for the reason it names. `public/` and `vite.config.ts` in `apps/site` are refused but have no fixture (small, left).

`databaseKeysMissing`: moved word for word; its two callers are the client's health route and the website's. Order and answers of the client's route are unchanged.

## The separate piece: f6cfbebd33 (`settings.module.list` and staff-only settings)

**Right as it stands.** I found no way for a member to read the value.

- `list`, `get`, `set` and `reset` share one rule; a module of nothing else answers as an unknown one, also for a value that is none.
- **Tried:** a temporary test (removed) called 342 procedures of the member contract as an administrator with four inputs each, with the setting chosen by staff and a row planted in the tenant's table. 284 answers were 200, 903 were 400 because the inputs did not fit, so many procedures were not reached in depth; names that sign, delete, leave, close, cancel or revoke were skipped. No answer named the setting, its values or the preset.
- **The assistant:** its card is hidden exactly as for a setting that does not exist. That had no test; it has one now.
- **Read only:** the audit list, the staff procedures, the tenant export.
- **Two traces remain, neither the value** (small, older than this commit, not changed): the client app serves the whole text catalog, so `/locales/en.json` holds the label and help of `admin:siteUnpaid`; and a tenant export holds `setting_preset`, the name staff gave the preset.

**`sites.clean`** stands in `packages/server/src/automations/exceptions.json` exactly once, under "housekeeping: decides nothing about a customer". That fits: the job only deletes by date, daily, for tenants with `sites.core`, and has one `defineSchedule`. It came with ce681d6a1a; `automations-registered` passes.

## Not done

- No full verify, and `pnpm dev:stack` not started: it writes to `erp_dev`. Instead I started the app with `siteEnv` and 87 made-up secrets and addresses set: health 200.
- The numbers of item 9 were not measured again by hand; its test passed.
- The builder's red tests of other tracks: neither run nor judged.

## For the chain session:

- The next full verify must cover the changes above.
- Decide whether the client and portal functions should refuse an unsafe role as well, and who looks at change 1.
- `commandEnv` of `@erp/db` falls back to `erp_dev` silently; a refusal there would end this for every test.
- Decide whether staff texts belong in the catalog the client app serves, and whether a customer's export should name the preset.
- Nothing to report in the files of TWS7 or TWS18.

Every server I started was stopped; port 3103 is free.

## Second reading of health.ts

30 December 2026, 14:51 to 15:14 UTC, by a reviewer who saw neither the building nor the first review. **Pages must wait for the role check. That is built now, with tests that are red without it.** One gap stays open and needs another file (`packages/db/src/role-safety.ts`): see "Open". No full verify covers this code, and there is no `Verify:` line.

### Read

`health.ts`, `secrets.json`, `app.ts`, `serve.ts`, `headers.ts`, `apps/site/server/*`, both test files, the step's diffs in `packages/db`, `domain.ts`, `routes/health.ts`; and `role-safety.ts`, `role-check.ts`, `db-limits.ts`, tenancy.md 4.3, `tools/dev/lib.mjs`, the site part of `deploy-build.mjs`.

### The window: not acceptable

Measured on the built function, in an empty folder under plain node, against `erp_test`, with the code as handed over:

- **Not one answer but all of the first moment.** 40 pages and `robots.txt` asked at once under owner, admin and superuser: 41 answers of 200. One request every 5 ms, database 5 ms away in each direction: the first 15 got a 200, all asked within 75 ms.
- **For each new process**, and a serverless function starts them often. A frozen process may stretch it: the check ran beside the answer, and nothing ran on once that was sent (reasoned, not tried).
- **The network keeps it.** `robots.txt` went out with `max-age=60, stale-if-error=600`. The 503s that follow let the network show it for ten minutes more.

What would have held: the website's queries name the tenant themselves, so I saw no answer with another tenant's data. All 171 tables of schema `tenant` have row security on and forced, so owner and admin still see no row of a tenant without its setting. A superuser sees every row (14 sites with a stranger's setting), and one with BYPASSRLS would by definition. All three could read `platform.tenants`, the client's role cannot. The finder's import refuses a superuser, BYPASSRLS, CREATEROLE, CREATEDB, REPLICATION, membership of another role and reading the tenants; it protects only itself. So for a superuser one layer is left, the text of our own queries, and that is why tenancy.md 4.3 refuses.

### Changed

1. **`health.ts`: a page waits for the first check, at most 1 s from its start** (`ROLE_WAIT_MS`). Requests that come together wait for one check, and the app does nothing for them before it ends. Once safe, no page asks or waits again.
2. **A check that failed is tried again after 1 s** (`ROLE_RETRY_MS`), not after 60 s.
3. **Secrets accepted silently, now refused:** `VERCEL_TOKEN` (named in a sentence of `.env.example`), `RENDER_API_KEY` (docs/ACCOUNTS.md), `GITHUB_TOKEN`, `LIVE_SLACK_WEBHOOK_PATH`, `OAUTH_FORTNOX_CLIENT_SECRET`, `OAUTH_VISMA_EACCOUNTING_CLIENT_SECRET`, `POSTS_LIVE_GOOGLE_TOKEN`, `POSTS_LIVE_META_APP_SECRET`, `POSTS_LIVE_META_PAGE_TOKEN`. In `foreignDbUrls`: every `SWITCH_*` and `FINDER_*` database address.
4. **Tests:** two new cases in `health.test.ts` (41 requests at once under an unsafe and a safe role; a check that does not end). The case on an unsafe role now asks for a 503 on the very first page after the retry. The case on secrets also reads names in the sentences of `.env.example`. `env-urls.test.ts` has three more addresses. With the wait taken out, 3 of 23 cases of `health.test.ts` are red.
5. Two lines at the end of `docs/DECISIONS.md`; the first corrects the step's line that nobody waits.

### After the change, on the built function

| Case | Answers |
|---|---|
| Owner, admin, superuser: 41 at once, then 5 | all 503 `no-store`, first after 50 to 101 ms, later 0 to 4 ms |
| Owner, superuser: 100 requests, one each 5 ms | all 503 |
| Safe role: 41 at once | all 200, usual headers |
| First page of a process, database 0 / 5 / 20 ms away each way | about 305 / 650 / 1,840 ms; before 265 / 560 / 1,600 ms |
| Database refuses connections, safe role, then back | 503 `no-store`; 200 again within a second |
| Database accepts and says nothing | first pages 503 after 3.0 s (before 2.0 s), later ones 2.0 s; 200 when it is back |
| Database refuses, superuser, then back | three 200 in the first second, then 503 |
| Database hangs, superuser, then back | one 200, then 503 |
| Another tenant database refuses or hangs, safe role | first page 1.2 s, then about 10 ms |
| A process known safe, database away for 2.4 s | kept page 200 in 9 to 12 ms throughout |

- **A check that fails leaves the pages open, on purpose.** Closed would turn off the websites of all tenants for one database that is away. No passing fault closes them for good: only a finished check says "unsafe", and it is asked again after 60 s.
- **2 s is passed in one case:** a database that hangs, for the pages of the first second of each check. They end as a 503 either way.
- **The door** cannot delay the first check: its requests wait for it too, and the role is read over a connection of its own.

### Secrets

- **Values:** none in an answer, header or log. Tried with all 77 refused names and three addresses set (80 of 80 named), a wrong password, an unreadable address, a closed port, a malformed `DATABASE_SECRET_KEYS`, a short signing key, wrong store keys. The names are public on `/api/health`, as the brief asks.
- **Can the list take the websites down?** No. A refused name makes only health a 503; pages went on with all of them set. Nothing the bundle needs is refused. It reads `FILES_SIGNING_SECRET`, for the local stand-in's links only.
- **Not refused, on purpose:** `SENTRY_DSN` (used here), `VANYRE_SENTRY_DSN` (the same address), `AWS_*` (the host may set those itself), `REPORTING_TENANT_DATABASE_URL`, `SCIM_TOKEN` (a test tool).
- A new vendor's `OAUTH_<VENDOR>_CLIENT_SECRET` that stands nowhere in `.env.example` is still accepted silently.

### Open

1. **An unsafe role stays unnoticed while any named database is away** (medium, not changed). `check()` in `packages/db/src/role-safety.ts` stops at the first address that fails and drops what it found before. Tried: superuser everywhere and a dead `TENANT_DATABASE_URL_B`: `robots.txt` stayed 200 and kept by the network, health said only `database`, nothing in the log. Repair: catch per address, call `refuse(found)` after the loop, then throw the first error. All four apps and the worker use it and it is tenant isolation, so it needs its own step and review.
2. **Up to a second of answers** can go out under an unsafe role when the process started while the database was away, and more when the check itself takes over 1 s.
3. **`/api/health` took 30 s** to say 503 while the database hung: the check has no limit of its own. A monitor sees a timeout.
4. This change touches tenant isolation, so someone who did not write it should read it, and the next full verify must cover it.

### Commands

| Command | Exit | Result |
|---|---|---|
| vitest `health.test.ts`, `env-urls.test.ts` | 0 | 2 files, 27 tests |
| `health.test.ts` with the wait taken out (put back) | red | 3 failed, 20 passed |
| vitest `packages/server/test/sites`, `tools/build/test`, `tools/dev`, the two `@erp/db` files | 0 | 48 files, 826 tests |
| `verify.mjs --only typecheck` | 0 | 78.7 s |
| `verify.mjs --only lint` | 0 | 62 warnings, 45 infos, no error |
| `verify.mjs --only check`, twice, the second after the lines in DECISIONS.md | 0, 0 | deploy-build among it; 308 fixtures of 49 checks |
| vitest: the four files of the step and `env-urls.test.ts`, at the end | 0 | 5 files, 61 tests |

All vitest runs without `--project`. Every function I started was given the addresses of `erp_test`; the websites I made there are gone and every server is stopped. A `psql` of mine that waited for a password was ended by its process id.

### Not reached

The North American region with sealed addresses that open, a role with BYPASSRLS alone, real network distance, and what Vercel does with a frozen process: there is no project.
