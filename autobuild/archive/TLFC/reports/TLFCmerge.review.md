VERDICT: PASS

Review of the merge of main `fe0b917db` into track TLFC (`dac0fdf77`) and of the commit after it (`037e2b745`). PASS holds with the two repairs below, which are in the working tree and not committed. Without them `pnpm verify` is red.

## Findings

1. **High, repaired.** `packages/db/test/registry/grants.test.ts` (new on main) wants every `erp_*` login role except the migrator and `erp_dispatch` to run `platform_api.databases_list` and `database_endpoint`. TLFC adds the login role `erp_finder_import`, so the test was red. The right repair is not a grant: `docs/contracts/tenancy.md` 1.10 gives the role three functions and nothing else. The test now names the role beside `erp_dispatch`, and holds that both roles exist and that neither may run either function. Any other new role still fails. It narrows what main's test asked of one role, so whoever commits it should know that. Line in `docs/DECISIONS.md`.
2. **Medium, repaired.** `packages/server-admin/test/lifecycle/alert-rules.test.ts` (new on main) counts the rules of the fleet tick: 10. With the canary of TLFC there are 11 (five of T11D, the canary, five of T11F). The number is corrected and stays exact. Line in `docs/DECISIONS.md`.
3. **Low, open.** `packages/db/test/isolation-probe.test.ts`, `SETUP_ROLES`: "the app roles `pnpm db:setup` makes" are four there and five now. The file passes; `finder-import-role.test.ts` covers the fifth role.

## 1. Both sides kept

A script compared, for each of the 48 files both sides changed, the count of every line in the merge base, `d419448e3`, `fe0b917db` and HEAD. I read every difference, and the diff against main of the code, test, contract and list files.

- No line of either side is lost without a reason. What differs: sentences and headings joined (`roles.ts`, the group list of the contract test, `staff-roles.test.ts`, `OPEN_QUESTIONS.md`), the text of the second commit, and the hash of `tenancy.md` with its CONTRACT line for the merge.
- `autobuild/kpi.json` and `docs/acceptance/suites.json`: where both had a reading, main's stands. In `suites.json` one of the track's was newer (24 December 03:49 against 23 December 09:26). No entry of either side is missing from `kpi.json`; the runs after this review write new readings.
- The lock file only gains lines (96): DuckDB and `@erp/einvoice`. No JSON file changed against main has a key twice.

## 2. The two sides together

- Permissions: 3901 and 4302 each add only their own names; `support` ends at version 5, `owner` at 4, and the rows equal `STAFF_ROLES`.
- Open questions: counted by hand, 48. The runbook says six rules for the fleet's own list, which is right for `FLEET_RULES`; the tick runs eleven with those of the data lifecycle.
- The procedures of the finder are in the contract, the implementation, the audit list, the gate's list and the list of `no-record-data`.
- All 40 checks of `pnpm check` pass, main's new ones among them.

## 3. Isolation

`world.ts` and `whole.ts` equal main's byte for byte (`cmp`). The four tables of 3900 to 3902 (`finder_catalogues`, `finder_changes`, `finder_identity`, `finder_removals`) have no column `tenant_id`, `organization_id`, `reference_id` or `active_organization_id`: read from the SQL and from the catalog of the test database.

## 4. The guard of the workflows

Not looser than main's: one name more on the list, no rule, case or literal of `ci.yml` and `generated-migrations.yml` removed, and the two shared rules now cover three files. The parser is unchanged. The copy equals the workflow, the literal says what it does, and the three actions have the commits and version lines of `ci.yml`.

## 5. Run

- `pnpm test` of `packages/db`, `api-contract-admin`, `server-admin`, `i18n`, `tools` and, of `packages/server/test`, `isolation`, `finder`, `files` and `adapters`: 14,227 passed, 8 skipped, 1 failed (finding 2). It ran after the repair of finding 1.
- After both repairs, `pnpm test` of `apps/admin`, `packages/config`, `packages/jobs`, `packages/server/test`, `packages/db/test/registry`, `packages/server-admin/test/lifecycle`: 18,790 passed, 47 skipped, 0 failed.
- `verify.mjs --only typecheck` and `--only lint` after the repairs: ok. `--only check` before them: ok; `frozen`, `ci-workflow`, `pins`, `runbook` and `contract` again after them: ok.

Faults planted, each red and put back at once:

| Fault | Red in |
|---|---|
| 3901's grant left out | `staff-roles.test.ts` |
| 4302's grant left out | `staff-roles.test.ts` |
| `advertising.read` out of `STAFF_ROLES.support` | `staff-roles.test.ts`, `contract.test.ts` (6 cases) |
| `@duckdb/node-api` as `^2.0.1-r.1`, as `2.0.1`; `cmdk` with a suffix | check `pins` (three faults) |
| `finder.changes.list` out of the audit list | 6 cases |
| group `experiments`, group `finder` out of the contract | `contract.test.ts` (two faults) |
| a third unlisted workflow, without and with a copy | check `ci-workflow`; the copies test |
| a secret in the install step, in the workflow and in the copy | check `ci-workflow`; 4 cases |
| the finder's role out of the exceptions of finding 1 | `grants.test.ts` |
| the canary out of `FLEET_RULES` | 3 cases |

The two grants were left out in the test that replays the migrations, not in the SQL files: an applied migration that changes would disturb the shared test database.

## Not verified

- K1, K2, K4, the browser suite and the full `pnpm verify` were not run, as asked; nor the slow and replica tests. I did not look at why the 47 and 8 tests are skipped.
- `packages/records`, `packages/blocks`, `packages/ui` and the apps other than `apps/admin` were not run.
- Of the shared documents (architecture, build report, runbook, threat model, KPI log) I read only parts; the script compared them line by line.
- The workflow was not run on GitHub.
