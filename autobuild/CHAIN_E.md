# Chain E

**From 22 December 2026, by the owner's order (`docs/DECISIONS.md`): `autobuild/COORDINATION.md`
is in force.** It wins over this file wherever the two disagree about what the chains share: who
builds a track, how a pull request reaches `main`, the owner's orders, when the owner is asked,
the bar for what is built. The chain session does what its section "Joining" says at its next
check-in, and what its section 8 says at every check-in after that.

Chain E builds part 41, advertising (`docs/design/part-41.md`; `docs/REQUIREMENTS.md` section
16): an automation that manages a tenant's paid advertising on the platforms small and medium
businesses in the United States mainly use. The owner ordered it in a conversation on 21 December
2026 ("add to the plan an automation that can automatiquely manage advertising on all platforms
that are mainly used by us smbs and start working on it whith as many sessions as you can";
`docs/DECISIONS.md`). It runs on the same account as chain B, beside chains A, B, C and D.

Chain E's tracks are the `TAD*` tracks of design section 5. Each runs in a session of its own on
the branch `claude/final-build-<track id in lower case>`, started from the commit its first
message names. Their specs are `autobuild/specs/TAD*/SPEC.md`. They are not in
`autobuild/tracks.json` (that file is chain A's); the list is under "Where chain E is" below.

A chain E track session follows `autobuild/CHAIN.md`, "A track session, step by step", with
differences 2 and 4 to 9 of `autobuild/CHAIN_C.md` and the lines below. Where they disagree,
this file wins, then `autobuild/CHAIN_C.md`, then `autobuild/CHAIN.md`.

## Differences

1. **The chain session** is `session_01LiNex1M42LrVkP4TRdz6q8`. Wherever `autobuild/CHAIN_C.md`
   says "the chain session", read this one. Send nothing to chain B's or chain C's session, to
   the `chain_session` of `autobuild/tracks.json`, or to any other session.
2. **Your branch.** It is `claude/final-build-<track id in lower case>`. If the checkout is on
   another branch or on no branch, create it from the commit you were started on
   (`git checkout -B <branch>`) and push it (`git push -u origin <branch>`) before anything else.
   Push to no other branch.
3. **Only part 41's ground.** Change no file another chain's unmerged work changes, beyond adding
   one line to a shared list (the layout check, the dependency rules, the catalog of
   `pnpm-workspace.yaml`, a feature-key or job list): design section 13.3 names those files and
   whose they are. Two tracks of part 41 never write the same package. A step that would need
   more than that stops and says so in its report; the chain session decides.
4. **Check-in.** As step 1 of `autobuild/CHAIN.md` says, with "and autobuild/CHAIN_E.md" added
   after "read autobuild/CHAIN.md" in its prompt.
5. **Use what exists** (the owner, 8 and 21 December 2026; builder rules 14 and 15). The plan's
   first step names, for each thing the track needs, the code of this repository or the package
   it uses (`autobuild/specs/part-41/platform-reuse.md`, design section 13), and a builder who
   finds a fitting piece later uses it and says so in its report.
6. **No screen** (builder rule 16): a screen a track would need goes to
   `autobuild/UI_DEFERRED.md`.
7. **No call to an advertising platform, and nothing that spends money.** No test, tool or step
   calls a platform's API, creates an account or an app with a platform, or uses a real
   credential. A builder reads the vendor's documentation (WebFetch, WebSearch) before writing a
   request shape; `docs/research/advertising-apis-*.md` is a start, not the truth (it was
   written while the vendors' sites were blocked; they are reachable from chain E's sessions). A fixture
   names the documentation page it was written from and the date read. What could not be
   confirmed is said in the step report and gets a line in `docs/HUMAN_TODO.md` with the command
   of the live check.
8. **Usage.** The account's 5-hour limit is shared with chain B's tracks. A track runs one
   builder or reviewer at a time unless its plan's steps are independent, and never more than
   two.
9. **The contract file of a wire package.** `src/wire.ts` of every wire package, and the copy
   TADS holds, is `autobuild/specs/part-41/wire.ts.txt` byte for byte (SHA-256
   `c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3`): design 14.1 and 14.2 as
   the repository's formatter leaves them. Where a spec says "byte for byte with the design", it
   means this file, and the copy test compares with it. A track that finds a mistake in the
   contract stops that step and reports it; it does not change its copy.
10. **A new package in the catalog.** A track that adds a line to the catalog of
    `pnpm-workspace.yaml` also adds the package with its major version to `allowedMajor` in
    `tools/checks/pins.mjs`, among the companions, in the same step; without it `pnpm check` fails
    ("not in the SPEC section 4 list"). Two tracks that add the same package write the same two
    lines (`csv-parse` 7: TADB and TADT; `fast-check` 5: TADK and TADY). The licence is one of
    those `CLAUDE.md` allows, and `pnpm check:licences` passes.
11. **How many results one request carries.** A wire's `maxResults` is the largest round number
    of full entries that fits the gate's request body of 262,144 bytes, measured by a test of the
    wire with every optional field filled, not the number the design or the spec first gave. The
    measured number goes into `WIRE_NOTES` with the test's name.
12. **A full run that is red in a test outside the track.** The line `Verify: exit 0` is written
    only after a full `pnpm verify` that ended with exit 0 (`CLAUDE.md`); a step never closes on a
    red run, however far the failing test is from the track. Under the owner's rule of
    18 December 2026 (`autobuild/CHAIN.md`, "Keep going") the track does not pause for it: it
    writes the test to `autobuild/FINDINGS.md` and the step report (file, test, how many runs,
    that it passes alone), with a finding id that carries the track id, and runs again. The
    tests that fail now and then have limits of 5 seconds and fail when the processor is busy
    (isolation tests of print, oauth and inbox, `request-path`, the fleet alert rules, the KPI
    tool's test): so a full run has the container to itself. No builder, reviewer, second run,
    browser or dev server works beside it. No limit is raised and no test is changed.
13. **A file from outside part 41 reaches the tracks through `main` only.** A track's `scope`
    check counts every file that differs from `main` as the track's own change. So a repair of a
    file outside part 41 that the tracks need is first merged into `main` by a pull request of
    the chain session, and the tracks then merge `main`. They never take it from the chain
    session's branch (the lesson of 22 December 2026, TADB's step 6).

## The chain session

- **Start.** A track starts when everything it needs is in `main` (design section 5), each in
  a session of its own: model Opus, the session's default effort (chain C's decision of
  20 December 2026 holds: cost), tags `["autobuild", "final-build", "chain-e"]`, started from
  the head of the chain session's branch (`claude/friendly-knuth-ssi1kl`), which holds `main`
  plus the design and the specs, in the cloud environment `system-infra-advertising`
  (`env_01WkVHm3n45BV1QaoNCaiyad`: the usual network plus read access to the advertising
  platforms' documentation sites and Stripe's; it holds no key). No limit on the number of
  tracks running (the owner: "as many sessions as you can").
- **Check-in.** A scheduled task fires into the chain session every hour, at minute 34
  (`trig_01HxSGMczmViWjpL1Cracf84`). On a check-in:
  `git fetch origin`; read each running track (its branch head, `autobuild/state.json`, its
  session). A track with no commit for three hours, or idle with a failed last turn, gets one
  message asking it to continue; a dead one is replaced by a new session on the same branch
  with the takeover line of `autobuild/CHAIN.md`. Then "Ready" and "Start".
- **Ready.** The checks of `autobuild/CHAIN_C.md`, "Ready". The pull request into `main`,
  titled `Final build, <track id>: <name>`, is the chain session's work, done as the owner told
  it in its conversation on 21 December 2026; a track session opens and merges none.
- **Merge.** By the lane of `autobuild/COORDINATION.md`, section 3 (in force since 22 December
  2026): a closed track joins with `lane join <pr> --chain e --track <id> --deploy "<...>"`;
  not at the head, nothing is pushed or merged; at the head, `main` is merged in, the checks
  run, and the pull request is merged when GitHub's `verify` and `e2e` are green on that head.
  A failed job on a test the pull request does not touch is re-run once; a second red goes to
  the keeper (chain B) and the pull request waits. Never red.
- **The board.** Chain E joined on 22 December 2026 at 14:06 UTC: `beat --chain e --slots 10`,
  and a `claim` with its session for each of the nine running tracks. The catalog of part 41 is
  `autobuild/tracks/part-41.json` on `main`; chain E keeps it right by pull request, and the
  table below stays as its own log. The board is written only with `autobuild/coord.mjs`.
  At every check-in, before anything else:
  `node autobuild/coord.mjs beat --chain e --slots <n>`, `orders --chain e --ack`, `board`,
  `next --chain e`; then, in this order: follow new orders; stop the sessions of tracks that are
  no longer chain E's; land a pull request of chain E's that is at the head of the lane; fill
  every idle place from `next`, each track after its `claim`; look after the running tracks.
  Chains B and E share one account: its weekly limit resets on Thursday 21:00 UTC, and a
  check-in fires a few minutes after it.

## Decisions

- 21 December 2026: the part number 41 was taken by hand (39 and 40 are pull requests 50 and
  98; the board is not switched on).
- 21 December 2026: tracks run on Opus, never on Fable (`autobuild/CHAIN.md`, "Fable reviews
  wait for the owner"); the chain session itself runs on the model of the owner's conversation.
- 21 December 2026: each platform's API client is a "wire" package that builds requests and
  reads answers without opening a connection, so that it needs nothing unmerged and every
  outgoing call still passes the gate for outgoing calls when the server sends it (design
  section 14). This is what lets one session per platform start on the first day.
- 22 December 2026, TADY, under difference 3: allowed. (1) One import and one line
  `startFundsPort();` in `packages/server/src/app.ts` and in `packages/server-admin/src/app.ts`,
  because jobs are not registered in the process that answers procedures; the call does nothing
  and never throws while `advertising.funds` is off or a variable is missing. (2) One import, one
  call and the `CONFLICT` answer in the tenant-deletion file, with all logic in a function of
  `advertising/funds/`. Both files are also changed by unmerged work of chain B (TINB2, T20E):
  the lines stand alone, at the end of what is there, and whoever merges second takes `main` in
  and keeps both. Other tracks of part 41 that must register something at start-up follow the
  same pattern and say so in their "ready" message.
- 22 December 2026: `pnpm verify` was red on `main` (nine tests of
  `packages/server/test/limits/import-start.test.ts`; a fresh database's test plan lacks
  `records.csv`), which stops every build step of every track. The fix of chain B's pull request
  103 (commit `511d6c20`, five test files that grant the feature themselves) was taken into the
  chain session's branch unchanged, without its line in `docs/DECISIONS.md`; the tracks merge that
  branch. Pull request 103 was merged into `main` minutes later (`4c7e7e79`), and `main` was
  merged into the chain session's branch (`777dba10`): the five files are the same.
- 22 December 2026, 06:40 UTC (TADT, a slow container): TADT had no commit for three hours. Five
  full `pnpm verify` runs of its step 5 were each red in a different test outside the track, on
  a machine its builder measured about 1.5 times slower than at step 4 (1,790 s against 1,237 s,
  also for tests without a database). Repeating the run there has no end, so this is not a
  "small thing" of the owner's rule of 18 December 2026: the track was told to let the run in
  flight end, and if it is red again, to push the step's work without closing the step and hand
  over; the chain session then starts a new session on a new container with `takeover`. No
  limit, test or rule was loosened.
  06:38 UTC: the run in flight was red again; the track handed over at `da16b8a3` and the new
  session was started from that commit.
- 22 December 2026, 08:20 UTC (the print isolation test, an exception to difference 3): the case
  "T10A case 8: tenant job print.render" of `packages/server/test/isolation/print.test.ts` ran at
  4.2 s of its 5 s limit and was red in most full `pnpm verify` runs of the tracks (TADB: 3 of
  3). Track T21C of another chain repaired it by cause in its step T21CS06b (commit `a6f84d367`:
  the jobs the setup left due now run in `beforeAll`, with the same watch on the other tenant and
  four added assertions; 25 lines added, none changed, no limit raised), and its independent
  review passed with no change (`49b47deed`, four breaks of its own each caught). That track is
  far from `main`, so the chain session took this one file, exactly as `origin/claude/final-build-t21c`
  has it, into its branch, as it did with pull request 103's files. Here the file passed alone
  17 of 17 four times. The tracks merge it; it reaches `main` with chain E's first pull request,
  and T21C's later merge of `main` finds the same lines. "TSCH attack 10" of
  `packages/server/test/isolation/schedule.test.ts` (an assertion, red in some full runs, green
  alone) is not repaired here: it stays a finding.
- 22 December 2026, 09:25 UTC (two failures outside the tracks, seen on pull request 111, not
  repaired here): `packages/server/test/signup/signup-code.test.ts`, "refuses an expired code"
  (the code's row was gone when the test read it; head `c5c33e95`), and the shared isolation
  world, `seedSchedule` in `packages/server/test/isolation/world.ts` (`schedule.book` answered
  `schedule_slot_unavailable` for the first slot `schedule.slots` had just offered; head
  `f2ca18aa`, 09:23:36 UTC). The second reads as a race with the clock and is likely the cause
  of "TSCH attack 10" too. Both are tenant isolation or sign-in tests of `main`: a finding, and
  one re-run of the failed job per head, no more.
- 22 December 2026, 09:40 UTC (the chain session's mistake with the print repair): the tracks
  were told to merge the repaired `print.test.ts` from the chain session's branch while `main`
  did not have it. TADB's `scope` check then counted the file as outside the track and its
  step 6 was blocked, with code complete and a green full verify; five steps that need it were
  skipped. No other track was blocked. The repair and the notes since pull request 104 went
  into pull request 112, and difference 13 was added. TADB waits for the merge, then merges
  `main` and reopens step 6 and the skipped steps.
- 22 December 2026, 09:48 UTC: TADN is in `main` (pull request 111), the first track of part 41.
- 22 December 2026, 10:28 UTC: pull request 112 is in `main` (merge commit `1071cf86`, `verify`
  and `e2e` green): the repaired print test and the notes since pull request 104. Before that,
  TADB had helped itself: `autobuild/ab.mjs` has no command that reopens a blocked step, so it
  replanned step 6 and the five skipped steps under ids ending in b (same briefs, checks and
  reviews), and let its `scope` check accept a file that is byte for byte what the chain
  session's branch held. The chain session accepted both; TADB puts the check back after
  merging `main`. Every track was told to merge `main`.
- 22 December 2026, 14:06 UTC: joined the board (`autobuild/COORDINATION.md`, in force by the
  owner's order of that day, read in `docs/DECISIONS.md` on `main` after pull request 113).
- 22 December 2026, 14:36 UTC: two places of chain E were idle and nothing of part 41 could
  start (TADS waits for TADK and TADH). `next --chain e` offered T06D (AI use beyond the
  allowance, billed through a meter) and T20C (portal fair use): tracks whose home is chain B,
  which had 10 of 10 places busy. Chain E claimed both and started them from `main`
  (`autobuild/COORDINATION.md` section 2, "Full speed"): T06D in
  `session_01LiNex1d3hdsTT4DvCsjuhS`, T20C in `session_01LiNewzp8RAcHGdYQYFm5qS`. They report
  "ready" to chain E's chain session, which opens and lands their pull requests through the
  lane. Chains B and E share one account, so this adds no usage that account would not spend.
- 22 December 2026, 16:34 UTC: orders 4 to 6 of the board read. Order 6 ("pause all the
  sessions for now until I coordinate the work between the 3 accounts", said in the first
  account's conversation) is recorded for chain A only, and its tracks are held; chain E goes
  on, as the board says, and told the owner so in its conversation.
- 22 December 2026, 16:50 UTC: **chain E is paused.** Chain B's chain session
  (`session_01LiNex3KCxJiPcZVFYKhg41`, same account) relayed an order of the owner of 16:47 UTC:
  pause until the owner has coordinated the three accounts and resumes with one plan. Checked
  before following it: every scheduled check-in of the account, chain E's two included, was
  switched off at 16:48 UTC. The order is not on the board for chain E (order 6 names chain A),
  so it stands on chain B's word and on the fact that a pause loses nothing. Done: the lane
  check of 17:15 UTC deleted; all ten track sessions told to stop at a safe point, push their
  work as it is (an open step stays open), run `ab.mjs pause` and wait. Nothing is started,
  merged or joined to the lane until a message says the owner resumed. Pull requests 116 (TADL,
  `verify` and `e2e` green on `a8eaa0d8`) and 117 (TADT, checks running on `fa36c895`) stay
  open, numbers 2 and 3 in the lane behind 115.
  **On resume:** switch the two check-ins back on (`trig_01HxSGMczmViWjpL1Cracf84` hourly,
  `trig_01MzvUEKrPD8J5mro8GgXpuA` after Thursday's reset) and each track's own; run the four
  board commands; tell each paused track to merge `main` and go on from its open step; land
  116, then 117, through the lane (each merges `main` again once it is at the head); start TADS
  when TADK and TADH are in `main`.
- 22 December 2026, 17:25 UTC: all ten track sessions confirmed the pause with their work
  pushed; the heads and the first act of each on resume are in `autobuild/PAUSE_BRIEF_E.md`.
  The owner's pause is order 7 on the board (to all chains, read by chain E).
- 22 December 2026, 18:58 UTC: **chain E resumed** on order 8 of the owner (18:49 UTC, read on
  the board): the second account goes on, each track merges `main` first and continues from its
  `PAUSE:` commit. A new session of this account (`session_01LiNex3mfAitBVrduDDXAVx`, asked by
  the owner to carry out order 8) had switched the check-ins back on and sent each track its
  resume line; the chain session confirmed it to each track, because it had told them to
  resume on its word only. **Held by order 8 until the owner has finished explaining what he
  wants: TADP (policies), TADA (planner), TADX (text tests).** The board refuses their claim;
  their specs are not written before he has. Chain B, as keeper, lands the lane: pull request
  115 first, then 116 and 117. `autobuild/PAUSE_BRIEF_E.md` stays as the record of the pause.
- 22 December 2026, 19:34 UTC: orders 9 to 11 read. All eight building tracks are running
  again (each merged `main` `6befe96f` and went on from its `PAUSE:` commit). Standing rules
  of order 10, kept by chain E from now on: the owner speaks only in his coordinating
  conversation on the first account, and an order "via owner" on the board is his own word; the
  chain session's hourly check-in is never switched off, a pause is a hold on the board; every
  new order is passed to the running track sessions within the hour (done for orders 10 and 11
  at 19:36 UTC); what only the owner can do or answer goes on the board as
  `order "NEEDS THE OWNER: ..." --chain e --scope owner`, rarely, and is never asked in a
  conversation. Order 11 concerns the first account only.
- 22 December 2026, 20:21 UTC: TADK reported a money fault found by the review of its
  watchdog step and its repair (TADKS13A): the tenant's total is summed by calendar month, and
  a raise is refused while the tenant's accounts stand in two months. It also plans to count
  the month after as 31 days for a campaign without an end day. The chain session agrees with
  both: each is stricter than the design, changes no contract, and a refusal costs only a
  wait. Its plan now has 25 steps (TADKS13A, TADKS13B added). Noted for TADS and TADP in
  `autobuild/specs/part-41/NOTES.md` section 8.
- 22 December 2026, 20:36 UTC: orders 12 to 14 read and passed to the eight building tracks.
  **The owner's plan of 22 December 2026** (order 14; pull request 121, branch
  `claude/fervent-bell-si90zv`, not yet in `main`) changes chain E's work:
  - TADP and TADA are released as designed (they still need TADS). TADX is not held but needs
    TAB2 (the test engine of part 43) once 121 is in `main`: it uses that engine, not its own.
    TADO also shows versions, tests and returns.
  - Chain E is the home of two more parts: **part 44, automations that improve themselves**
    (first cut TSI1 to TSI5), and **part 39, lead finding, redesigned with advertising** (track
    TLFR, the redesign; pull request 50 is not merged). Each is designed first, in one pull
    request with no code, and is held on the board until its design is in the lane.
  - Started now, as the order allows ("a design may start now" from the plan's branch): the
    design session of part 44, `session_01LiNewzpnML193wyHp5H97W`, Opus at high effort, branch
    `claude/design-part-44`. It reports to the chain session, which has the design reviewed
    once on Fable (COORDINATION section 13 point 4) and then opens the pull request.
  - TLFR is a track: it is claimed and started when 121 is in `main` and the board knows it.
  - Models from then on: COORDINATION section 13. Owed on Fable in chain E's tracks: the
    reviews of the spending guard (TADK), of the money (TADY), of the door's sign-in and
    credentials (TADH), of the charging in T06D and T20C. The other owed lines close as "done
    on Opus" when the keeper has sorted `autobuild/FABLE_OWED.md`.
  - Order 13: chain E tidies this file once, with its next pull request of records (what
    `autobuild/COORDINATION.md` replaced goes; what is open is carried over first); a closed
    track deletes its `autobuild/specs/<track>/` once its archive holds the final spec.
  - Order 12: no document outside chain E's own tracks is moved, renamed or deleted until the
    clean-up of pull request 119 has landed.
- 22 December 2026, 21:36 UTC: **TADL merged**, pull request 116, merge commit `7cdb2546`, at the
  head of the lane with `verify` and `e2e` green, as order 16 point 3 says; "done" sent.
- 22 December 2026, 21:45 UTC: orders 15 and 16 read. **Order 15** ("as many sessions as they're
  allowed to"): chain E has 14 places, 2 more at each check-in while no five-hour limit stopped
  the account. Filled so: the eight building tracks; **TADS started early**
  (`session_01LiNex4BZM8BniiXoWmLa6s`, claimed `--early`: plan, review, and only the steps that
  touch nothing of TADK or TADH; the needs reach it through `main`); the design of part 44
  (below); the **design of part 39**, track TLFR (`session_01LiNex1fwKoAfvCHPjBc2v1`, branch
  `claude/final-build-tlfr`, from the plan's branch; claimed on the board when pull request 121
  is in `main`, the board refuses it before); and three sessions that write the specs still
  missing, each on its own branch, merged into this records branch when reviewed: TADM
  (`session_01LiNewztZ5M9TZaM7tpfnMG`, `claude/specs-tadm`), TADP and TADA
  (`session_01LiNex2v2BfPFn2y41yH4zw`, `claude/specs-tadp-tada`), TADI and TADV
  (`session_01LiNex31ve521cLaGxRAeST`, `claude/specs-tadi-tadv`).
- 22 December 2026, 21:40 UTC, **order 16** (chain B, same account): chain B's session
  (`session_01LiNex3KCxJiPcZVFYKhg41`) was idle on a question to the owner since 18:59 UTC
  ("Is order 8 yours"), and its tracks T12G and T13D each on a question whether they may merge
  `main` and go on. All three were told where the owner's word is (the board, order 10) and to
  check it there. Chain E claims nothing of chain B's tracks.
- 22 December 2026: the design of part 44 came back (`claude/design-part-44`, head `0c2c4bce`:
  seven tracks TSI0 to TSI6, 80 steps, migrations 4400 to 4499). Its one review on Fable
  (`autobuild/specs/part-44/DESIGN_REVIEW.md`) found 19 points, three of them blockers; the
  design session corrects them, the reviewer looks at the three again, then the pull request.
  Fable usage of the account before the review: 9 % of the week.
- 22 December 2026, 21:50 UTC: chain B's session and its tracks T12G and T13D answered that
  their own permission check refuses the resume because it reached them from another session;
  only the owner's word typed in each of the three lifts it. Written to the board for him as
  **order 18** (`NEEDS THE OWNER`), with the three sentences. Nothing was done for them and
  nothing of theirs is claimed. Consequence for the lane: pull request 115 is at the head, needs
  `main` merged in, and its keeper is chain B; 117 and 124 wait behind it. Chain E skips the head
  only as `autobuild/COORDINATION.md` section 3 allows (a head not landed in 3 hours).
- 22 December 2026, 21:55 UTC: **TADG reported "ready"**; pull request 124 opened and put in the
  lane; TADT asked to merge `main` `7cdb2546`, with which pull request 117 conflicts.
- 22 December 2026, 22:25 UTC: **the design of part 44 passed its Fable review** ("cut into
  tracks: yes" at the third look; record in `autobuild/specs/part-44/DESIGN_REVIEW.md`) and is
  **pull request 126** (`claude/design-part-44`, head `02cfc7c3`, 7 tracks, 89 steps), in the
  lane behind pull request 121 on which it is built. Its hold on the board is lifted when it is
  in `main`; only TSI0 can start then.
- 22 December 2026: the five specs that part 41 still lacked are written and in these records:
  TADM (33 steps), TADP (16), TADA (18), TADI (20), TADV (10). The chain session had each
  writer's corrected blockers checked again by an agent that did not make them; that found a
  gap in the pace (a plan could swap a campaign for a larger one; the pace now also holds for
  the account's sum) and holes in whose lead it is (a route changing hands under way; agency
  Pages). NOTES section 8 holds what each asks of the others.
- 22 December 2026: `verify` failed once each on pull requests 124 (earlier head) and 117, on
  5-second time limits in tests of `packages/server` that neither touches
  (`test/ai-eval/builder.test.ts`, `test/inbox/ai/kpi.test.ts`,
  `test/request-path/request-path.test.ts`); 124 is green on its present head, 117 gets its one
  re-run. Named in both pull requests for the chains that own the tests.
- 22 December 2026, 22:34 UTC (check-in; orders 17 to 19 read, 16 places): TADS's plan stands
  (58 steps) and it builds. **TADM, TADP, TADA and TADV started early** by order 15, each in a
  session of its own from the chain session's branch at `25db34e2`: plan, review, and only the
  steps that need nothing of TADS (TADA: nor of TADW). TADI follows when its spec has taken in
  TADM's `pageProof` and `pageHolders`. The Fable review of part 39's redesign came back
  ("cut into tracks: after the blockers", 26 findings, 4 blockers:
  `autobuild/specs/part-39/DESIGN_REVIEW.md`); the design session corrects them, with the chain
  session's decisions where the review left a choice.

## Where chain E is

| Track | Name | Needs | State |
| --- | --- | --- | --- |
| TADK | Kernel and spending guard | nothing | running again since 22 December 2026, 18:58 UTC (paused 16:50 to 18:58 by order 7); at the pause: 14 of 23 steps closed, head `32cd01d7` at the pause order; `session_01LiNewynApN6q64Yceo1WrK`, branch `claude/final-build-tadk` |
| TADN | Signals (`@erp/ads-signals`) | merged only | **merged** on 22 December 2026, 09:48 UTC (pull request 111, merge commit `b72034c5`; `verify` green after its one re-run, `e2e` green) |
| TADW | Ad text | nothing | running again since 22 December 2026, 18:58 UTC (paused 16:50 to 18:58 by order 7); at the pause: 18 of 24 steps closed, step TADWS10a open, head `95f90272` at the pause order; `session_01LiNewzqJ7G1wHSipk44WoT`, branch `claude/final-build-tadw` |
| TADH | The door | nothing | running again since 22 December 2026, 18:58 UTC (paused 16:50 to 18:58 by order 7); at the pause: 13 of 21 steps closed, head `64b52686` at the pause order; `session_01LiNex3Woxi9Zt6PJfe3G2D`, branch `claude/final-build-tadh` |
| TADY | The money | nothing | running again since 22 December 2026, 18:58 UTC (paused 16:50 to 18:58 by order 7); at the pause: 10 of 25 steps closed, TADYS08 open and not begun, head `66478de2` (confirmed 17:25 UTC); `session_01LiNex15go1CQAPNbHyPUEa`, branch `claude/final-build-tady` |
| TADG | Wire: Google | merged only | closed, 24 of 24 steps; **pull request 124**, head `497b3b32` (contains `main` `7cdb2546`), number 8 in the lane on 22 December 2026, 21:55 UTC |
| TADF | Wire: Meta (`@erp/ads-wire-meta`) | merged only | **merged** on 22 December 2026, 15:05 UTC (pull request 114, merge commit `6befe96f`; `verify` and `e2e` green on the first run); Meta was never called, live checks `docs/HUMAN_TODO.md` TADF-1 and TADF-2 |
| TADB | Wire: Microsoft Advertising | merged only | running again since 22 December 2026, 18:58 UTC (paused 16:50 to 18:58 by order 7); at the pause: 15 of 17 planned steps closed (the plan counts 23 with the replaced ids), head `bff3b13d` at the pause order; `session_01LiNex3ttVXDaAgweFziXj5`, branch `claude/final-build-tadb` |
| TADT | Wire: TikTok | merged only | closed; pull request 117, head `f0e54028` (contains `main` `7cdb2546`), number 2 in the lane behind pull request 115 |
| TADL | Wire: LinkedIn | merged only | **merged** 22 December 2026, 21:36 UTC: pull request 116, merge commit `7cdb2546`, 17 of 17 steps |
| TADS | Server core | TADK, TADH | **started early** 22 December 2026 by order 15 (33 steps planned): plan and the steps that need neither TADK nor TADH; the rest when they are in `main` |
| TADI, TADV | where a lead came from; triggers and report | TADS | TADV **started early** 22 December 2026, 22:34 UTC (10 steps); TADI: spec written (20 steps), starts early when its spec holds TADM's Page proof |
| TADM | managed accounts | TADS (TADT and TADY for single steps) | **spec written** 22 December 2026 (33 steps, migrations 4120 to 4122); **started early** 22 December 2026, 22:34 UTC |
| TADP, TADA | rules; planner | TADN, TADS; TADW, TADS | **specs written** 22 December 2026 (TADP 16 steps, migrations 4130 to 4132; TADA 18 steps, 4140 to 4142); **started early** 22 December 2026, 22:34 UTC |
| TADX | text tests | TAB2 (part 43), TADP, TADC | designed; uses the test engine of part 43 |
| TADG2, TADF2, TADB2, TADT2, TADL2, TADO | design section 5 | TADM and more | designed |
| TADC | design section 5 | TADI | designed |
| TADZ | Wire: Amazon Ads | question C14 | designed, held |
| T06D | AI use beyond the allowance, billed through a meter (part 6; home chain B) | T06B, T06C (in `main`) | running again since 22 December 2026, 18:58 UTC (paused 16:50 to 18:58 by order 7); at the pause: 1 of 8 steps closed, head `3bd5e3d5` at the pause order; `session_01LiNex1d3hdsTT4DvCsjuhS`, branch `claude/final-build-t06d`; claimed on the board by chain E |
| T20C | Portal fair use (part 20; home chain B) | T20A, T06C (in `main`) | running again since 22 December 2026, 18:58 UTC (paused 16:50 to 18:58 by order 7); at the pause: 1 of 5 steps closed, head `18a7197c` at the pause order; `session_01LiNewzp8RAcHGdYQYFm5qS`, branch `claude/final-build-t20c`; claimed on the board by chain E |

TADK and TADH are merged first: TADS needs both, and every later track waits for TADS.

The plan, the design and the specs were pull request 104, merged into `main` on 22 December 2026 at 02:10 UTC (`d696835a`) with `verify` and `e2e` green on its head. The chain session's branch was started again from `main`; what it adds since goes into its next pull request.
