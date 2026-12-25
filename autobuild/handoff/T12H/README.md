# Hand-over of track T12H (chain F)

Written 25 December 2026, 13:45 UTC. Pull request 221 (draft). Check-in trig_01ASCpkdMoH1kVLoAZGyJw7S.

- **Closed** (table in `autobuild/GITHUB_VERIFY.md`): T12HS01, T12HS01b, T12HS01c.
- **T12HS02a** is built and reviewed (c7f9adadc) and not closed: its first local full verify (57e8826e6) had one red of 115,865,
  a time miss of main, repaired in main's pull request 251, which is merged (4240a11a5). It closes with the next full run.
- **One full run for up to four steps** (`autobuild/GITHUB_VERIFY.md`): the next one on the head after T12HS03 or T12HS04a. It needs
  about 80 minutes with nothing beside it.
- **The plan** (28 steps) holds the corrections of all seven readings of 25 December; no plan change is waiting.
- **Models (orders 871, 874, 877):** Fable only for the one review of a step that changes who reaches tenant data; every other
  reading on Opus high.
- **Pushing:** this session pushes only `claude/final-build-t12h`; the gate does it by itself. A GitHub run which that
  starts is cancelled, and hand-made commits carry `[skip ci]` (order 675).
- **Closing a step (orders 675 and 684, 25 December 02:45):** a local full `pnpm verify` with exit 0 on the step's
  commit, or GitHub's green job `verify` on it; red or cancelled closes nothing. The plan's checks take both.
- Steps after S01 use S01's membership rule (`docs/contracts/tenancy.md` 1.1), stricter than
  round 4's text: an ADMIN-only membership passes only for a role with CREATEROLE that is none of the app's.
