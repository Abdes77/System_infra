# TRST1S09 · Command pnpm tenant:restore

## Outcome

Staff can run a restore from a terminal when the job cannot finish it (a swap longer than the
worker's transaction limit leaves the run in `needs_command`), and can preview, start, follow,
cancel and clean up without the admin app (design 2.14, 4.5).

- `tools/tenant-restore/cli.ts`, script `"tenant:restore": "tsx tools/tenant-restore/cli.ts"` in
  `package.json`. Sub-commands exactly as design 4.5:
  `preview --tenant <id> --at <ISO> --reason <text> --staff <email>`,
  `start --preview <run id> --confirm <subdomain> [--restore-removed-access] [--confirm-access-changes] --staff <email>`,
  `resume --run <id>`, `cancel --run <id>`, `status --run <id>`, `list [--tenant <id>]`,
  `sweep`, `capture --target <t>` (fake source only; calls `captureFakeSnapshot`), and
  `--target <t>` for the local targets as `tools/jobs/rebuild.ts` reads it (`targetFromArgs`,
  `commandEnv`).
- Before any connection it sets its own environment as `rebuildEnv` of `tools/jobs/rebuild.ts`
  does: the target's URLs, and `TENANT_TX_LIMIT_MS=0` unless set. It works as the admin role.
- `preview`, `start` and `cancel` check that the staff member exists, is not disabled and holds
  `tenants.restore` (through a function you add in `packages/server-admin/src/auth/`, the only
  place that may name `staff.` tables, reading permissions as `tableRolePermissions` of
  `packages/server-admin/src/staff-roles.ts` does), then the feature with `assertRestoreFeature`,
  then write the staff audit request row with `staffAudit` (action `tenantRestore.preview`,
  `.start` or `.cancel`, detail `via: 'command'`) and call `requestRun` / `cancelRun` with `via`
  `command`. `resume` checks the feature of the run's tenant.
- `preview`, `start` and `resume` run `advanceRun` to the end in this process (no job; a lease
  owner of its own), print one line per phase, and end with the line
  `tenant:restore <run id>: <state> ...` (counts only). `status` prints the run's state, phase and
  report totals; `list` one line per run; `sweep` calls the source's `sweep` for 24 hours ago (and
  drops old fake captures and copies).
- Exit 0 when the run ends `done` (also for a dry run) or the sub-command succeeded; 1 otherwise,
  with one line `tenant:restore: <code>` on standard error. Nothing printed holds a URL, a
  password, the reason of another run or a record value.

Tests in `tools/tenant-restore/test/cli.test.ts` (call the exported `main(argv)` or parse
function in process where you can; spawn `pnpm tenant:restore` once for the exit code):
unknown sub-command and missing or bad options (usage, exit 1); an unknown, a disabled and a
`support` staff member refused; feature off refused; preview on a fake capture exits 0 with the
last line; start after it exits 0; a run left in `needs_command` resumed to `done`; cancel;
status and list; the staff audit rows with `via: command`.

## Existing code first (builder rule 14)

Argument parsing is generic: use `node:util` `parseArgs` or the hand-written style of
`tools/jobs/rebuild.ts`; add no dependency. Write in the report what was used.

## Read

- `docs/design/part-38.md` sections 2.14, 4.5
- `tools/jobs/rebuild.ts` (environment, parsing, exit codes), `tools/staff/owner.mjs` lines 1-60
- `packages/server-admin/src/staff-roles.ts`, `packages/server-admin/src/auth/role-store.ts`
- `packages/server-admin/src/restore/engine.ts`, `feature.ts`, `source.ts`;
  `packages/server-admin/src/audit.ts` (`staffAudit`); `tools/tenant-restore/capture.ts`

## Owns

- `tools/tenant-restore/cli.ts`, `tools/tenant-restore/test/**`, `package.json` (one script)
- one staff lookup function in `packages/server-admin/src/auth/` (a new file or `users.ts`)

## Do not change

- `packages/db/test/restore/**`, `packages/db/test/tenant-tables.test.ts`,
  `packages/server-admin/test/restore/outside.test.ts`; frozen files; migrations.
- The engine's behaviour: if the command needs an engine change, say so in the report.

## Interfaces

- Consumes: `requestRun`, `advanceRun`, `cancelRun`, `RestoreError` (TRST1S05),
  `assertRestoreFeature` (TRST1S08), `restoreSource` (TRST1S03, TRST1S04), `captureFakeSnapshot`.
- Provides: `pnpm tenant:restore`, used by TRST1S11's tests and rehearsal and by `docs/RUNBOOK.md`.

## Done when

- `pnpm verify` exits 0
- `pnpm test tools/tenant-restore` passes
- `package.json` has `"tenant:restore"` running `tools/tenant-restore/cli.ts`
- `pnpm check:auth-imports && pnpm check:db-access` pass
- after the tests no `erp_rstcap_...` or `erp_rstrun_...` database is left

## Out of scope

- New engine behaviour; the rehearsal (TRST1S11); documents (TRST1S13).
