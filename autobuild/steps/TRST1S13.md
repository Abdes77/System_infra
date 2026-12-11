# TRST1S13 · Documents: runbook, architecture, how-to, threat model, build report

## Outcome

The people who run and extend the product can find how the restore works and how to use it
(Q38.20). Every fact comes from the code as built (read it; the design may differ in details),
and every document gets added sections or lines only: what other tracks wrote is never
rewritten (`autobuild/CHAIN.md` rule 4).

- `docs/RUNBOOK.md`, new section `## Restore one tenant to a past moment`: switch the feature
  on for that tenant (`overrides.setFeature`), preview (`tenantRestore.preview` or
  `pnpm tenant:restore preview ...`), read the report (rows per table that go, come back and stay;
  records per type; events set aside; access changes; missing files; refusals and what each
  code means), start (typed subdomain, `restoreRemovedAccess`, `confirmAccessChanges`), follow
  and cancel before the swap, the command when the job cannot finish
  (`pnpm tenant:restore resume --run <id> --staff <email>` after `needs_command`), undo by a second run to the
  report's `undoAt`, what is and is not restored (design 2.4, 2.8, 2.9: platform rows, files'
  bytes, outbox), everyone of the tenant signed out, the Neon history window (`at_too_old`),
  `RESTORE_SOURCE` and `pnpm tenant:restore sweep`.
- `docs/ARCHITECTURE.md`: in section 13 a subsection "Restore one tenant (track TRST1)":
  components and files, the phases and states, the stage and the swap, `RestoreSource` (`none`,
  `fake`, `neon`), `snapshotTenantDb`, the job `staff.tenant_restore.run` and `needs_command`, the
  permission `tenants.restore`, the feature `tenant_restore`, `TENANT_TABLES` and
  `RESTORE_OUTSIDE`, the procedures, the built-in replay step `config.republish` (configuration
  version numbers never go back); in section 3 lines for `platform.tenant_restore_runs`,
  `tenant.restore_stage` and the three `tenant_fn` functions; section 18 may get lines for
  `RESTORE_SOURCE`, `NEON_PROJECT_ID`, `NEON_API_URL`, `NEON_API_KEY`.
- `docs/HOWTO.md`: there is no section "Add a tenant table" yet; add `## Add a tenant table`
  (its restore kind in `TENANT_TABLES` and how to pick it, design 2.4's rule; its row factory;
  `pnpm test packages/db/test/tenant-tables.test.ts`) and `## Add a table that names a tenant
  outside schema tenant` (its `RESTORE_OUTSIDE` entry with a treatment and reason;
  `pnpm test packages/server-admin/test/restore/outside.test.ts`); you may add one line to
  "Add a migration" pointing to the first.
- `docs/THREAT_MODEL.md`: a section on the restore: each threat of design section 5 (another
  tenant touched, the audit log emptied, a snapshot URL or key leaked, access widened, an erased
  person back, a restore without permission or feature) with the control and the test that
  proves it (`other-tenants.test.ts`, `packages/server/test/isolation/tenant-restore.test.ts`,
  `functions.test.ts`, `auth.test.ts`, `procedures.test.ts`).
- `docs/BUILD_REPORT.md`: `## Final build, track TRST1`, as the other tracks' sections: steps,
  KPI rows (KR1 to KR4, K1, K2, K3, K4, K5, K6, K7, browser suite) with the readings of
  `autobuild/reports/TRST1S12ab.md` (with its `Split:` result as information, and the verify time
  of `TRST1S12aa.md`), the frozen clauses changed, what is not verified (the Neon
  live check, `docs/HUMAN_TODO.md` 12.TRST1-1), the independent reviews done on Opus.
- `docs/HUMAN_TODO.md`: no change (TRST1S11a aligned item 12.TRST1-1 with what was built).
- Your report also carries, for the chain session to copy into the trunk:
  - the row for `autobuild/UI_DEFERRED.md` ("Screens deferred until the owner's mockups") of the
    spec's section "Screens for later", with the procedure names as built
    (`tenantRestore.preview`, `.start`, `.cancel`, `.get`, `.list`, `overrides.get`,
    `overrides.setFeature`), prefixed `UI_DEFERRED:`;
  - the `FABLE_OWED` lines of TRST1S01, TRST1S03, TRST1S04, TRST1S06, TRST1S07, TRST1S08,
    TRST1S09, TRST1S10 and TRST1S12 in the trunk's format (track, step, why, where), one line
    each, prefixed `FABLE_OWED:`.

## Read

- `docs/design/part-38.md` sections 1, 2, 4, 5, 7
- `autobuild/SPEC.md` sections "What changes for people using the app", "Screens for later"
- `autobuild/reports/TRST1S11a.md`, `TRST1S11b.md`, `TRST1S12.md`, `TRST1S12aa.md`, `TRST1S12ab.md`
- `docs/ARCHITECTURE.md` section 13 (headings) and section 3 (headings), `docs/RUNBOOK.md`
  headings, `docs/HOWTO.md` "Add a migration", `docs/BUILD_REPORT.md` "## Final build, track TFX1"
  (the shape), `docs/THREAT_MODEL.md` headings, `autobuild/UI_DEFERRED.md`, `autobuild/FABLE_OWED.md`
- the code files named above where a fact is needed

## Owns

- `docs/RUNBOOK.md`, `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/THREAT_MODEL.md`,
  `docs/BUILD_REPORT.md` (added sections and lines only), `docs/DECISIONS.md` (lines appended)

## Do not change

- Any code, test, tool, `package.json`, `.env.example`, frozen file, `docs/acceptance`,
  `docs/KPI_LOG.md`, `autobuild/kpi.json`.

## Done when

- `pnpm verify` exits 0
- no line of `docs/` except `docs/contracts`, `docs/acceptance` and `docs/HUMAN_TODO.md` was
  removed or changed since the track started (the check compares with the plan commit)
- `node tools/checks/report.mjs --extras && node tools/checks/owner-docs.mjs && node tools/checks/findings.mjs --schema` pass
- the sections named above exist with the names the checks look for (`tenant:restore resume`,
  `undoAt`, `TENANT_TABLES`, `RESTORE_OUTSIDE`, `tenant_restore_runs`, `restore_stage`,
  `restore_swap`, `snapshotTenantDb`, `RestoreSource`, `staff.tenant_restore.run`,
  `tenants.restore`, `tenant_restore`, `needs_command`, `config.republish`, `other-tenants.test.ts`, `KR1`)
- the report holds the `UI_DEFERRED:` row and the `FABLE_OWED:` lines

## Out of scope

- Changing what other tracks wrote; any code.
