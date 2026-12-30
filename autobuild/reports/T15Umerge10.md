STATUS: DONE

# T15U: merge of main 0a1f28e748 (bundles 15 and 16: TUP5, TPO11), and two repairs

Merge commit `04b01a9ecd`, parents `2a1d4b6764` (T15U) and `0a1f28e748` (main), base `37dc321c4c`. Both sides changed 32 files; 14 had a conflict.
`autobuild/{plan,state}.json`, `SPEC.md`, `PLAN_REVIEW.md`, `steps/**` and `wip/**` are ours byte for byte; `autobuild/archive/**`, `kpi.json` and `suites.json` are main's (compared after the merge; no wrong rename this time).

## Conflicts and resolution

| File | Resolution |
| --- | --- |
| autobuild/FINDINGS.md, docs/KPI_LOG.md | both: main's lines, then ours |
| docs/DECISIONS.md | by script: main whole, then our sections T15I and T15U, then the lines of this merge |
| config `feature-keys.ts`, `features.ts`; api-contract `contract.test.ts` | main's four `personal.*`, then `invoicing.core`, `finance.tax_provider`; the test's title names all six |
| db `tenant-tables.ts`, `client-role.extras.json` | both |
| db `tenant-tables.test.ts` | 69 `restore` (main's 66 and our three), 75 `keep` beside the five counted elsewhere, 8 `guard`, 9 `transient`, 2 `counter` |
| server `procedures/audit.ts` | both sentences of the comment (the code joined by itself) |
| server `src/testing.ts`, `test/billing/support.ts` | main's form (`PLAN_FEATURES`), with `personal.*` and our two keys left out of the plans |
| `tools/contract-frozen.json` | by `pnpm contract:record`; new hashes for `configuration.md` and `permissions.md`, whose texts joined cleanly (main's 5.10 and 5.14; ours 3.12, half a sentence of 5.9, a bullet of 5.13, 6.1, 6.2) |
| `tools/test/count-baseline.json` | joined by file and test; then the 1,298 files run here written with `count.mjs --write`. 3,709 files, 169,679 tests |

## What broke without a conflict

1. A merge line of ours (`permissions.md` at `04e986f2…`) and one of main's TUP5 name the same parent `60e3fab8…`; the check allows that once. Ours is a change record now, as done at merge 7. Review named in it: `T15Umerge7.review.md`.
2. My first count of the `restore` tables was 68; the test said 69. Corrected inside the merge commit.

Looked for by script and not found: lines a side added that the result lacks (only retitled tests, moved lines, old hashes), a file one side alone changed that differs from that side, keys twice in a changed JSON file (catalogs too).
Migrations: main brings `4700` and `4701`, no number of ours; 299 files. `exceptions.json`, the job accounts, the isolation world, the lists of the export and of retention and main's changed `runJobsUntilIdle` joined by themselves; their tests are green. Main's new check `personal-tables` asks nothing of our code.
Tests gone from the baseline: retitled ones, the five "until a posting asks the provider (T15US07)" cases that T15US08 to T15US14 replaced, and isolation cases that moved between `procedures.test.ts` and `procedures-2.test.ts` (each found in the other file).

## Repairs

- **The walk** (`us-tax/walk.test.ts`, last case) reads `tax-post-asked-of:` minus `tax-post-given-back-of:` per person; what is left is exactly `finance: 2`. Tried by breaking the code: without the counting it is red (`[]`), without the giving back it is red (`second: 1, finance: 10`).
- **T15U-F12.** Two limits had one code. `us-tax/plan.ts` means the provider's 100 (`TAX_MAX_LINES`): now `too_many_taxed_lines`, "The tax service can work out the tax for at most 100 lines of one invoice. Split it into several invoices."
  `tax-provider-engine.ts` line 137 means `MAX_LINES`, 1,000 lines of any kind: it keeps `too_many_lines`. Tests: `rules/plan.test.ts`, `engine.test.ts` (101 and 1,001 lines), and a new case of the catalog test that compares both texts with the limits in the code. The finding's line is out of FINDINGS.md.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install` | 0 | lock file unchanged |
| `pnpm db:setup`, `pnpm db:migrate`, `--target test`, `pnpm check:migrations` | 0 | 9 and 2 files applied; 299 files |
| `pnpm contract:record`, `node tools/checks/frozen.mjs --reviewed` | 0 | 54 files, reviewed (after the merge commit) |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | 0 | on the merge and again with the repairs; 63 tasks; selftest 289 fixtures of 49 checks |
| vitest server/test/{invoicing,jobs,workflows,finance,billing-stage,assistant,billing,export,personal} | 0 | 173 files; 4,436 passed, 3 skipped |
| vitest server/test/{isolation,isolation-jobs} | 0 | 93 files; 4,992 passed |
| vitest packages/{jobs,db,config,i18n,api-contract,permissions}, runtime/test/invoicing | 1, then 0 | 418 files; 30,663 passed, 3 skipped, 1 red: the count of 68 above. Corrected; that file alone 9 of 9 |
| vitest server-admin/test/{lifecycle,restore,invoicing-upgrade}, server/test/{portal,automations}, tools/{checks,test,seed,kpi} | 0 | 197 files; 4,225 passed |
| vitest server-admin/test/{personal-switch,portal-invoice-upgrade,export-delete}, server/test/{procedures,shell,adapters}, packages/{runtime,records} | 0 | 418 files, 1 skipped; 9,734 passed, 4 skipped |
| `node tools/test/count.mjs --show` | 0 | 3,709 files, 169,679 tests (90 skipped) |

These runs had the repairs in the working tree; the merge commit alone was checked with typecheck, lint, check and `frozen`. No test is red on this branch, so none had to be compared with main.
Not run: the whole suite, `--target split`, the browser suites, K1, K2, K4 as KPIs.

## Briefs that no longer match

- **T15US15:**
  - `tools/test/count-baseline.json` is written anew for the server's invoicing, isolation and job files; "write it anew" (after merges 5 and 7) is done for them.
  - KU1-T15U's cases: the folder `us-tax` has 521 tests now (516 in the brief).
  - K1 grows by main's personal tables, procedures and job; measure its time again before making room in the budget.
  - The floors (260 and 61) and the track's migrations (1540 to 1544) are unchanged; `4700` and `4701` are main's.
- **T15US16:**
  - `wip/T15U/T15US16-draft.patch` goes in with `--3way`; ARCHITECTURE.md and DECISIONS.md conflict, both where the two sides add at the end of the file: keep both. The other files are clean.
  - Its table of refusals gives `too_many_lines` for both limits: `too_many_taxed_lines` (`lines`) is more than 100 lines for the provider, `too_many_lines` more than 1,000. Its report's note on this ("Seen while writing", first point) is settled.
  - The next free clauses of `permissions.md` and `configuration.md` moved: 5.10 and 5.14 are the personal layer.

Deviations: more test folders ran than asked (billing, export, personal, portal, automations, records, runtime, tools), since both sides meet there.
Skipped: none.
