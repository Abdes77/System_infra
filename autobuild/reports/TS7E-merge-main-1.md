STATUS: BLOCKED
# main (8a8fd3a7b) merged into TS7E

The merge is made, typechecks, and passed its independent review (`TS7E-merge-main-1.review.md`). Everything proven by parts is green. What is missing is a full `pnpm verify` with exit 0: the one that ran to its end was red on six tests, all by time. Not pushed.

Commits: `1e510a2c6` the merge (df2c69e72 with 8a8fd3a7b, base b069e2035); `49632d1a5` the record line of `tenancy.md`; `80e664de5` the acceptance list, finding TS7E-F6, the review; `fb1edec91` one slow test case in three.

## Conflicts
| File | Resolution |
| --- | --- |
| FINDINGS, DECISIONS, RUNBOOK, KPI_LOG | the added lines of both sides, main's first; compared by a count of every line, none lost. TS7E-F3 and TS7E-F4 are marked closed: main repaired both |
| docs/DECISIONS.md, one old record line | main's T15K merge line of `tenancy.md` names the same parent (3c8c2417) as this track's, so ours (d99ee7a6) became a change record with TS7BS12's review, as the merge before did. The merged file has its merge line (6b2ee369) |
| autobuild/kpi.json | main's, whole |
| docs/acceptance/suites.json | every entry of main, those git had joined silently too; nine entries only this branch has stay |
| packages/server/test/inbox/ai/kpi.test.ts | main's, whole |
| tools/contract-frozen.json | `pnpm contract:record` |
| `schema/platform.ts`, `restore/outside.ts`, `isolation-inputs/platform-api.ts`, `isolation/client-functions.test.ts`, `platform-api.test.ts`, `world.ts` | both sides: main's shelf of import profiles, this branch's region tables and functions |
| `middleware/procedure-errors.ts` | the code joined by itself (`WrongRegionError`, then main's `isWriteHeldUp`); the comment says both |
| tools/dev/stack.mjs | TS7B's process group, and main's `secretsEnv` for every process and step. `secrets-env.test.ts` looked for the text of main's own `spawn`: it now asks the same of the group's one `start`, and that `processes.mjs` hands on the environment as given |

## Silent joins judged
By reading the difference of main since b069e2035:
- No new client pool, `getTenantDb` in `packages/server/src`, loop over tenants or databases, sign-in, hand-off, open route or cron job. `region-sweeps`: exit 0, 824 files.
- Main's platform migrations 4030 to 4034 change no function that `tenant_runtime`, `billing_state`, `resolve_host` or the session read use, and add no column to a marked table. `3120_region_sync.sql` is unchanged; `triggers.test.ts` passes on the joined catalog.
- Main's `deleteTenant` (locks the tenant's row first, then leaves the shelf) stands behind the refusal `other_region`; the marks take no lock on the tenant.
- The shelf lies in the control plane only: finding TS7E-F6, for TIMPL1 and TS7ES07.

## Acceptance limits
Main changed none. At least 1.5 times the slowest recorded run again (slowest in brackets): access-delegation 62 to 73 (48.1), egress:attacks 22 to 25 (16.6), records:index-plan 76 to 91 (60.1), logs:slow 30 to 42 (27.8), test:replica 52 to 95 (62.8), hosting 40 to 43 (28.6), standby 120 to 150 (99.9), rehearse:standby 112 to 116 (77). The other seven lowered suites had enough.

**The core list passed its cap**: 12,660 of 12,600 s. By the hand-over's item 2 one suite stands outside it, as an extra with its command and reading: main's `check:selftest` (70 s). `pnpm check` runs all of it, and `verify`, in the core list, runs `pnpm check`. First it was `regions-guard`; the review asked for it back. Core 12,590 s, all 15,915 of 16,200 s. `accept.test.ts` names the extra's step.

`kpi:k1` was not lowered by this branch and stays at TS7B's 360 s; 1.5 times its slowest pass (257.4) would be 386 s.

## Commands
| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install`, `db:setup`, `db:migrate` (`erp_test` dropped first) | 0 each | 8 files applied, later 0 |
| `verify.mjs --only typecheck`, `--only lint` | 0, 0 | |
| `verify.mjs --only check` | 1, 1, then 0 | red twice on the record lines of `tenancy.md`, repaired |
| `frozen.mjs --reviewed` | 0 | 54 files |
| `pnpm test`: regions of db, server, tools and jobs, tools/dev, tools/accept, server-admin's region, restore-outside and export-delete tests | 0 | 36 files, 505 passed |
| `pnpm test packages/server/test/isolation` | 0 | 77 files, 3,996 passed |
| `pnpm test:contract` over every `test/contract` folder, all of packages/db, and the areas of the joined files | 0 | 458 files, 10,480 passed |
| full `pnpm verify` on 80e664de5, nothing beside it | **1** | 5,791 s; 114,563 passed, **6 failed**, 63 skipped; typecheck, lint, check ok |
| the five files of those six tests, once, in one run of their own (working tree of fb1edec91) | 0 | 191 passed, 57 s |
| second full `pnpm verify`, on fb1edec91 | none | stopped by the coordinator after 494 s; no failure up to then; typecheck, lint, check ok |

`pnpm test:contract` without a path was not run by itself: no contract test is pending, so it runs the same files as `pnpm test` in verify.

### The six red tests, all by time
| Test | Time | Limit |
| --- | --- | --- |
| ads-wire-microsoft `report-file.test.ts`, "is left while unpacking: a zip" | 5,861 ms | 5 s |
| the same, "a GZip" | 6,386 ms | 5 s |
| server `permissions/harden-t12d.test.ts`, "cannot strip or raise anybody ..." | 5,203 ms | 5 s |
| inbox-widget-client `attacks.test.ts`, "attack-storage: only the token is ever stored" | 5,003 ms | 5 s |
| intake `profile-edge.test.ts`, "50 tables of 500 columns ..." | 10,392 ms | its own 10 s |
| server-admin `export-delete.test.ts`, "refuses to export or delete a tenant another region serves ..." | 5,006 ms | 5 s |

The last is this branch's own test (4,184, 4,755 and 4,981 ms in earlier full runs). It did five things in one case and is three cases now, with every assertion kept and no limit changed. The first five are in files this branch does not touch. That load is the cause is likely, not proven: a fixed loop of 1,000 million additions took 1,220 to 1,248 ms here with nothing running, against 511 to 991 ms in the keeper's table. Logs: `/tmp/claude-0/s/573586530853/scratchpad/merge-main/`.

## Unproven
- A full verify with exit 0 on the present code.
- `test:e2e`, `test:a11y`, every KPI (`kpi.json` holds main's readings, not the merged tree's) and every acceptance suite through `accept:run`, so the new limits and `standby`, whose reading here is still the red one of 24 December.

## For an independent reviewer
- After the review: the three cases of `export-delete.test.ts` (fb1edec91), and `check:selftest` as the extra.
- For TS7ES12: 10 s are left in the core list, not the 61 s its brief was written for, so `regions-guard` cannot grow without another suite making room.

Deviations: one old line of `docs/DECISIONS.md` rewritten (above). Skipped: none.
