STATUS: DONE

# TUP5M6: main 6e466b920 merged into TUP5 (29 December 2026)
Merge commit bc32cd4bb5. 391 files came in, 13 conflicted. No repair commit was needed.

Settled by hand (main's lines first, then the track's):
- FINDINGS.md, DECISIONS.md, KPI_LOG.md: both sides. kpi.json: main's text as it is, then KUP13, KUP4, KUP7, KUP8, QUIET (measured before this merge).
- @erp/config feature-keys.ts and features.ts, api-contract contract.test.ts: `intake.documents`, then the four `personal.*` keys.
- api-contract-admin contract.test.ts, server-admin procedures/index.ts and gate.test.ts: `payments` and `reporting` beside `personalSwitch`.
- server testing.ts and test/billing/support.ts: the track's exported lists, with main's note about `intake.documents`.
- tools/contract-frozen.json: recorded again. permissions.md has a merge line. The track's merge line 5b13af42 became a change record, since a merge line of main names the same parent 5d1f92e1 (HOWTO, item 3).
All 32 files both sides changed were compared with main: what is gone from main's side is two test titles, one comment line, `const TENANT_FEATURES` (now exported), a comma, and the plan list that stands in `PLAN_FEATURES`.
What main's code needed: nothing in the track's code. Main took migration 4534; the track keeps 4700 and 4701.
Main's new code, read for ways to the personal rows: none found by reading.
- Deletion: it may now wait for open refunds, and write its kept tables again. `RETAINED_ON_DELETION` is still empty; the rows of `personal_users` stay as long as the workspace does.
- Jobs: only the four payment jobs run in a closed workspace (`settles`); `personal.sweep` stays `records` and does not.
- Staff: `payments.refunds.*` read payment tables only, `reporting.status` reads no tenant.
- Report export on the reporting copy: built as the row's person, records only. The tables out of documents (`intake/documents`) read no tenant table; the assistant did not change.

OPEN, finding TUP5-F7: `pnpm rehearse:restore` is red on this tree: "manifest matches the live counts ... tenant.personal_users undefined against 0". The archive leaves that table out on purpose, the rehearsal does not know it. By reading, older than this merge. The surface check keeps `tools/rehearse/` from the track, so it is not repaired. Tried, all lines of the rehearsal green, then taken back. In tools/rehearse/restore.mjs: import `UNEXPORTED_PERSONAL_TABLES` beside `TRANSIENT_TABLES`; after the import of `RECORDINGS_TABLE`
`const leftOut = [RECORDINGS_TABLE, ...UNEXPORTED_PERSONAL_TABLES]; for (const t of leftOut) delete beforeAcme[`tenant.${t}`];`
and `...leftOut` for `RECORDINGS_TABLE` in the two lists `[...DERIVED, RECORDINGS_TABLE]`.

Commands:
- `pnpm install`, `pnpm db:setup`, `pnpm db:migrate` (4534 applied): ok. `pnpm typecheck` (57 tasks), `pnpm lint`, `pnpm check`: exit 0.
- `node tools/checks/frozen.mjs --reviewed`: "54 frozen files match the manifest and are reviewed". `tup5-checks.mjs surface`: ok against main 6e466b920; the script is unchanged, it finds the commit itself.
- Tests, with ERP_CONTRACT=1, one group after the other, none failed:
  server personal, db, config, i18n, api-contract, api-contract-admin, tools/checks: 7,921 in 328 files.
  server-admin, whole: 3,201 in 216 files, 8 skipped.
  server billing, isolation, jobs, settings-module, shell, export, reports, tenant-payments, totals, ai, background: 7,868 in 217 files, 1 skipped.
  apps/client/test and apps/admin/test: 1,403 in 76 files. apps/admin/src and records/test/owner: 282 in 11 files.
  server assistant, procedures, intake, print, webhooks, jobs, tools seed, kpi, db, tenant-restore: 11,578 in 372 files, 4 skipped.
Not run: `pnpm verify`, `pnpm test:e2e`, the KPI commands, the other rehearsals.

For an independent reader:
1. TUP5-F7: who repairs it, and before which closing run.
2. The rewritten record line names TUP5S05.review.md, which reviewed clause 5.8, not the merged file.
3. No code was written for this merge, so no new test stands for the paths above; they were read, not attacked.
4. The brief autobuild/steps/TUP5S09.md still names the merge of main 5067f0a71 as the last one.
