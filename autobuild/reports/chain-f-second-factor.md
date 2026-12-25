# Chain F, second factor: record

Part 2 of the build session chain-f-lifecycle-1. Plan (reviewed twice): `chain-f-second-factor-plan.md`. Branch
`claude/chain-f-second-factor`, 25 December 2026. Board order 675 holds: no pull request until its turn.

## State
- 05:45 UTC: all four parts built and pushed: (a) callers `1eea96563` (alone, for TUI01), (b) page a4fb4f161, 5c16ecfd9,
  86b34e98f, (c) browser suite and CI job 27b040e43, 6e6f217d7, 06a5eb8c2, (d) documents d9f703cb2; main 3709b473e merged.
- On the merged tree: typecheck, lint, check 0; client, i18n, ci-workflow, e2e-gate, e2e-shards 881 tests passed.
- Before the merge: `pnpm test:second-factor` three times, 12 of 12 each, 85, 75, 77 s, against the real local server,
  which answers as section 2 of the plan says. `pnpm test:e2e --list`: the same 209 tests in 72 files. Shell 323.71 kB
  of 350, page chunk 12.34 kB. Planted faults: 24 in the page alone, each red; 7 more at once, 8 of 12 browser tests red.
- (a) and (b) reach main in one merge; (a) alone would send people to a page that does not exist.

## Open
- Independent sign-in review (fable, high, planted faults): running. Full `pnpm verify`, K1, `pnpm test:e2e`: not run, after
  the account's reset. The CI job on GitHub and the bundled Chromium: not seen yet.
- Finding, not this page's: the primary button under the pointer has a contrast of 4.48 to 1 (4.5 wanted) with acme's teal;
  a hover colour of `@erp/ui`. The scan moves the pointer away first; no rule is excluded.
- Only unit tests cover: the 429 by address, NETWORK_NOT_ALLOWED, policy_changed, 5xx and the 409.
