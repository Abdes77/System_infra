# TADR: hand-over

For a session that continues this track without having seen it. Read `autobuild/COORDINATION.md`, `autobuild/CHAIN.md` ("A track session, step by step"), `autobuild/CHAIN_E.md`, then this. Written 25 December 2026, 14:57 UTC.

## Where it stands

- **5 of 39 steps are closed** (built, reviewed, full `pnpm verify` at exit 0 on the reviewed code): 01a and 01f (the shared types the five bindings import, in `packages/server/test/advertising/platforms/shared/`), 01b, 01c, 01e (about 325 shared cases).
- **TADRS01d is built and committed** (2117b3677; full verify exit 0 in 2,855 s). **Its review is owed**: Opus at high effort, an agent that did not see the work.
- No case has been played by any code: the runners come with TADRS03, 06c and 06d.
- The run is **paused**; the working tree is clean and pushed. No patch is owed.

## How to go on

1. After a new container: `pg_ctlcluster 16 main start`, `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`. A verify that was cut off counts for nothing.
2. The same session: switch the hourly check-in `trig_01YGZucVEDjrjpZxLBb5iV5z` on again. A new session: make its own check-in, `node autobuild/ab.mjs takeover`, `node autobuild/ab.mjs watchdog <id>`.
3. `node autobuild/ab.mjs resume`, `lean on`, `next`: it prints the review of TADRS01d. Then the loop of `autobuild/ORCHESTRATOR.md`. The notes of `autobuild/plan.json` say after which steps to pause, and why.
4. Order of the free steps left: 02a, 02b, 02c, 02d, 02f, 02e, 06a, 12a, 07a, 03, 05a. Then 02g and everything from 04 on wait (below).
5. One full verify takes about 50 minutes here and has the container to itself; each step has its own, and a reviewer who changed code runs it again.

## What waits, and for whom

- **The cap rule** (TADS's contract, section 12) is not proven on its final text. TADRS02g waits for the chain session's words "cap rule confirmed". Until then a change of an account's cap counts as unknown and is held. Build nothing on `capCounter`, `capTraits`, `CapReading`, `facts.cap`, `limitMinor` or `waits: 'funds'`.
- **TADS and TADM in `main`**: everything from TADRS04 on. Never merge or copy from their branches.

## To do at the pause after TADRS03, before TADRS05a

TADS closed its binding (07b) at c9d81c07d on `claude/final-build-tads-e`, not in `main`: read only. Check the briefs 05a, 05b, 06b and 13 once against its names (`packages/server/src/advertising/binding.ts`, `core/refuse.ts`, `core/objects.ts`; `autobuild/reports/TADSS07b.{prepared,review}.md` and `.md`). Our `OBJECT_KINDS` were compared on 25 December and are equal. The wrapper of the registration is ours to build.

## Settled with the chain session, 25 December 2026

- The rule of the United States is held once by the shared ground (`autobuild/PLAN_NOTES.md`, "Proposal", with its nine conditions).
- One fact per platform: TADS's `registerCapUnits(platform, { confirmed })`, filled by our `moneyFactsHold`; anything but true counts as not confirmed. No raw comparison of caps: Meta reads the cap in the smallest unit and takes it in whole units.
- TADR-E1, a pause whose answer was lost: repeated at once without a look, done only after a read, not repeated when superseded. In 01d, and checked by 04.
- `wrong_account`: the door notes exactly one alarm for each refused request; the core notes none.

## Rules in force

- The chain session of chain E is session_01LiNex3EWvEKm6pVDSwp3dq (board orders 878, 888); nothing to an earlier one, nothing to `@parent`. It wakes this track after Thursday 31 December 2026, 21:10 UTC. If the board shows the track with another chain, push nothing more.
- No Fable agent before that reset, and after it only under 70 % of the week; a review the plan names for Fable (05a, 05b, 15, 16, 17) otherwise runs on Opus at high effort with a line in `autobuild/FABLE_OWED.md`. No build ever runs on Fable, whatever the tool prints.
- The repository is public: the attack steps of a fault not yet repaired in `main` go into no pushed file (order 685).
- No `URL.canParse` (order 679). No suite is added to the core list of `tools/accept/suites.json`. No new screen, no row in `autobuild/UI_DEFERRED.md`.
- `autobuild/coord.mjs` of this branch cannot read the board; `main`'s can: `git show origin/main:autobuild/coord.mjs` into a file outside the repository and run that from here.
- `main` is merged only where the plan says so (after the free steps). Known then: platform migrations 4030 to 4034 and tenant 1500 to 1502 are taken; ours are 4196 and 4197.
- The track opens and merges no pull request.

## Since 29 December 2026: chain D, on `claude/final-build-tadr-d`

Where this section differs from the text above, it wins.

- Track session session_01Mqro97TBcawWycJcLUFwe1, check-in `trig_014pZEUVue4sshAhQaqdFd5m`; it reports to session_01Mqro99bdfY6PbkSeyZdbo5. The old branch gets no push.
- The state of each step is in `autobuild/state.json`. Only the free steps are built, without TADRS02g; then the run is paused.
- The builder, or a reviewer who changed code, starts the full verify as the last command and ends; the session waits with one background command (board order 1007; `TADR-common.md`, section 3).
- A brief is changed only while the run is paused between two steps: the gate undoes a change made while a step is issued and counts an attempt. TADRS02a began at attempt 2 for that reason, not for a failure.
- The door: TADS changes `closedFor` in `transport/connected.ts` (board orders 1024, 1027), TADRS06a the call of `fakeAnswer`. Whoever lands second joins them and has the joined door reviewed on its own.
- Board order 1031 lets a green GitHub run on the head of a track's draft pull request stand for the local full run. Not used: this session was told to open no pull request.

- `main` 79c123d8e was merged on 30 December 2026 by the word of the chain session, before the plan wanted it; what that changed is in `MERGE-30DEC.md`. The merge after the free steps stays as planned.

## Resting since 30 December 2026, 15:55 UTC

**11 of 39 steps are closed.** Closed since the takeover: 01d (its review), 02a, 02b, 02c, 02d, 02f. The run is paused and the tree is pushed; no patch is owed. The chain session wakes the track on Tuesday 5 January 2027, 21:00 UTC (the account's usage of the week). The check-in is switched off.

To go on:

1. The same session: switch the check-in on again. A new one: "How to go on" above, with `takeover`.
2. While the run is still paused: merge `main` (2f26226093 or newer; it holds TADY). Keep our `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`, `steps/` and `reports/`. In `docs/DECISIONS.md` and `autobuild/FINDINGS.md` keep both sides, ours last. Then `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`, and `tadr-checks.mjs quick PS/ CT/`, `types`, `free`.
3. `node autobuild/ab.mjs resume`, `next`. Free steps left, in this order: 02e, 06a, 12a, 07a, 03, 05a. After the last one: pause, push, tell the chain session.
4. When a builder or reviewer ends with `VERIFY STARTED`: `autobuild/handoff/TADR/full.sh <step> build` (or `review`) as the one background command. A full run takes about 80 minutes here. `start` refuses when the text of the shell that calls it holds a test command: call it alone.
5. A red test outside the track: read it, run it alone, look whether `main` already repairs it, note it in `FINDINGS.md`, start again. Commits from outside only between two steps, except a repair of a test that is not under the step's `protect`.

What later steps must know:

- **The cap rule is not proven** (board orders 1130 and 1131). TADS changes it: a sentence about raising a limit while a platform is not confirmed, and the money left as received less spent less the platform's fee, at the dearest rate, on what is spent and not booked yet. Then comes a new frozen round. TADRS02g waits for TADS's word "proven" on the board; build nothing on the old text, and do not take the booked country fee as a small refund.
- What the reviews of 02c, 02d and 02f leave open is under "Left open" of their review reports.

**Awake again since 30 December 2026, 16:19 UTC** (board order 1191: every place builds until 95 percent of the week; then close or save, push, rest). `main` 44b7b2e62c is merged in, so point 2 above is done. Where 02e and the later steps stand: `autobuild/state.json`.

## State on 30 December 2026, evening

- Done: 01a to 01e, 02a to 02f (`state.json` has the exact list). Next, in this order: 06a, 12a, 07a, 03, 05a. 02g waits for the word "proven" on the board about the cap rule; everything from 04 on needs TADS and TADM in `main`.
- Take `main` only while the run is paused between two steps (order 1199), then check that `autobuild/plan.json` is still there.
- At 95 percent of the week's usage: close or save, push, rest until Tuesday 5 January 2027, 21:03 UTC.

### For whoever takes the wires (TADT2, TADRS05b)

Found by the money checks of TADRS02e; details in `reports/TADRS02e.md` and `reports/TADRS02e.review.md`.

- **TikTok, a money fault: it must be closed before that wire is switched on.** The reads (`listObjects` and `findByMarker` among them) give some amounts with the wrong number of digits (704 pairs each) and accept unknown currencies (25 each).
- Meta: wrong digits for some pairs as well; right in practice where the answer's own currency is used.
- Meta and TikTok read currencies that no send takes, with the right digits. TADRS05b settles whether that is allowed.
- Google, `sendResults` with a single result in an unknown currency sends its harmless request instead of refusing; no amount leaves. TADRS05b settles it.
- Google, Microsoft, LinkedIn: otherwise nothing found.

## Since 31 December 2026, 21:40 UTC: chain E again, on `claude/final-build-tadr-d-e`

Where this section differs from the text above, it wins.

- Track session session_01LiNex2ioFBhMon6ZMmSUqo, check-in `trig_01M8dscGRRD7n4Kf3tjeMgsw`; it reports to session_01LiNex3EWvEKm6pVDSwp3dq, and only there. `claude/final-build-tadr-d` gets no push.
- `state.json` had no step open (06a: 0 attempts), so `main` 2efc83bb8f was merged first; it brings the repaired `ab.mjs` (order 1199). TADS and TADM are not in it.
- Order 1263: 06a, 12a and 03 run the tests of their packages and of those that use them (`C start <step> packages`); the whole verify runs at 07a and 05a. `full.sh` serves both.
- Free steps, in this order: 06a, 12a, 07a, 03, 05a. 02g waits for the cap rule, 04 and later for TADS and TADM.
- Answers of the owner (order 1270, points 14 to 16) change nothing in these steps: the rule "United States only" of 05a stays (order 1103).

## Parked on 1 January 2027, 02:40 UTC (board order 1343)

**14 of 39 steps are closed**; new since the takeover: 06a and 12a, both reviewed. Work goes on from 5 January (chains A, C, D) or 7 January, 21:00 UTC (chain E).

- **Open: TADRS07a**, built, whole verify and review owed. Start with `OPEN-07a.md`.
- **Free steps left after it:** 03 (review on Fable: it limits spending), 05a (whole verify, review on Fable). Then push, hand-over, tell the chain session. 02g waits for the cap rule, 04 and later for TADS and TADM in `main`.
- The check-in `trig_01M8dscGRRD7n4Kf3tjeMgsw` is switched off. No server and no run is left.
- `main` 2efc83bb8f is merged in. Take a newer one only between two steps.
- **How long here:** the packages run of 06a (server and its users) took 65 minutes, that of 12a 14 minutes; the whole verify was not run since the takeover.
- 12a was replanned once: a second test counts the fleet's rules (`packages/server-admin/test/lifecycle/alert-rules.test.ts`). The briefs of 09 and 12b own it now too.
- **For TADRS04:** requirement Q41.2213 says four fifths at every platform. The settled thresholds are 80 % at Meta, Microsoft and LinkedIn, but 73 % at Google and TikTok (15,360 requests; 80 % would be 16,800). The alert comes a little early there, which is the safe side; decide whether the spec or the number changes.
- On the last day of a month, 22:00 to 24:00 UTC, `packages/server-admin/test/lifecycle/archive.test.ts` is red on `main` (order 1297).
- No private point is open from this stretch.
