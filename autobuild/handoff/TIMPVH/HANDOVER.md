# TIMPVH, hand-over (25 December 2026, 03:40 UTC)

Track session `session_016RdqYmk1GTFEK8bqcYL78Y`, check-in `trig_01W7mXM3Bh8gxVVkKa3Mepns` (minute 34). Rules: `CHAIN.md` with `CHAIN_F.md`.

**Done:** S01 to S03, reviewed; S02 and S03 also by a second independent reader (`autobuild/reviews/TIMPVHS0*-second-review.md`): accepted, their low findings are work of S07.
**The briefs in `autobuild/steps/` are current.** Next command: `node autobuild/ab.mjs start` (or `gate --wait 540` when a step's agent has just ended).
**Later:** when S06 is closed, start the independent review by `autobuild/reviews/TIMPVH-fable-brief.md` (fable, high, read-only), beside S07; pause before the last gates of S07 and S07b, as `PLAN_REVIEW.md` says.
**At the closing:** `claude/chain-f-repairs-7` changes `connectors/call.ts` too; TIMPVG and TIMPVM add `import_*` operations that need `sources: ['import']`.
**Nothing deployed, nothing bought, no vendor called.**

**Update, 04:47 UTC:** S04a is built, its gate passed and it is pushed (56596afb2). Its review and a second independent reading are running. If they were cut off: `node autobuild/ab.mjs start` prints the review again; the second reading (sign-in, a client per connection; form as for S03) goes to `autobuild/reviews/TIMPVHS04a-second-review.md`. Then S04b.
