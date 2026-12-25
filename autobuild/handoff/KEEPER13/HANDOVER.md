# Keeper's repairs 13: handover for a stranger

**State: 25 December 2026, 16:00 UTC. Landed INSIDE pull request 256 (its commits up to b89c4fcc8d), by the chain session's order; these documents came after it.** Branch `claude/keeper-repairs-8-e`, begun at main 495fd18879.

| What | Area, severity | State |
| --- | --- | --- |
| TUI02-F3 | permissions, staff | the reviewed patch of track TUI02, applied; review `autobuild/reports/TUI02F3.review.md` |
| `docs/THREAT_MODEL.md`, row CF-8 (TAB1) | the functions of migrations 4303 and 4304 | added from the code, `docs/contracts/tenancy.md` and the tests |
| K13R1 | tests that count waiting processes | repaired in nine files |
| K13R2 | a test near its limit of 5 s | repaired |
| E1-F4 | inbox, billing | untouched, see below |

**E1-F4, for whoever takes it.** Area: the inbox's AI turn and the billing stage. Files: `packages/server/src/inbox/ai/model.ts`, `packages/server/src/inbox/ai/reply/job.ts`. It builds on pull request 250; tracks TINB4 and TEVL2 change the same files on their branches, so keep it small. A red test first. Chain E's session has the rest.

Nobody but the keeper has read K13R1, K13R2 and the row of the threat model.

## Checked

| On | Result |
| --- | --- |
| cd9e741ab3 (TUI02-F3 and the threat model on main 495fd18879) | `pnpm verify` exit 0: 2,698 files, 116,314 tests passed, 63 skipped; K1 0 leaks in 4,004 cases; K2 23,904 of 23,904 |
| 04248999da, a merge kept locally only (b89c4fcc8d with 1d2b1d0576, an earlier head of pull request 252 that held 250 and 256) | typecheck, lint, check, `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` ok; K2 23,904 of 23,904; the tests of every file changed here and their neighbours: 87 files, 2,197 tests |

Not verified: the whole verify and K1 on the merged tree, and any browser suite: GitHub runs them.
