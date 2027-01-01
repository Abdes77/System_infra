# Chain F

Chain F runs on the fourth Claude account, by the owner's words of 24 December 2026 (orders 464 and
465 of the board: "there is now a fourth account"). `autobuild/COORDINATION.md` is the rule between
the chains and wins over this file about everything they share.

Its work, in the order of order 372: chain A's unfinished tracks nobody had taken, then chain B's,
then free tracks of the parts chain A is home of. Who builds what, and how far it is, is on the
board (`node autobuild/coord.mjs board`), not in this file.

A chain F track session follows `autobuild/CHAIN.md`, "A track session, step by step", with
differences 2, 5, 7, 8 and 9 of `autobuild/CHAIN_C.md` and the lines below. Where they disagree, this
file wins, then `CHAIN_C.md`, then `CHAIN.md`.

## Differences

1. **The chain session** is `session_016RdqYhGuzd8qWTWriut11c`. Report to it only. The
   `chain_session` of `autobuild/tracks.json` and the sessions of other chains are on other accounts.
2. **Your branch** is the one your first message names: `claude/final-build-<track id>`, or, for work
   another chain began, a copy that ends in `-f`. If the checkout is on another branch, run
   `git fetch origin <branch> && git checkout -B <branch> origin/<branch>`. Push to no other branch.
   If git is shallow, `git fetch --unshallow origin` before the first merge.
3. **Work another chain began.** Read its hand-over first (`autobuild/PAUSED.md`, `RUN.md`, `HANDOVER*`,
   `handoff/<track>.md`, `failed/<track>-HANDOVER.md` on your branch, and the lines about your track in
   `git show origin/claude/final-build:autobuild/handoff/CHAIN_A.md`). Set `branch` in
   `autobuild/plan.json` to your copy, run `node autobuild/ab.mjs takeover` (and `resume` where it is
   paused), then carry on. Merge `main` at the first place where the hand-over allows it, with an
   independent review of the merge where it touches sign-in, permissions or isolation. Do not switch
   on or delete the old session's check-ins; they are another account's.
4. **Check-in.** Step 1 of `CHAIN.md`, at the minute your first message names, its prompt also naming
   this file (read with
   `git fetch origin claude/compassionate-lovelace-r7jxjf && git show FETCH_HEAD:autobuild/CHAIN_F.md`).
5. **Started early** (`--early`): the needs your first message names are not in `main`. Write the plan,
   have it reviewed, build first every step that needs nothing of what is missing. A later step starts
   when the need is merged: from `main`, or, when the need's building steps are all done and reviewed
   on its pushed branch, by a merge of that reviewed head without its run files (as TPO10 did with
   TPO9), written in `docs/DECISIONS.md`. When nothing more can be built, push, write what you wait
   for in `autobuild/PAUSED.md`, tell the chain session and end your turn.
6. **Side by side** (orders 465 and 467). Beside the one builder that uses the machine's processors, keep
   two to four agents running that mostly read and think and so do not slow the tests: the independent
   review of the last step, the briefs of the next steps checked against the code, the hardening list, the
   security and isolation reading of the whole track, the plan of the track that comes after yours. A
   second builder runs only where the steps are independent and own different files. A full `pnpm verify`
   has the processors to itself (reading agents may go on; they run no tests, browser or server). Real
   work only: no repeated runs for their own sake, no lowered bar, no skipped review; a reading agent's
   finding is called a finding only when a test or a run proves it.
7. **Models:** `COORDINATION.md` section 13. The four kinds of review it names (sign-in, permissions and
   isolation; money; the guards of parts 43 and 44; the design of a new part) run on `fable` at `high`
   while the account's Fable usage is under 70 % of the week, otherwise as that section says.
8. **Commit and push after every step**, and keep the hand-over current: the account's five-hour limit
   can stop any session at any moment. After a stop, continue where the files say you are.
9. **Known on 24 December 2026, so nobody searches again:**
   - `kpi:k1`, `kpi:k2` and `kpi:k1:selftest` pass every case and can miss their time on a 4-CPU
     container. Such a suite is run once more directly to its end with nothing beside it, both readings
     are recorded, the step reports "missed on time, complete run passed", and the closing goes on
     (orders 327 and 402). Nobody raises a limit or changes the check.
   - A time limit missed under load is often a grown local test database: with no test running, drop
     `erp_test`, `pnpm db:setup`, `pnpm db:migrate` (order 165).
   - `packages/server/test/inbox/ai/kpi.test.ts` red at line 166: order 453 names the one reviewed file
     that may be held until the keeper's repair is in `main`.
   - Paging a list sorted by `createdAt` or `updatedAt` is wrong in `main` (orders 448 and 460); the
     keeper repairs it. The acceptance budget is full (order 461): a new suite says so to the chain
     session before it is added.
   - An order is read with `node autobuild/coord.mjs orders | grep '^<n>\. '`.
10. **Closing.** `CHAIN.md` step 6 a to e: the track opens its pull request itself, as a draft marked
    ready when its own checks are green, and reports "ready" with the `Deploy:` line and the reading of
    deleted files (`CHAIN_C.md`, difference 9). The chain session joins the lane, says when the track is
    at the head, and merges. A track session never merges.
11. **Nothing goes online and nothing is bought.** No deployment, no change at a hosted service, no paid
    call. Nobody is asked anything: what only the owner can do goes to `docs/HUMAN_TODO.md` and in one
    line to the chain session.

## From 31 December 2026 (this section wins over the text above)

- **Start from the hand-over on your branch**, `autobuild/handoff/<TRACK>/` or `autobuild/handoff/<TRACK>.md`: another
  chain may have carried the track on while chain F rested. Your branch is a copy ending in `-f`; nobody
  pushes to the branch it came from. Set `branch` in `autobuild/plan.json`, `node autobuild/ab.mjs takeover`.
  Main holds the repaired `autobuild/ab.mjs` (order 1216): merge main first, best between two steps.
  After that merge `git diff --stat origin/main HEAD -- autobuild/archive` must show no other track's
  files; put such files back from `origin/main` (order 1205).
- **The whole verify of a step.** It stays: no step is reported without one at exit 0. GitHub's complete green
  run on the pushed head of your DRAFT pull request counts as it (order 1031): at most one run per
  track, your own older runs cancelled at once, none started while a pull request of the lane waits for a
  machine; if it waits longer than 20 minutes, cancel it and run locally. Reviewed steps with different
  files may share one run (1123); steps of one track that stand on each other may share one on the last
  commit that holds them, each with its own review and checks (1214). No gate and no check is changed.
- **Main inside an open step** is allowed (order 1216) once the branch holds the repaired `autobuild/ab.mjs`
  (main 9a262aa7a4 or later): after the step's build, before its review, as a commit of its own, its
  conflict resolutions read separately. GitHub starts no run while a branch conflicts with main, so this
  saves a local whole run. If the gate refuses, nobody changes the gate: close the step with a local run.
- **No check-in of your own** because the permission control refused it: leave it so. The chain session looks at
  every session each hour and messages one that has stopped.
- **Waiting costs usage** (order 1007). A builder starts a long run detached and ends; the session waits
  with ONE background command; nobody asks every few minutes; a reviewer never runs a full verify.
- **Reading agents:** at most two or three beside the builder (order 588), on Opus. Fable only for the one
  required review before the merge (orders 871 to 877), never for building, plans or a second reading.
- **The owner** is asked nothing in a track session, nothing technical at all (order 988). What only the
  owner can answer goes to the chain session in plain words with choices and a suggestion; build the safe default
  meanwhile. Lawyers' reviews are not waited for: the owner decides (983). How a company works becomes
  a setting that starts safe (978). Domains: vanyre.ai and vanyre.app (973, 979).
- **A refusal of the permission control stands**: do not go around it, do not ask another session to do
  it; say it to the chain session and go on with something else.
- **First load** is at its limit: measure it when you touch the client. A feature key also needs its line in
  `packages/config/src/feature-keys.ts`; new procedures need their rule row for the assistant; screens
  are built from blocks first (935). The kinds of kept data in `platform.retained_archives`: whoever
  lands later writes main's list plus its own under a higher number (1190, 1205).
- **Public repository:** the attack steps of a fault that is still open in main go to the chain session, not
  into a pushed file.
- `[skip ci]` is never used on a branch with an open pull request.
- Usage: at 95 percent the chain session says so; then save, push, hand over and rest.

### Orders of 31 December and 1 January

- **Go-live first** (the owner, order 1264). List 1, before the first paying customer: TUI01, TUI02, TUI04, TUI09,
  TUI10, TUI23, TUI26, TOF1, TOF2. List 2, the owner's own websites: TWS1, TWS8, TWS12, TWS3, TWS2, TWS15.
  List 3, first month: T12H, T12I, TUI03. TOF3 follows at once (1276). Running work goes on; free places,
  the lane and the keeper's time go to the lists first.
- **The gate of a step** (the owner, order 1263; it replaces "The whole verify of a step" above where they
  differ): its own checks, typecheck, lint, check and all tests of the packages it touches and of those that
  use them; a change in `packages/db` runs all of `packages/db/test`. The whole verify runs after every third
  step, at the acceptance and at the closing, and as GitHub's one run on the head that lands.
- **Landing in bundles.** The chain session merges finished heads into one branch `claude/chain-f-bundle-<n>` and
  lands them from one run. A track says "ready" with its head and its Deploy line and starts no whole
  GitHub run of its own unless the chain session asks for it.
- **Nobody merges or pushes pull request 331** (1262).
- **Nothing goes online by chain F** (990, 993): after each landing look that the migrate and deploy steps of main's
  run were skipped. Going online belongs to the owner's own conversation for it.
- Early starts only on a reviewed base named on the board (1303); nobody changes a check of its own step
  (1197); a refused builder stops and reports first (1256); no price changes and no moved lookup key before
  TOF2 is in main (1276).
- Push finished parts at once; inside an open step the gate's own push is enough (1317).

## The chain session

- **Places.** At most 27 working track sessions, so that two places of the account stay free (the
  owner; orders 53, 126, 465).
- **Check-ins.** Hourly, never switched off (order 10); every 20 minutes until 25 December 2026
  07:45 UTC (order 465). The four commands of `COORDINATION.md` section 8 with `--chain f --slots 27`,
  then its list; every stopped track gets one message after each reset of the five-hour limit.
- **Usage.** The week resets on Thursday at 13:00 UTC. The chain session
  reads its own `rate_limit_event` every 30 minutes and writes one line `USAGE fourth <percent> at <time>`
  on the board at every full hour (orders 467 and 468).
- **Lane.** `COORDINATION.md` section 3. The chain session merges chain F's own pull requests in the
  lane's order when they are independently reviewed, hold the current `main` and are green on every
  job (the owner; order 411).

## Decisions

- 24 December 2026: the hold of order 61 on part 48 is lifted by chain F, which builds chain A's parts
  while chain A is away: the order ends the hold when the part's design is in the lane, and the design
  has been in `main` since pull request 186.
- 24 December 2026: parts 52 and 56 (home chain A, no design yet) are designed by chain F, as order 61
  asks of the home chain.
- 24 December 2026, 23:57 UTC: every build step of every track of chain F, a pure package nobody
  imports yet included, needs one full `pnpm verify` with exit 0 before it is reported (`CLAUDE.md`;
  `autobuild/COORDINATION.md` section 7). TPO9's own record of fewer runs is no permission here.
  Small steps that belong together are joined, and the run goes on in a clean worktree of the
  step's commit while the review runs. The same holds for chain F's repair branches.

## Before a session is archived: its hourly check-in goes off (25 December, 19:50 UTC)

A scheduled task whose session is archived starts a NEW session at its next firing, without the repository: it takes a place, does nothing and sends the owner a notification every time. So the chain session first switches the track's scheduled task off (`update_trigger`, `enabled: false`; never delete it: deleting removes its sessions too) and then archives. When a parked session is taken up again: unarchive, then switch its task on and check that `persistent_session_id` is that session; if not, the session makes a new one. At every hourly check-in: `list_triggers` (enabled, recurring) holds only tasks of sessions that run.
