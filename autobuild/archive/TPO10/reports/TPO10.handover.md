# TPO10: hand-over

**30 December 2026: all 19 steps are done and reviewed, the run is archived here.** What is left stands at the end of this first part; the rest of the note is history.
- TPO10S15a: `Verify: exit 0` is GitHub's whole run on draft pull request 299, head `4fb3776b5` (151,063 tests, browser suite green). Its review added three passages to documents.
- Left: main merged once more after the archive, the checks and the whole run on that head, then "ready" to the chain session, which alone puts the pull request in the lane. The check-in stays until it answers "merged".

- A new container needs `git fetch --unshallow origin` before `frozen.mjs --reviewed`: in a shallow clone it finds no old merges and fails.
- TPO10S15a: documents and report are written, not yet gated. First full verify of the merge commit: exit 1, 149,649 passed, 6 failed in 3 files outside the track (`server-admin/test/revenue/deletion.test.ts`, `server-admin/test/restore/imports.test.ts`, `server/test/sites/door/review-order41.test.ts`); each passes alone. A second full run goes on the step's documents with main 13d894911 merged (a temporary commit in a worktree), the browser suite behind it. Its line `Verify: exit <n>` goes into the report, then gate, review, `finish`, closing (CHAIN.md step 6 a to c, with main 13d894911 merged on the branch), "ready" to the chain session; no pull request.
- Rules from the chain session (30 December): GitHub's run on the pushed head of a DRAFT pull request ("Final build, TPO10: ...", first line "draft, not for the lane") may take the place of the local full verify, every job green; at most one run at a time, none while a pull request of the lane waits for a machine. Known reds of main 13d894911, not ours: `review-order41.test.ts`, `restore/imports.test.ts`; pull request 292 is their repair: take main with it, then run again. Second local run (the step with main 13d894911): exit 1, 149,662 passed, 5 failed: `ads-wire-google/test/media.test.ts` (one-second limit, under load; 292 does not touch it) and `server-admin/test/revenue/deletion.test.ts` (both runs: `tools/db/prune-test-tenants.test.ts` leaves a sign-up of 1977 with its funnel event, which the clean-up cannot delete; by file order; told to the chain session). Typecheck, lint and check were green. The gate's base is 52b314222; the WIP commit and a merge of main on top are fine for it.
- `pnpm test:e2e`: 235 passed, exit 0, on the step's documents with main 13d894911 merged (30 December, 01:19 UTC, local).
- Next: 292 in main -> merge main, push, draft pull request (or a local run when the queue is long) -> every job green -> `Verify: exit 0` with the run named in the report of TPO10S15a -> gate, review, closing.

---

# Before: hand-over, 25 December 2026 (chain F, branch claude/final-build-tpo10-f)

Chain session: `session_016RdqYhGuzd8qWTWriut11c`. Rules: `autobuild/CHAIN_F.md` on `claude/compassionate-lovelace-r7jxjf`.

**Done and reviewed (18 of 19):** S01a, S01b, S02, S03, S04, S05, S07, S07b, S08, S08b, S08c, S09, S10, S11, S12, S13, S14, S14b. Everything else is in `autobuild/state.json`.
**Next:** TPO10S15a (documents and acceptance), then the closing. Main c235e15c7 (with TPO9) was merged after S14b.

**Stopped at the account's weekly limit, 25 December 2026, 20:45 UTC; it opens again on 31 December, 13:00 UTC.**
- TPO10S15 wrote the documents, and its full `pnpm verify` ended with exit 0 (144,382 tests). One check of the plan counted main's own edits and could not pass; it is repaired, and TPO10S15a takes the step over (brief `autobuild/steps/TPO10S15a.md`: compare, gate commands, report; no new full run).
- To go on: if the machine is new, `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`; then start the builder of TPO10S15a with the prompt that `node autobuild/ab.mjs next` prints.
- Then: gate, review of S15a (Opus, high), gate, `ab.mjs finish`, closing by `CHAIN.md` step 6 with `CHAIN_F.md` 10 and `CHAIN_C.md` 9: archive, delete `autobuild/specs/TPO10/`, merge main again, `pnpm install`, `pnpm verify`, `pnpm test:e2e`, `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, draft pull request, "ready" to the chain session.
- No review of Fable is left in this track (board orders 871, 874, 877). Open findings: none in the package; the live tool's one open case stands in `docs/HUMAN_TODO.md` 12.TPO-8.
**To go on:** same session: `node autobuild/ab.mjs start`, then the loop of `autobuild/ORCHESTRATOR.md`. Another session: `node autobuild/ab.mjs takeover --lean` first. If a step was running when the account stopped, its unfinished work is in the working tree of that container only; `start` issues the step again.

**Merged:** TPO9's finished head 31a198e21 and main b0f3c081f, after S08. S08b's full verify (exit 0, 119,991 tests) ran on the merged state.
**Not merged:** later commits of `main`. It is merged once more at closing.

**Traps**
- Never change `packages/posts` here; findings for TPO9 go to the chain session.
- Every step protects `autobuild/steps/tpo10-checks.mjs`, and a gate issues the next step at once. To change a later brief: `pause`, then the last gate of the step, then edit, `replan`, commit, `resume`.
- One full `pnpm verify` takes 40 to 45 minutes here; plan a build step with its review at about 75 minutes.
- The briefs of S08 to S15 were read several times against the code and Meta's pages (`autobuild/PLAN_REVIEW.md`, the later sections). The most important live question is `ig_publish_twice`.
- Fable only for the one required review of tenant isolation, sign-in, permissions or money (orders 871, 874, 877); no step left here has one.
