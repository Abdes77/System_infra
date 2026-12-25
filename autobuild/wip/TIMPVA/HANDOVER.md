# Hand-over, track TIMPVA (04:55 UTC, 25 December 2026)

Read `autobuild/state.json` first; this file says what the state does not.

- **Closed:** TIMPVAS01, TIMPVAS02 (full verify exit 0, 97,002 tests, second run), TIMPVAS03a, TIMPVAS03.
- **TIMPVAS03b:** built, gate passed, pushed. Its review is issued and runs in the worktree `/home/user/va-s03b`
  (the same source, except line 552 of airtable.test.ts, corrected when the steps were joined). When
  `autobuild/reports/TIMPVAS03b.review.md` stands there: bring its uncommitted changes and the report into the main
  checkout, then `ab.mjs gate`. Take the source files from its git HEAD if a planted fault was left in them.
  If the review or the machine is lost: `ab.mjs next` and a fresh review.
- **Then** 04a (review on Fable), 04 (full verify), 05 (full verify), closing by CHAIN.md step 6.
- `readings/`: three readings the briefs were corrected from; a point marked SUSPECTED counts only when a test shows it.
- Two faults of `connectors/call.ts` are repaired on `claude/chain-f-repairs-7`, not here (TIMPVAS04a, TIMPVAS05).
- **One heavy run at a time:** three test runs at once ran out of memory at 04:22 UTC.
- **Next command:** `node autobuild/ab.mjs start`, then the loop of `ORCHESTRATOR.md`.
- This folder is deleted at the latest at closing.
