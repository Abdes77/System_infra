# TRST1S09 review: Command pnpm tenant:restore

Reviewed: git diff 2903702..dd9ec34 (tools/tenant-restore/cli.ts, tools/tenant-restore/test/cli.test.ts,
packages/server-admin/src/auth/command-staff.ts, auth/index.ts, package.json, docs/DECISIONS.md, the report),
against the brief, design part-38 sections 2.14 and 4.5, the engine (`requestRun`, `advanceRun`, `cancelRun`),
`assertRestoreFeature`, `staffAudit`, `tableRolePermissions`, the API procedures of TRST1S08 and the fake source.

## Problems found

1. **Vacuous test assertion (low, honest tests).** The `afterAll` of `tools/tenant-restore/test/cli.test.ts`
   filtered the `erp_rstcap_`/`erp_rstrun_` databases left in `pg_database` by `name.includes('cli_restore')`.
   Those names never contain the caller tag (they are `erp_rstcap_<ms>_<db tag>` and
   `erp_rstrun_<12 hex of run id>_<db tag>`), so the assertion could never fail. The real check was only
   `kit.leftovers()`, which reads the tag's registry, not `pg_database`.
   Change: the hook now records the file's capture names before the clean-up. It also builds the run-copy
   prefixes from every run of the file's four tenants. It then asserts that no such database is left in
   `pg_database`, and that at least one capture was recorded, so the check is not empty. This makes the
   "Done when" item about leftover databases a real test. No assertion was loosened.

2. **Per-step overhead of `drive` (low, note only, not changed).** `drive` calls `advanceRun` with
   `budgetMs: 0`, one step per call, so each phase change can be printed. Each call claims the lease again
   and, past the snapshot phase, calls the source's `reopen` again. On Neon that is one endpoint API call per
   staging page. This is correct, but slow for a large tenant. Keep it in mind for the TRST1S11b rehearsal.
   The design requires one line per phase, so I left it as it is.

## Checked, no change needed

- **Staff, permission and feature on every sub-command that changes a tenant.** `preview`, `start`, `resume`
  and `cancel` each check, in this order:
  - `findStaffByEmail`: unknown gives `staff_unknown`; `banned` gives `staff_disabled`, the same test as
    `auth/session.ts`.
  - `tenants.restore` through `tableRolePermissions()`, with the cache cleared. `owner` holds every
    permission; a null role or a role without the permission gives `staff_forbidden`.
  - `assertRestoreFeature` of the run's tenant (for `start`, the tenant of the dry run, as the API does).

  Then each writes `staffAudit` (`tenantRestore.preview|start|resume|cancel`, detail `via: 'command'`, the same
  request id as the engine's tenant entry), then calls the engine with `via: 'command'`. `status`, `list`,
  `sweep` and `capture` change no tenant. `sweep` drops only snapshots older than 24 hours; `capture` refuses a
  source that is not fake.
- **Staff SQL location.** Only `packages/server-admin/src/auth/command-staff.ts` holds staff SQL.
  `check:auth-imports` and `check:db-access` pass. Emails are kept unique case-insensitively by
  `staffEmailTaken`, so the `lower(btrim())` lookup is unambiguous.
- **Engine use.** No job event is written for command runs, so the job does not race the command. The lease
  handling in `drive` is correct for every case: `needs_command` stops with exit 1; another owner's live lease
  gives `run_busy`; a cancel during the run ends `cancelled`, exit 1; a refusal past the swap gives its code.
  The command reads `TENANT_TX_LIMIT_MS` at call time, and `rebuildEnv` sets it to 0 before any connection
  opens.
- **Nothing printed leaks.** Errors are shown as `failureCode` codes only, and unknown errors as `internal`.
  `status` and `list` print no reason. Totals come from `reportTotals`, which holds counts only.
- **Exit codes.** Exit is 0 for `done` and for a sub-command that succeeded, otherwise 1 with
  `tenant:restore: <code>`. Usage errors use `parseArgs` in strict mode and also refuse stray arguments,
  options of other sub-commands and an unknown target.
- **Tests cover every item of the brief:** usage; unknown, disabled and support staff refused on all four
  sub-commands, with no audit row and no run; feature off before any audit row; preview and start to done;
  `needs_command` then `resume`; cancel; status and list; audit rows with `via: command`; no leak in output;
  capture and sweep; one spawned `pnpm tenant:restore`.
- **`docs/DECISIONS.md` line.** The `- TRST1S09:` line is appended. The report has the `Fable owed:` line.
- **Frozen files and copies.** No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`)
  changed. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
- **Engine.** Unchanged.

## Commands run

- `pnpm test tools/tenant-restore`: 23 passed (before and after the fix).
- `pnpm check:auth-imports`: ok. `pnpm check:db-access`: ok. Biome on `tools/tenant-restore`: clean.
- `pnpm verify`: `verify: ok`, 672 files and 25454 tests passed, exit 0.
- Leftover `erp_rstcap_%` / `erp_rstrun_%` databases after the tests: 0.
