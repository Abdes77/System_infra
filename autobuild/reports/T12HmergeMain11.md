STATUS: DONE

T12H: `9751f78ce8` (the head of track TWS3: main `9b0cbaafe0` with the visitors, consent and statistics of websites on top) merged into `c0e4caab9f` in one merge commit, `e3a96c6884`. The repairs are the commits after it. With it came the staff side of websites (TWS12), offers and prices (TOF2, TOF3), the first part of erasing a person (T12I), `jit` off, and chain F's bundles 25 and 26.

Verify: open, GitHub or the full verify of the next step decides on this commit. `node tools/checks/frozen.mjs --reviewed` is green. The independent review of this merge is owed.

## The conflicts

30 files.

| File | Resolution |
|---|---|
| `autobuild/{plan.json,state.json,SPEC.md,PLAN_REVIEW.md}` | Ours, byte for byte. `GITHUB_VERIFY.md` was never touched. |
| `autobuild/ab.mjs`, `tools/autobuild/ab-not-repeated.test.ts` | Main's. Ours was `59ac544988` of main to the byte (`git diff 59ac544988 <ours>` prints nothing), and main went on from there. |
| `autobuild/{FABLE_OWED,FINDINGS}.md`, `docs/{DECISIONS,ARCHITECTURE,RUNBOOK}.md` | Both sides whole. In `DECISIONS.md` main's lines come first, ours stand at the end, then a section for this merge. `F-KEEPER67-1` stood on both sides word for word and stands once. Of the paragraph "What else is kept of its domains" main's longer text stays. |
| `docs/contracts/tenancy.md` §1.7, §2.5, §3; `tools/contract-frozen.json` | Both clauses in one text: main's `site_domain_give_main` and the two tables `site_consents`, `site_beacons` in our sentences. The list was made anew by `record.mjs`. The merge line of merge 10 became a change record, since a line that came with main names the same version as a parent. |
| `packages/db/src/role-safety.ts` | Both: what TWS1's check says beside its answer (`RoleHearer`) and the three kinds of T12HS15b. |
| `packages/db/src/{contract,index}.ts` | Both lists. |
| `server-admin/src/fleet/{alert-rules,tick}.ts` | Our claims per database, and behind them main's mail of the alerts the client's server wrote; main's part `sites`. |
| `server-admin/src/procedures/payments.ts` | Ours (staff tasks), with main's shared `assertFresh` in place of our copy. |
| `server-admin/src/procedures/tenants.ts` | Ours, and main's question for the name of a deleted workspace inside it. |
| `server-admin/src/tenant-access.ts` | Ours; main's two new kinds of access, `sites_read` and `sites_write`, stand in `staff-tasks/access-log.ts`, where the list is now. |
| `e2e/care-pages.ts` and the nine tests | Both. |

**Compared by script** with both parents (the script of merge 10): 92 files were changed by both sides. In the merge commit 62 added lines are not there word for word; I read all of them. They are signatures, imports and comments both sides changed, the sentences of the contract and of ARCHITECTURE that were joined, expected numbers, and our older `ab.mjs`. `git diff --no-renames --stat 9751f78ce8 -- autobuild/archive` prints nothing. No path of the merge commit differs from main that the track never touched; after the repairs five do, each named below. None of ours is lost.

## Broken only by both sides together, repaired

1. **Trap 1, the guard of the websites** (`tenant/4589`). On a new database our 4586 ran behind main's 4509 and took its three rules away: staff could put a website online, and a yes for a test was enough. On a database migrated before, 4509 brought `erp_admin` back by name: `erp_ops` could put a website online and could not end a stop, in state A too. 4589 is 4509's function with the two questions for the role asked as 4586 asks them. **It asks for `erp_client`, not for `staff_role()`**, as the task had proposed: the guard runs with the rights of whoever writes, who may not run that function, and in state A two roles are staff while it names one. `site_versions_guard` names no role and comes from 4509 last in either order; `site_approvals_guard` comes from 4586 last in either order. Neither is made again.
2. **Trap 2, the restore rule** (`tenant/4588`), as foreseen. On a new database 4583 lost `site_consents` and `site_beacons` (`replace` where `refuse` is meant); on a migrated one in state B every table was refused.
3. Cases, seen red first (10 red): `ops-role/guards.test.ts` runs every case in five databases (new in A, new in B, migrated before in A, in B, and given back) as each staff role that holds rights there; `ops-role/narrowed.test.ts` has 4588 in both orders and after a give-back. The case "every file after 3001 arriving in state B" passes with all new files: `erp_ops` holds there what it holds in a new database.
4. **The role check passed over a dedicated database in state B.** Main leaves out a database nobody uses and counts use by role; in state B only `erp_ops` works there, so an `erp_admin` that still held a right there would never have been seen. Both staff logins count for both staff checks now. Case in `regions/role-safety.test.ts`.
5. **`jit` (6192) is a setting of the database**, so `erp_ops` has it in every state and no migration is needed. The scratch copies of `scratchInState` lacked it, as every copy of a template does; they take the settings over now. `security/no-jit.test.ts` asks `erp_ops` on every target and in state B.
6. **`tools/checks/migrations.mjs`** knows 3818 and 4509 by name; 3818 also in the list of the files that make the rule without asking. The case that holds that list has 4509 too.
7. **Tests whose right answer changed:** the units of the rules (47, and 32 plus the databases), nine parts of the fleet tick (`ops/signal.test.ts`), the gate with main's second right. `tenants/reopen.test.ts`: a deletion asks for its count as a staff task first, which writes the staff log, so the case holds the opening at another row than the table of that log; what it expects is unchanged.

**Main's other new tenant migrations** (4520 to 4525, 6192) name no staff role and take no right. The guards of 4521 and 4522 refuse every role but the owner; asked of both staff roles in all five databases. Rows, purge, export and the kinds of restore of the six tables are main's lists, which hold for either role. **Platform:** the functions of 420x to 424x, 456x, 5998, 600x, 601x, 619x are called as `erp_client` or `erp_admin` (`authDb('admin')`, `platformApi`); `erp_ops` needs none of them, and its fixed list did not change. The part `sites`, the nine new alert rules and the mail of written alerts read and write the platform alone: no claim per database. Main changed no region sweep.

## Found by the whole GitHub run on c0e4caab9f, and looked for everywhere

- **`isolation/audit-log.test.ts`** (T12HS13): waits for the row `tenant.exported`, then holds the exact list of three, 3 rows in A, 0 in B, and B's log refuses that action too. Three runs alone, green.
- **`lifecycle/stack.slow.test.ts`**, of the same kind: the counts taken "when the export was done" held its row and its event, which are not in the file. Exactly one of each is asked for and left out. Its last case also found the rows of `platform.staff_tenant_tasks` of a deleted workspace: they are kept for a day by design (`restore/outside.ts`, migration 1207), so the case lets that day go by, calls the clean-up and then asks for the same three tables as before. With main's stand-in for Stripe the whole file is green: 14 of 14.
- Searched: every test, app, e2e and tool that names `staff_access.export`, `tenants.export`, `tenants/export`, `tenant.exported`, `actorStaffId`, `staffOnly`, or makes an export with `requestedBy`; and every one that names `upgrades.*`, `planTenantUpgrade`, `applyUpgrade`, `rollbackUpgrade`. Read: `api-keys/leak`, `isolation/lifecycle`, `support/staff-access-flow`, `restore/procedures`, `lifecycle/export`, `tenant-access/logged`, `isolation/rollouts`, `background/config-state`, `e2e/admin/{export-delete,upgrades,upgrade-review}.spec.ts`. No other exact list after a staff export, and none of the one-off upgrades' answers, was wrong; those that are tests of vitest were run and are green.
- `lifecycle/export-log.test.ts` waited up to 20 s inside a case that ended after 5; the case has the time it waits for.

## The line of blocks-first

The merged commit has the screen "Website visitors" and not yet its line in `tools/checks/blocks-first-allow.json`, so `pnpm check` is red on it alone. Track TWS3 added the line in the commit after (`0ba5c1554e`). I took that file word for word, so that the two join without a conflict.

## New openings of a tenant database by staff or background code

| Where | What | Open step |
|---|---|---|
| `server-admin/src/procedures/sites.ts`: `staff.sites.get`, `look` (`sites_read`); `stop`, `endStop`, `clear`, `giveMainDomain`, `build` (`sites_write`) | seven calls through `staffTenantDb` as `admin`, inside the request | **none has them yet.** T12HS12 deletes `staffTenantDb`: they have to be staff tasks before it, as the other files were in S08a to S08d |
| `server/src/sites/store.ts`, `stopSite` | now called by `sites/stop.ts` of the staff side | with the seven |
| `tools/kpi/sites/kws11-world.ts` | a command that opens a tenant as `erp_admin` | T12HS15 |

Everything else new that opens a tenant (the price for one company, the count of records, visitors, consent, reports, the look at a risk, `among` of the schedules) does so as the client role in the client's server or worker. T12I's part is pure code and readers that take the connection from the caller.

## What the open briefs need (not changed)

- **A step before T12HS12, or T12HS12 itself:** the seven calls above as staff tasks. Two are not like the others: `giveMainDomain` changes the platform first and the company's log after it, on purpose; `build` needs the builder of websites in the process that runs the task (`setSiteBuilder`), which may be the staff worker.
- **T12HS12:** rows of `inputs.ts` with a tenant: those seven. Platform only: `staff.sites.list`, `reports.list`, `reports.close`, `getSwitch`, `switch`; `tenants.price.get`, `price.give` (needs a second right and a fresh sign-in); `plans.prices`, `priceMake`, `priceAdopt`, `priceUse`, `priceStop`; `trials.offers.reoffer`, `offers.figures`, `trials.running`.
- **T12HS14:** the guards of 4521 and 4522 refuse a change of an answer or a page view, and the deletion of a young answer, of either staff role; 4589 a website put online by either.
- **T12HS15, T12HS16b:** new uses of `admin` on a tenant database in tests: `packages/db/test/{audit-chain/rows,site-visits-tables,sites-yes}.test.ts`, `packages/records/test/erase/{support,without-index.test}.ts`, `packages/server/test/offers/next-support.ts`, `packages/server/test/sites/{consent/routes,look-job,preview,report,staff-attacks,state-job,tell-job}.test.ts`; and `packages/server-admin/test/sites/` through the procedures.
- **T12HS17:** tenant `4588` and `4589` belong into the list of the track's migrations; free are `4590` to `4599`. `lifecycle/stack.slow.test.ts` is repaired: its section can go.
- **Track TWS8:** `3817` is kept for it and makes the restore rule too. Whoever joins it has to make the rule once more behind 4588.

## Older reds of the track, repaired on the way

Both are slow tests, outside `pnpm verify`; neither comes from this merge. What they plant was no longer what the code takes: `registry/no-leak-commands.slow.test.ts` (2 cases) made a schema `tenant` without the usage of `erp_admin`, which T12HS16a refuses before any file; `standby/test/migrate-seeds.slow.test.ts` (1 case) set a pair up without the record of `tenant/0000`, which T12HS15c asks for. What they expect is unchanged.

## Commands

At most two vitest processes at once. Exit codes come from the command itself.

| Command | Exit | Result |
|---|---|---|
| `pnpm install --frozen-lockfile`; `pnpm db:setup`; `pnpm db:migrate`, `--target test`, `--target split` | 0 each | first with main's files behind ours (the other order), then 4588 and 4589 |
| typecheck, lint, check (final files) | 0, 0, 0 | 401 fixtures of 55 checks |
| `node tools/checks/frozen.mjs --reviewed` | 0 | 54 files |
| `packages/db` | 0 | 316 files, 7,347 passed |
| `packages/server/test/{isolation,background}`, `packages/jobs` | 0 | 148 files, 6,477 passed |
| `packages/server/test/{sites,experiments,offers,billing,support,staff-access,api-keys,security,background,procedures,health}`, `packages/records/test/erase` | 1 | 368 files, 7,312 passed, 1 over its 5 s beside another run (`consent/back-races`); alone it passes |
| `packages/server-admin`, two halves, for the most part side by side | 1, 1 | 342 files, 6,061 passed, 4 failed. `ops/signal` was a number of main's new part, repaired. `export-log`, `lock-order` and `alerts-resolve` ran over their 5 s: alone all pass |
| `tools`, `apps/admin` | 0 | 380 files, 9,318 |
| slow: `packages/db`, `packages/server-admin`, `tools/db`, `tools/standby` | 1 | 58 files, 544 passed, 3 failed (above); repaired, both files green: 24 of 24 |
| slow: `lifecycle/stack.slow.test.ts`, whole | 0 | 14 of 14 |
| split (`ERP_TEST_ENV=split`): `ops-role`, `restore`, `lifecycle`, the websites' tables, `security` and `tenant/reach` of `packages/db`; `restore`, `ops`, `sites`, `ended-line`, `line`, `names` of `packages/server-admin`; isolation `tenant-restore`, `lifecycle`, `sites`, `experiments-guard`, `audit-log` | 1 | 107 files, 1,850 passed, 1 over its 5 s (`restore/rule`, "every table of the manifest"); alone it passes, in 3.2 s |
| `pnpm test:e2e` with `admin/{upgrades,upgrade-review,export-delete}`, `a11y/staff-care`, `sites`, `support` | 0 | 12 of 12 |

After the two halves of `packages/server-admin` only tests changed: the number in `ops/signal`, the time of a case of `export-log`, and the two slow files; each was run again.

## Not verified

- The whole `pnpm verify` in one run, the whole split run, the KPIs, the rehearsals, the other browser suites, a hosted database.
- The seven `staff.sites.*` calls in state B: they answer `42501` there until they are staff tasks. No database is in state B today.
- A whole restore of a tenant with visitors and consents in state B; the rule, the guards and the rights were tried there.
- `restore/rule.test.ts` needs 3.2 of its 5 s alone in the split run and grows with each table: it will be red by chance on a busy machine.
- The independent review of this merge.

Deviations: 4589 asks for the role of the tenant's own app and not for `staff_role()`, for the reason above. The line of blocks-first is TWS3's, not this track's. The correction of `databaseUsedAt` is in the merge commit, its test in the first repair. Rule 14: no search, nothing generic was written.
