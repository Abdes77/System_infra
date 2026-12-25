# Hand-over of track TPO11, 25 December 2026, 02:59 UTC

Kept current because the account may stop at its weekly limit (orders 492, 627). Session: session_016RdqYiekRyqCdXyACGjXB7, check-in trig_012a5FLAVjoJsxBMN12ko5vA (minute 44).

**Closed (built and reviewed):** TPO11S01a, TPO11S01b (LinkedIn's facts).
**Open:** TPO11S02a (the two packages). Built at c54740b97 with a full `pnpm verify` exit 0 (4,204 s). Its review has changed tests and runs its own full verify since 02:08 (log `.tmp/tpo11-verify-review.log`); its changes so far are `autobuild/handoff/TPO11/open-review.patch`. They are not proven until that run ended with exit 0.

**Next, in this order**
1. When the reviewer has written `autobuild/reports/TPO11S02a.review.md`: `node autobuild/ab.mjs pause "boundary"`, then `node autobuild/ab.mjs gate --wait 540`. Without a reviewer (new container): `node autobuild/ab.mjs next` and start the review again; the patch may be given to it.
2. In a clean tree: `bash autobuild/handoff/TPO11/merge-tpo9.sh 31a198e21` (copy it out of the tree first). TPO9 is finished and holds `main` fccd63fb6, so this is one merge for both; it leaves the merge staged: everything as in TPO9's head plus this track's own files and lines. Then `pnpm install`, typecheck, lint, check, tests of `packages/posts*`; commit. Tried at 02:57 in a copy with 31a198e21: lint and the typecheck of the four packages exit 0, 5,712 tests passed; `pnpm check` was run only on the merge of the older head 84ea1fda2 (exit 0), so run it.
3. Install the corrected plan: `git apply autobuild/handoff/TPO11/replan.patch` (33 defects repaired, the live tool split into S11a and S11b), `node autobuild/ab.mjs replan`, commit, push. Do not build S02b or later from the briefs in `autobuild/steps/` before that.
4. Drop and rebuild the local test database (order 165), `node autobuild/ab.mjs resume`, go on with the loop (no pull request before the closing: orders 675, 684).

**From S02b on** a step closes by a full local `pnpm verify` of its final commit, after its review, in a clean worktree: `node autobuild/steps/tpo11-checks.mjs prove <id>` in the background, while the next step is built. The next gate stays shut (`closed <id>`) until it ended with exit 0; run `closed` by hand before each gate and add its line to `autobuild/handoff/TPO11/runs.md`. Rules: `TPO11-COMMON.md` section 4. Closing by GitHub (order 629) is over.
