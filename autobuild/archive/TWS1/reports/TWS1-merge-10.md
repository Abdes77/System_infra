STATUS: DONE

Merge: c48c0b4679, main ac70546eec (pull requests 330, the AI chat on screen of TUI16, and 332) into 000ef9d9d5; common base 9a262aa7a4.
Commit after it, not pushed: 92fc19ea02, the test-count baseline. This report is a commit of its own.

The full `pnpm verify` was not run; it is owed with the next step.

## Look at these first

1. **`tools/test/count-baseline.json` is the only thing here that was not mechanical.** Main did not touch its baseline, though it added and changed tests. I took the counts of 43 files from the runs below: those main added or changed, the rest of `packages/market` (never in main's baseline), and four of S08b that still had their old counts or none (`health`, `setting-card`, `env-urls`, `functions`). Now 172,366 tests, 89 skipped, 3,808 files (before: 170,981, 89, 3,775).
   - Titles that went out of it, all reworded by main: 147 in `packages/market/test/hostile.test.ts` (blocks of 250 values instead of 1,000, so 455 tests instead of 148), and one each in `chat.test.tsx`, `ai/actions.test.ts` and `e2e-shards.test.ts`.
   - 65 test files of main that this merge did not bring or change (most under `advertising/funds`) are still not in it, as in main. I did not run them.
2. **`@erp/blocks` now depends on `@erp/db`** (main's change). `imports`, `db-access` and `deploy-build` pass with it.

No code or test needed a repair after the merge.

## Conflicts

Two: `docs/DECISIONS.md` and `docs/RUNBOOK.md`. Main's entries, then ours; in the RUNBOOK one empty line between the two sections.

## Files both sides changed (12), line by line with a script

`.env.e2e`, `.env.example`, `FINDINGS.md`, `ARCHITECTURE.md`, `BUILD_REPORT.md`, `DECISIONS.md`, `HOWTO.md`, `HUMAN_TODO.md`, `RUNBOOK.md`, `en.json`, `ar-XB.json`, `pnpm-lock.yaml`: no line of either side is missing and none is there twice. The 213 files only main changed equal main's; the 303 only we changed equal ours.

- `autobuild/ab.mjs` and `autobuild/archive` equal main's: the diff is empty.
- Our run files (`plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`, `FABLE_OWED.md`, our steps, reports and handoff) equal 000ef9d9d5. No `autobuild/steps/TUI08S*.md` came back.
- No file of TWS7 or TWS18 was changed.
- Made again by their commands, no difference: `ar-XB.json`, `docs/SETTINGS.md`, the contract record ("nothing to record").

## Do the lists know each other

- **Migrations:** none came in, `pnpm db:migrate` applied 0 files. `platform/4502` is still the last file that names `provision_tenant`, so our body stays the newest.
- **Apps, features, blocks, procedures:** main added none. New are the page `/chat` and its entry in the user menu, under the existing key `ai.chat`.
- **`AI_STAND_IN_FILE`** is a path, not a secret, so `secrets.json` needs no line; `health.test.ts` passes.
- **Browser suites:** `minPassed` is main's, 269 for `test:e2e` and 67 for `test:a11y`. The briefs of S10 and S13a already say so. The seed has a new workspace, `fjord`.

## What was run

Vitest without `--project`.

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install`, `--frozen-lockfile` | 0, 0 | nothing new to load |
| drop `erp_test`, `pnpm db:setup`, `pnpm db:migrate` | 0, 0, 0 | |
| `verify.mjs --only typecheck` (before the merge commit, same tree), `--only lint`, `--only check` | 0, 0, 0 | self-test 331 fixtures of 49 checks |
| `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | 0, 0 | 54 frozen files; 0 exceptions |
| main's changed test files of `apps`, `blocks`, `runtime` | 0 | 22 files, 519 passed |
| main's other changed test files; `packages/server/test/sites`, `isolation/sites.test.ts`, `tools/dev`, `tools/build/test` | 0 | 59 files, 1,579 passed |
| the frozen test files; `packages/i18n`, `packages/market`; `server/test/` `ai`, `shell`, `settings-module`, `setting-card`, `procedures/settings-module`; `packages/db/test/` `env-urls`, `exports`, `tenant-tables`; `runtime/test/render`, `blocks/test/chat`; `tools/` `test`, `checks`, `autobuild`, `seed` | 0 | 179 files, 7,872 passed |
| `tools/test`, after the baseline | 0 | 15 files, 291 passed |

The first two test runs ran side by side; nothing was red, so nothing was repeated. Lint, check and the tests ran on the merge commit; after it only the baseline and this report changed.

Not run: the full `pnpm verify`, every browser suite (main's three new or changed AI chat specs among them), every `kpi:` command, `*.slow.test.ts`, `*.replica.test.ts`, and the test files not named above.

## Left behind

No process of mine runs. `erp_test` holds 270 tenants of these runs: build it anew before the full verify. `erp_dev` is empty: the machine started at 13:15 UTC and its databases were made at 13:19, before this task began. S08b's proof data (`acme` with a site) is therefore gone; `pnpm dev:stack` seeds it again, without that site.

Deviations: none. Skipped: none.
