STATUS: DONE

# TRST1S13 · Documents: runbook, architecture, how-to, threat model, build report

Every fact was read from the code as built (`packages/server-admin/src/restore/`, `tools/tenant-restore/cli.ts`, `packages/db/src/tenant-tables.ts`, the contract and the migrations), and each document got added sections or lines only.

## Done when

1. `pnpm verify` exits 0: `verify: ok`, `EXIT 0 761` (761 s, after the last document change; the docs change no code).
2. No line of `docs/` except `docs/contracts`, `docs/acceptance` and `docs/HUMAN_TODO.md` was removed or changed: `git diff docs | grep -c '^-[^-]'` prints `0` (only additions in `docs/RUNBOOK.md`, `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/THREAT_MODEL.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`). `docs/HUMAN_TODO.md` is untouched.
3. `node tools/checks/report.mjs --extras && node tools/checks/owner-docs.mjs && node tools/checks/findings.mjs --schema` exits 0: `report: ok`, `owner-docs ok: CLAUDE.md, docs/HOWTO.md and docs/RUNBOOK.md are complete`, `findings ok: docs/security/findings.json, docs/security/findings.lock.json and docs/THREAT_MODEL.md agree`.
4. The names exist (checked with `grep -F` over the five documents): `tenant:restore resume` (RUNBOOK, ARCHITECTURE, BUILD_REPORT), `undoAt` (RUNBOOK, ARCHITECTURE, THREAT_MODEL), `TENANT_TABLES`, `RESTORE_OUTSIDE`, `tenant_restore_runs`, `restore_stage`, `restore_swap`, `snapshotTenantDb`, `RestoreSource`, `staff.tenant_restore.run`, `tenants.restore`, `tenant_restore`, `needs_command`, `config.republish`, `other-tenants.test.ts`, `KR1`.
5. This report holds the `UI_DEFERRED:` row and the `FABLE_OWED:` lines (below).

## What was written

- `docs/RUNBOOK.md`: `## Restore one tenant to a past moment` (switch the feature on with `overrides.setFeature`; source and window, `at_too_old`; preview; reading the report; the refusal codes; start with the typed subdomain, `restoreRemovedAccess`, `confirmAccessChanges`; follow and cancel before the swap; `pnpm tenant:restore resume --run <id> --staff <email>` after `needs_command`; undo to `undoAt`; people signed out and device copies; what is and is not restored; `sweep`; the variables).
- `docs/ARCHITECTURE.md`: section 13 `### Restore one tenant (track TRST1)` (components, phases and states, stage and swap, `RestoreSource`, `snapshotTenantDb`, manifests, job, permission, feature, procedures, audit); in section 3 a paragraph for `platform.tenant_restore_runs` and one for `tenant.restore_stage` with the three `tenant_fn` functions; in section 18 a paragraph for `RESTORE_SOURCE`, `NEON_PROJECT_ID`, `NEON_API_URL`, `NEON_API_KEY`.
- `docs/HOWTO.md`: `## Add a tenant table`, `## Add a table that names a tenant outside schema tenant`, and one added line in "Add a migration" pointing to the first.
- `docs/THREAT_MODEL.md`: `## Restoring one tenant (track TRST1)`, six rows (tenant boundary, audit log and outbox, snapshot credential and URL, sign-in rows, erased persons, permission and feature) each with its control and proof tests, and the accepted residual risks. Every named test file was checked to exist.
- `docs/BUILD_REPORT.md`: `## Final build, track TRST1` (steps, KR1 to KR4 and K1 to K7 and browser-suite rows with the readings of `TRST1S12ab.md`, the `Split:` result as information, the verify time of `TRST1S12aa.md`, the frozen clauses changed, what is not verified, the reviews on Opus).
- `docs/DECISIONS.md`: one `TRST1S13` line appended.

Deviations:
- The threat-model rows sit in their own table in the new section, not in the boundary table: `findings.mjs` reads only the first table with the boundary columns, so I checked the proof files by hand (all exist). They could be moved into the boundary table later without other changes.
- The brief's refusal-code list for the runbook comes from the code as built (for example `access_review_required` is also raised at the real run's counting phase, TRST1S12); the owner of `tenants.restore` is "by definition" (not a row of `staff.roles`, TRST1S08).
- In the build report, `autobuild/kpi.json` and `docs/KPI_LOG.md` hold runs slightly different from the readings of `TRST1S12ab.md` (for example KR4 4.9 s, K5 4.09 s, K6 51.4 ms); I used the report's readings as the brief says and said so in the section.

Skipped: none. The Neon live check stays `docs/HUMAN_TODO.md` item 12.TRST1-1 (no change there).

Search (rule 14): none; documents only.

For the chain session to copy into the trunk:

UI_DEFERRED: | TRST1 | TRST1S07 (screen part) | Admin, tenant page, section "Restore to a past moment" (staff with `tenants.restore`): pick a time (UTC shown with the staff member's local time), a reason; start a preview; show the preview's report (rows per table that go, come back and stay; records per type; events set aside; access changes with user names from the tenant page's member list; missing files; refusals in plain words); start the real run with the typed subdomain and the two options (`restoreRemovedAccess`, `confirmAccessChanges`); progress by phase; cancel before the swap; the list of past runs with their undo point (`undoAt`); a switch for the feature `tenant_restore` on the tenant. Components in `packages/blocks-staff`, text from the catalog, logical directions | `tenantRestore.preview`, `tenantRestore.start`, `tenantRestore.cancel`, `tenantRestore.get`, `tenantRestore.list`, `overrides.get`, `overrides.setFeature` |

FABLE_OWED: | TRST1 | TRST1S01 | second look at the independent isolation review of the owner functions restore_stage_put, restore_stage_clear, restore_swap and the tenancy §1.4, §1.7, §2.5 change (done on Opus at high) | 4bae752, 0196847 |
FABLE_OWED: | TRST1 | TRST1S03 | second look at the independent review of the snapshot reads (admin credential, host rule) and the fake source's superuser copies (done on Opus at high) | 57acd0c, be96692 |
FABLE_OWED: | TRST1 | TRST1S04 | second look at the independent review of the Neon source (platform key, outside calls, branch clean-up) (done on Opus at high) | b204f4f, 8404356 |
FABLE_OWED: | TRST1 | TRST1S06 | second look at the independent isolation review of the stage and the swap (restore_swap call, applied-row check, config republish, outbox set-aside, replay hooks, pointers) (done on Opus at high) | e3544fe, b911bd7 |
FABLE_OWED: | TRST1 | TRST1S07 | second look at the independent sign-in review of auth/tenant-restore.ts (memberships narrowed, sessions ended, B untouched) (done on Opus at high) | bda93cf, e6c008b |
FABLE_OWED: | TRST1 | TRST1S08 | second look at the independent permissions review of the tenantRestore procedures, tenants.restore, the feature tenant_restore and the job staff.tenant_restore.run (done on Opus at high) | 4ebbf41, 2903702 |
FABLE_OWED: | TRST1 | TRST1S09 | second look at the independent permissions review of pnpm tenant:restore (staff, permission and feature on preview, start, resume, cancel) (done on Opus at high) | dd9ec34, 0e2a5fb |
FABLE_OWED: | TRST1 | TRST1S10 | second look at the independent isolation review of the restore's K1 cases and their fixes (done on Opus at high) | 62bb035, a0711f7 |
FABLE_OWED: | TRST1 | TRST1S12 | second look at the independent review of the whole track (isolation, sign-in, permissions; design section 5) and its fixes (request audit, access review at start, command feature check) (done on Opus at high) | 2eaca53, 8502161 |

(TRST1S05a's row, the read grant for `erp_admin` on `meta.schema_migrations` and `meta.online_steps`, is already in `autobuild/FABLE_OWED.md`; the brief did not list it.)
