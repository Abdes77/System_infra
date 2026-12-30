STATUS: DONE

# TUP5M7: main 29de9b5ee merged into TUP5 (29 December 2026)
Merge commit a1f0b6325f. 16 files conflicted. No repair commit was needed.

Settled by hand (main's lines first, then the track's):
- FINDINGS.md, DECISIONS.md, KPI_LOG.md, THREAT_MODEL.md: both sides.
- docs/contracts/permissions.md: main took clause 5.8 (shared screen, TAS5); the personal layer is 5.9 now, word for word. No code or test names its number. tools/contract-frozen.json recorded again, one merge line. The track's merge line 5405fcfc became a change record, since a merge line of main names the same parent 9e639797 (HOWTO, item 3; as at the last merge).
- @erp/config feature-keys.ts and features.ts, api-contract contract.test.ts: `assistant.share`, then the four `personal.*` keys.
- db schema/tenant.ts, client-role.extras.json, tenant-tables.test.ts: main's two tables of shared screens, then `personal_users` (66 restore, 69 keep; 158 tables).
- records owner/callers.test.ts, server test/billing/support.ts, client router.tsx, shell/entries.test.ts: main's text and lists with the track's names in them (`personal` after `navigation`, `shared` where main has it).
All files both sides changed were compared with main: gone from main's side are only reworded comments and titles, counts, and lines the track had changed before. packages/jobs/test/sleep.test.ts is main's.

What main's code needed from the track: nothing in its code. Migrations: main took 3110 to 3114 and 4640; 4700 and 4701 stay.
- TVSP2 lets test files share a worker's modules unless they change something. 13 test files of the personal layer share one; `usePersonalSwitch` is taken back by a top-level `afterEach` in every file that calls it.
- `region-sweeps` (new check): `personal.sweep` is a schedule, regional already; green.

Main's new code, read for ways to the personal rows: none found by reading.
- Shared screens store what `checkScreen` makes of the published configuration, are cut for the viewer, and do not read the personal layer; the assistant's `share`, `sharedList` and `sharedRevoke` handle the caller's own shares only.
- Export, deletion and restore gained a refusal for tenants of another region, before anything is read; what the archive leaves out is as before. The audit log and its export did not change.
- Regions: a client process opens only databases of its region; the stop (`personal_switch`) is one row for all regions.

Commands:
- `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm typecheck` (57 tasks), `pnpm lint`, `pnpm check`: exit 0. `frozen.mjs --reviewed`: 54 files match, reviewed. `tup5-checks.mjs surface`: ok against main 29de9b5ee. `pnpm rehearse:restore`: ok (69 s). `pnpm check:selftest`: 24.5 s of 45.
- Tests, ERP_CONTRACT=1, one group after the other:
  jobs sleep, server personal, shell, billing, db personal, api-contract, config, records owner, projects and shards of tools/test: 3,654 passed.
  server-admin export-delete, server export, settings-module, share, regions: 745 passed.
  client, admin, db whole, server-admin gate, logs, overrides, personal-switch: 6,662 passed, ONE RED: apps/client/test/shared-list.test.tsx, `expected 4 to be 3`. Alone green 3 of 3; under load red 1 of 8 here and 1 of 10 on main alone. Main's own test: finding TUP5-F8, not repaired.
  server isolation whole: 4,655 passed. jobs, notifications, i18n, assistant, tools/checks, kpi personal, api-contract-admin: 2,795 passed, 3 skipped.
Not run: `pnpm verify`, `pnpm test:e2e`, the KPI commands.

For an independent reader:
1. TUP5-F8 can turn the next full verify red by chance. 2. Clause 5.8 became 5.9 under a merge line, without a review of its own; older records and the review of TUP5S05 say 5.8. 3. Nobody attacked shared screens together with the personal layer: a question for TUP3 and TUP4, when a personal page can be shared. 4. The three paths above were read, not attacked.
