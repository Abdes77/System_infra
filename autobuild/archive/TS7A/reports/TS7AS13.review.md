# TS7AS13: review

Four problems fixed in the documents, all as added lines, because the step's own check allows no removed line in `docs`. No code, test, check or tool changed. No frozen contract file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## The switch back, tried

I ran "Switch back to the first region" in its order and with its variables on private pairs (`tools/standby/pg-local.mjs`): set-up, demo data, primary killed, disaster switch, old primary back, then the section. Every command was the real `pnpm` command, except that `standby:switch` ran through a small wrapper outside the repository that answers the health check. Hosting was `--driver manual`; `jobs:rebuild` and `feed:reset` ran for real.

| Case | Result |
| --- | --- |
| no migration in between, one database | works as the builder wrote it, up to finding 1 |
| `main` gained a migration (seed rows, new column, new tables), one database, and `platform` and `main` apart | `standby:init --rebuild` refuses and names the files; `STANDBY_URLS= pnpm db:migrate` with the variables of before the swap migrates the old primary, which stays fenced; `init --rebuild` then streams |
| a further migration once the pair streams again | `standby:migrate` with the swapped variables works |
| a new, empty database instead of the old primary (both layouts) | `standby:migrate`, then `standby:init`: streams. Not taken on to the switch back |
| a planned switch given up after the fence, and after `detach` | the `grant connect` opens the old primary; `init --rebuild` streams |

After each rebuild on the old primary, and at the end of each full round trip, every copied table was equal on both sides (row counts and digests). The tool can do the whole way back; no limit of the tool had to be written down. `standby:migrate` does refuse a cleaned old primary, as the builder said, and its hand steps for that case work.

## Found and fixed

1. **Serious: the end of the switch back was in the wrong order.** Step 6 gave GitHub its secrets back and switched the deployment on before step 7 rebuilt the second region. Until that rebuild `standby:migrate` exits 1 with the original variables and with the swapped ones, so the job `migrate` would fail and nothing would be deployed. RUNBOOK now gives the order before step 6.
2. **Serious: the SQL example in HOWTO "Add a migration" fills nothing on a tenant table.** Forced row security hides every row from `erp_migrator` in a migration. Tried on `tenant.records_v2`: 0 of 270 rows filled on both sides, no error. An update tenant by tenant on the primary, as an online step does it, filled 270 of 270 on both sides. HOWTO and RUNBOOK "Run migrations and online steps" now say so.
3. **Medium: gaps in "Switch back to the first region".** Added: the exact command for a missing migration, and when not to use it (a switch of some pairs only); that the hint in `standby:init`'s message does not apply there; what to do when the old primary never returns; that `APP_DOMAIN` and `VERCEL_*` are needed again; what was tried and what was not.
4. **Medium: "Switch to the standby (lost region)".**
   - A state file left by a finished switch refuses the next one, the plan too. This was said for the switch back only.
   - Giving a switch up: open the old primary first, then rebuild. The text had the long rebuild first, with the application down. It is possible only until `open` has run; after that `standby:init` refuses (tried).

`docs/DECISIONS.md` has three new lines for this.

## Left as it is

- **`pnpm check:migrations`** still advises "update every row", also for a tenant table. Changing the message is code, so it is for a later step.
- **Older lines beside the corrections stay**, for example step 6 with its old order, because of the check on removed lines. A later step may merge them.

## Not tried

The steps in GitHub, at Vercel, on the job workers, the watcher and the nightly copy; any hosted database; a switch of some pairs only (`--names`).

## Checked without a finding

- Commands, flags, variables, states and log events in the runbook against `tools/standby/*.mjs` and `ci.yml`.
- The restored-copy statement against its DECISIONS line.
- The BUILD_REPORT readings against `TS7AS12.md`, and the Fable lines against `autobuild/FABLE_OWED.md`.
- The ids `9.TS7A-3` to `9.TS7A-9`, and that no credential or real address is in the added text.

## Commands

- `pnpm verify`: exit 0 in 1,076.7 s, 59,619 passed, 48 skipped.
- Every check of TS7AS13 in `autobuild/plan.json`, `pnpm check` included: all pass. `git diff --numstat HEAD -- docs .env.example` shows no removed line.
- No private cluster is left. The main PostgreSQL cluster was already running and was left running.
