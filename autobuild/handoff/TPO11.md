# Hand-over of track TPO11, 25 December 2026, 02:15 UTC

Kept current because the account may stop at its weekly limit (orders 492, 627). Session: session_016RdqYiekRyqCdXyACGjXB7, check-in trig_012a5FLAVjoJsxBMN12ko5vA (minute 44).

**Closed (built and reviewed):** TPO11S01a, TPO11S01b (LinkedIn's facts).
**Open:** TPO11S02a (the two packages). Built at c54740b97 with a full `pnpm verify` exit 0 (4,204 s). Its review has changed tests and runs its own full verify since 02:08 (log `.tmp/tpo11-verify-review.log`); its changes so far are `autobuild/handoff/TPO11/open-review.patch`. They are not proven until that run ended with exit 0.

**Next, in this order**
1. When the reviewer has written `autobuild/reports/TPO11S02a.review.md`: `node autobuild/ab.mjs pause "boundary"`, then `node autobuild/ab.mjs gate --wait 540`. Without a reviewer (new container): `node autobuild/ab.mjs next` and start the review again; the patch may be given to it.
2. Merge TPO9's reviewed head 5985e7ba2 (branch claude/final-build-tpo9-e) without its run files (`autobuild/{plan,state}.json`, `SPEC.md`, `PLAN_REVIEW.md`, `steps/`, `reports/TPO9*`, `handoff/TPO9.md`), then `origin/main` (conflicts in `docs/DECISIONS.md` and `tools/checks/layout.mjs`: keep both sides); `pnpm install`; typecheck, lint, check, `packages/posts*`.
3. Install the corrected plan: `git apply autobuild/handoff/TPO11/replan.patch` (30 defects repaired, the live tool split into S11a and S11b), `node autobuild/ab.mjs replan`, commit, push. Do not build S02b or later from the briefs in `autobuild/steps/` before that.
4. Drop and rebuild the local test database (order 165), `node autobuild/ab.mjs resume`, open the draft pull request, go on with the loop.

**From S02b on** a step is closed by GitHub's green job `verify` on its final commit (chain F's chain session, 25 December): push once per step, nothing while a run that closes a step is going. The gate of the next step asks for it (`tpo11-checks.mjs closed <id>`, finished and tried by reading; run it by hand before each gate, for a run still going costs the waiting step an attempt).
