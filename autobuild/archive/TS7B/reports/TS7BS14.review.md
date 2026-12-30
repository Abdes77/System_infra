# TS7BS14 · review

Two problems found, both fixed. No frozen contract file changed, and nothing was copied from elsewhere.

## Problems

1. **`DATABASE_SECRET_KEYS` was not treated as a secret of the standby tools** (serious). This step asks the operator to keep that key ring in the shell during a switch.
   - `withoutSecrets` let it through, so the command line fallback passed it to `git`, `pnpm install` and `vercel build`, which run other people's code. The comment there says they get none of the switch's secrets.
   - `standbyCleaner` did not know it, so a line of an after-command that held a key would have been printed. The brief forbids that.
   - Changed: tools/standby/secrets.mjs counts it as a secret (the whole text and each key). It still reaches the after-commands, which need it.
   - Test: regions.test.ts, "DATABASE_SECRET_KEYS reaches the after-commands only: no build gets it, no line shows it".
2. **The `jobs:rebuild` command to run by hand kept tenant database URLs** (minor). It unset only the two plain names, while the automatic run drops the `_<ID>` forms too. Such a URL in the operator's shell, which may be of another role, would win over the registry's credential.
   - Changed: tools/standby/after-switch.mjs unsets every such name the shell holds. It prints names only, never a value.
   - Test: regions.test.ts, "the command to run by hand drops every tenant database the shell names".

tools/standby/secrets.mjs is not under the step's "Owns"; the fix belongs there. docs/DECISIONS.md has one added line on it.

## The brief's question: can this change make a switch stop, wait longer, or move the North American functions?

- Project variable unset, empty or blank: no. The calls, commands and stages equal those of a run without the target, but for the two lines that name it and `APP_REGION=eu` for the after-commands, as the brief asks.
- Project variable set, its new database missing: refused before stage 1, naming the variable.
- Both set, and the North American project fails in the stage `hosting` or `health`: the switch stops, as for any other target. In `hosting` the EU projects are redeployed by then, but the EU's `jobs:rebuild` and `feed:reset` wait for `--resume`. The error says to empty `VERCEL_CLIENT_NA_PROJECT_ID` and resume. Left as it is: the brief wants a set project treated like any target.
- Both set, and the extra `jobs:rebuild` for `na` fails or hangs: at most 120 seconds, then a line in the report.
- The functions stay in `iad1` through the API and the command line fallback, and the driver `manual` names `iad1`, whatever `STANDBY_HOSTING_REGION` says.

## Also checked

- Job `deploy`: the step is last, its `if:` can read the job's env, the gate does not ask for the secret, and the jobs `verify`, `e2e` and `migrate` are unchanged.
- ci-workflow.mjs: one block on job `deploy`; the region is read from `REGIONS.na`; only the five named fixtures were added.
- `standby:check`: `ca` counts for `na`; an unreachable primary is named once.
- `--resume` after the project variable was set or emptied between runs.
- hosting.test.ts changed only in the one case the brief names.

## Commands

- `pnpm test tools/standby/test tools/checks/test/ci-workflow tools/deploy`: exit 0, 392 passed. It covers regions, hosting, switch, roles and no-leak.
- `node tools/checks/ci-workflow.mjs`, `node tools/checks/deploy-config.mjs`, `pnpm check:selftest`: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- Not run: the full `pnpm verify` (the brief leaves it to the gate) and the slow standby tests on real clusters.

For THREAT_MODEL (replaces the last sentence of that line in TS7BS14.md): `DATABASE_SECRET_KEYS` is among the values the standby's cleaner removes, and the install and build of the command line fallback do not get it.
