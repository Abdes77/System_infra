# Hand-over, track TIMPVA (05:30 UTC, 25 December 2026)

Read `autobuild/state.json` first; this file says what the state does not.

- **Closed:** TIMPVAS01, 02 (full verify exit 0, 97,002 tests, second run), 03a, 03, 03b. 5 of 8.
- **TIMPVAS04a** is being built since 05:28 UTC (the chain session lifted the hold it had asked for
  before the reset). Unfinished work is in the working tree; `node autobuild/ab.mjs next` prints its action. Its review runs on Fable
  if the account's Fable usage is under 70 %, else on opus with a line in `autobuild/FABLE_OWED.md`.
- **Then** TIMPVAS04 (full verify), TIMPVAS05 (full verify), closing by CHAIN.md step 6.
- **Merge of main:** once, at closing. Main has moved much since b069e2035 (platform migrations 4030 to 4034 of
  TIMPL1 among it). `kpi.test.ts` is held from 66ed8d51b until main has the repair; then main's side.
- `readings/`: three readings the briefs were corrected from; a point marked SUSPECTED counts only when a test shows it.
- Two faults of `connectors/call.ts` are repaired on `claude/chain-f-repairs-7`, not here (TIMPVAS04a, TIMPVAS05).
- **One heavy run at a time:** three test runs at once ran out of memory at 04:22 UTC.
- **Next command:** `node autobuild/ab.mjs start`, then the loop of `ORCHESTRATOR.md`.
- This folder is deleted at the latest at closing.
