Verify: not run in full. This step changes documents only and the brief's "Out of scope" excludes it; the three checks of "Done when" ran instead, after the last correction, and passed (below).

This first line is neither "No changes needed." nor "Verify: exit 0": both would be untrue here. The gate's check of a review knows no third form, so the coordinator has to accept this one by hand.

## What ran, on the corrected tree

| Command | Exit | Last line |
| --- | --- | --- |
| `node autobuild/steps/ts6b-checks.mjs docs` | 0 | `ts6b docs: ok, the lines of Q30.32 are there, no line was changed` |
| `node tools/checks/report.mjs` | 0 | `report: ok` |
| `node tools/verify.mjs --only check` | 0 | `verify: ok in 150.3 s` |

No suite, KPI or browser test ran. Every sentence was compared by reading the code. Only lines this step had added were corrected (compared with the step's diff), and one line was added to docs/DECISIONS.md. Nothing is committed.

## Found and corrected

Medium, all in docs/RUNBOOK.md:

1. **Taking a disabled database back into use: wrong order.** `pnpm db:logs switch` stood before `set --state active`. The switch leaves a `disabled` database out (`migratorDatabaseIds`), so it would have done nothing for that database. Now: migrate, `active` and closed, switch, `pnpm db:logs status` shows `v2`, then tenants. The reason is in docs/DECISIONS.md.
2. **Retire and remove: two sentences contradicted each other.** A creation that stopped during its migrations was to be disabled, and also to be finished first; `db:create` refuses the id once it is disabled. Now it says what finishes it in each state. The rule for a missing migrator credential was also too broad: a creation that stopped before its credentials were stored is looked at as the owner.
3. **The queue's credential.** The step needed an address with a password that nobody was shown. Now the owner sets a new one first, for both ways. Also added: the ring must be in the shell for `set-credential` and for the gate, and the step falls away when `db:create` had the ring.
4. **Where `DATABASE_SECRET_KEYS` must be before a tenant comes.** The GitHub secret (without it the next release stops), the copy job, the daily `pnpm db:parts` and the project `workspace` were missing.

Low:

5. RUNBOOK, `pnpm db:online` without the keys: "starts nothing" is true only for the steps that visit every database; the others end with an error at a tenant of such a database.
6. RUNBOOK, `database_not_reached`: also said of a database without a pending table. Only `--generated` exits 1; a release logs it.
7. RUNBOOK, release with a standby: which commit and which variables the hand run needs.
8. RUNBOOK, a database without its id: the way on for one that was lost and made anew.
9. RUNBOOK, links after a restore: at another host the other stored credentials name the old host too.
10. ARCHITECTURE: `--target regions` reaches `na1` through the sealed credential only with `--all`.
11. ARCHITECTURE, `migrationTargets`: a `preparing` row without a migrator credential and without a tenant is left out.
12. HOWTO: opening logs in with every stored credential, not `client` and `admin` only.
13. THREAT_MODEL TS6B-4 and TS6B-10: the remaining risks were inexact. For TS6B-10, `retired` binds the migrator role only until it clears `removed_ref`.
14. BUILD_REPORT, suites outside the acceptance run: 67.1 s and 100.5 s are the slowest runs, of 30 December. The readings of 31 December (61.3 s and 94.9 s) now stand beside them.

The added lines hold no address with a password, no key value and no name of an AI model. The files and tests they name exist.

## Mistakes in paths this step may not change

- `autobuild/steps/TS6BS16a.md` names `pnpm db:logs switch` without saying that the database must be `active` first (point 1).
- `tools/db/create.mjs`: its last line still says "only with track TS6C" (finding TS6B-F44). The runbook says that this is out of date.
- `autobuild/steps/ts6b-checks.mjs`, `report`: no accepted first line for a corrected step that changes documents only.

## Not verified

- No command of the runbook was run, and nothing was tried at a real Neon project, Amazon RDS or the hosted database.
- The builder's KPI and suite readings were compared with the reports and `docs/acceptance/suites.json`, not measured again; not every row of the suites table was compared.
- `autobuild/state.json` was already changed before this review and was left alone.
