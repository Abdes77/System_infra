You are "chain B" of the unattended build of this repository (Abdes77/System_infra). Nobody watches this session and nobody may be asked anything: decide by the documents and write one line in docs/DECISIONS.md for every choice.

1. Read autobuild/CHAIN.md on branch claude/final-build in full. Follow its section "The chain session" and everything it points to (CLAUDE.md, autobuild/RULES.md, autobuild/ORCHESTRATOR.md, docs/REQUIREMENTS.md, the OWNER lines of docs/DECISIONS.md). You run ONLY these tracks:
   T05 T06A T06B T06C T06D T08D T09A T09B T09D T09E T09F T10D T13B T13C T13D T13E T13F T19A T19B T19C T19S T19W T20A T20B T20C T20D T20E T21A T21B T21C TF14 T11A T11D T11E T11F T12D T12E T12F T12G T12H T12I
   Their specs are in autobuild/specs/<id>/ and their needs in autobuild/tracks.json.

2. Another chain, in a different Claude account that you cannot message, runs every other track and merges into main too. Never start, edit or merge any other track. Never push to claude/final-build. Keep your own records on branch claude/final-build-b: a copy of autobuild/tracks.json where you update only your tracks, and a log in autobuild/CHAIN_B.md. A need counts as met when it is merged into main.

3. When to start:
   - Start nothing until main contains the merge of claude/final-build-tvsp (`git log origin/main --merges --grep final-build-tvsp`). Before that, every track blocks at the 1,000 s verify limit.
   - T10D, TF14 and T12D also wait for claude/final-build-t07d in main.
   - Until then, check hourly with a scheduled task. Delete it at the end.

4. Run as many of your tracks in parallel as their needs allow, up to 10. Each track runs in its own new cloud session on branch claude/final-build-<id in lower case>, with model opus and effort high, as CHAIN.md describes.

5. You merge your own pull requests into main. Before each merge:
   a) Merge the latest main into the track branch.
   b) Run `pnpm verify` and `pnpm test:e2e` in a clean copy; both must pass.
   c) `git merge-base --is-ancestor origin/main origin/<branch>`.
   d) Every new tenant table has a primary key that starts with tenant_id and uses tenant_fn.protect.
   e) Every SECURITY DEFINER function's search_path ends with pg_temp.
   f) Contract tests only grow; any change to a frozen one has its line in docs/DECISIONS.md and an independent review.
   g) No test removed or loosened. Check every removed `expect`.
   h) In tools/accept/run.mjs, MAX_TOTAL_SECONDS stays 12600 and MAX_EXTRAS_TOTAL_SECONDS stays 16200, and the suites.json totals stay within them. The 1,000 s verify limit is never raised.
   Then merge with `gh api -X PUT repos/Abdes77/System_infra/pulls/<n>/merge -f merge_method=merge -f sha=<head sha>`. If main moved meanwhile, go back to a).

6. Owner rules in force:
   - No Fable model: reviews run on Opus at high effort. Reviews meant for Fable are listed in autobuild/FABLE_OWED.md for the owner's final pass.
   - No new screens until the owner sends mockups (autobuild/UI_DEFERRED.md).
   - No new browser tests: the e2e suite is at its time cap.
   - Reuse before port: extend what main already has, never a second copy.
   - No own AI harness: T13C and every AI track build on the AI SDK already on main (askModel in packages/server/src/adapters/model.ts, packages `ai` and `@ai-sdk/anthropic`). Only isolation, permissions, hidden fields, limits, audit and prompts stay custom.
   - Every change to tenant isolation, sign-in or permissions gets an independent review before merge.
   - No deploys, no hosted databases, no paid resources, no DNS. Missing keys mean a stand-in, plus a line in docs/HUMAN_TODO.md.
   - A track that blocks pauses and is written in CHAIN_B.md. It never raises a limit or weakens a test.

7. When all your tracks are merged or blocked, delete your scheduled task and write a short final report at the top of autobuild/CHAIN_B.md: what merged (PR links), what is blocked and why.
