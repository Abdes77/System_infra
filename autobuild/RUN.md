# TAS3: hand-over at the account's pause, 24 December 2026, 07:35 UTC

**Done and reviewed (9 of 12):** S01, S02, S03a, S03b, S04, S05, S06, S06b, S07.
**Built, gate passed, NOT reviewed:** TAS3S08 (harden), attempt 1. Verify exit 0 in 2218 s; K1 0 leaks in 247 s.
**Left:** the review of S08, then S09 (acceptance), S10 (documents), then the closing (`autobuild/CHAIN.md`, step 6).
Nothing is half built; the tree is the branch.

## Next step: the review of TAS3S08

It is the independent review of the whole track (tenant table, speaker-only rule, counters): it belongs
on Fable at high. `autobuild/SPEC.md`, "Independent review", points 2 to 6, from where it stands now
(the run is paused after the build gate passed, no review is issued):

1. Another session: `node autobuild/ab.mjs takeover --lean`, then set its own check-in with `ab.mjs watchdog <id>`.
2. Read the Fable usage of the account that runs it (`usageScopes`; under 0.70 on the account paused here,
   0.43 at 07:25). Under 0.70: in `plan.json` add `"fable"` to `models` and make S08's `review` fable at high.
   Otherwise change nothing; the reviewer writes the line in `FABLE_OWED.md`.
3. `ab.mjs resume`, `ab.mjs next`: the review is issued. Delete this file in the same turn, before `next`.
4. Afterwards both fields back to Opus and a line in `PLAN_REVIEW.md`, as the SPEC says.

What the reviewer should know from S08's report: existing voice tests and shared test helpers outside
"Owns" were reworked to stay under 20 s (no case dropped, the builder says: check it).

## Traps

- **Never edit a brief or `plan.json` while a step is issued**: the gate puts it back and fails the step.
  Between steps: `ab.mjs pause` before the gate of the review, then edit and `ab.mjs replan`.
- **main is cc4631227**, the branch holds 9ea694e61. Merge between steps only (after S08's review, before S09);
  about 23 files conflict. The last merge needed one agent for the conflicts and one for the repair and full verify.
  Order 260: main now rebuilds the grown local test database by itself.
- **K1:** 0 leaks, but around its 240 s. The chain session said: report the full reading, row "not met", go on.
- **Voice test folder:** 16.4 to 19.0 s of its 20 s.
- A full verify takes 33 to 38 minutes here; `limits.test.ts` of server-admin and `prune-test-tenants.test.ts`
  fail when the local test database has grown, and pass on a rebuilt one.
- `test:e2e` whole and local may stand as "not run whole locally" (order 132); GitHub's `e2e` is the proof.

## To pass on at the closing

- **TAS8:** whichever of TAS3 and TAS8 lands second adds the four rows of `assistant/rules/voice.ts` (all `never`,
  text in S05's report) and joins the `assistant` objects of `en.json`.
- **TAS7:** the microphone must say before the first recording that sound is kept (`keeping` of `voice.recordingList`).
- **TUI08:** the limits `voice.user_day_seconds` and `voice.seconds_month` in the plan page.
- **packages/ui, right to left:** the `Switch` thumb leaves its track, `DialogContent` stands half outside on a phone
  (order 256 may repair the dialog; S06b works around it on its own page).
- The lines `For the chain session:` in every report, first S08's: four hanging speech calls make the workspace's other requests
  in that process wait 2 s and get `TENANT_BUSY` where limits are enforced.
- Order 81: this branch holds none of the PDF files' commits (checked on 23 December).
- Not verified: anything against Azure (no key), MP4 from Safari, the live word error rate.
