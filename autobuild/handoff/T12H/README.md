# Hand-over of track T12H (chain F)

Written 25 December 2026, 03:07 UTC. Pull request 221 (draft). Check-in trig_01ASCpkdMoH1kVLoAZGyJw7S.

- **Done and reviewed:** T12HS01 (commit 02f3460ce). The plan has 27 steps after four rounds.
- **Verify open:** GitHub run 51714164774 on 02f3460ce. When its job `verify` is green, write the line of
  T12HS01 in `autobuild/GITHUB_VERIFY.md` (step, full commit, run id, success, yes, base fccd63fb63f93ec871f86f1bf6579edced6a0bf7).
  Do not push while it runs: a push cancels it.
- **Next command:** `node autobuild/ab.mjs next`. The next step may be built meanwhile; its gate
  stays shut until that run is green.
- **Closing a step (orders 675 and 684, 25 December 02:45):** a local full `pnpm verify` with exit 0 on the step's
  commit, or GitHub's green job `verify` on it; red or cancelled closes nothing. The plan's checks take both.
- Steps after S01 use S01's membership rule (`docs/contracts/tenancy.md` 1.1), stricter than
  round 4's text: an ADMIN-only membership passes only for a role with CREATEROLE that is none of the app's.
