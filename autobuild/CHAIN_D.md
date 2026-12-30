# Chain D

**From 22 December 2026, by the owner's order (`docs/DECISIONS.md`): `autobuild/COORDINATION.md`
is in force.** It wins over this file wherever the two disagree about what the chains share: who
builds a track, how a pull request reaches `main`, the owner's orders, when the owner is asked,
the bar for what is built. Chain D joined the board that day ("Log" below).

Chain D builds part 40, "switching in" (`docs/design/part-40.md`): imports from the platforms a
customer uses today, from files and from documents. The owner ordered it in a conversation on
21 December 2026 ("I want you to start working on this at full speed"; pull requests may be opened
without asking "as long as it won't interfer with the other chain working"). It runs on the same
account as chain C and beside chains A, B and C.

Chain D's tracks are the `TIMP*` tracks of design section 5. Each runs in a session of its own on
the branch `claude/final-build-<track id in lower case>`, started from the commit its first
message names. Their specs are `autobuild/specs/TIMP*/SPEC.md`. Their list, with needs and steps, is
the catalog `autobuild/tracks/part-40.json`, which chain D keeps; who builds each one and how far it
is, the board says (`node autobuild/coord.mjs board`).

The part's own ranges: migrations `4000` to `4099`, requirement ids `Q40.<n>`, feature keys
`intake.*`, KPI ids `KIMP*`.

A chain D track session follows `autobuild/CHAIN.md`, "A track session, step by step", with
differences 2 and 4 to 9 of `autobuild/CHAIN_C.md` and the lines below. Where they disagree,
this file wins, then `autobuild/CHAIN_C.md`, then `autobuild/CHAIN.md`.

## Differences

1. **The chain session** is `session_01Mqro99bdfY6PbkSeyZdbo5` (since 29 December 2026). Wherever `autobuild/CHAIN_C.md`
   says "the chain session", read this one. Send nothing to chain C's session, to the
   `chain_session` of `autobuild/tracks.json`, or to any other session.
2. **Only your own branch and only part 40's ground.** Push to no other branch. Change no file
   another chain's unmerged work changes, beyond adding one line to a shared list (the layout
   check, the dependency rules, the catalog of `pnpm-workspace.yaml`, a feature-key or job
   list): design section 13.3 names those files and whose they are. A step that would need
   more than that stops and says so in its report; the chain session decides.
3. **Check-in.** As step 1 of `autobuild/CHAIN.md` says, with "and autobuild/CHAIN_D.md" added
   after "read autobuild/CHAIN.md" in its prompt.
4. **Use what exists** (the owner, 21 December 2026: "make sure you are not building anything
   that already exists in our codebase, that you are not building something that is open source
   code"). Builder rule 14 holds with this addition: the plan's first step names, for each thing
   the track needs, the code of this repository or the package it uses (design sections 13.1
   and 13.2), and a builder who finds a fitting piece later uses it and says so in its report.
5. **Screens** (builder rule 16, as changed on 23 December 2026): a track builds its screens with
   its feature. A track whose plan was written under the old rule finishes that plan as it
   stands and lists the screens it owes in its closing report; the chain session places them
   (part 59 or a track of its own). No new rows go to `autobuild/UI_DEFERRED.md`.
6. **Usage.** The account's limits are shared with chain C's tracks. Where steps of a plan do not
   depend on each other and own different files, their agents start side by side (the owner's
   order 15 of 22 December 2026, point 3); steps that share a file run one after another.
7. **Fable.** Difference 4 of `autobuild/CHAIN_C.md` holds for every agent a track starts: none runs
   on Fable. A review the rules require on Fable (a change to tenant isolation, sign-in or
   permissions; code that moves or limits money; the design of a new part) is done by the track on
   Opus at high effort, written to `autobuild/FABLE_OWED.md`, and arranged by the chain session
   before the merge.

## The chain session

- **Nobody is asked** (the owner, 21 December 2026: "never wait for me and always make sure
  you are using as many sessions as you can"). Every decision gets one line under "Decisions".
  Every place is filled with what can run. The number of places is what `beat --slots` tells the
  board (`autobuild/COORDINATION.md`, section 2).
- **Start.** A track starts after its `claim` on the board, when everything it needs is in `main` or
  waits in the lane; `claim` names the branch to start from. With `--early` it starts before that,
  on the branch of the track it needs ("Still open" below). Each track runs in a session of its own:
  model Opus, the session's default effort (chain C's decision of 20 December 2026 holds: cost),
  tags `["autobuild", "final-build", "chain-d"]`. When a session is created, `source_revision` is
  always the full 40-character commit id.
- **Check-in.** A scheduled task fires into the chain session every hour, at minute 20
  (`trig_01T24TA7UHy36tEBZRBnENwp`). On a check-in, first the commands of
  `autobuild/COORDINATION.md`, section 8, and what that section says to do after them:

  ```
  node autobuild/coord.mjs beat --chain d --slots <n>
  node autobuild/coord.mjs orders --chain d --ack
  node autobuild/coord.mjs board
  node autobuild/coord.mjs next --chain d
  ```

  Then `git fetch origin`; read each running track (its branch head, `autobuild/state.json`, its
  session). A track with no commit for three hours, or idle with a failed last turn, gets one
  message asking it to continue; a dead one is replaced by a new session on the same branch
  with the takeover line of `autobuild/CHAIN.md`. Then "Ready" and "Start".
- **Orders.** The chain session passes each new order of the board to its running track sessions
  within the hour.
- **Ready.** The checks of `autobuild/CHAIN_C.md`, "Ready", then the pull request into `main`,
  titled `Final build, <track id>: <name>`. Its lines on the current `main` and on one pull request
  at a time do not apply: the lane decides both ("Merge").
- **Merge.** By `autobuild/COORDINATION.md`, section 3, one lane into `main`: the chain session joins
  the lane with `lane join`, tells the track "at the head, merge main" when its turn comes, and
  merges when GitHub's `verify` and `e2e` are green on the head that holds the current `main`; a
  track session never merges.
- **The board** is written only by `autobuild/coord.mjs`, never by hand.

## Decisions

- 21 December 2026: the readers of files are a track of their own (TIMPR, `@erp/intake-files`),
  not part of TIMPK: `@erp/intake` must run in a browser for the mapping screen, and the readers
  need Node and heavy packages. The two share three types (design 14.1) and start together.
- 21 December 2026: profiles of vendors' exports and the binding of concepts to record types
  live in `templates/crm/intake/` (design M15), because they name the CRM template's objects and
  `CLAUDE.md` keeps those out of `packages/`.
- 21 December 2026 (vendor terms): the API terms of ServiceTitan, Salesforce, Zoho, Pipedrive,
  Jobber, Airtable, Notion and monday.com reportedly limit use by a competing product or want a
  partner programme. Their connections are built and tested against fakes only, their feature keys
  stay off, no live check is run and no developer app is asked for until the owner has answered
  12.TIMP-1 of `docs/HUMAN_TODO.md`. ServiceTitan is not started without a written yes. Imports from
  files never depend on this.
- 21 December 2026 (reviews of designs): each design is read by an independent reviewer session
  before the tracks after the first are planned from it.
- 21 December 2026 (TIMPCO and TIMPFB started): the review of their design says "start with changes" for
  both, and the changes are in the specs. TIMPCO's function hands over only a record the caller made
  and still owns, with the rights of `update`.
- 21 December 2026 (numbers of measurements): KIMP31 to KIMP36 are the documents', KIMP40 to KIMP43 the
  settings design's, KIMP50 to KIMP56 the changes design's (design section 11). The specs of tracks
  that were already being built keep their old numbers in the file, and the tracks use the new ones:
  TIMPCB's KIMP30 is KIMP40, TIMPU1's KIMP11 and KIMP12 are KIMP31 and KIMP32. (TIMPD1's spec was
  changed on 22 December: its KIMP30 and KIMP31 are KIMP50 and KIMP51.)
- 21 December 2026 (documents, after two reviews that disagreed): the core's word stands. The places of
  values are a column of `4002`, a reading by the model is a run of kind `extract`, and `ai.sends` is
  the master of `documents.sends`.
- 21 December 2026 (one turn of the AI a call): a hosted function ends after 30 s, so a model turn of
  the mapping has at most 20 s and the caller asks again for the tables that are left (TIMPA, Q40.64).
- 22 December 2026 (the review of the changes design): TIMPD does not need T09F. In a
  scheduled run a first match of a row with a record here always waits for a person.
- 22 December 2026 (TIMPDW lands after T09F): the reason is under "Still open". TIMPD2 and TIMPD,
  which need TIMPDW, so come after T09F too, although they use nothing of it.

## Still open on 22 December 2026

- **The reading process (TIMPU1).** The owner answered "Allow the one file" on 22 December 2026 (the
  first question D12) for `packages/intake-docs/src/process/host.ts`, on a description that was too
  strong. As step TIMPU1S14 first built it, a harmful document that took the process over could, at
  least, read any file the server's user may, and the server's keys, if a suitable native add-on
  lies on the same disk (tried with made-up ones, it worked; not checked on the hosted build); write
  a picture over any file the server's user may write (tried, it worked); use the network in several
  ways and run text as code inside itself. To write or delete a file, or to start a program, through
  such an add-on was tried by nobody. Step TIMPU1S15 has narrowed it since, and that version is the
  one in `main` with TIMPU1. While the server runs, the reading process is ended when it reaches a
  mark of 471 MB. It can pass 512 MB when the server is busy: 645 MB was the most we saw, with the
  server held for 50 thousandths of a second at a time (up to 631 MB in the reviewers' own runs of
  that kind; 468 to 492 MB with a server that nothing held up on purpose). This is measured, not
  guaranteed. If the server is killed, an endless loop ends by itself about a second after the time
  for a page. Two kinds of cases are known in which it does not: a loop in the first part of a
  callback that Node calls stays until something ends it, and a call into native code stays for as
  long as it takes. Code that has taken the process over could choose either, or get around that
  clock (not tried as an attack). The server's files and keys, and the writing over files, are
  closed to it in JavaScript only. Whoever gets around that has the rights of the server. It can
  still send out what it has: in the trial, on our test machine, a made-up secret arrived by UDP and
  inside a DNS question. None of the 38 attacks of step TIMPU1S17 and of the runs of the reviewer of
  TIMPU1S18 gets through what is closed now (forged page pictures did, until TIMPU1S17 made the
  check of their form strict); that holds in JavaScript only and for what was tried
  (`docs/design/part-40-documents.md`, D14, also for what was not). The server itself would still
  decode each drawn page's picture with native code; a harmful picture of the right form is not
  ruled out. So that yes switches nothing on (order 220): `intake.documents` stays off for every
  customer, nothing in a running server uses `host.ts`, and
  `packages/intake-docs/src/process/doors.ts` stays refused. D12 is asked anew (24 December) for a
  reader outside the server: `docs/OPEN_QUESTIONS.md`, and `docs/design/part-40.md`, section 15.
- **Connections to platforms** are built and tested against fakes only: keys off, no live check, no
  developer app, until the owner answers on the platforms' terms (`docs/HUMAN_TODO.md`, 12.TIMP-1).
  TIMPVS, TIMPVZ and TIMPVO wait for that answer, TIMPVT for a written yes from ServiceTitan.
- **TIMPDW lands after T09F.** It changes files that chain B's track T09F also changes
  (`jobs/records-import.ts`, `procedures/csv-import.ts`). It lands when T09F is in `main` or ahead of
  it in the lane, keeps T09F's code unchanged and adds the registration of T09F's use of
  `connection_id`.
- **Tracks started early** on another track's branch (claimed with `--early`): TIMPS1, TIMPA, TIMPP
  and TIMPL1 on TIMPK (TIMPP and TIMPS1 also on TIMPR); TIMPVG on TIMPV1. Each one merges the head of
  the track it needs at step boundaries, never changes that track's files, and closes on a `main`
  that holds it.
- **TIMPCO** changes permissions and frozen contract clauses: an independent review on Fable is owed
  before its merge (`autobuild/COORDINATION.md`, section 13, kind 1; that section comes to `main`
  with pull request 121).
- **TIMPK** measured its proposal by rules below one KPI target: KIMP2b "right type" is 78.6 % of all
  tables and 66.6 % of the held-out ones, target 80 %; wrong fields 0 %. It retunes one limit and
  measures once on a fresh set. A miss is reported as a miss.
- **Notes for other chains**, not edited on their branches: T09E and TINT each need one line that
  calls the intake's `isQuiet` before writing a row (`docs/design/part-40.md`).
- **Part 45** (websites and the shared knowledge base, tracks TWS1 to TWS6, migrations `4500` to
  `4599`) has chain D as its home by order 14. Its design is being written on the branch
  `claude/part-45-design`, started from the branch of pull request 121.

## Log

- 22 December 2026, 21:18 UTC: joined the board (beat --slots 14; claimed TIMPK, TIMPR, TIMPV1, TIMPU1, TIMPCB, TIMPCO, TIMPFB, TIMPD1, TIMPDW, and early TIMPS1, TIMPA, TIMPP, TIMPL1, TIMPVG; orders 1 to 16 read; order 17 recorded for the owner).
- 29 December 2026, 21:35 UTC: the chain session moved to a new session on Opus (board orders 872, 874, 877, 878); its state is section 24 of `autobuild/handoff/CHAIN_D.md`.
