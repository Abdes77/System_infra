# Keeper's repairs 11: handover for a stranger

**State: 25 December 2026, 13:35 UTC. READY; goes in with repairs 10 in pull request 254.** On top of repairs 10 (pull request 254) and main 1a94b9df1 (pull request 247). Rulings K11R1 to K11R3: `docs/DECISIONS.md`.

| Number | Area, severity | State |
| --- | --- | --- |
| K10-F1 | page print, sign-in, low | reproduced, repaired (K11R1) |
| K10-F2 | billing page, sign-in, low | reproduced, repaired (K11R1) |
| TUI06-close-14 | running import, sign-in, low | reproduced, repaired (K11R1) |
| K10-F3 | import errors, permissions, low | reproduced, repaired (K11R2) |
| T12D-F3, TIMPD1-F3, T20C-F3 | a test near its limit | repaired (K11R3) |
| E1-F4 | inbox, billing | untouched |

Review: one independent review on Opus by an agent that did not see the work: K11R1 and K11R2 accepted. The edits made after it (the texts for a column without a name, the keys of the errors table) and K11R3 were read by a second such agent: PASS. The Fable second look is owed (`autobuild/FABLE_OWED.md`).

## Checked at 2173b8a98 (repairs 10 and 11, main 1a94b9df1 merged in)

- `pnpm verify` exit 0 in 2,290 s: 2,689 files passed, 34 skipped; 115,752 tests passed, 63 skipped.
- K1: 0 leaks in 3,992 cases. `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, typecheck, lint, check: ok.
- After it only documents changed.

## Not verified

- No browser suite ran on this head. Eight files (27 cases) passed on faec684c5, before the merges.
- Two real tabs with real cookies: the cases of two people are proven in component tests.
- A running import is shown as failed when the first person signs in again between the refused status and the reading of `me`: only the server could tell.
