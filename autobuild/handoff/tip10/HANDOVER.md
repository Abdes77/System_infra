# Hand-over of track TIP10

Session `session_016RdqYjjaQxgH3BgHzgpWfJ`, chain F, branch `claude/final-build-tip10`. `autobuild/state.json` says how far the
steps are and `node autobuild/ab.mjs start` gives the next action; this file holds only what they do not say.

- 25 December 2026, 03:45 UTC: the corrected ten-step plan is applied (`autobuild/PLAN_REVIEW.md`, five rounds) and TIP1's KPI
  runner is in the tree unchanged (commit 61163375c of `claude/final-build-tip1`).
- 25 December 2026, 20:00 UTC: S01 to S05 and S09 done and reviewed, briefs corrected (round 8 of `PLAN_REVIEW.md`); `main` (cf5644d00) merged between S03 and S04 (conflict only in
  `docs/DECISIONS.md`, both sides kept). Then `main` (44bf6a0d1, with TAS3) merged after S09. Next: S10. What S03 cannot read is listed in `autobuild/reports/TIP10S03.review.md`.
- **25 December 2026, 20:45 UTC, stopped by the account's weekly limit (open again on 31 December, 13:00 UTC).** Done and reviewed: S01 to
  S05, S09 (6 of 10). S10 is built but not gated and not reviewed: its code is in the commit marked "WIP, not reviewed". Its full
  `pnpm verify` began at 20:23 UTC (`.tmp/tip10/verify-TIP10S10.log`, not in git); no end seen yet when this was written.
  - **Go on:** `pg_ctlcluster 16 main start`; read the end of that log. `VERIFY-END exit 0` and `autobuild/reports/TIP10S10.md`
    there: run the gate. Else resume the builder, or start it again with the prompt of `node autobuild/ab.mjs next`, telling it that its
    code is in the tree and that report and full verify are missing. The step's base is `29ee75d56`; the WIP commit lies inside it.
  - Then the review of S10 (all changes since `29ee75d56`), S07, S06, S08, and the closing.
  - The merge of `main` (fbaad2be6) was read independently: sound. Its two small text corrections are still to be made between two
    steps: in `docs/DECISIONS.md` ("eleven fixtures": the client's file holds both devices in all thirteen but for the one fault of three)
    and in `docs/ARCHITECTURE.md` (the line that names only `microphone=(self)` names the camera too).
- To change the plan between two steps: `ab.mjs pause <reason>` before the gate that closes a step, the gate, edit, `ab.mjs replan`,
  `ab.mjs resume`, `ab.mjs next`.
- **TAS3** is in `main` and joined: the client sends camera and microphone `(self)`; `docs/THREAT_MODEL.md` says it.
- `hardening.md`, `s02-hardening.md`, `camera-security.md`, `reader-packages.md`: the readings the plan rests on.
- A slow `pnpm verify`: rebuild `erp_test` between two steps with no test running (drop, `pnpm db:setup`, `pnpm db:migrate`).
- This folder is deleted when the track closes.
