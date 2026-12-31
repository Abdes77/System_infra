# Merge of origin/main f8100f0f8 into claude/final-build-tas5-f

Merge commit 4d90b0972 (parents 2ba4aa489, f8100f0f8). 244 commits of main since c235e15c7, in three pull requests: #270 (repairs 26: when a connection's token is given up), #269 (TIMPS1, the core of an import: nine tables, 15 procedures, three jobs, with the readers for Airtable and Jobber), #272 (T15D, step S5a: the posted documents are kept when an account is deleted). 11 files in conflict; no decision had to be left open. `pnpm-lock.yaml` is main's. No migration number collides (main: platform 1517, tenant 1518, 3744 and 4000 to 4006; ours: tenant 4640).

Verify: exit 0 in 4727 s

**Needs an independent review before the merge into main.** What to look at first: the changed test `apps/client/test/signin-callers.test.tsx`, the two old lines taken out of `autobuild/FINDINGS.md`, the three files of the assistant.

## The conflicts

| File | Resolved |
|---|---|
| `packages/server/src/assistant/rules/types.ts`, `names.ts` | both sides: main's `CardTools.lockedThrough` (the day a period is locked to), then our `CardTools.screen` |
| `packages/server/src/assistant/locales/en.json`, `packages/i18n/locales/en.json` | the labels of a card: main's seven of the period locks, then our five. `ar-XB.json` written anew by `pnpm i18n:test-language` |
| `packages/api-contract/test/contract.test.ts` | main's title with its four new import keys, `assistant.share` last. The list below it merged by itself |
| `packages/db/test/tenant-tables.test.ts` | counted from the merged manifest: 65 `restore` (main's five), 69 `keep` in that case and 74 in all (our two), nine `transient` (main's four), two counters, seven `guard` |
| `docs/acceptance/suites.json` | `test:a11y`: ours of 26 December (46 passed, 345.8 s of 566), the newer one, with our test in it. Everything else is main's. `minPassed` of `test:a11y` stays 46 |
| `docs/DECISIONS.md`, `docs/KPI_LOG.md` | both sides, main's lines first |
| `autobuild/FINDINGS.md` | both sides, main's lines first. **Two lines taken out**: T15Dmerge9-S1 and T15Dmerge9-S2 stood there twice, as OPEN (from before) and as REPAIRED (main moved and rewrote them). Main's are kept |

`ab.mjs`, `RULES.md`, `ORCHESTRATOR.md`, `PLANNING.md`, `kit/` and `tracks.json` are main's. `plan.json`, `state.json`, `RUN.md`, `SPEC.md` and `steps/**` are this branch's, not edited. No frozen file changed on both sides, so no merge record was needed.

## The silent ones: what merged cleanly and was wrong

1. **The feature keys are two lists now.** Main split `packages/config/src/features.ts`: the keys stand in the new file `feature-keys.ts`, the texts in `features.ts`, and only the keys may reach the browser. `assistant.share` stood in the texts alone, which does not compile. Added at the end of `KEYS`.
2. **A test of the sign-in failed by chance, and the cause is ours.** `apps/client/test/signin-callers.test.tsx`, "a challenge goes to the page and comes back to the signup", was red once among 16,012 (`no #email in:`, an empty page) and green five times alone. TAS5S18 made the signup page a chunk of its own; the test waits a fixed twelve turns of the event loop, which is too short for the chunk on a busy machine. Proved: with the chunk held back by 200 ms both cases of the signup fail every time. The test now waits up to 3 s for the field before it types, and fails as before when the field does not come; nothing it asserts changed. With the chunk held back all 21 cases pass.
3. **The client shell is 344.82 kB of 350** (349.05 before the merge), because main took the texts of the keys out. `pnpm bundle:report` now also exits 1 when such a text is in the shell; none is.

Read and nothing to do:

- Our two tables are still named in `export-columns.ts`, the restore manifest, `client-role.extras.json`, `tenant-rows.ts` and the isolation inputs; both jobs still name their account (`records`), and main's `accounts.test.ts`, which now reads the registered jobs, passes with them.
- Main's new question `isQuiet` (was this record written by an import that should make no noise?) is for jobs on `record.*`. Ours start from their own events.
- Main's new `filled` on a field of a card belongs to values of records; the card of `screens.share` shows none.
- Main changed nothing in print, email, notifications, permissions, the runtime, the blocks, the middleware or the browser tests. `pnpm api:openapi` and `pnpm contract:record` change nothing.

## What the open steps must know

- **S14r (independent review)**: the merges of main that are not this track's work are now five, with f8100f0f8. Of this merge only `feature-keys.ts` (one line), the two resolved files of the assistant and the wait in `signin-callers.test.tsx` belong to the review. Q10, "the rows in an export", and "after a tenant restore": both files still name our tables. New for Q10: when an account is deleted, main now keeps its posted invoices in the ops store; a share is not among them and goes with the account.
- **S14r, S16r**: K1 now counts 157 tables, 353 procedures and 79 jobs. The shell has 5.18 kB to spare, so a repair on a screen no longer has to fight for bytes. TAS5-S19-1 (a) in `FINDINGS.md` still holds: an excess of size alone does not fail `verify`.
- **S16r (acceptance)**: main brought no browser test, so the counts the gate compares with stay (217 for `test:e2e`, 46 for `test:a11y`). `test:e2e` in `suites.json` is still main's reading that ran into its 2,400 s. Main's new variables in `.env.example` (`INTAKE_*`, `OAUTH_AIRTABLE_*`, `OAUTH_JOBBER_*`) are not this track's; `origin/main...HEAD` leaves them out once `origin/main` is at f8100f0f8 or later. Our clause is still **5.8**.
- **S17r (documents)**: a feature key is named in two files now (`docs/HOWTO.md`, "Add a feature key"); a text that says where `assistant.share` stands names `feature-keys.ts`. `docs/ARCHITECTURE.md` has a new section "Intake core (track TIMPS1)" and two on Airtable and Jobber; ours still goes last. The part of `docs/RUNBOOK.md` on deleting an account was rewritten: do not repeat its old wording.

## Commands

| Command | Exit | Counts |
|---|---|---|
| `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test` (in this order) | 0 | 10 migration files applied on each target |
| `pnpm typecheck` / `pnpm lint` / `pnpm check` | 0 / 0 / 0 | 69 jobs, 108 feature keys, 340 rows of the assistant, 54 frozen files |
| `pnpm bundle:report` | 0 | shell 344.82 kB |
| `pnpm vitest run packages/server/test/{share,assistant,jobs,shell,settings-module,export,connectors,notifications,print,billing-stage,email,procedures} packages/{config,api-contract,i18n,db,runtime,print} tools/{bundle,checks}` | 0 | 16,364 passed, 1 skipped |
| `pnpm vitest run packages/server/test/{intake,background} packages/server-admin packages/records/test/owner packages/builder apps/{client,admin} tools` | **1** | 16,012 passed, 1 failed, 8 skipped: point 2 above |
| `pnpm vitest run apps/client/test/signin-callers.test.tsx` after the repair | 0 | 21 passed; with the chunk held back: 2 failed before the repair, 21 passed after it |
| `pnpm kpi:k1 --gate`, alone | 0 | `K1: 0 leaks (4552 cases, 0 failed; tenant tables covered 157 of 157; tenant procedures covered 353 of 353; tenant jobs covered 79 of 79)` |
| `pnpm test:e2e e2e/a11y/shared-screens.spec.ts` | 0 | 1 passed |
| `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, on the merge commit | 0 / 0 | 54 frozen files, 0 exceptions |
| `pnpm verify`, whole, on the merge commit | 0 | 3,203 test files and 143,329 tests passed, 39 files and 86 tests skipped, none failed; 4,727 s |

Not run here: the other browser tests, K2, K4, the slow tests behind `ERP_SLOW_TESTS`, `SHARE_KPI=1`. They are in the gates of S14r and S16r.
