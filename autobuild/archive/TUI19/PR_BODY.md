# Final build, TUI19: Looking after customers as staff, and the staff's own workspace

## What people get
Staff console:
- **Alerts** (`/alerts`): every open problem with what to do next; payment alerts can be closed with a note, and a closed one shows who closed it and why; the number of open ones in the menu.
- **Health** of a customer (tab) and in the list of customers, with the figures of the platform above it.
- **Upgrades in waves** and **change sets**: create, preview, start, pause, resume, cancel, take back, with progress and report.
- **Restore a customer** to a past moment (tab): allow it, preview, choose what happens to deleted things, see whose access changes, start, cancel before the swap, past runs.
- **Catalogue of businesses** (`/catalogue`).
- Every change on these pages first checks that the same staff member is still signed in.

**The staff's own workspace** (`apps/workspace`, new app): the client app at an address of its own for tenant one, with a first staff-only block (a note for the team). Checks and import rules keep staff code out of the customers' app and console code out of the workspace.

Client app: the invitation page and the workspace picker load as chunks of their own, with a view while they load; the sign-in page has a `main` and larger controls. Nothing about who gets in changed.

## Readings
| What | Target | Read |
| --- | --- | --- |
| K1 isolation | 0 leaks | 0 (4,849 cases), main c504fa1d67 |
| K2 permissions | 100 % | 26,275 of 26,275, main c504fa1d67 |
| K6 first load, navigation | 350 kB, 150 ms | 340.96 kB on this head; p95 112 ms, main c504fa1d67 |
| Browser time of the track | 52 + 22 s | 44.0 + 15.8 s on this head |
| Accessibility | 0 serious | 0 in 14 states; `test:a11y` 64 passed in 536.7 s of 566 |
| Whole `test:e2e` | pass | 264 passed in 2,334.5 s of 2,400, commit 47fd2d1354 |
| Whole verify | exit 0 | exit 0 on a0f1752ed7 (163,002 passed) |

On this head (main ce3475a2dd merged): typecheck, lint, check, `frozen --reviewed`, `e2e-gate --reviewed`, 4,978 component tests of admin, client, workspace, blocks-staff and i18n, both browser files.

## Not met, not verified
- **The whole verify of this head is owed**: the last whole green one was before bundles 15 and 16, the restore repair (S17) and main ce3475a2dd. GitHub's run on what lands this track is that verify.
- **Step S15b (acceptance) is blocked, not passed**: `test:pwa` needs 82.9 s of its 60 s since main's new tests. The keeper has it. K1 and K2 were not read again after c504fa1d67; this track changes no server code.
- No browser test runs a restore to its end: the local stack has no source of copies. The real server judges the start up to that point.
- Keeping only some deleted records deleted still needs the command (RUNBOOK).
- `apps/workspace` has never run on a host.

## Reviews
Every step was read by an agent that did not see the work. Sign-in on Fable at high: the server entry of the staff workspace (S13a) and the sign-in pages after the merge of TUI08. Nothing is owed in `FABLE_OWED.md`.

## Open findings
TUI19-13a-1 (low, T19W's server), TUI19-14-1 (low, controls under 44 px on phones, TUI01's), TUI19-15a-1 (a server test near its 5 s). For the keeper: `test:e2e` and `test:a11y` are close to their limits.

## Not from blocks
Alerts, health, customer list and figures, waves (list, create, one), change sets, restore (choose, run), catalogue: NOT FROM BLOCKS: the console has no blocks that read staff procedures before TUI22; `docs/design/part-60.md` section 11 has TUI19 built as planned and converted later. Sign-in page of the staff workspace: NOT FROM BLOCKS: shown before any page configuration can be read.

## Deploy: nothing
No migration, no online step, no new variable for an app that exists. `apps/workspace` is a new app that nothing deploys: when the owner wants it, `docs/HUMAN_TODO.md` TUI19-1 (hosting project, `WORKSPACE_HOST`, `WORKSPACE_TENANT_HOST`, the feature `staff` for tenant one). Without its two names it answers 503 and stops nothing.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_016VpDmnq3mEQTFeFkgjKumt
