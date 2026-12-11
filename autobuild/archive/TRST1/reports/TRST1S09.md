STATUS: DONE

Done when:
- `pnpm verify` exits 0: `verify: ok`, 672 test files and 25454 tests passed (exit 0). Two earlier runs failed only on `packages/server/test/security/F-14-logo-only.test.ts` (a 5-second timeout; it passes alone), the same unrelated failure as in `autobuild/reports/TRST1S06.review.md`. The cause was `erp_test` having grown to 154 MB. I dropped it, ran `pnpm db:setup` and `pnpm db:migrate --target test`, and verify then passed. No test was changed for this.
- `pnpm test tools/tenant-restore`: 1 file, 23 tests passed.
- `package.json` has `"tenant:restore": "tsx tools/tenant-restore/cli.ts"`. One test spawns `pnpm tenant:restore`: `list --tenant <id>` exits 0 and `bogus` exits 1 with `tenant:restore: usage` on standard error.
- `pnpm check:auth-imports` ok (756 files) and `pnpm check:db-access` ok (1654 files).
- After the tests there is no `erp_rstcap_...` or `erp_rstrun_...` database: the count in `pg_database` is 0. The test's `afterAll` also checks that both of its tags (`cli-restore`, `cli-restore-cap`) have no capture or run copy left.
- The `- TRST1S09:` line is in `docs/DECISIONS.md`.

What was built:
- `tools/tenant-restore/cli.ts`: `main(argv, deps)` returns the exit code. Sub-commands are as in design 4.5, with `--staff` added to `resume` and `cancel`.
  - It sets its environment first with `rebuildEnv` of `tools/jobs/rebuild.ts`: the `--target` URLs, and `TENANT_TX_LIMIT_MS=0` unless set. It works as the admin role.
  - `preview`, `start`, `resume` and `cancel` check the staff member (unknown, disabled, or without `tenants.restore`), then `assertRestoreFeature`, then write the `staffAudit` row (`tenantRestore.preview`, `.start`, `.resume`, `.cancel`, detail `via: 'command'`), then call `requestRun`, `advanceRun` or `cancelRun` with `via` `command`.
  - `preview`, `start` and `resume` run `advanceRun` to the end in this process, with a lease owner from `newId()` and `budgetMs: 0`. This is one step per call, so every phase is seen. They print `tenant:restore <id>: phase <state>` on each change and end with `tenant:restore <id>: <state> ...` (counts only).
  - `status`, `list` and `sweep` (24 hours ago) work as specified. `capture` calls `captureFakeSnapshot` for the tag `default` and is refused with `source_not_fake` unless the source is fake.
  - Exit is 0 when the run ends `done` or the sub-command succeeded, otherwise 1 with `tenant:restore: <code>` on standard error. Errors print by code only (`failureCode`), never by message.
- `packages/server-admin/src/auth/command-staff.ts` adds `findStaffByEmail` (exported from `auth/index.ts`). It is the only place that names `staff."user"` for this command. Permissions come from `tableRolePermissions()` of `staff-roles.ts`, with the role cache cleared on each call.
- `tools/tenant-restore/test/cli.test.ts` covers, in process with the fake source:
  - usage cases (10);
  - unknown, disabled and `support` staff refused on each of the four sub-commands, with no audit row and no run written;
  - feature off refused on each of the four, before any audit row;
  - preview to done, a wrong confirm subdomain refused, start to done, status and list;
  - a start over `TENANT_TX_LIMIT_MS=300` that stops in `needs_command`, then `resume` to done with the command's own `TENANT_TX_LIMIT_MS=0`;
  - cancel, a cancel of a finished run refused, and a resume of a cancelled run (exit 1);
  - the audit rows with `via: command`;
  - nothing printed holds a URL, a password or the reason;
  - capture and sweep.

Existing code (rule 14): argument parsing uses `node:util` `parseArgs` with `strict: true`, so no dependency was added. No other search applies, since this is platform-specific glue.

Deviations:
- `resume` and `cancel` take `--staff` (recorded in `docs/DECISIONS.md`, as the brief asks).
- `main(argv, deps)` takes an optional `deps` with `source`, `captureTag` and `io` so tests can run it in process with a source of their own tag. Run from the shell it uses `restoreSource()` and `console`.
- `tools/**` cannot resolve `@erp/*` package names (the root has no such link), so `cli.ts` and the test import `packages/db/src/*.ts` by relative path, as `tools/jobs/rebuild.ts` does.
- The audit row comes before the engine call, so a request the engine then refuses (for example `subdomain_mismatch`) still leaves its row. The brief's order requires this.
- A phase is shown once per change of state, not once per engine step.
- No engine change was needed.

Skipped: none. No live check applies, so `docs/HUMAN_TODO.md` has no new entry.

UI_DEFERRED: none. This step builds no screen.

Fable owed: | TRST1 | TRST1S09 | second look at the independent permissions review of pnpm tenant:restore (staff, permission and feature on preview, start, resume, cancel) (done on Opus at high) | git log --oneline --grep '^TRST1S09' |
