STATUS: DONE

# TUP5M5: main 5067f0a71 merged into TUP5 (29 December 2026)

Merge commit ea1307453f, repairs 3ccc2463dd and the commit of this report. 28 files conflicted.

Settled by hand:
- FINDINGS.md, DECISIONS.md, KPI_LOG.md, THREAT_MODEL.md: both sides, main's lines first.
- kpi.json: main's text as it is, then the track's KUP4, KUP7, KUP8, KUP13, QUIET (their numbers are from before this merge).
- docs/contracts/permissions.md: 5.7 (assistant), then 5.8 (personal layer); both texts unchanged. configuration.md merged by itself.
- tools/contract-frozen.json: recorded again. Two new merge lines; three merge lines of the track (a8f5eb66, 038846bd, 9b6f79c5) became change records, since merge lines of main name the same parents (HOWTO, item 3).
- api-contract-admin contract and test, server-admin audit.ts and procedures/index.ts: `assistantSwitch`, then `personalSwitch`.
- db contract.ts, platform-api.ts, schema/platform.ts, isolation-inputs, client-functions.test.ts, ping.test.ts: `assistant_mode` (4601) and `personal_switch` (4701) beside each other, each with its own test.
- schema/tenant.ts: `assistant_settings`, then `personal_users`. client-role.extras.json: main's five grants, then the track's two.
- tenant-tables.test.ts: counted again: 66 restore (main 65 + 1), 67 and 5 keep, two counters, nine transient, seven guard.
- export-delete.test.ts: left out are main's `STAGING` and the track's `MEMBERS_OWN`. callers.test.ts: both reasons in the comment.
- procedures/audit.ts: main's masking of document files and imports and the track's `withoutPersonalCounts`; comment joined.
- testing.ts, billing/support.ts: the track's exported lists, with main's `assistant.*` and `finance.periods` and the track's `personal.*`.
- settings-module/modules.ts, registry.test.ts: intake, then personal. api-contract contract.test.ts: main's title with the four keys.
Every line of main that is not in the merged tree as it was is a title, a count, a comma or a comment both sides changed; checked for all 50 files both sides changed.

What main's new code needed:
- packages/config/src/feature-keys.ts (new in main): the four `personal.*` keys; without them it does not compile.
- The assistant's card of a module setting: words for the module `personal` in the assistant's catalog, the same in @erp/i18n, test language made again. setting-card.test.ts, changed: its "no key" looks beside the label, since "Own layout" holds the word `layout`; new case for `off_for` and `keep_visible`.
- personal-tables.mjs: `finance` and `intake` added to the access code (they copy record data).
- No rule row for the assistant is needed: the track has no procedure in the client contract. No migration number clashes. The restore manifest and permission lists hold all entries.

Main's new code, read for ways to the personal rows: none found by reading.
- Assistant: `config.resolved`, `me.get` and `audit.list` are of class `never`; `settings.module.get` runs with the caller's own rights and tells the admin's list `off_for`, not who made something.
- Deletion: the new phase `documents` reads the document tables and their files by name. Restore: the hook `intake.stop` names its own tables; the row's detail has no new member that counts tables or topics.
- Export: main added columns of its own tables only; `restoreCut`, `ROWS_KEPT_OUT` and `UNEXPORTED_PERSONAL_TABLES` stand unchanged.
- Webhooks and workflows: the new reactions ask about record events only.

Commands:
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0. `node tools/checks/frozen.mjs --reviewed`: ok, nothing left open.
- `pnpm db:setup`, `pnpm db:migrate`: ok, 263 files.
- packages/db/test, records/test/owner, api-contract, api-contract-admin, personal-tables.test.ts: 5,543 of 5,544; the one red was the check's own list, repaired and green in the next line.
- server personal, settings-module, billing, shell, assistant, export, procedures audit/me/config, webhooks/events, tools/kpi/test/personal*: 2,542 in 97 files green.
- server-admin export-delete, logs, both switches, gate, overrides, restore, lifecycle, audit-usage, coverage, boundary, contract: 866 in 73 files green.
- server isolation* (K1's cases), i18n, config: 6,384 in 164 files green. apps/client and apps/admin, browser project: 1,420 in 79 files green.
- server jobs, background, api-keys, procedures, tools/kpi/test, tools/seed, tools/tenant-restore: 3,662 in 201 files green, 1 skipped.
- server assistant (again, with the new case), intake, finance, voice: 7,659 in 157 files green, 1 skipped.
- One run of all of packages/server/test was stopped at its limit of one hour without a summary; the one red it had shown (assistant/texts.test.ts) is repaired. It is no proof; the groups above are.
Not run: `pnpm verify`, `pnpm test:e2e`, the KPI commands K1 and K2, the KUPs.

For the independent reviewer:
1. The three rewritten record lines name TUP5S05.review.md, which reviewed the clauses, not these merged files.
2. personal/settings and the assistant: `keep_visible` with ids has no card, so the assistant cannot change it (DECISIONS). `off_for` shows members' names to whoever may read the settings.
3. `auditDetails`: the order of the branches (restore, file, document file) after the join.
4. The files a deletion keeps (the audit log, staff only) hold the `personal.changed` rows, as before this merge; nobody decided that here.
