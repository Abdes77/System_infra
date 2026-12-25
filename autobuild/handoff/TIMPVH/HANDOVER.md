# TIMPVH, hand-over (25 December 2026, 02:15 UTC)

Track session `session_016RdqYmk1GTFEK8bqcYL78Y`, check-in `trig_01W7mXM3Bh8gxVVkKa3Mepns` (minute 34). Rules: `CHAIN.md` with `CHAIN_F.md`.

**Done and reviewed:** S01, S02 (S02 also by a second independent reader on the strongest model: pass, three low findings, now work of S07).
**Building:** S03: written, in its full verify since 02:19 UTC; `TIMPVHS03-in-progress.patch` here is a copy of the code at 02:35 (unverified, no report yet).
**Next command:** when S03's builder has ended: `node autobuild/ab.mjs gate --wait 540`. If the container is gone: `node autobuild/ab.mjs start` and build S03 again from its brief.

**Waiting to be put in** (they may not change while a step is open):
1. When S03's review agent has ended: `node autobuild/ab.mjs pause "briefs"`, then the gate.
2. Copy this folder's `briefs/*` to `autobuild/steps/`, `plan.json`, `PLAN_REVIEW.md` and `SPEC.md` to `autobuild/`, and `TIMPVHS02-second-review.md` to `autobuild/reviews/`; compare first with what the tree holds. The briefs carry the adversarial reading (`next-steps-adversarial.md`) and the three findings.
3. `validate`, commit, `replan`, `resume`, `next`.
4. Delete this folder's copies once they are in.

**Later:** when S06 is closed, start the independent review by `autobuild/reviews/TIMPVH-fable-brief.md` (fable, high, read-only), beside S07; pause before the last gates of S07 and S07b, as `PLAN_REVIEW.md` says.
**Nothing deployed, nothing bought, no vendor called.**
