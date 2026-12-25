# The join of pull requests 234 (TIMPVG) and 238 (TIMPVM), prepared and checked

25 December 2026, track session TIMPVG, asked for by the chain session (board order 798). The joined tree was made on a local branch and is NOT pushed. This file and the folder `bundle-join/` are what is needed to make it again. No code file of 234 is changed by this commit.

## The three commits

| Side | Commit |
| --- | --- |
| TIMPVG (234) | 81f121ef7f81f21073d197449b88b3a745562019 |
| main | 3709b473e919b6a3034ac9cde4d580947a1a17f7 |
| TIMPVM (238) | a0a4b3c6606d2bfcc4fe0478d3df0325c311ef22 |

## THE TRAP: a fault git does not show

Both tracks add a block `connectors.importNotices` to `packages/i18n/locales/en.json` and `ar-XB.json`. Git merges both files WITHOUT a conflict and leaves the key twice; only the last block counts, so the 28 texts of TIMPVG are lost. Only `pnpm lint` says so (noDuplicateObjectKeys). Joined: one block, TIMPVG's 28 texts, then TIMPVM's 12; no name is in both. Patch: `bundle-join/i18n-importNotices.patch.txt`. **The same happens to whichever of 234 and 238 is merged second when they land one by one.**

## How to make it again

Repeated once from scratch in a clean worktree: tree `f6600a5230d9179dc417a5ef7d12af31475bb7cc`. It differs from the tree the checks ran on (`2c109b0d4827c50e68f82b150a8b0e846df75a2c`) by one blank line in docs/HUMAN_TODO.md and nothing else.

1. On 81f121ef7: `git merge --no-ff --no-commit 3709b473e`, `python3 join.py.txt 1`, `git add -A`, commit.
2. `git merge --no-ff --no-commit a0a4b3c66`, `python3 join.py.txt 2`, `git apply i18n-importNotices.patch.txt`, `git add -A`, commit.

Take `join.py.txt` and the patch out of `bundle-join/` first (81f121ef7 does not have them), and run them at the repository's root. With another main the copies in `bundle-join/` can be too old: then read the conflicts again instead of copying. In the names of the copies `__` stands for `/`.

## Conflicts

| File | With main (step 1) | With TIMPVM (step 2) |
| --- | --- | --- |
| FABLE_OWED, FINDINGS, ARCHITECTURE, BUILD_REPORT, DECISIONS, HUMAN_TODO, KPI_LOG | main's, then TIMPVG's | those, then TIMPVM's |
| THREAT_MODEL, HOWTO, .env.example | no conflict | TIMPVG's (with main's), then TIMPVM's |
| autobuild/kpi.json | main's reading | main's reading |
| docs/acceptance/suites.json | main's in the three places of the conflict | no conflict |
| packages/config/src/features.ts | finance.tax, then the two Google keys | then intake.microsoft_contacts |
| packages/api-contract/test/contract.test.ts | main's title and keys, then the Google keys | then intake.microsoft_contacts |
| connectors/locales/en.json, intake/sources/index.ts, test/intake/sources/registry.test.ts (server) | no conflict | the Google entries, then the Outlook one |

For every conflict file the lines missing against main were counted: 0, but for the title in contract.test.ts (longer now), three comment and variable lines of .env.example that TIMPVM rewrote, ten lines of THREAT_MODEL that TIMPVG rewrote and three lines of suites.json (a newer reading). All new feature keys start off. TIMPVM does not touch `packages/server/src/connectors/call.ts` nor `packages/egress`.

One difference to look at: TIMPVM turns the commented `# OAUTH_MICROSOFT_CLIENT_ID=` and `_SECRET=` of .env.example into lines without `#`; the Google pair stays commented. Taken as it is.

## Checks on the joined tree

| Check | Result |
| --- | --- |
| typecheck, lint, check | 0, 0, 0 (lint was 1 before the notice texts were joined) |
| frozen.mjs --reviewed, e2e-gate.mjs --reviewed | 0, 0 |
| tests of config, api-contract, i18n, egress, server intake and connectors | exit 0: 6,374 passed, 3 skipped, 0 failed |
| pnpm kpi:k1 --gate | exit 0 at the first run: 0 leaks, 3,953 cases; tables 133 of 133, procedures 316 of 316, jobs 69 of 69 |

NOT run on the joined tree: the full `pnpm verify`, `pnpm test:e2e`, K6 and every other KPI, the live tests. No independent review has read the join.

## Owed

- TIMPVM's S13 repair by its own reviewer still wants an independent second look (asked of TIMPVM by the chain session).
- An independent look at the join, and the full verify.
