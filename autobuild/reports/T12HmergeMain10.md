STATUS: DONE

T12H: main `5a021f0f7d` merged into `2cb2f80cb4` in one merge commit, `8372ec6540`. The repairs are the one commit after it. With main came the websites of tenants (TWS1), versions put into use and taken back in the tests (TAB3), the end of a workspace (TUI26), personal layouts (TUP1), the assistant's turns (TAS1), the makers of module views, and chain E's and F's repairs up to bundle 24.

Verify: open, GitHub or the full verify of the next step decides on this commit. `node tools/checks/frozen.mjs --reviewed` is green. The independent review of this merge is owed.

## The conflicts

38 files.

| File | Resolution |
|---|---|
| `autobuild/{plan.json,state.json,SPEC.md,PLAN_REVIEW.md}` | Ours, byte for byte. |
| `autobuild/{FABLE_OWED,FINDINGS}.md`, `docs/{DECISIONS,ARCHITECTURE}.md` | Both sides whole. In `DECISIONS.md` main's lines come first, ours stand at the end, then a section for this merge. |
| `docs/contracts/tenancy.md` §1.7, §2.5; `tools/contract-frozen.json` | Both clauses in one text, joined word by word without a contradiction; the list made anew by `record.mjs`. Two merge lines of this track became change records, as in merge 9: lines that came with main name the same versions as parents. |
| `packages/db/src/{tenant-db,testing,index}.ts`, `purge.ts` | Main's shared connections and our reach. `purgeTenantData` stands in `purge.ts` now, as main has it, and goes by the reach with main's refusal (`TenantNotBeingDeletedError`). The test helpers purge as the owner, as main has it, so our search for the right role is gone there and in `tools/db/prune-test-tenants.mjs`. |
| `server-admin/src/experiments/{close,walk}.ts` | Our walk per database with main's note that waits for no disk and main's short share; the closing acts as the watch. |
| `server-admin/src/procedures/experiments.ts` | Main's procedures. `applies.list`, `decide` and `undo` of a tenant, and `undone` of a stop, are staff tasks (kinds in `staff-tasks/kinds/experiments.ts`). |
| `server-admin/src/lifecycle/{auto,notice,tick,closing}.ts` | Our claims per database, main's "gone" in place of "closed". |
| `server-admin/src/procedures/{lifecycle,payments,reopen}.ts`, `fleet/tick.ts`, `fleet/locales/en.json` | Both. The tasks of the refunds ask for "closed or gone". |
| `tools/dev/{lib,stack}.mjs`, `.env.example`, the eight tests | Both. |

- **The run's own files** are as before, `ab.mjs`, `PLANNING.md` and `ab-not-repeated.test.ts` as in HEAD (main had changed none of the three), `RULES.md` and `ORCHESTRATOR.md` main's; `git diff --no-renames --stat 5a021f0f7d -- autobuild/archive` prints nothing.
- **Compared by script** with both parents: 91 files were changed by both sides; 193 added lines are not there word for word in the merge commit. I read those of every code and test file. They are imports, comments and signatures both sides changed, code that moved (`purgeTenantData`, `sendWaitingEvents`, `staffRowsOf`), and code one side replaced for a reason: main's `lookInto` and its openings (our tasks), our `closedDatabases` and the saving of a walk, and main's three cases and its case of eight refusals in `logged.test.ts` (now rows of `kinds.test.ts`).
- **13 paths differ from main that the track had not touched**; each is a repair below or a test of one. None of ours is lost.

## Broken only by both sides together, repaired

1. **The guards of a website took `erp_ops` for the tenant's own app.** They compared the writing role with `erp_admin` (`tenant/4502`, `4504`). `tenant/4586` makes both for either staff role.
2. **`erp_ops` kept rights that main takes from `erp_admin` by name**, in a database in state B when the files arrive: `delete` on `experiment_applies` (4322) and everything on `assistant_turns` (4610). `tenant/4587` and `tenant/4699` take them. 4699 is not one of our spare numbers: those run before 4610.
3. **A deletion that gives a workspace back sent the waiting events as the client role and as `erp_admin`.** It goes by the reach (`sendWaitingEvents(id, true)`).
4. **A deletion past its line in a process that lost the reach** would have ended as failed (`askAgain` took every failure for "closed for good"). It goes to another host and keeps its attempts.
5. **The hourly part found no database of a workspace that is only shut**: our claim asked for closed ones. In the merge commit already.
6. **The access phase of a restore** counted the leavers as `erp_admin`; it goes by the reach.
7. **The website server did not name an address of `erp_ops`** among those it must not hold (`foreignDbUrls`).
8. **The list of `tools/checks/migrations.mjs`** has main's five files that name `erp_admin`: 3002, 4322, 4502, 4504, 4610.

**Main's other new tenant migrations** (4010, 4324, 4328, 4503, 4505 to 4508, 4611 to 4613, 4710, 5941) name no staff role. None makes `rule_of_restore` again. What 3002 and 4322 grant to `erp_admin`, state B hands on. The case "every file after 3001 arriving in state B" of `narrowed.test.ts` compares all rights of `erp_ops` with those in a new database, and passes with the three files. **Platform:** the functions of 599x, 432x, 2091, 4200, 450x and 6001 are called as `erp_client` or `erp_admin`; `erp_ops` needs none of them, and its fixed list did not change. 5999 is the body of `workspace_end`. Main changed no region sweep.

**Main's expectations that changed with a reason:** the look at a test's tasks counts 8 reads and moves; a decision asked for eight times at once has eight reasons, because equal requests are one task; four test files close a tenant's tests by `withTickReach`, as the tick does. Ours: a tenant is closed before it is purged, and a closed workspace is due after 100 days, not 40, since main keeps the data 90 days.

## New openings of a tenant database by staff or background code

| Where | What | Open step |
|---|---|---|
| `module-views/index.ts`, `customerDb` (`staffTenantDb`) | the makers of staff views over one customer; no view uses it yet | T12HS12 |
| `lifecycle/waiting-events.ts` from `tenants.reopen` | moved there from `procedures/reopen.ts`; the request still sends as client and `erp_admin` | T12HS09a |
| `server/src/sites/store.ts`, `stopSite` | its comment asks for `getTenantDb(id, 'admin')`; nobody calls it yet | none: whoever builds the staff page makes a staff task of it |
| `experiments/close.ts`, `lifecycle/delete.ts` (`tenantIsOpen`), `restore/access.ts` | by the reach | none |
| `tools/kpi/sites/{kws4-child,kws6-sites}.ts` | commands that open tenants as `erp_admin` | T12HS15 |

## What the open briefs need (not changed)

- **T12HS09a:** `sendWaitingEvents` stands in `lifecycle/waiting-events.ts`; its second argument is the way by the reach. The task can use it.
- **T12HS09b:** `deleteTenant` closes the tenant's database itself before it removes anything. A deletion has the phase `names` and the answer `hold`.
- **T12HS12:** `customerDb` goes with `tenant-access.ts`. New rows of `inputs.ts`: `experiments.decide`, `undo`, `applies.list`, `kinds.list`, `kinds.setMode`, `limits.get`, `limits.save`, `limits.history`, `views.plans.all`, `views.tenants.all`; the last seven are platform only.
- **T12HS15:** new uses of `admin` on a tenant database in tests: `packages/db/test/{documents/tables,experiment-policy-tables,site-domains,sites-tables,sites-yes,lifecycle/deletion-proof,restore/placements}.test.ts`; `packages/server-admin/test/experiments/{close-watching,given-out,procedures-policy}.test.ts` and `{gate-sides,into-use-homes,staff-tools,tenant-guard-home}.ts`; `packages/server-admin/test/{fleet/alert-rules,lifecycle/ended-line,lifecycle/names,module-views/makers,overrides/publish-check}.test.ts`; `packages/server/test/{advertising/funds/ended,auth/seats-in-force,experiments/tenant-apply,experiments/tenant-watch,isolation/experiments-guard,isolation/sites,procedures/sites,sites/attacks,sites/preview,sites/store,sites/yes}.test.ts`, `packages/server/test/experiments/tenant-things.ts`.
- **T12HS16b:** `sites-yes`, `sites-tables`, `assistant-tables`, `experiment-policy-tables` and `deletion-proof` ask what `erp_admin` may do: right in state A only. `ops-role/guards.test.ts` asks it of `erp_ops`.
- **T12HS17:** tenant `4586`, `4587`, `4699` belong into the list of the track's migrations; 4699 is outside the numbers its brief lets through.
- **T12HS18:** the browser floors are main's: 297 and 85.

## Commands

At most two vitest processes at once. Exit codes come from the command itself.

| Command | Exit | Result |
|---|---|---|
| `pnpm install --frozen-lockfile`; `pnpm db:setup`; `pnpm db:migrate`, `--target test`, `--target split` | 0 each | with 4586, 4587, 4699 |
| typecheck, lint (final files) | 0, 0 | |
| check (final files) | 0 | 379 fixtures of 52 checks |
| `node tools/checks/frozen.mjs --reviewed` | 0 | 54 files |
| `packages/db`, beside the next row | 1 | 289 files, 6,664 passed, 9 failed and one file without a connection ("too many clients"). Four cases of `tenant/reach` were red by both sides together and are repaired; its three time-outs, `db-limits`, `ended-cost` and `narrowed` came from the load: alone all pass |
| `packages/jobs`, `packages/server/test/{isolation,background,jobs}` | 1 | 151 files, 6,144 passed, 2 over their 5 s (`hosting`); alone they pass |
| `packages/server/test/{experiments,sites}` and others around the join | 1 | 77 files, 1,808 passed, 3 failed (`experiments-guard`); repaired, green since |
| `packages/server-admin`, two parts side by side, final code | 1, 1 | 307 files, 5,274 passed, 5 cases and one file red by "out of shared memory": the local server's table of locks (64 for each of 100 connections) was full. Those files alone: 158 passed |
| `apps/admin` | 0 | 67 files, 1,997 |
| `tools`, with `tools/checks` and `tools/autobuild` | 0 | 291 files, 6,627 |
| slow, `packages/db` | 0 | 28 files, 373 |
| slow, `packages/server-admin`, `tools/db` | 1 | 14 files, 73 passed; only `lifecycle/stack.slow.test.ts` is red, 8 of 14, as known (T12HS17) |
| split (`ERP_TEST_ENV=split`): `ops-role`, restore, lifecycle, `sites-yes`, `tenant/reach` of `packages/db`; restore, `ops`, `ended-line`, `line`, `names` of `packages/server-admin`; isolation `tenant-restore`, `lifecycle`, `sites`, `experiments-guard` | 0 | 82 files, 1,175 |

## Not verified

- The whole `pnpm verify` in one run, the whole split run, the KPIs, the rehearsals, every browser suite, a hosted database.
- The local stack with the website app beside the staff processes (`pnpm dev:stack`): joined by reading.
- A whole restore of a database in state B with the new tables; the rule and the rights were tried there.
- The independent review of this merge.

Deviations: `4699` is outside this track's numbers, for the reason above. The resolution of the new procedures as staff tasks is in the merge commit, its tests in the repairs. Tests were adapted where both sides together change the right answer; none was skipped. Rule 14: no search, nothing generic was written.
