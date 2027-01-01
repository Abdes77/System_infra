# The join of TIMPVG and TIMPVM: pull request 234 carries 238

25 December 2026, track session TIMPVG, asked for by the chain session (board order 798). Both tracks land as one pull request from `claude/final-build-timpvg`.

## The commits

| Side | Commit |
| --- | --- |
| TIMPVG (234) | 81f121ef7f81f21073d197449b88b3a745562019 |
| main | 3709b473e919b6a3034ac9cde4d580947a1a17f7 |
| TIMPVM (238) | a0a4b3c6606d2bfcc4fe0478d3df0325c311ef22 |
| main, second merge | 8a8fd3a7b (a34641293); one conflict, DECISIONS: main's, then the tracks' |
| main, third merge | b0f3c081f (T20C); five conflicts, FABLE_OWED, FINDINGS, BUILD_REPORT, DECISIONS, KPI_LOG: main's, then the tracks'; no code file |
| main of 29 December: 4117a99956, 29de9b5eee, ddccbcf63d, 13d894911d | 24 conflicts at the first, one or none at each later one. The cleaning of secrets in `connectors/call.ts` had been rebuilt by both sides: `JOIN2.md` says what holds each promise now, `JOIN2.review.md` is the independent review |

What stands below up to "The merges of 29 December" is the state of 25 December.

## THE TRAP: a fault git does not show

Both tracks add a block `connectors.importNotices` to `packages/i18n/locales/en.json` and `ar-XB.json`. Git merges both files WITHOUT a conflict and leaves the key twice; only the last block counts, so the 28 texts of TIMPVG are lost. Lint says so (noDuplicateObjectKeys), and two tests (`i18n.test.ts`, `google-harden.test.ts`). Joined in 2ceb8a7a9: one block, TIMPVG's 28 texts, then TIMPVM's 12; no name is in both.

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

## Checks

| Check | On | Result |
| --- | --- | --- |
| full `pnpm verify` | 2ceb8a7a9 (main 3709b473e) | exit 0 in 4,141 s: 115,333 passed, 66 skipped, 0 failed (`bundle-verify.txt`) |
| typecheck, lint, check; frozen and e2e-gate --reviewed | a34641293 (main 8a8fd3a7b) | 0 each |
| `pnpm test:e2e` | a34641293 | exit 0 in 2,371 s: 212 passed, 0 failed |
| tests of config, api-contract, i18n, egress, ads-text, server intake and connectors | a34641293, the review's changes in from its start | exit 0: 8,095 passed, 3 skipped, 0 failed |
| `pnpm kpi:k1 --gate` | the same | exit 0 at the first run: 0 leaks, 3,953 cases; tables 133 of 133, procedures 316 of 316, jobs 69 of 69 |

The full verify, the browser suite, the touched tests and K1 were NOT run again after the third merge of main (b0f3c081f); the full verify not after the second either. On the third merge: typecheck, lint, check, frozen and e2e-gate --reviewed exit 0, on the whole tree and with the changes made after the review. Not run on the join: K6 and every other KPI, the live tests, `test:a11y`. Nothing of either track was ever checked against the real Google or Microsoft.

## Independent review

`BUNDLE.review.md`: verdict ok. Ten planted faults, all seen by a test. Its five low points are taken up in 4a3cdb98b (documents, and one test of Outlook that now covers an access token in escapes) and, for this file, above.

## Owed

- TIMPVM's S13 repair had its independent second look on 25 December; its missing test and three low cases are built (32578846e4) and independently reviewed: ok with repairs (5dbd907abb).
- The two rules until TIMPVH differed (it is in main; what is left is 12.TIMPVG-8 and 12.TIMPVM-6 of `docs/HUMAN_TODO.md`): the Google keys are granted to no workspace at all, the Outlook key to no customer (a test workspace with made-up contacts is allowed).

## The merges of 29 December

- How the lists were joined: main's, then the tracks'. The two locale files were merged key by key against the base, not by text: `connectors.importNotices` holds 21 texts of main and 40 of the tracks, once, none lost.
- `packages/config/src/feature-keys.ts` has the three keys, in the order of `features.ts` (112 of 112).
- `tools/test/count-baseline.json`: the total is the sum of its files.
- TIMPVM, the points of the second look and the review of them. The review found a HIGH fault that the code before had too: in a whole read, somebody who was moved away and back into the default folder, already read, was named as deleted and came as a row nowhere. Whoever is held is now looked up again at the end of the walk. A random trial against a vendor that never contradicts itself (about 14,400 whole and partial reads for each version): 23 such reads before, 0 after; it ran before the review's second, smaller repair was finished. Five expectations of older tests are stricter now: people living in a listed folder are never named as deleted (before: named, and corrected by a later row).

| Check | On | Result |
| --- | --- | --- |
| typecheck, lint, check; frozen and e2e-gate --reviewed | eaba0e7962, main 13d894911d in it | 0 each |
| tests of egress, config, api-contract, i18n, server connectors and intake, the fleet of server-admin, sw-navigate of the client | the same | exit 0: 11,274 passed, 3 skipped, 0 failed |
| `pnpm kpi:k1 --gate` | the same | exit 0 at the first run: 0 leaks, 4,643 cases; tables 157 of 157, procedures 354 of 354, jobs 79 of 79 |

After these runs only documents changed. Not run on this head by the track: the full `pnpm verify`, `pnpm test:e2e`, K6 and every other KPI, the live tests, `test:a11y`. The last full verify was on 2ceb8a7a9 (main of 25 December), the last browser suite on a34641293.
