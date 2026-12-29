# For every track session chain A starts on 29 December 2026

**After 16:00 UTC:** the week is new. Main is 7215d8ee0 or newer (TS9C and TIMPU2 are in it). Where points 3 and 4 name an older main or the end of the week, read this line instead.

Order 995 of the board: chain A is back. Read this after `autobuild/COORDINATION.md` and `autobuild/CHAIN.md`; where a hand-over in your branch says "paused until 29 December" or "chain F rests", that pause is over for you.

1. **You work on a copy.** Your branch was copied from the branch of the chain that had the track before (the name without `-a` at the end). The track is claimed for chain A. Push only to your own branch, never to the old one, never to another chain's pull request.
2. **A track that was started before:** find the hand-over (`git log -20`, `autobuild/HANDOVER.md`, `autobuild/PAUSED.md`, `autobuild/handoff/<track>*`, `autobuild/reports/`, `autobuild/archive/<track>/`), run `node autobuild/ab.mjs takeover` if `autobuild/state.json` has open steps, and carry on at the next open step. Do not build or review again what is done and reviewed. If all steps are done, do the closing: merge `main`, repair, one gate, its reviews, the pull request from your branch (close nothing of the old one; write in yours that it replaces it).
3. **First merge `origin/main`** (5067f0a71 or newer). Join counts and lists on both sides, generate `tools/contract-frozen.json` anew, never drop a side. A new procedure needs its rule row for the assistant; new server code needs the permission lists. A migration number that is taken in main gets a new one before anything was deployed.
4. **Push after every step and after every larger piece inside a step.** The account may stop at any moment before 16:00 UTC; at 16:00 the week is new and your hourly check-in carries you on. Keep the hand-over file true at each push.
5. **Blocks first** (order 935, `docs/REQUIREMENTS.md` 4.2, `autobuild/RULES.md` rule 17): a new screen is a configured page made of blocks unless the design of part 60 names it otherwise; else a line `NOT FROM BLOCKS: <screen>: <reason>` in the pull request.
6. **Models:** Opus builds. Fable only for the four required reviews of COORDINATION section 13, one per change. No extra readings, no repeated runs of a check that was green on the same content.
7. **Whole checks:** one `pnpm verify` at the end, step gates as planned. No limit is raised, no test or check is weakened, nothing red is passed over.
8. **Known red by time:** `packages/server/test/sites/door/counters.test.ts` between 22:30 and 23:00 UTC. Chain A repairs it; do not work on it.
9. Nothing is deployed, no DNS change, no hosted database, no paid resource, no real key, no secret or value in the repository. New feature keys start off. Nobody is asked anything; a refused tool call is not tried again in another form.
10. **When the track is ready to land** (green on GitHub on a head that holds current `main`, reviewed): join the lane with `--chain a`, then send the chain session one short message (`send_message` to `@parent`): pull request, head, what a deploy needs, open findings. Also when you are blocked: what blocks you and what you did instead. Nothing else needs a message.

## Waiting for a long run (29 December, 20:15 UTC; for every session, from now on)

Seen today: a reviewer on Fable with 314,000 tokens in its context asked every ten minutes whether its third full verify had ended. The memory of an agent is kept for five minutes only, so every such question pays for the whole context again; one two-hour run costs as much as several steps.

- **No agent waits for a full verify.** A builder starts it detached in a separate worktree of its commit (`nohup ... > log; echo EXIT`), writes the path of the log into its report and ends with "verify runs". The session itself waits, with one background command that ends when the run ends (`run_in_background`, no question in between), and puts the line `Verify: exit <n>` into the report. Only when it is red is an agent started, a fresh one, with the failing part of the log.
- **A reviewer never runs a full verify.** It reads, runs the tests of what it doubts, and tries to break it. The full run of the step is the builder's, once.
- **What the gate asks for stays exactly as planned:** one full run to its end per step (COORDINATION section 7). This note changes who waits for it, not whether it runs. A run is not started a second time on the same content.
- An agent whose context has passed 200,000 tokens hands over by a note and ends.
