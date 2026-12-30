STATUS: DONE

# TUP5M8: main b7b7de539b merged into TUP5 (30 December 2026)
Merge commit 801ac62c6f; repairs a5fa127be0 and 171b6fdf7e. 28 files conflicted.

Settled by hand (main's lines first, then the track's; no line of main's side lost, each compared with origin/main):
- FINDINGS, ARCHITECTURE, BUILD_REPORT, DECISIONS, HOWTO, KPI_LOG, THREAT_MODEL: both sides. kpi.json: main's, plus KUP4, KUP7, KUP8, KUP13, QUIET. suites.json: main's.
- Feature keys, their descriptions and the contract tests: `automations.*`, then `personal.*`; `personalSwitch` in the staff groups.
- schema/tenant.ts, tenant-rows, client-role.extras, tenant-tables test: `automation_units`, then `personal_users` (66 restore, 70 keep).
- settings.ts, shell/entries test: main's `modules` took order 55; `personal` moved to 57, right after it.
- testing.ts and billing/support.ts: both keys left out of the test plans; the track's exported `PLAN_FEATURES` stays.
- page-data-chunks test: main's file with the track's page added. It uses main's `me` of a page, not the track's `over`; the stand-in answers `settings.module.get` by module.
- Admin router and shell, client router, i18n en and ar-XB, checks/index.json: both sides.
Not conflicted: contract-frozen.json (`pnpm contract:record`: nothing to record, so no record line). Migrations 4700 and 4701 stay (main took 4400 to 4402, 5980 to 5989).

What main's code needed from the track:
- `automations-registered` (new check): `personal.sweep` stands under housekeeping in automations/exceptions.json.
- Main's `/settings/modules` lists every module: title and line of `personal` in the catalogs.
- Two tests of the staff menu count its entries: main's five new ones added.
TUI19: not in main (no apps/admin/src/views/care). The entry and the switch stay as they are; the move is still to do.

Main's new code, read for ways to the personal rows: none found by reading.
- Export: one table named column by column and four billing columns left out. Restore and deletion: the automation tables only. The staff audit gained read-only names and one redaction. The tenant's audit reader, the export folder and the shared screens did not change.
- Sign-in: only how a signup's address is counted. Reopening a closed workspace gives the same members back.
- `resolveProposed` and the record history work on the configuration and records; neither reads the layer.
- Billing's stages and the industry packs: searched for the layer, the tenant table lists and the audit log (no hit), not read line by line.

Commands:
- `pnpm install`, `pnpm db:setup`, `pnpm typecheck` (58 tasks), `pnpm lint`, `pnpm check`, `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, `pnpm rehearse:restore`: exit 0.
- Tests (ERP_CONTRACT=1, one group after the other), last run of each group green: client 2,079; admin 898; db/test 5,177; server isolation 4,805; tools/test, tools/checks/test and tools/kpi 2,423; server settings-module, billing, automations, i18n, personal-tables 1,337; export, share, regions, procedures, assistant, jobs, records owner 3,981; server-admin restore, lifecycle and packages/jobs 980 (3 skipped); server-admin coverage, personal-switch, runtime, signup and others 4,297.
- server personal, shell, api-contract, config: 2,854 passed, 1 red (the missing catalog texts, repaired; its file green since). server-admin export-delete, gate, overrides: green in a run of 1,024 whose 2 reds were the admin menu tests, repaired and green since.
- Run again at the end (personal, shell, export-delete, gate, config, api-contract): 2,704 passed, 1 red by chance: the track's own `caller.test.ts` made its mixed id by place, so an id with letters at even places only stayed as it was (0.8 % of 200,000 ids just now). It goes by letter now (0 of 200,000), no assertion changed.
Not run: `pnpm verify`, `pnpm test:e2e`, the KPI commands.

For an independent reader:
1. Order 57 for `personal`. 2. TUP5-F11 (new, low): `/settings/modules/personal` shows raw ids where the track's page shows names, and the module is listed while no `personal.*` feature is on; read, not seen in a browser. 3. The paths above were read, not attacked. 4. kpi.json holds the track's readings from before this merge.
