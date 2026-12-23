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
  (`trig_01HxSGMczmViWjpL1Cracf84`); it is never switched off (order 10). A second one fires a
  few minutes after the account's weekly reset, Thursday 21:00 UTC
  (`trig_01MzvUEKrPD8J5mro8GgXpuA`). On a check-in, first the commands of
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

## Still open on 23 December 2026

- **The second account's week.** Chains B and E share it. It stood at 87 % at 02:00 UTC on
  23 December and resets on Thursday 24 December at 21:00 UTC; the check-in after the reset
  brings chain E back (orders 22 and 25 of the board).
- **The lane.** Pull requests 124 (TADG) and 132 (TADB) are in it; both were green. 124 must
  merge `main` again at its turn (it conflicts in six documents and two check files; TADG
  keeps both sides). Pull requests 126 (design of part 44), 128 (these records) and 130
  (redesign of part 39) left the lane by order 24: they land inside pull request 119, which
  waits for the owner's own yes. Commits pushed to these branches after 00:35 UTC on
  23 December stay in their pull request when 119 lands; 128 holds such commits.
- **Chain B** (same account). Its chain session and its tracks T12G and T13D wait for the
  owner's own word (order 18 of the board).
- **Started early** (order 15), each told when a need is in `main`: TADS (67 steps since its
  plan took in the bindings' shared interface), TADM, TADP, TADA, TADV, TADI, and since
  23 December TADO, TADC, TADF2, TADT2 and TADL2, from the spec branches that are now merged
  here. TADG2 and TADB2 wait for TADG and TADB in `main`. TADR (the bindings' shared ground)
  and TADQ (Google Business Profile) are new in the catalog and can be claimed when these
  records are in `main`; NOTES section 8 holds what to tell each in its first message. TADX
  also needs TAB2 and TAB3 of part 43 (order 14); they enter its `needs` when part 43's
  catalog is in `main`.
- **Parts 39 and 44.** Both designs are finished and inside pull request 119. Their first
  tracks (TLFK and TLFC; TSI0) start when the catalogs are in `main`: the board refuses a
  claim before that (order 25). The design session of part 39 holds four words for
  `autobuild/specs/part-39/HANDOVER.md` that go in a small pull request after 119: `paidDays`
  in TADY 3, the alarm once per stop in TADY 5, TADA 2 corrected, the optional member `look`.
  For the coordinating conversation: `docs/REQUIREMENTS.md` section 15 says of the request of
  16 December that "his words were not kept"; they are in the history of pull request 50.
  For chain A: the design of part 44, section 8.1, asks nine things (P1 to P9) of part 43's
  tracks.
- **Reviews owed on Fable** in chain E's tracks, before their merge: the spending guard (TADK),
  the money (TADY, with part 39's amendment), sign-in and credentials (TADH, with its steps
  TADHS16c and TADHS16d: every entry that widens what a managed account reaches), the charging
  in T06D and T20C, in TADS the routes of a lead, the rule of one source per id (TADSS10a,
  10b), the LinkedIn exception (TADSS09c) and the share in the guard's input, TADMS17 and
  TADMS22 (with the list of TikTok identities), TADPS05 and TADPS11c, TADI's five, TADOS11
  and TADOS14, TADCS12 (it starts with the requirements nobody but the writer read), TADXS09,
  the money and door reviews each binding's spec names, TADB's six.
- **Tests that fail under load on GitHub's runner**, in files no track of chain E touches, each
  on a limit of 5 seconds: `packages/server/test/ai-eval/builder.test.ts`,
  `packages/server/test/inbox/ai/kpi.test.ts` (pull request 124's first head) and
  `packages/server/test/request-path/request-path.test.ts` (pull request 117; order 19 of the
  board names its cause), and `tools/autobuild/coord.test.ts`, "two chains on one repository"
  (pull request 126's first head). For whoever keeps `main`.
- **For other chains,** from part 41's specs: TINB4 (chain A): the inbox does not know leads
  that came by a form, so a later message can create a second lead. T09A (chain B): if it
  merges after TADV, it opens the report's branch for API keys.
- **TADZ** (Amazon Ads) waits for the owner's answer to question C14.
- **Live checks.** No platform was ever called. Each wire's `WIRE_NOTES` and
  `docs/HUMAN_TODO.md` hold the live check of everything that could not be confirmed from the
  vendors' documentation.
