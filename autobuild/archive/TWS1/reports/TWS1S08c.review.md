# TWS1S08c: independent review

One serious fault found and repaired, one missing test written. The step otherwise does what its brief asks. The merge's migration 4502, region line and `NEVER_REACTS` line are right.

**No full `pnpm verify` was run after my change (order 1007).** The builder's `exit 0 in 4941 s` is of the tree before it. After my last change of code: typecheck, lint and check exit 0; 66 test files, 1,408 tests passed.

Changed files:
- `packages/server/src/sites/pages.ts`
- `packages/server/test/sites/shown-pictures.test.ts`
- `packages/db/test/regions/placement.test.ts`

No frozen contract file, no protected path and nothing under `tools/checks` was changed. Nothing was copied from elsewhere.

## Findings

### 1. Many yeses to one version made its pictures fail (serious, repaired)

**What.** `YES_HOLDS` compared every yes of a version with every later decision of it. Nothing limits how often one version is agreed to. The time grew with the square of the number, with or without statistics of the tables. Over 2 s (`statementMs`) the reading fails: that site's pictures that are not in the memory become 5xx for good, and anybody with made-up ids keeps one connection of the shared database busy.

**How tried.** A scratch database of my own, as `erp_client` with row security:

| Case | Before | After |
| --- | --- | --- |
| one version, 3,000 yeses, analysed | 0.85 s | not measured |
| one version, 6,000 yeses, analysed | 3.2 s | 12 ms |
| 20 versions, 1,000 yeses each | 2.7 s, then 1.8 s | 15 ms |
| 20,000 versions, one yes each | 0.40 s, then 0.24 s | 0.16 s |
| `mayBeShown`, 6,000 yeses and then a withdrawal, generic plan | 3.1 s | 1.4 ms |

**Repaired.** The last withdrawal is looked up once by the version, not by each yes. The meaning is the same: a yes counts when it is later than the last withdrawal, and the trigger of 4504 gives no two decisions of a site the same time. The condition still stands once.

`mayBeShown` now asks through `max(a.at)`. My first repair left its `exists`, and my own test then failed in some runs: PostgreSQL looked the withdrawal up again for every yes. With the aggregate it was green 8 times of 8, at about 0.4 s.

**Test.** New case "costs no more than another": 12,000 yeses, then a withdrawal, then a new yes, for both functions. Red with the old condition.

### 2. No test asked for region and website name in one call (test gap, written)

`regions/placement.test.ts` proved the region; `site-domains.test.ts` proved the name, for `eu` signups only. Nothing proved both for one signup.

New in `packages/db/test/regions/placement.test.ts`, three cases (pending custom, active custom, active subdomain): a signup for `na` whose name is a website's gets `SUBDOMAIN_TAKEN` and changes nothing; the name let go, the same call lands in `na`.

The red was proven in the file's own scratch database, with each old body put in:
- body of 3111 (no website check): the 3 new cases red, all others green
- body of 4500 (no region): 15 red, the 3 new ones among them
- body of 4502: 25 of 25 green

## What was asked to be judged

**1.0 s for 3,000 versions in tables never analysed: no harm to others; left.** Repeated: 1.1 s, then 0.6 s. The likely cause is that without numbers PostgreSQL takes the site's index for each version; I did not read that plan. It ends once the tables are analysed: 23 ms before my repair, and 25 to 34 ms after it for a tenant added after the analysis. Autovacuum does that by itself, by its defaults after about 50 new rows and within about a minute. To pass 2 s, a tenant would need several thousand agreed versions before that. Even then only its own pictures fail, with one statement at a time for each site and process, below the tenant's cap on database work.

**The `turns` map: it cannot grow without end, and no turn goes while somebody waits.** Read: the check for `next` and the delete stand in one step without an `await`, and whoever waits has set `next` before. An entry lives as long as its reading and at least 250 ms. Tried with a made-up database (random delays, 15 % failures, 36 sites, 300 askers, 25 s, a memory too small to keep much):
- 23,668 questions, 3,353 readings, never two at once for a site, at least 249 ms apart
- no wrong yes, no wrong no, no unhandled rejection
- at most 36 entries, 0 when it was over

## The merge of main

- **(a) Platform 4502.** Read line by line by `diff`. Against 3111 only the website check and its comment differ; against 4500 only the line `v_region := v_signup.region`. In `erp_test` and `erp_dev` the function's body has the hash of the file's; owner `erp_migrator`; `search_path` is `pg_catalog, platform, pg_temp`; only `erp_client` and `erp_admin` may execute it, not `public`. A script over all migrations found only two other functions that 4500 to 4508 replace, `domain_request` and `portal_domain_request`; nothing numbered between 2002 and 4500 replaces them. **Right.**
- **(b) Region line in `serve.ts`.** It stands before anything of the tenant is read, for visitors and previews. A region list that cannot be read is an error, not a 404. Without the line both cases of `region.test.ts` for the other region are red. **Right.**
- **(c) `NEVER_REACTS`.** `sites/jobs.ts` takes `record.deleted` only, which a deletion writes and a save does not. It empties ids out of the outcomes, and nothing in the code listens to its event. `sites.clean` reads no records. Without the line the check is red; it is red too when the job also takes `record.updated`. **Right, and the independent review the HOWTO asks for is hereby done.**

## What was run

- Before my change: `packages/server/test/sites`, `isolation/sites`, `placement` and `site-domains`: 620 passed, 1 failed, the known `review-order41.test.ts` (`for=constructor`).
- After it: the same with all of `packages/db/test/regions`, `isolation/regions`, `assistant/reactions` and `tools/checks`: 1,408 passed. `review-order41.test.ts` alone: 20 passed.
- Planted faults, each taken out again: the old condition; any later decision ends a yes; a "no" taken from the running reading; no region line; no `NEVER_REACTS` line; the job takes a save too. Each turned a fitting test or check red.
- A document nested 5,000 deep passes the picture search. At 20,000 PostgreSQL refuses it.

My scratch database is dropped, and the logging settings I put on `erp_test` for the search are reset.

## What was read

- The whole diff; `shown-pictures.ts`, `pages.ts`, `routes.ts`; `serve.ts` from its constants on; `siteImage`; the parts of `store.ts` about yes, flag and withdrawal; `jobs.ts`; `regions/guard.ts`; migrations 3111, 4502 and 4504, and of 4500 the function `provision_tenant` with its grants.
- All callers of `shownPictures`, `YES_HOLDS`, `mayBeShown`, `siteImage`, `siteRoutes` and `BASE_SITE_ROUTES`. Every picture address of a page is made from the document through `base.image`.

## Not done

- Full verify, `test:e2e`, `test:a11y`, the `kpi:` commands.
- The rest of merge 4: its conflict files, `tailwind.ts` and the count baseline were not reviewed.
- `domain_request` and `portal_domain_request` of 4500 were not compared line by line.
- The behaviour of the real hosting network.

## Left as it is

- Documents of about 10,000 bare ids each, twenty of them, are not kept (over 16 MB). Answers stay right, each waits for a reading. As the builder says.
- A 404 asked for just before the yes stays in the network for up to 60 s. As the builder says.
- After the second question for a picture, the gate is asked once more. That adds the time of its readings to the 80 s; the 90 s leave 10 s for it.

For the chain session:
- **S09:** nothing limits how often one version is agreed to or withdrawn. It is cheap to read now, but each writes a row that stays. A limit for `sites.approve` belongs there.
- **S08b:** `fileRoute` refuses any address with `?`, `#` or `%`. If the hosting adapter hands the app a rewritten address with a query of its own, every picture, style, font and script would be a 404. Test it through the real entry. Read in `@hono/node-server`: it refuses a backslash in a path, but resolves `.` and `..`; another adapter may take the backslash as `/`.
- **S12:** a style address with a version id reads the database on each request (one or two reads), with nothing kept in the process. That was so before this step.
- **Whoever replaces `provision_tenant` next:** the new cases in `regions/placement.test.ts` turn red when either half is lost.
