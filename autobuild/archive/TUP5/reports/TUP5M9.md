STATUS: DONE

# TUP5M9: main 5656e4d24a merged into TUP5 (30 December 2026)
Merge commit 3e2139518c. 15 files conflicted; no repair commit was needed after it.

Settled by hand (main's lines first, then the track's; the lines gone from main's side were read per file):
- FINDINGS, ARCHITECTURE, BUILD_REPORT, DECISIONS, HOWTO, KPI_LOG, THREAT_MODEL: both sides.
- docs/contracts/permissions.md: main took 5.9 for public links (T20D), so the clause of the personal layer is **5.10**, words unchanged. Named in docs/BUILD_REPORT.md; docs/ARCHITECTURE.md does not name the number. Older records and reports keep 5.8 and 5.9.
- contract-frozen.json by `pnpm contract:record`. The track's merge line of e6e6fc68 became a change record, because main's own merge line names the parent 41d8bd72 too; one new merge line.
- api-contract test, testing.ts, billing/support.ts: `portal.links` and `personal.*`. In billing/support.ts main's new key was put by hand into the track's exported `PLAN_FEATURES`.
- tenant-tables test: 66 restore, 71 keep. Client router: main's three pages and `/settings/personal`. shell/entries test: `personal` after `modules` in all of main's rows, the three new ones included.
- 17 more files both sides changed merged by themselves; read for lines lost from main's side, only the track's own earlier changes show. Migrations 4700 and 4701 stay (main took 2001).

TUI19: not in main (no apps/admin/src/views/care). The staff entry of `/personal-switch` and its confirmation stay as they are; the move is still to do.

Main's new code, read for ways to the personal rows, `share`, `off_for` or `keep_visible`: none found by reading.
- Public links: the configuration of a link is made by a list from the published one, which never holds the personal layer; a link has its own actor, whose changes are refused, and it names no member. Links and portal users are answered by the portal's API, which has no `personal`.
- Export and restore: one table, named column by column. Removal of a member and single sign-on: links are ended beside the roles. Assistant: rows for links only. Settings: three new pages, none reads module settings.
- `cardOf` has no caller outside tests, so TUP5-F12 is written as open, not repaired.
Main's grown checks asked nothing new of the track.

The two texts: docs/HOWTO.md and the line "TUP5 (closing)" in docs/DECISIONS.md now say that a module whose own page replaces the general form is left out.

Commands, all exit 0: `pnpm install`, `pnpm db:setup`, `pnpm typecheck` (60 tasks), `pnpm lint`, `pnpm check`, `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, `pnpm rehearse:restore`.
Tests (ERP_CONTRACT=1, one group after the other):
- green: export-delete, gate, overrides, config, permissions 23,395; client and admin 4,020; db/test 5,187; server isolation 4,861; tools/test, tools/checks/test (with personal-tables), tools/kpi 2,425; assistant, audit, i18n, automations, runtime 4,506; scim, sso, limits, procedures, lifecycle 2,728.
- personal, shell, settings-module, billing, portal, api-contract: 2,228 passed, 1 red: main's `billing/ended-debt.test.ts`. Not repaired; green since, five times alone and three times with the folders billing and personal (1,246). Finding TUP5-F13.
Not run: `pnpm verify`, `pnpm test:e2e`, the KPI commands.

Uncertain: 1. The cause in TUP5-F13 is read, not reproduced. 2. The paths above were read, not attacked. 3. TUI18's client pages and the chat widget were read by their file list and exports only. 4. kpi.json holds the track's readings from before this merge.
