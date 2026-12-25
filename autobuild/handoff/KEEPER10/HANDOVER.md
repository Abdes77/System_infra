# Keeper's repairs 10: handover for a stranger

**State: 25 December 2026, 11:05 UTC. Repaired and reviewed; the whole verify is running. No pull request.** Branch `claude/keeper-repairs-8-e` (the only one this session may push to; it was wholly in main), begun at main cf5644d00 (pull request 246). Rulings K10R1 and K10R2: `docs/DECISIONS.md`.

| Number | Area, severity | State |
| --- | --- | --- |
| TUI06-close-5 | sign-in, low | reproduced, repaired (K10R1) |
| TUI06-close-12, TUI01-M2-F1 (one finding) | sign-in, low | reproduced, repaired (K10R1) |
| TUI06-close-13 | sign-in, low | reproduced, repaired (K10R1); the sentence in `docs/ARCHITECTURE.md` it corrects comes with pull request 247 |
| TUI06-close-4 | permissions, low | reproduced, repaired (K10R2) |
| TUI06-close-14 | sign-in, low | untouched: its code comes with pull request 247 |
| K10-F1, K10-F2 | sign-in, low | new, older than the repair, by reading; untouched |
| E1-F4 | inbox, billing | untouched |

Review: one independent review on Opus by an agent that did not see the work: both accepted, with low findings. After it, and not read again: the last line of K10R2 (a name a visible field carries too is kept) and one more test for K10R1. The Fable second looks are owed (`autobuild/FABLE_OWED.md`).

Checked before the whole verify: the tests of `packages/runtime`, `apps/client` and `packages/builder` (3,436), those of the import (147), typecheck, lint, check, and eight browser suites (27 cases: two people in one browser, the builder, sign-in, CSV).
