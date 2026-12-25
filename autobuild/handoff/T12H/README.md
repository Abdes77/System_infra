# Hand-over of track T12H (chain F)

Written 25 December 2026, 20:40 UTC. Pull request 221 (draft). Check-in trig_01ASCpkdMoH1kVLoAZGyJw7S.

- **Closed** (table in `autobuild/GITHUB_VERIFY.md`): T12HS01, T12HS01b, T12HS01c.
- **Built and reviewed, not closed:** T12HS02a (c7f9adadc), T12HS02b (1b2afba0b), T12HS03 (4bdb4802d), T12HS03b (f1f109dda).
  The full run for these four started on the commit "the migrator and the dated parts" at 20:40 UTC. Exit 0: four `local` lines in
  `autobuild/GITHUB_VERIFY.md` with that commit and base 4cdcc8344. A red one: find the cause, it closes nothing.
- **Main 4cdcc8344 is merged** (`autobuild/reports/T12HmergeMain1.review.md`). **Main 44bf6a0d1 is not**: eight conflicts, among them
  `tenancy.md`, `migrate.ts` and `purge.ts`; merge it before T12HS04a, with an independent reading of the merged contract text.
- **One full run for up to four steps** (`autobuild/GITHUB_VERIFY.md`): the next one on the head after T12HS03b. It needs
  about 80 minutes with nothing beside it.
- **The plan** (29 steps) holds the corrections of all seven readings of 25 December; no plan change is waiting.
- **Models (orders 871, 874, 877):** Fable only for the one review of a step that changes who reaches tenant data; every other
  reading on Opus high.
- **Pushing:** this session pushes only `claude/final-build-t12h`; the gate does it by itself. A GitHub run which that
  starts is cancelled, and hand-made commits carry `[skip ci]` (order 675).
- **Closing a step (orders 675 and 684, 25 December 02:45):** a local full `pnpm verify` with exit 0 on the step's
  commit, or GitHub's green job `verify` on it; red or cancelled closes nothing. The plan's checks take both.
- Steps after S01 use S01's membership rule (`docs/contracts/tenancy.md` 1.1), stricter than
  round 4's text: an ADMIN-only membership passes only for a role with CREATEROLE that is none of the app's.
