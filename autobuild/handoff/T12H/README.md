# Hand-over of track T12H (chain F)

Written 25 December 2026, 12:20 UTC. Pull request 221 (draft). Check-in trig_01ASCpkdMoH1kVLoAZGyJw7S.

- **Closed** (table in `autobuild/GITHUB_VERIFY.md`): T12HS01, T12HS01b, T12HS01c.
- **T12HS02a** is built and reviewed (c7f9adadc). A local full verify on the merge of main 1d977f9e2 closes it (the first, on 57e8826e6, had one red of 115,865: a time miss that main has repaired since): then its line in
  `autobuild/GITHUB_VERIFY.md`, `node autobuild/ab.mjs resume`, `next`.
- **The plan** (28 steps) holds the corrections of all seven readings of 25 December; no plan change is waiting.
- **Models (orders 871, 874, 877):** Fable only for the one review of a step that changes who reaches tenant data; every other
  reading on Opus high.
- **Pushing:** this session pushes only `claude/final-build-t12h`; the gate does it by itself. A GitHub run which that
  starts is cancelled, and hand-made commits carry `[skip ci]` (order 675).
- **Closing a step (orders 675 and 684, 25 December 02:45):** a local full `pnpm verify` with exit 0 on the step's
  commit, or GitHub's green job `verify` on it; red or cancelled closes nothing. The plan's checks take both.
- Steps after S01 use S01's membership rule (`docs/contracts/tenancy.md` 1.1), stricter than
  round 4's text: an ADMIN-only membership passes only for a role with CREATEROLE that is none of the app's.
