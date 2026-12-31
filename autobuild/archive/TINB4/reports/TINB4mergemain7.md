STATUS: DONE

# TINB4: merges of main ce3475a2dd and 44b7b2e62c, conflicts resolved and the affected tests run

Three merge commits on 9f9f847112:

1. e11da9ee7b, main ce3475a2dd (merge base c504fa1d67): TADY, the bundles 15 and 16 (TUP5 and TPO11 among them) and TIP10.
2. ee3d2b5160, the track's own branch d43f052ea9: TINB4S09 closed, K2 read again, the hand-over. Joined without a conflict.
3. 117c4f3e86, main 44b7b2e62c (TIMPUR: which letters of a PDF are seen).

The conflicts of the first were resolved by reading only, by another agent; what its note claims was checked here where a check can.
No product code, test, limit or timeout was changed beyond the joins, and nothing had to be repaired.

## Conflicts

First merge, 12 files:

| File | How it was joined |
|---|---|
| `packages/config/src/feature-keys.ts`, `features.ts`, `packages/api-contract/test/contract.test.ts` | Main's four `personal.*` keys, then `inbox.ai.leads`, last and off; one joined test title |
| `packages/db/test/tenant-tables.test.ts` | Counted in the joined `tenant-tables.ts`: 68 restore, 81 keep (76 beside the two cases before), 9 transient, 7 guard, 2 counter. The test is green |
| `docs/security/findings.json`, `.lock.json` | Main's six findings, then this track's four: 131 ids in both, none twice |
| `docs/BUILD_REPORT.md` | Main's sections, then ours. The security line is counted: 131 findings, 121 closed by a test, 7 accepted, 3 open. `findings.mjs --report` agrees |
| `docs/ARCHITECTURE.md`, `docs/HOWTO.md` | Main's sections, then ours |
| `docs/DECISIONS.md`, `autobuild/FINDINGS.md` | Main's lines, then ours; one new line at the end of each |
| `autobuild/kpi.json` | Union, 110 readings, none lost. Only K1 was changed by both sides: ours stands, the later one |

Second and third merge:

| File | How it was joined |
|---|---|
| `autobuild/kpi.json`, `state.json` | Joined by git: the branch's later K2 (26,541 of 26,541) and TINB4S09 `done` |
| `docs/DECISIONS.md` | The only conflict of the third: main's section on the letters of a PDF, then ours, and one new line |

## Silent conflicts looked for: none found

- For both merges of main, by script: every file that one side changed equals that side, and in every file both changed (31 and 2) each line
  stands as often as base and both sides say, beside the conflicts above.
- Rename detection: `autobuild/archive` equals main's; `plan.json` and `state.json` equal the branch's; `SPEC.md` and `PLAN_REVIEW.md` are unchanged.
- Migrations: main's new ones are tenant 4105, 4107, 4108, 4109, 4700 and platform 4106, 4172, 4173, 4701. None has a number of ours.
  All ran on `erp_dev` and on an `erp_test` built anew.
- Generated files: `i18n:test-language` and `contract:record` changed nothing.
- `runJobsUntilIdle` takes more jobs in one pass now. The tests of this track that look at the order of jobs are green.
- `tools/test/count-baseline.json` is main's, as its rule says; the closing of the track adds this track's tests.

## Checks

On 117c4f3e86, one command at a time; this report is the only change after it.

| Command | Result |
|---|---|
| `pnpm install --frozen-lockfile`, `db:setup`, `db:migrate`, `db:migrate --target test`, `i18n:test-language`, `contract:record` | exit 0 each |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each (96 s, 23 s, 123 s) |
| `report.mjs --extras`, `findings.mjs --report`, `personal-tables.mjs`, `frozen.mjs --reviewed` (54 files) | exit 0 each |
| `packages/server/test/inbox`, `packages/server/test/procedures/inbox*` | exit 0, 1,802 passed in 105 files, 272 s |
| `packages/server/test/isolation`, whole | exit 0, 4,980 passed in 91 files, 473 s |
| `packages/server/test`: notifications, jobs, limits, schedule, share, export, billing-stage, ai, automations, assistant, csv, binding | exit 0, 3,819 passed in 147 files, 263 s |
| `packages/server/test`: personal, shell, settings-module, portal, request-path, adapters, webhooks, advertising/funds | exit 0, 3,626 passed in 147 files, 321 s |
| `packages/server-admin/test`: restore, upgrades, templates, lifecycle, export-delete, gate, logs | exit 0, 837 passed in 70 files, 490 s |
| `packages/{db,api-contract,config,jobs,scheduling,knowledge}/test`, `packages/records/test/history`, permissions matrix part 36 | exit 0, 8,696 passed, 3 skipped, in 381 files, 287 s |
| `tools/checks/test`, `tools/seed`, `tools/kpi/test/k1-faults.test.ts` | exit 0, 1,129 passed in 38 files, 54 s |
| `packages/intake-docs/test` (the code of the third merge) | exit 0, 1,787 passed in 33 files, 104 s |
| `pnpm bundle:report` | exit 0, first load 341.17 kB of 350 kB |

No test was red, also none by a time limit. The 3 skipped are main's own cases for `pnpm test:split` (`packages/jobs/test/schedules.test.ts`
and `split.test.ts`), which skip themselves on one database.

## Unproven

- The full `pnpm verify`, `kpi:k1 --gate`, `kpi:k2 --gate`, `test:e2e`, `test:a11y` and the long form of KINB1 did not run on this merge.
  `kpi:k6` did not either, because it drives a browser: only its size was read, its speed was not, and nothing was written to `kpi.json`.
- K1 and K2 in `autobuild/kpi.json` were read before this merge. They do not count main's new tables, procedures and cases.
- The test folders not named above ran neither here nor in the full verify of this head.

## Main's own, reported only

- `docs/BUILD_REPORT.md`, row `test:e2e`: it quotes the run of 237 passed, while `docs/acceptance/suites.json` holds the later one of 266. Both say pass.

Deviations: none. Skipped: none.
Plan changes needed: `autobuild/steps/TINB4-common.md` section 7 says the first load has about 2 kB left; it has 8.8 kB (341.17 kB) now.
