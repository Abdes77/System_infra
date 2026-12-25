# Hand-over of track T12H (chain F)

Written 25 December 2026, 18:58 UTC. Pull request 221 (draft). Check-in trig_01ASCpkdMoH1kVLoAZGyJw7S.

- **Closed** (table in `autobuild/GITHUB_VERIFY.md`): T12HS01, T12HS01b, T12HS01c.
- **T12HS02a** (c7f9adadc), **T12HS02b** (1b2afba0b) and **T12HS03** (4bdb4802d; review: no changes needed) are built and reviewed, not
  closed. The reviewer's full verify on 4bdb4802d was green (116,593 tests), but with `autobuild/state.json` uncommitted, so it is evidence, no proof.
- **Main 4cdcc8344 is merged** (18:55 UTC; read independently: `autobuild/reports/T12HmergeMain1.review.md`). Its payment guards name the
  roles they bind and not `erp_ops`; the new step **T12HS03b** closes that before any tick becomes `erp_ops`. The full run comes after it.
- **One full run for up to four steps** (`autobuild/GITHUB_VERIFY.md`): the next one on the head after T12HS03b. It needs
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
