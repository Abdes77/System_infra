# Hand-over of track T12H (chain F)

Written 25 December 2026, 07:58 UTC. Pull request 221 (draft). Check-in trig_01ASCpkdMoH1kVLoAZGyJw7S.

- **Done and reviewed:** T12HS01 (02f3460ce, closed by GitHub run 51714164774) and T12HS01b (b8f872385; review: no
  changes needed). The plan has 28 steps: T12HS01c is new, the briefs of T12HS02a, T12HS02b and T12HS03 are corrected.
- **T12HS01b is closed:** GitHub run 51734291994 on 176bb5a0b (main 3709b473e merged), all jobs green.
- **In work:** T12HS01c is built (3ff535588), its review (fable, high) runs. `node autobuild/ab.mjs next` says where it stands.
- **Before the last gate of T12HS01c** (after its review): `node autobuild/ab.mjs pause "plan change"`, the gate, then
  `python3 autobuild/handoff/T12H/next/apply2.py autobuild`, `apply3.py`, `apply4.py` and `apply5.py` the same way, delete the folder `next`, then `validate`,
  `replan`, `resume`, `next`. They correct the briefs of T12HS02a to 16a (four readings before the build)
  and give T12HS06 the migration `platform/1211` (1203 is T12I's).
- **Pushing:** this session pushes only `claude/final-build-t12h`; the gate does it by itself. A GitHub run which that
  starts and which only waits is cancelled (order 675).
- **Closing a step (orders 675 and 684, 25 December 02:45):** a local full `pnpm verify` with exit 0 on the step's
  commit, or GitHub's green job `verify` on it; red or cancelled closes nothing. The plan's checks take both.
- Steps after S01 use S01's membership rule (`docs/contracts/tenancy.md` 1.1), stricter than
  round 4's text: an ADMIN-only membership passes only for a role with CREATEROLE that is none of the app's.
