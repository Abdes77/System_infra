STATUS: DONE

# TS7BS17 · Repairs of the independent security review

The review has 11 findings: none critical or high, 4 medium (F1 to F4), 7 low. Repaired: F1, F2, F5 to F9, F11, and F3's refusal. Left: the rest of F3, F4 and F10.

## Findings

F1: repaired | tools/deploy/region-env.mjs (new), .github/workflows/ci.yml, tools/checks/ci-workflow.mjs, packages/server/src/routes/health.ts, tools/standby/hosting.mjs | tools/deploy/test/region-env.test.ts (whole file); tools/checks/test/ci-workflow/ci-workflow.test.ts, fixtures `deploy-na-without-region-check` and `deploy-eu-without-region-check`; tools/standby/test/regions.test.ts "that is another one than the target's fails the stage: the project has the settings of the EU"
F2: repaired | packages/db/migrations/platform/3113_database_region.sql, packages/db/src/registry.ts | packages/db/test/regions/guard.test.ts "a retired database of na that the environment of the control plane names is refused, also by a process started after it was retired"
F3: left | the refusal is in: `tenants.delete` and `tenants.export` answer `CONFLICT` `other_region` before anything is written (packages/server-admin/src/procedures/delete.ts and export.ts; packages/server-admin/test/export-delete/export-delete.test.ts "refuses to export or delete a tenant another region serves, before anything is written"). The object store per region is left as the brief decides: autobuild/FINDINGS.md TS7B-F4, and `'TS7B-F4'` is the last name of `OPENING_WAITS_FOR`
F4: left | the address on the region's hosting project and a name used again in `eu`: autobuild/FINDINGS.md TS7B-F4, a condition of opening `na` (tools/regions/set.mjs, tools/regions/test/set.test.ts "opens no region but eu, ..."). Deletion is refused meanwhile, so no name is freed by it
F5: repaired | tools/regions/set.mjs | tools/regions/test/set.test.ts "closing a region names the signups that will still be provisioned there"
F6: repaired | packages/db/migrations/platform/3113_database_region.sql | packages/db/test/regions/placement.test.ts "admin: a row is not deleted, so an id cannot come back in another region (3113)"
F7: repaired | packages/db/src/region-sweep.ts, packages/db/src/role-safety.ts, packages/jobs/src/worker.ts | packages/db/test/regions/local-databases.test.ts "an unreadable list is one line: [main] in the control plane, [] elsewhere; an unfit region none" and "an unreadable list keeps what this process knows to be its own, and leaves out the rest"; packages/jobs/test/region-databases.test.ts "started while the list cannot be read opens what is its own once it can be, and never the rest"
F8: repaired | packages/server/src/routes/health.ts | packages/server/test/regions/setting.test.ts "na without DATABASE_SECRET_KEYS is 503 database-keys-missing, eu is not"
F9: repaired | packages/server/src/routes/cron.ts, packages/server/src/cron.ts | packages/server/test/regions/loops.test.ts "still hands on the notice of a closed one" and "runs exactly the jobs that belong to the deployment, once, and reports one that fails"
F10: left | a local target's URL cannot be told from another URL of this machine without changing tools/regions/test/set.test.ts, which opens `na` through such URLs without `--target`; the sentence for docs/RUNBOOK.md is under `For docs:`
F11: repaired | tests only | packages/db/test/regions/guard.test.ts "refuses again what still waits for its credential when it ends, before any connection" and "of another region is told apart from a broken one, and no statement reaches it by its URL"; packages/server/test/regions/provision.test.ts "signup.status in the na deployment" (2 cases) and "is not judged by the region of that one: its own database is refused"

Each repaired rule in code, F3's refusals and the six rules of F11 were taken out one at a time and the named test file run: 16 of 16 turned red (the drill was `.tmp/mutate.py`, not part of the step). The deploy check of F1 is proven by its fixtures instead. F5 and F6 were not in that drill: their tests assert text and a privilege that did not exist before.

The automatic deletion the brief asks about does not exist: `billing_advance` closes an ended trial, and in the product `deleteTenant` has no caller but `tenants.delete` (else only tools/rehearse/restore.mjs and tools/db/prune-test-tenants.mjs, both local).

## Done when

Verify: exit 0 in 1865.2 s

- `pnpm verify`: the line above is the second full run (`.tmp/ts7b-verify.log`): 72,953 passed, 50 skipped, 0 failed. The first ended with exit 1 after 1952.9 s, one test failed; see `Flaky:`. No file changed between the two runs.
- `grep -c '^F[0-9]*:' autobuild/reports/TS7BS17.md`: 11; the review has 11.
- `pnpm test packages/server/test/isolation/regions.test.ts packages/db/test/regions packages/server/test/regions packages/server-admin/test/tenants`, run as one command: exit 0, 26 files, 325 passed. The test files of the other repaired files: exit 0, 40 files, 1,309 passed.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks (2,847 cases, procedures 251 of 251), 239 s. `pnpm kpi:k2 --gate`: exit 0, 19,008 of 19,008.
- `node tools/checks/frozen.mjs --reviewed`: exit 0, 53 frozen files, none changed.

Flaky: tools/db/prune-test-tenants.test.ts "touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)" met its 120 s limit in the first full run. It is finding TS6A-F8 (its time grows with the closed tenants earlier runs left; this step does not touch that code). Alone it passed (41 of 41, 28 s). That run deletes the old closed tenants; I then ran `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` (nothing left to delete) and `vacuumdb --full --analyze -d erp_test` (848 to 178 MB) before the second run. So the second run had a cleaner local test database than the first; it will come back as the tenants pile up.

## Deviations:

- F1: `region-env.mjs --region na` also refuses `DISPATCH_TENANT_DATABASE_URL`, the variable F7 starts from. `ci-workflow` asks for both comparisons only in a workflow that has the North American step.
- F2: `platform_api.database_region` has no row in tenancy.md §3 (frozen; 27 other client functions have none either). No clause contradicts it. It is pinned in client-role.extras.json, the isolation inputs and client-functions.test.ts.
- F7, two choices beyond the review, for the reviewer to judge. While `databases_list` does not exist yet (42883) the control plane keeps every id it names, as its pool guard does. The control plane's role check goes on checking a database nothing is known of, or a process could start on an unsafe role unsaid; one known to be another region's is now left out.
- Assertions changed. To F7's rule: three cases of local-databases.test.ts, one of role-safety.test.ts, one of database-loops.test.ts. In role-safety.test.ts a database remembered as `na` with an unsafe role is now left out (it was checked); the new case still expects `owns-tenant-table` for one nothing is known of. To the added field `region`: six test files compare the whole health body. In setting.test.ts the healthy `na` cases now set a key (F8). To `waiting_signups` and `TS7B-F4`: set.test.ts.
- Outside "Owns", for wiring: packages/server-admin/src/app.ts and gate.ts (the export's refusal carries its reason), five `deploy-na-*` fixtures (the new lines, so each still breaks exactly one rule), one flag line each in advance-job.ts, expire-job.ts and fx-fetch.ts.
- `autobuild/kpi.json` was written by the K1 and K2 runs. `autobuild/state.json` was changed before this step began.

Skipped: what `vercel pull` really writes for a sensitive variable was not checked (no hosting access). The EU's comparison passes whatever it cannot read; the North American one refuses, so with `APP_REGION` or `HOSTING_PROJECT_ID` stored as sensitive that project would not deploy. No HUMAN_TODO entry of mine: see the line below.

Searched (rule 14): none, as the brief says.

For docs:
- RUNBOOK, "Open the North American region": the deploy runs `node tools/deploy/region-env.mjs --region na` between `vercel pull` and `vercel build` and refuses the project unless `APP_REGION=na`, `HOSTING_PROJECT_ID` is its own id, and `TENANT_DATABASE_URL`, `CLIENT_TENANT_DATABASE_URL` and `DISPATCH_TENANT_DATABASE_URL` are not there; store `APP_REGION` and `HOSTING_PROJECT_ID` as readable, not sensitive. The EU's step (`--region eu`) refuses only an `APP_REGION` that names another region.
- RUNBOOK, same section (F10): "`pnpm regions:set` takes a platform URL whose host is `localhost`, `127.0.0.1` or `::1` for a local one; never run `--open true` through a tunnel or a proxy to the hosted database, where nothing refuses it."
- RUNBOOK, closing a region: `--open false` stops new signups only; it prints how many signups still land there, and `--list` shows `waiting_signups=<n>`.
- RUNBOOK, table of health reasons: `database-keys-missing` (a regional deployment without a usable `DATABASE_SECRET_KEYS`). ARCHITECTURE: `/api/health` of the client and portal APIs answers `{"ok":true,"region":"<region>"}`; the health stage of a switch-over refuses another region than the target's.
- HOWTO: a database id is never registered twice; a database that goes is retired, and `erp_admin` cannot delete its row (migration 3113). A cron job whose work is the deployment's sets `perDeployment: true`.
- ARCHITECTURE: `platform_api.database_region(database_id)`; with an unreadable list a process serves only the databases it knows to be its own (control plane: also `main`); the worker asks again every 30 seconds while one its environment names is left out.
- ARCHITECTURE section 13: `tenants.delete` and `tenants.export` answer `CONFLICT` `other_region` for a tenant another region serves (TS7B-F4).

For HUMAN_TODO: when the North American Vercel project is made, store `APP_REGION` and `HOSTING_PROJECT_ID` there as plain (not sensitive) variables, or its deploy is refused.

For THREAT_MODEL:
- RG-5: the residual risk "nothing compares the value with where the project runs" is closed at the deploy (`region-env.mjs`, asked for by `pnpm check`) and at a switch-over (health region); what stays is a variable changed by hand with a redeploy from the provider's dashboard.
- RG-4: "the dispatcher uses every dispatch URL its environment names, unguarded" no longer holds: with an unreadable list it opens only what is known to be its own.
- RG-2: a retired database of another region is refused too, also by a process started afterwards.
- CF-TS6A-1: `database_region(database_id)` tells the region of any database id, a retired one included, and nothing else. `erp_admin` no longer deletes rows of `platform.databases`.
- New residual risk: until TS7B-F4 is repaired a workspace outside the EU can be neither deleted nor exported by staff.
