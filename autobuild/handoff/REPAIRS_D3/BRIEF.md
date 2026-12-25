# Repair brief: the speed test of intake's decide step fails by chance in whole verifies

Written by chain D's chain session, 25 December 2026, 08:22 UTC, for whoever builds it (chain D's session `session_01Mqro989iRAeCh9rAeqYoiN` on `claude/chain-d-repairs-3` was started at 08:16 UTC, minutes before the third account's limit; if that branch holds nothing, begin from main).

**The fault.** `packages/server/test/intake/decide/speed.test.ts`, case "decides 100,000 rows in under 2 s of CPU time" (`LIMIT_MS = 2_000`, need Q40.614; chain D's code, track TIMPD1, in main). In track TUI08's whole `pnpm verify` of 25 December its three rounds read 3,159, 2,078 and 2,461 ms of CPU, so the best was 2,078 and the case was red; alone it was green 6 of 6 on that tree and 6 of 6 on plain main 8a8fd3a7b. The test already takes the process's CPU time and the best of three rounds.

**The model.** Pull request 233 (commit e2c9144ed in main's history): `packages/intake/test/plan-size.test.ts` failed the same way; the cause was in the product (every header normalised twice, JSON-encoded once per table); removing it took 627 to 681 ms down to 79 to 86 ms.

**What to do.**
1. Measure first: the file alone five times, then under load (beside `pnpm --filter @erp/server test`, or eight busy loops), each round's CPU milliseconds written down.
2. Find where the time goes (`node --cpu-prof` or timers): `matchRows`, `decideRecord`, `fieldHash`, and the test's own building of 100,000 rows. If set-up that Q40.614 does not name is inside the measured span, that is a fault of the test.
3. Repair by cause in `packages/server/src/intake/decide/**`: work done twice, a hash made again, a copy per row, a Map read twice; the same answers. The limit of 2,000 ms, the 100,000 rows and the three rounds stay (CLAUDE.md: fix the code, never weaken a test).
4. Prove the answers: the decide tests green, and old against new code over at least 20,000 generated inputs: 0 differences.
5. Prove the repair: alone and under the same load, both tables in the hand-over; the aim is a best round far below the limit under load.
6. An independent review that did not see the work: runs the tests and the comparison, plants two faults in the changed code.
7. typecheck, lint, check, the intake tests of packages/server; K1 `--gate` if a tenant's data passes through the change.

**Limits.** Only `packages/server/src/intake/decide/**`, its tests, one line each in `docs/DECISIONS.md` and `autobuild/FINDINGS.md`. No new dependency. If the code is already tight and only the machine's noise decides: do not raise the limit; write the measurements down and say so on the board for chain D.
