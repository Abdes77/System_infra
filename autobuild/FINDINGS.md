# Findings handed to later tracks

Problems seen outside a track's own work. The chain session gives each one to the next track
that touches the code named, which repairs the cause with a test and never loosens a check.

| Seen | By | Where | Finding | Given to |
| --- | --- | --- | --- | --- |
| 8 Dec 2026 | T14P closing | `packages/server/test/background/cron.test.ts` | failed once, then passed 3 of 3; timing-dependent | T02A (job worker), 13:25 UTC; repaired by T02A (cursor per test file) |
| 8 Dec 2026 | T10C closing | `e2e/blocks-board.spec.ts:88` | failed once in one run, passed in every later run | the next track that touches the board block (`packages/blocks/src/blocks/board/`); none running now |
| 8 Dec 2026 | owner's conversation, T11C merge | `pnpm kpi:k3` | K3 on main after T01B (31.5 ms) not re-read with the code now in main | T02A read it after merging main cafa3ee: list p95 30.9 ms, grouped 813.2 ms (confirmed) |
