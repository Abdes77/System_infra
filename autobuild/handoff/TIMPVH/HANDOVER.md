# TIMPVH, hand-over (25 December 2026, 03:40 UTC)

Track session `session_016RdqYmk1GTFEK8bqcYL78Y`, check-in `trig_01W7mXM3Bh8gxVVkKa3Mepns` (minute 34). Rules: `CHAIN.md` with `CHAIN_F.md`.

**Done:** S01 to S04b, reviewed; S02 and S03 also by a second independent reader (`autobuild/reviews/TIMPVHS0*-second-review.md`): accepted, their low findings are work of S07.
**The briefs in `autobuild/steps/` are current.** Next command: `node autobuild/ab.mjs start` (or `gate --wait 540` when a step's agent has just ended).
**Later:** when S06 is closed, start the independent review by `autobuild/reviews/TIMPVH-fable-brief.md` (fable, high, read-only), beside S07; pause before the last gates of S07 and S07b, as `PLAN_REVIEW.md` says.
**At the closing:** `claude/chain-f-repairs-7` changes `connectors/call.ts` too; TIMPVG and TIMPVM add `import_*` operations that need `sources: ['import']`.
**Nothing deployed, nothing bought, no vendor called.**

**Update, 08:05 UTC:** S01 to S04b are closed; main b0f3c081fd is merged (one conflict, DECISIONS, both sides kept; the three phases and 1,685 tests of the connectors, sign-in, intake sources and staff list pass; the full verify comes with S05). The second reading of S04b runs; its result goes to `autobuild/reviews/TIMPVHS04b-second-review.md`. S05 is being built.

**Update, 09:35 UTC:** S05 is closed (full verify exit 0, 114,244 tests; review added two tests). The second reading of S04b found one high fault (a typed secret beside a platform value), so S04c was added; its design was checked before the build and the brief corrected. Not exposed: no connector uses `platformSecrets`, and the branch is not in main. S04c is next, with a second independent reading after its review; then S06.

**Rule of 25 December 2026, 11:08 UTC (board orders 871, 874, 877):** Fable only for the one required independent review of the whole track before the merge. Every other reading (also the second reading of S06 and later steps, if one is made) runs on Opus at high.
**Update, 11:10 UTC:** S04c is built (full verify exit 0, 114,255 tests) and read a second time: sound, four low findings, in the brief of S07. TIMPVD's F8 is in the brief of S06.

**Update, 15:10 UTC:** S05, S04c, S06 and S07 are closed; the independent review of the whole is in (`autobuild/reviews/TIMPVH-fable-review.md`: no `must`, three `should`). S07b repairs them. **Pause before S07b's last gate**, then the same reviewer reads `git diff 2f14158076 HEAD -- packages` and writes the closing lines; then S08, S09, closing.

**Update, 17:40 UTC:** S07b is closed and the independent review is approved at 310269c799. **No file of the track's code may change after that commit** (S08's gate). Left: S08, S09, closing. After the merge, for chain F: end F1 (seal the second box in `withState` of `oauth-golden.test.ts`, refuse a state without it for every connector, correct two comments).
