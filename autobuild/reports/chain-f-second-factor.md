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

### Sign-in review and repairs (25 December, 08:25 UTC)

- Independent review (fable, high) of 75d6e25f4: CHANGES, one MUST; no way in, no way past the second factor, no open redirect, no leak. 56 faults planted, 51 caught.
- Repaired in ce1f39165: M1 (the refusal of a build too old, or of a busy server, comes in the API's form and was not read), S1 (the suite's command and file list are held by a test), S2 (no dead backup codes when the sign-in was gone), S3 (typed codes and password no longer in the markup), S4 ("Start again" in the password view), S6 (the page replaces the history entry: tested), the download's address is taken back after a second.
- S5 stays: the rows in `autobuild/UI_DEFERRED.md` are the chain session's order.
- 14 faults planted against the repairs, one at a time, all red by the test meant for them; the run without a fault green.
- `pnpm test:second-factor` 12 of 12 on ce1f39165; typecheck, lint, check 0; frozen ok. The reviewer looks at the repairs again.
- Second look of the same reviewer at ce1f39165: PASS (19 more faults, all caught; the case of a build too old repeated live). Main 25691b4a5 merged as 8486fb87e: 399 tests of the touched files, typecheck, lint, check 0, frozen ok. The browser suite ran on ce1f39165, not on the merge.
