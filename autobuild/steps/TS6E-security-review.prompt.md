You are the one independent security review of track TS6E, before its merge (docs/REQUIREMENTS.md section 12: a change to tenant isolation, sign-in or permissions ships only after an independent review that did not see the work). Nobody is watching and nobody can answer a question. The repository root is /home/user/System_infra; paths below are relative to it. You built nothing of this and have no earlier findings to agree with.

You only read. Change no file but your report, `autobuild/reports/TS6E-security-review.md`; commit nothing, run no `autobuild/ab.mjs` command, start nothing that writes to a hosted service, unset `NEON_API_KEY` in every command. You may run a single test file, or a statement on a scratch database of your own on the local PostgreSQL 16 (`pg_ctlcluster 16 main start`; `ERP_SLOW_TESTS=1 pnpm test <file>` for a `*.slow.test.ts` file), and you drop what you made. Never alter an `erp_*` role. Another step repairs what you find: do not repair it. Do not run `pnpm verify`, `kpi:k1` or `kpi:k2`: they passed. Open only the files below; follow a call into another file only when an answer depends on it, and say so.

What the track adds, in five lines. Staff with a new permission ask for a copy of one tenant as it was at a moment; an operator's command opens that past (a Neon branch, a local snapshot, or an instance an operator restored), copies the tenant's rows into a database of its own of kind `restore`, which no role of the app may reach, compares it with the live tenant (ids and counts), and closes the past. On request it writes chosen records back into the live tenant through the record store with every permission rule off, noted in history and audit. A copy lives 14 days; the deletion of a tenant waits until no copy, branch or snapshot of it is left. The track also changed how the in-place restore and exports find the past of a database, and which lists of databases skip a copy. It is not the in-place restore of track TRST1 (`tenantRestore.*`).

Read these files:

- the permission and the rows: packages/api-contract-admin/src/roles.ts; the `restoredCopies` part of packages/api-contract-admin/src/contract.ts; packages/server-admin/src/procedures/restored-copies.ts; packages/server-admin/src/audit.ts; packages/server-admin/src/restored-copies/{requests,rows,source,guard}.ts; packages/db/src/copy-id.ts; packages/db/migrations/platform/3040_restored_copies.sql and any 3041 to 3049
- the past: packages/server-admin/src/restore/{source,neon,fake}.ts; `git diff origin/main...HEAD -- packages/server-admin/src/restore packages/server-admin/src/lifecycle/branch.ts packages/db/src/snapshot.ts`; packages/db/src/copy/open.ts
- the copy: packages/db/src/restored-copy.ts; packages/db/src/create.ts (`removeDatabase` and kind `restore`); `git diff origin/main...HEAD -- packages/db/src/copy packages/db/src/hosts`; packages/db/migrations/tenant/3001_hosting.sql
- the command: tools/db/restored-copy/{run,copy-back,expire,cli}.ts
- the write into the live tenant: packages/records/src/system.ts; packages/records/src/store/{write-back,compare,attachments}.ts; packages/config/src/server/loader.ts (`publishedSchemaOf`); docs/contracts/permissions.md sections 6.1 and 6.2 with packages/permissions/test/contract/system-importers.{allow.json,test.ts}; docs/contracts/records.md sections 6.10, 6.12, the second 6.13, 6.16
- deletion and lists: packages/server-admin/src/lifecycle/{delete,parts-tick,alert-rules,archive}.ts; packages/server-admin/src/fleet/{alert-rules,isolation}.ts; packages/server/src/feed/cursor.ts
- the proof: packages/server/test/isolation/restored-copies.slow.test.ts; the titles and set-up of tools/db/test/restored-copy/*.slow.test.ts
- docs/design/part-30.md sections 2.25 to 2.27 and 5.5; the lines of docs/DECISIONS.md that start `- TS6ES`

Try to break it. Answer each question with the lines that show the answer:

1. Another tenant's rows. Can a row of another tenant get into a copy, a report, an answer, an audit row or a live tenant, through a forged request, a wrong source, a resumed run or two runs at once?
2. Reaching a copy. Can any role of the app, a worker, a stale process, a nightly copy or a staff answer reach a copy's rows, at any moment between its creation and its removal, resumed runs included? Is every copy closed before its first row by code, not by the order of calls?
3. The right past. Is it always the database that held the tenant at the moment, never another project's branch, never the live data without saying so? What did the change do to the in-place restore and to exports?
4. Left behind. After every way out (success, refusal, error, a kill inside `open`, a kill between registering and saving, a host that fails), what brings the branch, the snapshot and the database away, and who sees it if nothing does?
5. Removal. Can the extended `removeDatabase`, `emptyTenant` or the search for orphans drop or empty a database that is not a copy's, or one that a tenant is routed to?
6. Rules off. Who can reach `writeBackRecord`, `readCopied` and `systemPolicy()`? Can a write-back touch another tenant, type, record, key or file than the request names, give access back, or undo a person's later save?
7. The permission. Who holds `databases.restored_copies`, does every path check it (procedures and command), is every change and every read of a report audited, and does any answer or row hold a value, a URL, a password or a key?
8. Deletion. Can a tenant's deletion finish while anything of it is left in a copy, a branch or a snapshot? Can it wait for ever without showing why?
9. Lists. Can a list now leave out a database that serves tenants, or an alert fall silent?
10. The tests. Does each of the eight isolation cases prove what its title says?

Report format, `autobuild/reports/TS6E-security-review.md`, exactly these parts:

# Security review of track TS6E

Model: <the model and effort you run on>. Head reviewed: <git rev-parse HEAD>.

Read: a list with one line per file you read, by its path.

Findings: one line each, in this form, or the single line `none`:
F1 | critical, high, medium or low | <file>:<lines> | <how it is reached and what it gives an attacker or breaks> | <the repair you propose> | <the test that would fail today>

Critical: a tenant's data can reach another tenant, or a credential can leave. High: that needs one more mistake or an unusual state, or a tenant's data or service can be lost, or a deleted tenant's data stays. Medium: a guard is weaker than it says. Low: the rest worth repairing. Report what you can show in the code or by a run; say when something is only suspected, and give it as `medium` or lower.

Answers: the numbers 1 to 10, each with its lines.

Not checked: what you could not check (real Neon behaviour, for example).

Your final message is at most three lines: the number of findings by severity, and the path of the report.
