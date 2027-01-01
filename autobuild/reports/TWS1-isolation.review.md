VERDICT: may merge

# TWS1: independent review of tenant isolation, sign-in and permissions

Note of the track session: three passages (note 7, the line "already known", one row of "What I ran") were shortened, because this repository is public and they describe points that are open outside this track. The full text is with the sessions. The snapshot is 6c1d3c93a4 with the repair of TWS1S12's last point (`untold`, the cancel in `sharingPool`) on top.

The one review CLAUDE.md asks for before the merge of track TWS1 (the server of customers' websites). Made by a Claude session, on the model COORDINATION section 13 asks for, that did not see the work, on a copy of the snapshot 7e82b777bd, against `git diff origin/main...HEAD -- apps packages` (188 files). I formed my own view first and read the reports of the step and of the earlier reviews only afterwards.

I found nothing that lets one company see, change or show anything of another, nothing that puts content online without a person's yes for that content, and nothing that leaves one tenant's setting, role or transaction on a connection another caller gets. What I found is low or a note; none of it stops the merge. I repaired nothing and changed no file, so there is no patch.

## Findings

| # | Weight | Where | What |
| --- | --- | --- | --- |
| 1 | low | `packages/server/src/sites/headers.ts` (`KEPT_HEADERS`), `app.ts` (the answers 503), `serve.ts` (`siteRow`) | **The 90 s of an "off" hold only while the server answers without an error.** Pause, stop, withdrawal and the way back stand in the tenant's own rows. While the reading of those rows fails, the answer is a 5xx, and the network goes on showing the page it kept, for up to ten minutes (`stale-if-error=600`), so at most about eleven minutes after its last good answer. The design accepts this for a database that is out of reach (part-45.md, section 5). It is not said that a stop by staff has the same bound, and KWS6 measures the 90 s only with a healthy database. Staff's switches that lie in the platform's data (the feature, the switch for all) are not touched by one tenant's database. To decide: say it in the threat table, or let staff's stop also be known to the platform's data. |
| 2 | low | `packages/server/src/sites/health.ts`, `databaseCheck.refused` | **An unsafe database role is refused only once a check has ended.** A page waits at most `ROLE_WAIT_MS` (1 s) for the first check of a new process and is then answered, and a check that ends with another error than "unsafe" refuses nothing. This is by design and held by a test, and it is more than the product's own hosted function does, which refuses no request for its role. So no step back; the deploy check that reads `/api/health` stays the real guard. |
| 3 | note | `health.ts`, `health()` | `/api/health` answers on every website's host, to anybody, with the names (never the values) of the variables that do not belong in this process, the state of the door and the missing files. The product's own health route tells such codes only to the holder of `CRON_SECRET`. |
| 4 | note | `serve.ts`, `inOrder` | The second question to the gate compares tenant, site and main address, not the version. A version changed between both questions is answered with the first one. The bound stays that of the pointer (10 s) plus the network's 60 s. |
| 5 | note | `store.ts` (`judgeYes`, `approveVersion`), tenant migration 4502 | A yes of purpose `test` needs no look at the content, and the trigger takes such a yes for the live pointer as it takes a `go_live` one (the server never sets it so). Today a `test` yes only makes the style and the pictures of that version public. The track that lets a test win (TWS6) must run the look before the winner becomes the site. |
| 6 | note | `tenant.site_images`, `sites/images.ts` | The yes covers the document, which names pictures by id. The picture rows have no guard of their own, and served bytes are not compared with the stored hash. No code path changes a picture in place today; a later one would change a live page without a yes. |
| 7 | note | names of companies | A point that is the same for workspaces and portals on `main` and not new with this track. The details went to the sessions. |

Already known and not worse than said: TWS1-F4 to TWS1-F6, and the point about the note of a tenant's database that is with the keeper.

## The seven points

| Point | How judged | Result |
| --- | --- | --- |
| 1 Host to tenant | read in full (`host.ts`, `serve.ts`, `app.ts`, `pages.ts`, `routes.ts`, `preview*.ts`, `images.ts`, `shown-pictures.ts`, `apps/site/server/**`); the step's own attack cases run on my database; the name functions tried as the client role | held. The tenant comes from the hostname alone; every later read is keyed by the gate's tenant and site; only active names are kept, for 30 s from the question; off, withdrawn, paused, stopped and shut are a 404 kept 60 s. Finding 1 and note 4 are its bounds |
| 2 The yes | tried: about 25 attempts as the client and the admin role against the triggers; read in full (`store.ts`, `holds.ts`, `pages.ts`, migrations 4502 to 4508, 3814, 3815, restore rules) | held. Every attempt was refused with the stable words. `onlyAPerson` refuses staff, jobs and keys in the store itself; the only callers are `procedures/sites.ts` and `preview.ts`. Notes 5 and 6 |
| 3 One surface for a name | tried on my database; read (platform 4500 to 4502, `custom-domains.ts`, `domains.ts`, `domain.ts`, `procedures/site-domains.ts`) | held. A name held as website, workspace or portal name is refused on each other surface and for another tenant; another tenant's name is neither activated, removed nor listed; the tables are closed to the client role. Note 7 |
| 4 Who may | read (`procedures/sites.ts`, `site-domains.ts`, `settings.ts`, the contract's marks, assistant rules, settings registry, workflow steps, jobs) | held. All procedures are of the tenant with the grant `customize`, none is open to API keys; `approve`, `previewLink`, `resume`, `back` refuse a support session and a role preview; the assistant never approves; the staff-only setting is unknown to a workspace in list, get, set, reset and the assistant's card; `list` and `remove` without the feature only let a company see and give up its own names |
| 5 The connection layer | tried with three programs of my own on my database, with `setDbLimits` and without; read (`db-limits.ts`, `silence.ts`, `platform-share.ts`, `database-ids.ts`, `no-answer.ts`, the changes of `tenant-db.ts`, `tenant-work.ts`, `platform-api.ts`, `env.ts`) | held. See "What I ran". A lost or unknown commit I judged by reading only: the earlier review tried it through a relay, and I found nothing against its result |
| 6 Role check and kept answers | read (`health.ts`, `secrets.json`, `headers.ts`, `keyed.ts`, `app.ts`); the step's cases for headers, queries and methods run | held, with findings 2 and 3. A kept answer depends on the host, the path and the gate's answer; nothing kept carries a cookie; errors are kept by nobody |
| 7 Deletion, export, restore | read (`lifecycle/delete.ts`, `export.ts`, `export-columns.ts`, `restore/outside.ts`, `tenant-tables.ts`, the restore rules in the database) | held. The four guarded tables are refused by the restore functions; no restore stages the websites' tables. Note 7 |

## What I ran

All on a database of my own (`erp_iso_a`, migrated from the snapshot, dropped at the end), one process at a time.

| What | Result |
| --- | --- |
| `pnpm install --offline --frozen-lockfile` | done |
| Attempts on the yes as `erp_client` and `erp_admin`: a live site with a made-up pointer, a yes of another hash, a pointer to a feedback row, update, upsert, merge and delete of an approved version and of an approval, `staff_cleared` as the client, truncate, withdrawal of the live version, pause to live inside a serializable transaction, resume of a flagged version, un-stop as the client, everything again with another tenant set, a yes and an un-stop as the admin role | every one refused (`SITE_NO_YES`, `SITE_ROW_FIXED`, `SITE_STAFF_ONLY`, `SITE_VERSION_LIVE`, `SITE_FLAGGED`, row security, permission denied); the honest way worked |
| Definer functions the two app roles may run that name the four tables or build SQL | none the client role may run |
| Names: a website name asked as workspace, portal and website name by another tenant, a workspace name asked as website name, another tenant's name activated, removed, listed, a pending name asked as a site, direct writes to the platform's tables | every one refused or empty |
| One connection for two tenants (`tenantConnections: 1`): a statement past its limit, a function past the transaction's limit, a function that throws, a statement left running at the end, a transaction inside another, forty at once of which some pass the limit | 26 of 26 checks right: the next reader saw its own tenant only, on the same server process, and outside a transaction no tenant was set and no row was seen |
| A transaction handle used after its end while the other tenant is inside a transaction, with the limits and without | refused both times (`UNSAFE_TRANSACTION`) |
| A function that outlives its transaction's limit and asks again while the other tenant works, as a read and as a `commitChange`, with the limits and without | the late question was refused each time; the other tenant read its own 6 of 6 times in each of the four runs |
| `packages/server/test/sites/gate.test.ts` and `attacks.test.ts`, with a configuration of my own that names only my database | 2 files, 46 cases passed |

## What I did not look at

- `packages/site/**`, `packages/server/src/sites/door/**`, `packages/server/src/images/**`: not mine by order.
- `outcomes.ts`, `visitor.ts`, `erase.ts`, the e-mails, the text catalogs, the views of `apps/admin`, the build tools and checks under `tools/`; of `docs/THREAT_MODEL.md` only the rows I searched for.
- The test files of the track, but for the two I ran and the helpers they use. No whole package, no `pnpm verify`, no KPI, no build and no browser suite ran; `packages/db/test/hosting/**` did not run.
- A commit whose answer is lost, a tenant moved between databases and a database that dies: read, not tried again.
- The hosting network itself: what it does with `stale-if-error` and with the host in its key is taken from the design's reading of its documents.
