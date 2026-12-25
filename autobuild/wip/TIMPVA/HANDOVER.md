# Hand-over, track TIMPVA (14:30 UTC, 25 December 2026)

Read `autobuild/state.json` first; this file says what the state does not.

- **Closed:** TIMPVAS01, 02, 03a, 03, 03b, 04a, 04. 7 of 8. Last full verify of a closed step: exit 0, 97,468 tests.
- **TIMPVAS05**, attempt 2: the first gate failed on two missing types in the live test only. The builder mends them
  and repeats the full verify (about 75 minutes). Its review is opus high.
- **Fable:** only for the one review of TIMPVAS04a, done (orders 871, 874, 877).
- **Then** closing by CHAIN.md step 6 with CHAIN_F difference 10.
- **Merge of main:** once, at closing. Previewed at 12:10 UTC: conflicts in `autobuild/FINDINGS.md`,
  `docs/DECISIONS.md` and `packages/api-contract/test/contract.test.ts` (both sides stay) and in
  `packages/server/test/inbox/ai/kpi.test.ts` (main's side).
- If main has `claude/chain-f-repairs-7` by then, `known gap: G3` in `airtable-signin-harden.test.ts` turns red: its
  comment says what to expect; FINDINGS and the documents follow (G1, G3; G7 comes with TIMPVG).
- **One heavy run at a time:** three test runs at once ran out of memory at 04:22 UTC.
- This folder is deleted at the latest at closing.
