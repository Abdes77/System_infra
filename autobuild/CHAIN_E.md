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

Chain E's tracks are the `TAD*` tracks of design section 5, and, by the owner's plan of
22 December 2026 (order 14 of the board), the tracks of part 39, lead finding redesigned with
advertising (`TLF*`), and of part 44, automations that improve themselves (`TSI*`). Each runs in
a session of its own on the branch `claude/final-build-<track id in lower case>`, started from
the commit its first message names. Their specs are `autobuild/specs/<track>/SPEC.md`. The
tracks, their needs and their steps are in `autobuild/tracks/part-41.json`, `part-39.json` and
`part-44.json`; who builds which and where each stands is on the board
(`node autobuild/coord.mjs board`), not in this file.

A chain E track session follows `autobuild/CHAIN.md`, "A track session, step by step", with
differences 2 and 4 to 9 of `autobuild/CHAIN_C.md` and the lines below. Where they disagree,
this file wins, then `autobuild/CHAIN_C.md`, then `autobuild/CHAIN.md`.

## Differences

1. **The chain session** is `session_01LiNex3EWvEKm6pVDSwp3dq`. Wherever `autobuild/CHAIN_C.md`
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
6. **Screens** (changed 25 December 2026; the sentence that stood here, "no screen, it goes to
   `autobuild/UI_DEFERRED.md`", was out of date since 23 December and was wrongly given to four tracks
   that night). Builder rule 16 and `docs/REQUIREMENTS.md` section 23 are the rule: screens are built
   now and no row goes into `autobuild/UI_DEFERRED.md`. In part 41 the screens have tracks of their
   own, TADU1 to TADU5 (`autobuild/specs/TADU1` to `TADU5`), the one home of every advertising
   screen; a server track builds no screen, keeps each procedure complete for one (one call returns
   what the screen shows) and writes what a screen must show of its own under "For the screens" in
   its report.
7. **No call to an advertising platform, and nothing that spends money.** No test, tool or step
   calls a platform's API, creates an account or an app with a platform, or uses a real
   credential. A builder reads the vendor's documentation (WebFetch, WebSearch) before writing a
   request shape; `docs/research/advertising-apis-*.md` is a start, not the truth (it was
   written while the vendors' sites were blocked; they are reachable from chain E's sessions). A fixture
   names the documentation page it was written from and the date read. What could not be
   confirmed is said in the step report and gets a line in `docs/HUMAN_TODO.md` with the command
   of the live check.
8. **Usage.** The account's 5-hour limit is shared with chain B's tracks. Inside a track, agents
   run side by side where steps do not depend on each other and own different files (order 15
   of the board); a full `pnpm verify` has the container to itself (difference 12). Models:
   `autobuild/COORDINATION.md`, section 13.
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

- **Start.** A track starts after its `claim` on the board, each in a session of its own:
  model Opus, tags `["autobuild", "final-build", "chain-e"]`, in the cloud environment
  `system-infra-advertising` (`env_01WkVHm3n45BV1QaoNCaiyad`: the usual network plus read access
  to the advertising platforms' documentation sites and Stripe's; it holds no key). It starts
  from `main` when everything it needs is there. With `--early` (order 15) it starts before
  that: it writes its plan, has it reviewed, and builds only the steps that need nothing of
  what is missing; it never merges or copies from the branch of the track it waits for, and
  builds the other steps after that track is in `main` (difference 13). The number of places is
  what `beat --slots` tells the board.
- **Check-in.** A scheduled task fires into the chain session every hour, at minute 34
  (`trig_012BBdtBFUAieFb1DrfPxHKT`); it is never switched off (order 10). A second one fires a
  few minutes after the account's weekly reset, Thursday 21:00 UTC
  (`trig_01XCxgehTu3GkbrahpsabYYT`). On a check-in, first the commands of
  `autobuild/COORDINATION.md`, section 8, and what that section says to do after them:

  ```
  node autobuild/coord.mjs beat --chain e --slots <n>
  node autobuild/coord.mjs orders --chain e --ack
  node autobuild/coord.mjs board
  node autobuild/coord.mjs next --chain e
  ```

  Then `git fetch origin`; read each running track (its branch head, `autobuild/state.json`,
  its session). A track with no commit for three hours, or idle with a failed last turn, gets
  one message asking it to continue; a dead one is replaced by a new session on the same branch
  with the takeover line of `autobuild/CHAIN.md`. Then "Ready" and "Start".

- **Orders.** The chain session passes each new order of the board to its running track
  sessions within the hour. What only the owner can do or answer goes on the board
  (`order "NEEDS THE OWNER: ..." --chain e --scope owner`), rarely, with the default taken.
- **Ready.** The checks of `autobuild/CHAIN_C.md`, "Ready". The pull request into `main`,
  titled `Final build, <track id>: <name>`, is the chain session's work, done as the owner told
  it in its conversation on 21 December 2026; a track session opens and merges none.
- **Merge.** By `autobuild/COORDINATION.md`, section 3, one lane into `main`: `lane join`; at
  the head the track merges `main`, and the pull request is merged when GitHub's `verify` and
  `e2e` are green on that head. A failed job on a test the pull request does not touch is
  re-run once and named in a comment; a second red goes to the keeper and the pull request
  waits. Never red.
- **A design of a new part** (parts 39 and 44) is one pull request with no code, written by a
  design session; the chain session has it reviewed once on Fable by an agent that did not see
  it being made (`autobuild/COORDINATION.md`, section 13 point 4), keeps the review in
  `autobuild/specs/part-NN/DESIGN_REVIEW.md`, and opens the pull request when the review says
  the part can be cut into tracks.
- **The board** is written only by `autobuild/coord.mjs`, never by hand.

## Decisions

Those that still bind. What each spec asks of the others, and what the chain session decided
between tracks, is in `autobuild/specs/part-41/NOTES.md`, section 8.

- 21 December 2026: each platform's API client is a "wire" package that builds requests and
  reads answers without opening a connection (design section 14): it needs nothing unmerged,
  and every outgoing call still passes the gate for outgoing calls when the server sends it.
- 22 December 2026, TADY, under difference 3: allowed. (1) One import and one line
  `startFundsPort();` in `packages/server/src/app.ts` and in `packages/server-admin/src/app.ts`,
  because jobs are not registered in the process that answers procedures; the call does nothing
  and never throws while `advertising.funds` is off or a variable is missing. (2) One import, one
  call and the `CONFLICT` answer in the tenant-deletion file, with all logic in a function of
  `advertising/funds/`. Both files are also changed by other chains' unmerged work: the lines
  stand alone, at the end of what is there, and whoever merges second takes `main` in and keeps
  both. Other tracks of part 41 that must register something at start-up follow the same pattern
  and say so in their "ready" message.
- 22 December 2026, TADK: the tenant's total is summed by calendar month, a raise is refused
  while the tenant's accounts stand in two months, and the month after counts as 31 days for a
  campaign without an end day. Each is stricter than the design and changes no contract.
- 22 December 2026: chain E builds T06D and T20C, tracks whose home is chain B on the same
  account, because chain B's places were full (`autobuild/COORDINATION.md`, section 2). They
  report to chain E's chain session, which lands them through the lane.
- 22 December 2026, the owner's plan (order 14): TADP and TADA are built as designed; TADX
  needs TAB2 and uses the test engine of part 43, not its own; TADO also shows versions, tests
  and returns; chain E is the home of parts 39 and 44.
- 22 December 2026, models (`autobuild/COORDINATION.md`, section 13; it replaces "never on
  Fable"): a track's review runs on Fable where it judges tenant isolation, sign-in or
  permissions, or code that moves or limits money, and only while the account's Fable usage is
  below 70 % of the week.
- 22 December 2026, part 44: where the Fable review of its design left a choice, the chain
  session's decisions are in `docs/DECISIONS.md`, "Part 44" (among them: no advertising trial
  across tenants until it is confirmed in writing and released, question C44.5).
- 22 December 2026, part 39: the same, "Part 39 (redesign)": while only the AI says that a
  tenant sells to businesses, lead finding's share is held at a low ceiling staff set; the
  sending mailbox is on a domain of the tenant; the tenant's admin can read every letter sent
  in its name; what the redesign leaves out of the owner's request of 16 December is put to him
  as question C24, with the default built.

## Where chain E is

**2 January 2027, 18:00 UTC (it replaces what the lines below say where they differ).** The account
rests at 95 percent of its week until Thursday 7 January, 21:00 UTC. Chain A takes the open tracks of
lists 2 and 3 on 5 January, 16:00 UTC, chains C and D from 21:00 UTC (order 1679). The newest word is
always the board (`node autobuild/coord.mjs orders`).

In `main` since 31 December: all of list 1 (TUI01, 02, 04, 09, 10, 23, 26, TOF1, TOF2, TOF3) and, of
list 2, TWS1 with its repairs 1, TWS12 and TWS3. Nothing of it is deployed. The conditions of the
release stand in the orders 1523, 1562, 1563, 1584, 1623 and 1677 and in `docs/HUMAN_TODO.md`.

Open, each with a hand-over on its own branch; the head of the branch is the newest state:

| Track              | Branch                                                 | Hand-over there                           | What comes first                                                                                                                                        |
| ------------------ | ------------------------------------------------------ | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TWS15 (early part) | `claude/final-build-tws15`                             | `autobuild/handoff/TWS15/` or its archive | Lands on 2 January if its closing run is green; TWS15B follows TWS6 and TAB5                                                                            |
| TWS8               | `claude/final-build-tws8-f` (chain F's)                | `autobuild/handoff/TWS8/HANDOVER.md`      | The join with `main`: tenant 3817 and 3818 both write `rule_of_restore`; a new number from 4590 on, and the trace from a visit to a record (order 1666) |
| TWS2               | `claude/final-build-tws2`                              | `autobuild/handoff/TWS2/HANDOVER.md`      | Stands on TWS8; takes TWS8's joined head, then goes on                                                                                                  |
| T12H               | `claude/final-build-t12h-e`                            | `autobuild/handoff/T12H/HANDOVER.md`      | T12HS11b, then T12HS11c; it may not land without 11c (seven staff calls on websites)                                                                    |
| T12I               | `claude/final-build-t12i-f` (chain F's)                | `autobuild/handoff/T12I/STANDSTILL.md`    | Waits for T12H in `main`                                                                                                                                |
| TUI03              | none yet                                               | none                                      | Starts after T12H                                                                                                                                       |
| TBLK3, TBLK4       | `claude/final-build-tblk3`, `claude/final-build-tblk4` | their HANDOVER files                      | At rest since 1 January; after the lists                                                                                                                |

At rest from before, after the lists: TS7E, TS7C, TIMPSC, TIMPVW, TIMPU, TADR, TADA.

Owed: the rows of `autobuild/FABLE_OWED.md`. The chain session keeps a private list of small findings that
stand in no file, by order 685; it gives each by message to the session that takes the track.
Whoever takes a track writes the id of its session on the board.

**31 December 2026, 21:20 UTC (it replaces what the lines below say where they differ).** Chain E
was away from 25 December, 16:43 UTC (95 percent) and is back since its reset. Before it left, 250
(bundle E1), 256 (TUI01 part A, with repairs 13), 252 (TWS18) and 253 (TWS9) went into `main`.
While it was away the other chains took over TADS and TADM (C), TADR, TADQ and TADA (D), TUI01,
TUI02, TUI04, TUI09, TUI10, TAB3, TS6D and TS10B (F); TINB4, TSI1, TWS9-F1, TIMPU2 and TUP5 are in
`main`. The old sessions of these tracks are not woken.

What is needed to go live comes first (order 1264), then the order of 372. Each track has a new
session (Opus), started 21:15 UTC:

| Track                               | Branch                        | Session                          |
| ----------------------------------- | ----------------------------- | -------------------------------- |
| T12H                                | `claude/final-build-t12h-e`   | session_01LiNex2PjHXpvggELkkWZx1 |
| TWS12 (early, on TWS1's 213ab6694f) | `claude/final-build-tws12`    | session_01LiNex2pNcEfSkcDNaeKBz9 |
| TWS3 (S01 to S06, early, same base) | `claude/final-build-tws3`     | session_01LiNex2YrTRXXim2RY6dgzk |
| TBLK3                               | `claude/final-build-tblk3`    | session_01LiNex1WmAu8m9hdkFLgaRt |
| TBLK4                               | `claude/final-build-tblk4`    | session_01LiNex2zXJDG5PA9eM2weve |
| TS7E                                | `claude/final-build-ts7e-a-e` | session_01LiNex3ARMrAVw49bsmMtTQ |
| TIMPU3                              | `claude/final-build-timpu3-e` | session_01LiNex1SJXy4EpJkVCDgHH3 |
| TEVL2 (closing)                     | `claude/final-build-tevl2-e`  | session_01LiNex3mHLxykf4pjY2vayA |
| Repairs 14                          | `claude/keeper-repairs-14-e`  | session_01LiNex2xk9XqwBZ7n1nGMo5 |

Started at 21:36 UTC, on copies of chain D's branches (order 1292): TIMPS
(session_01LiNewzUhNXcmjPEqHrdddP), TIMPSC (session_01LiNex3PPTn2e8ALapL5EPs), TIMPVW
(session_01LiNex1X2JBuMA2J459E6pC), TIMPU (session_01LiNex34fqoVzPPdwPSkc7p), TADR
(session_01LiNex2ioFBhMon6ZMmSUqo) and TADA (session_01LiNex2Ard3nLaRTD42h798), the last two for
their free steps only. A session on `claude/fable-owed-e` works off the owed Fable reviews.

Next: TS6E and TS7C (claimed; start when TS6B is in `main`), T12I and TUI03 after T12H. Waiting, still
chain E's: TADP, TADT2, TADI, TADO and TADV (TADS, TADM, TADR). Who builds what is on the board, not
here.

### On 24 December 2026, after the reset

**Added 25 December 2026, 01:45 UTC (it replaces what the lines below say of the bundle, TADR, TADQ, TADS and TADM).** The bundle (pull request 128: TADB, TADG, TADW, TLFR and the records) IS IN `main` (2e056ed73, 00:54 UTC); TADK (chain C, 219) followed (fccd63fb6). Chain C's account runs out today and it PASSED TADS, TADM and TADI to chain E (order 584): TADS runs on `claude/final-build-tads-e` (session_01LiNewzsregN9UaHT8MzNgx, from 17 of 68) and TADM, early, on `claude/final-build-tadm-e` (session_01LiNex3z1pj1x9mF5AnACX7, from 19 of 64); TADI (`claude/final-build-tadi-c` a36c5e17c, 13 of 40) is claimed at the next free place; TADY stays chain C's unless it falls silent before its pull request. Started early after the bundle: TADR (session_01LiNex1XBibiRR4LcrD1CsJ, `claude/final-build-tadr`) and TADQ (session_01LiNex4G8vra4gAcnGafEcB, `claude/final-build-tadq`). The follow-ups of TADG (pushed on `claude/final-build-tadg`, full verify running) and TADB (being built) come as one pull request each; TADG2 and TADB2 start after them. In the lane: 138 (T20C) and 220 (TS6C), both waiting for the keeper's table of the acceptance budget. Chain F takes the portal's lock-out (C-3) after 138. The second account stood at 30 percent at 01:24 UTC, about 6 points an hour.

**Added 25 December 2026, 00:30 UTC (the lines below it are of 23:15 UTC and older where they differ).** The bundle is pull request 128 on this branch: TADB (132), TADG (124), TADW (139), TLFR (135) and these records, joined by `--no-ff` merges; green on GitHub at 852f05343 on `main` b069e2035, then `main` 3ba862cac (pull request 216) merged in. Pull request 220 is TS6C (ready by its session; waits for the keeper's table of the acceptance budget, order 463, as 138 does). T06D's pull request 212 is out of the lane while it repairs three billing faults. Owed after the bundle is in `main`: the follow-ups of TADG and TADB (the currency repair first; TADB's two slow file tests as a commit of their own), then TADG2 and TADB2; TADR and TADQ are claimed and started; TADO and TLFK are told. A fourth account, chain F, builds since 24 December 23:12 UTC and takes the rest of chain A's and chain B's tracks (order 464); it waits for TAB2 (head 15774e4fd), TAB3, TINB4, TPO9 and TS6D. The night's decisions are in `docs/DECISIONS.md` (four lines of 25 December) and the working notes in `autobuild/specs/part-41/NOTES.md`.

Written at 23:15 UTC. The second account's week ran out at about 04:25 UTC on 23 December; chain
E was silent for 41 hours and came back at the reset (24 December, 21:00 UTC). `main` is
b069e2035 (pull requests 184 with TADH, 210 and 213 landed this evening).

- **Continued by other chains on copies, and not handed back** (COORDINATION.md section 2): chain C
  holds TADK (28 of 28, merging `main`), TADY, TADS, TADM, TADI and TADC (branches
  `claude/final-build-<track>-c`); chain D holds TADA (`claude/final-build-tada-d`). TADH (pull
  request 184), TSI0 (165) and TLFC (197) are in `main`. Chain E's old sessions of these tracks
  are archived and their check-ins disabled. What one of these tracks must be told goes on the
  board (orders 434, 444, 456).
- **One bundle for the lane** (order 462 of the board): TLFR (pull request 135, documents), TADW
  (139), TADG (124), TADB (132) and these records (128, with TADR and TADQ for the catalog) land
  as one pull request. Each track pushes its own prepared merge as `<branch>-merge-prep`; a
  session of chain E joins them on a branch of its own, with an independent review of the joins.
  T20C (138) keeps its single entry: its merge is prepared and reviewed
  (`claude/final-build-t20c-merge-prep`), and it waits for the keeper's table of the acceptance
  budget (orders 461 and 463). T06D (212) is out of the lane: three medium faults found by its
  second reviews are being repaired.
- **Chain E's own tracks at work:** T06D (repairs), TLFK (18 of 19, merging `main`; needs TLFR in
  `main`), TADP (5 of 32), TADV, TADF2, TADL2 (S09, the door's entries), TADT2 (4 of its 26 planned steps; waits for
  TADM and TADR), TADO (5 of 20; waits for TADG and TADB, then TADS and TADM).
- **Taken over from chain A** (away until 29 December), on copies with the ending `-e`: TINB4,
  TAB2, TAB3, TSI1 (`claude/final-build-tsi1-a-e`), TWS5, TWS9, TWS18, TAS3, TPO9, TUI16, TUI02,
  TS6C (17 of 17, closing), TS6D, TS10B. Since order 464 (a fourth account, chain F) chain E
  takes over nothing more of chain A's or chain B's; the rest is chain F's.
- **Waiting:** TADR and TADQ (claimed when the catalog on `main` has them, that is when the bundle
  is in; TADR needs TADS and TADM and starts early on its free steps; NOTES section 8 holds what
  to tell each; all five bindings wait for TADR from their step 05 on); TADG2 and TADB2 (TADM,
  and TADG or TADB in `main`); TADX (TAB2, TAB3, TADA, TADP, TADC); TLFG to TLFZ (TLFK, TLFC);
  TSI2 (TSI1, TAB3); TADZ (the owner's answer to question C14).
- **The owner's order of the groups** (order 372 of the board): screens, the rest, money, AI,
  getting customers, industry modules. It decides only what takes a free place; nothing that
  runs is stopped.

## Still open

- **Reviews owed on the stronger model** in chain E's tracks, before their merge: the charging
  in T06D and T20C (T20C names four), TADWS10b, TADPS05 and TADPS11c, TADOS11 and TADOS14,
  TADXS09, the money and door reviews each binding's spec names, TADB's six. Those of TADK,
  TADY, TADH, TADS, TADM, TADI and TADC went with the tracks to chain C.
- **For the coordinating conversation or the keeper:** `tenants.close` refusing with
  `campaigns_left` is a visible change in core, made by TADM; T11F and TADY both add lines to
  `packages/server-admin/src/fleet/tick.ts`; TSI0's finding that the rule "3 tenants or 5 %" is
  too low below about 80 tenants (order 90) is a change of part 44's design.
- **For other chains,** from part 41's specs: the inbox does not know leads that came by a
  form, so a later message can create a second lead (TINB4, now on chain E's copy). T09A
  (chain B): if it merges after TADV, it opens the report's branch for API keys.
- **Part 44 asks of part 43:** the design of part 44, section 8.1, asks nine things (P1 to P9)
  of part 43's tracks; TAB2 and TAB3 are on chain E's copies now and were told.
- **For the coordinating conversation:** `docs/REQUIREMENTS.md` section 15 says of the request
  of 16 December that "his words were not kept"; they are in the history of pull request 50.
- **Chain B** (same account) has not been heard from since 22 December; its work waits for it
  six hours after the reset, then the board gives it to the chains that work.
- **Live checks.** No platform was ever called. Each wire's `WIRE_NOTES` and
  `docs/HUMAN_TODO.md` hold the live check of everything that could not be confirmed from the
  vendors' documentation.
