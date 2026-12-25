# TAS8: hand-over (chain F, 25 December 2026, 04:05 UTC)

Branch `claude/final-build-tas8-f`; check-in trig_01YVza2RqCD1yYZyfhfKqSNb (minute 4). 15 of 17 steps done.

## Done
- `main` b069e2035 is merged (c3279f492), report `autobuild/reports/TAS8-merge-main.md`; a Fable reading of the merge found nothing lost.
- Briefs of TAS8S11r and TAS8S12r and the checks of TAS8S12r brought to the merged code.

## Open
- **TAS8S11r, attempt 1: its commits named "wip" are neither gated nor reviewed.** The permit is rewritten to closed sentence forms (`assistant/permit-forms.ts`), all points of the readings are worked off; the state and the next command are at the end of `autobuild/reports/TAS8S11r.notes.md`, the draft of its report is `autobuild/reports/TAS8S11r.draft.md` (delete it when the report is written). Open: a full `pnpm verify` with exit 0, a third hostile reading of the permit (result, if finished: `autobuild/reports/TAS8S11r.reading-permit-3.md`), the report.
- Then `node autobuild/ab.mjs gate --wait 540`, the review on Fable (it is also the review of the merge), its gate, and the way back of `autobuild/PLAN_REVIEW.md` ("Hand-over"): pause while the reviewer runs, afterwards fable out of `models`, `max_attempts` 4, review of TAS8S11r to opus, replan, resume.
- After the review: tell chain F's chain session the reviewed commit; TAS1 waits for it before its S07.
- Then TAS8S12r, then closing (`CHAIN.md` step 6, `CHAIN_F.md` difference 10).

## After a stop
If the builder is gone: `node autobuild/ab.mjs takeover --lean`, `start`, and start the builder it prints; it finds the notes. Never `ab.mjs retry` while fable is in `models`.
