# Hand-over of track T12H (chain F)

Written 25 December 2026, 22:25 UTC. Pull request 221 (draft). Check-in trig_01ASCpkdMoH1kVLoAZGyJw7S.

- **Closed** (table in `autobuild/GITHUB_VERIFY.md`): T12HS01, T12HS01b, T12HS01c.
- **Built and reviewed, not closed:** T12HS02a (c7f9adadc), T12HS02b (1b2afba0b), T12HS03 (4bdb4802d), T12HS03b (f1f109dda).
  Their first full run (37c248486) was red: 4 of 137,446 tests, slow cases of `monday-long.test.ts` that reach the limit of 5 s
  in a long run. Main had repaired them (359b8521c); that commit's two test files are taken over in 57b577ee9. The repeated
  run on 57b577ee9 was cut off by a restart of the container (22:23 UTC, during the tests, typecheck, lint and check were ok): no result.
- **Paused until Thursday 31 December 13:00 UTC** (chain session, 22:10 UTC: usage; no agent, builder or review; a check-in is
  answered with one word). Then, in this order: `pg_ctlcluster 16 main start`; merge main; the independent reading of the merged
  contract text; the full run on that head, detached from the shell (it takes up to two hours) and with nothing beside it; exit 0:
  four `local` lines in `autobuild/GITHUB_VERIFY.md` with that commit and its base; `node autobuild/ab.mjs resume`, `next`: T12HS04a.
- **Main 4cdcc8344 is merged** (`autobuild/reports/T12HmergeMain1.review.md`). **Main after it is not** (978601735 at 21:23 UTC): eight conflicts, among them
  `tenancy.md`, `migrate.ts` and `purge.ts`; merge it before T12HS04a, with an independent reading of the merged contract text.
- **One full run for up to four steps** (`autobuild/GITHUB_VERIFY.md`): the next one as said above. It needs
  80 minutes to two hours with nothing beside it.
- **The plan** (29 steps) holds the corrections of all seven readings of 25 December; no plan change is waiting.
- **Models (orders 871, 874, 877):** Fable only for the one review of a step that changes who reaches tenant data; every other
  reading on Opus high.
- **Pushing:** this session pushes only `claude/final-build-t12h`; the gate does it by itself. A GitHub run which that
  starts is cancelled, and hand-made commits carry `[skip ci]` (order 675).
- **Closing a step (orders 675 and 684, 25 December 02:45):** a local full `pnpm verify` with exit 0 on the step's
  commit, or GitHub's green job `verify` on it; red or cancelled closes nothing. The plan's checks take both.
- Steps after S01 use S01's membership rule (`docs/contracts/tenancy.md` 1.1), stricter than
  round 4's text: an ADMIN-only membership passes only for a role with CREATEROLE that is none of the app's.
