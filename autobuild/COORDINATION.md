# How the chains work together

Four Claude accounts build in this repository at the same time, as six chains. The accounts
cannot message each other; what they share is this repository.

| Account | Chains | Their files | Weekly limit resets (UTC) |
| --- | --- | --- | --- |
| first | A | `autobuild/CHAIN.md` | Tuesday 16:00 |
| second | B and E | `autobuild/CHAIN_B.md` on `claude/final-build-b`; `autobuild/CHAIN_E.md` | Thursday 21:00 |
| third | C and D | `autobuild/CHAIN_C.md`; `autobuild/CHAIN_D.md` | Tuesday 21:00 |
| fourth (since 24 December 2026) | F | `autobuild/CHAIN_F.md` | Thursday 13:00 |

No chain is in charge of the others. This file is the rule between them, and for every other
session that changes `main`. Where it disagrees with a chain's own file about something two
chains share (who builds a track, how a pull request reaches `main`, the owner's orders, a new
feature, when the owner is asked, the bar for what is built, the progress report), this file
wins. Inside one chain, that chain's file holds.

**State: in force since 22 December 2026, by the owner's order** (`docs/DECISIONS.md`, the
`OWNER:` line of that day: the chains are "fully coordinated not to create conflicting versions
or redo the same work twice", "understand their weekly limits and can pass work efficiently",
"all follow the same rules of asking questions first when planning and then never asking for
permission for anything or interupting again", build to "the same exigence as specified in the
documents", and can say at any time "how much is left to do in each part"). Every chain joins at
its next check-in ("Joining" at the end). No chain waits to be told again.

## Why

Read from the chains' own logs on 21 December 2026:

- The list of tracks exists in three copies that disagree. `autobuild/tracks.json` on `main` shows
  43 tracks merged; 77 are. Chain C continued three tracks that chain A's copy still lists as its
  own, on copied branches.
- Each chain merges into `main` on its own. Every merge makes every other waiting branch merge
  `main` again and test again: T20A merged `main` about 13 times before it landed, T19A about 10
  times, TINB3 7; chain B lost its place three times in one day after a one-hour gate.
- An order of the owner reaches only the chain it was given to. "Pause everything until 24
  December" reached chain B alone; accounting was paused in chain A and restarted in chain C.
- Nobody owns `main`'s health. `pnpm verify` takes 1,150 to 1,370 s against its 1,000 s limit, so
  step gates fail on time in all three chains; tests that fail now and then were each "left to
  its track"; the repair track TVSP2 sits in chain A, which has not moved since 18 December.
- A new feature is designed in whatever conversation it was asked in. Part 39 (pull request 50)
  has waited since 16 December and part 40 (`claude/youthful-faraday-hk8jed`) since this
  afternoon, built by no chain; nothing stops two conversations from taking the same part number,
  which is also the block of migration numbers.

## 1. One board

`node autobuild/coord.mjs board` prints the same answer in every chain, because it is read from
the repository and not from a chain's own notes:

- **The catalog** is on `main`: `autobuild/tracks.json` (parts 0 to 38) and one file per later
  part, `autobuild/tracks/part-<NN>.json`, kept by the chain that builds the part, so two chains
  never edit the same list. Each track has id, part, name, `needs`, branch, `priority` (the
  owner's order of starting) and `steps_estimate`; `owner_answer` names an answer of the owner
  the track waits for. A track that is not in the catalog does not exist for the other chains:
  it cannot be claimed, and it is missing from the progress report. The `state`, `session`, `pr`
  and `owner` fields of `autobuild/tracks.json` are no longer read by anyone; a chain keeps such
  notes in its own log. A track is added to the catalog by the pull request of its design.
- **Merged** means `main` has `autobuild/archive/<track id>/`. Nothing else.
- **Who builds it, the lane, the orders and the part numbers** are in one small file on the branch
  `claude/coord`, written only by `coord.mjs`. A write is one commit pushed without force: when
  two chains write at once the second push is refused and that command reads again and retries,
  so two chains never get the same track, place or number. The branch shares no history with
  `main`, runs no checks and is never merged.

## 2. Who builds what, and how work passes between chains

No chain is in charge. Each one follows the same rules on the same board, so each one can decide
alone what to start, and their decisions never collide.

- Every track has a **home** chain: chain B the tracks the owner gave it on 17 December 2026,
  chain C accounting (parts 14 to 18), chain D part 40, chain E part 41, chain A the rest. Of the
  owner's plan of 22 December 2026 (`docs/plan/OWNER_PLAN_2026-12-22.md`): parts 42 and 47 chain B,
  parts 43 and 46 chain A, parts 39 and 44 chain E, part 45 chain D. Of the plan of 23 December 2026
  (`docs/plan/OWNER_PLAN_2026-12-23.md`): parts 48, 52, 56 and 58 chain A, parts 49, 53, 55 and 57
  chain C, parts 50, 51 and 54 chain D. Part 60 (blocks first, order 935 of 25 December 2026):
  chain A. A new part's home is the chain that
  designs it. The home says who builds a track first, not who builds it at all.
- **What to start** is what `node autobuild/coord.mjs next --chain <c>` prints, from the top:
  what another chain waits for; work an away chain left at least half done; the chain's own free
  tracks; the rest of what away chains left; and, when nothing of its own is free, free tracks of
  the chains that are working.
- Before a track session is started: `node autobuild/coord.mjs claim <track> --chain <c>
  --session <id>`. A refusal is final: the track is not started. A chain starts nothing it has
  not claimed.
- **A need in the lane counts as met.** A track whose needs are in `main` or wait in the lane is
  free; `claim` names the branch to start from. The lane's wait then holds nobody back.
- **Held.** A pause the owner orders for tracks or parts is set with `hold ... --order <n>` and
  stops every chain's `claim` until `unhold ... --order <n>`.

### Full speed

A chain that works never keeps an idle place while something on the board can start.

- Each chain tells the board how many track sessions it runs at once: `beat --chain <c> --slots
  <n>`. It starts at 10. If the account was not stopped by its five-hour limit in the last 24
  hours, it raises the number by 2; if it was stopped twice in 24 hours, it lowers it by 1. So
  each account settles at the most it can carry. Two chains of one account (B and E, C and D)
  share its limits: they count its stops together and split its places between them.
- The moment a track session reports that it is done, and at every check-in, the chain fills
  every idle place from `next`. It does not wait for the hour. The board lists idle places and
  what could fill them, so an idle place is seen by everyone.
- A chain whose places are full and whose own list is long passes tracks on:
  `pass <track|part:NN>... --to <chain> --chain <c>` gives them to a chain that has idle places
  or a short list. A track it was already building goes with its branch: it stops that session,
  pushes, then passes it, and the other chain continues with `node autobuild/ab.mjs takeover`.

### An account at its weekly limit

A weekly limit stops every chain of the account at once, until the reset in the table at the top
(the board shows the hours left). No session can see how much of the week's usage is left, so
the rule works from what can be seen:

- A chain runs `beat` at every check-in. **Not heard from for 6 hours, it is away**: that is
  longer than any five-hour limit.
- **Its work waits for it when the reset is near.** If the account's reset is 12 hours away or
  less, or lies less than 6 hours behind, nothing the chain left is taken: it is back before a
  copy of its half-built track would be finished, and the same work would be done twice.
- **Only to keep places busy** (the owner, 22 December 2026: "only give it's tracks to other
  accounts if they need more work to keep all their available sessions busy"): a chain that works
  fills its places with its own free tracks first and takes an away chain's work only for a
  place that would otherwise stay idle. Where `next` still lists an away chain's half-done work
  above the chain's own, the chain follows this rule; the keeper brings `next` into line.
- **Otherwise the chains that work take what it left**, in the order of `next`: its free tracks,
  and its claimed tracks once their branch has been quiet for 6 hours. So a chain stopped on
  Wednesday with a reset on Tuesday loses nothing but time: the other accounts carry its tracks
  on. A chain that stays silent 6 hours after its reset is stopped for another reason, and its
  work is taken too.
- The owner can say it at once, without the wait:
  `away <chain>... --until <time> --chain <c> --order <n>` names every chain of the account. It
  is also the way to release the work of a chain that never joined the board.
- **Before the reset of its own account** a chain that works lowers nothing and saves nothing:
  usage that is not spent by the reset is lost. In the last day before its reset it starts
  every track `next` allows.
- **At the reset** the chain's check-in restarts its sessions, as its own file says; a check-in
  a few minutes after the reset hour is part of every chain's schedule.
- **Work another chain wrote is continued on a copy of its branch**, named
  `<its branch>-<chain>` and started from its head; `claim ... --branch <copy>` records it, the
  run's `plan.json` names the copy, and the new session runs `node autobuild/ab.mjs takeover`.
  The command refuses anything else. If a session of the away account wakes up when its limit
  resets, it writes to the old branch and collides with nothing.
- **Coming back.** The chain's first command ends "away". Before anything else it reads the
  board, stops its sessions of the tracks that are now another chain's (and deletes their
  check-ins), and fills its places from `next` like everyone else. Nothing is handed back.

## 3. One lane into main

One pull request lands at a time, for all chains together, in the order they became ready.

1. A track that has closed (archived, its own closing checks passed, pull request open) joins:
   `node autobuild/coord.mjs lane join <pr> --chain <c> --track <id> --deploy "<...>"`. The
   deploy line says what the merge does to the hosted app: every new variable a process needs to
   start, every start-up check, every migration; or `nothing`. A track that needs a variable only
   the keeper can set does not join; it is given to the keeper (section 4).
2. **Not at the head:** do not merge `main`, do not push to the branch. Wait. This is what ends
   the repeated merges of `main`.
3. **At the head:** merge `main` now, by the rules of `autobuild/CHAIN.md` ("Rules that keep
   parallel tracks from colliding"); run typecheck, lint, check, the tests of the packages the
   track changed and the two `--reviewed` checks; push. Merge the pull request when GitHub's
   `verify` and `e2e` are green on that head (OWNER line of 19 December 2026). The board drops it
   by itself once `main` has the track's archive.
4. A failed GitHub job on a test the pull request does not touch is re-run once. A second red on
   the same test goes to the keeper, and the pull request waits at the head.
5. A head that has not landed in 3 hours may be moved to the back by any chain: `lane skip <pr>`.
6. A chain with a pull request in the lane looks at the lane every 15 minutes (a one-time
   reminder to itself), not only at its hourly check-in.
7. Everything that changes `main` goes through the lane: tracks, repairs, designs, releases from
   the owner's other conversations (`--what "<text>" --branch <name>` in place of `--track`). A
   repair of a red `main` joins with `--repair` and goes right behind the head.
8. The clean-copy gate of `autobuild/CHAIN.md` is used only while GitHub starts no jobs.

## 4. One keeper of main

One chain is the keeper. From the start it is **chain B**: its cloud environment is the only one
of the accounts that reaches the hosting (`docs/ACCOUNTS.md`), which the repairs of a failed
deployment need. The owner moves the role with an order. The keeper:

- repairs a red `main` before anything else lands (`--repair`), and re-runs a failed job of
  `main` once;
- owns the time of `pnpm verify` and the tests that fail now and then: the open lines of
  `autobuild/FINDINGS.md` about them are its tracks, by cause, never by a raised limit or a
  loosened test. TVSP2 is the first (chain A has not joined, so the owner orders it or marks chain A away);
- looks at the nightly run of the slow tests (workflow `slow-tests`, docs/HOWTO.md) in the hourly
  round: a red or cancelled one is the keeper's to repair, by its cause;
- sets the hosting variables a held track needs (T15P, draft pull request 90, is the first), then
  lets it into the lane;
- once a day writes one line for the owner in its log: what works in `main`, what does not.

Other chains still do not repair outside their track (rule 7 of `autobuild/CHAIN.md`): they write
the finding and go on.

## 5. The owner's orders

The owner speaks once, in one conversation, on any account: a chain session, a track session or
a conversation that builds nothing. The board carries it to the others; the accounts cannot
message each other, and the owner is never asked to repeat it elsewhere.

- Whichever session hears an order of the owner that concerns more than itself records it first:
  `node autobuild/coord.mjs order "<the owner's words>" --chain <c>` (`--scope <chain>` when it is
  for one chain). Then it acts. A conversation of the owner that is not a chain, and a track
  session, use `--chain owner`: it records the order and acts on it (`--order <n>`), and is
  never counted as a chain.
- What goes this way: a rule for every session, a change of plan (a part stopped, put first or
  moved to another chain: the order, then `hold`, `pass` or `away` with `--order <n>`), a new
  feature (section 6), the answer to a question that waits for the owner (section 9), an
  account's limit or reset.
- The session that recorded it tells the chain sessions of its own account at once
  (`send_message`: "order <n> is on the board"). The chains of the other accounts read it at
  their next check-in, so within the hour.
- Every chain reads the orders at every check-in (`orders --chain <c> --ack`) and follows the ones
  for it. The board shows, per chain, how many it has read, so the owner sees an order arrive.
- A chain session passes an order on, in the owner's words, to each of its running track
  sessions when it changes what that track builds or how every session behaves. A track
  session does not read the board itself.
- An order that is a rule for the sessions to come is also written where a new session reads it
  at its start: `CLAUDE.md`, this file or `docs/REQUIREMENTS.md`, by a pull request through the
  lane, opened by the session that recorded it. The board carries the news; `main` keeps the
  rule.
- A later order wins over an earlier one. `docs/REQUIREMENTS.md` still wins over everything.
- The chain that hears an order also writes its `OWNER:` line in `docs/DECISIONS.md` on its next
  pull request, as before.

## 6. A new feature

1. The session that hears it records it: `order "<the owner's words>" --chain <c> --feature`.
2. Its home is the chain whose area it extends (accounting: C; business features, security and
   operations: B; platform, scale and AI modules: A); if that is unclear, the chain with the
   fewest tracks claimed and free on the board. That chain takes the part number:
   `part "<name>" --chain <c> --order <n>`. Nobody picks a part number by hand.
3. It asks the owner everything it needs, once (section 9), then designs the part as
   `autobuild/CHAIN.md` says ("Prepare now"): `docs/design/part-<NN>.md`,
   `autobuild/specs/<track id>/SPEC.md`, and the new tracks in
   `autobuild/tracks/part-<NN>.json`. That is one pull request with no code, landed through the
   lane. Before the design is written the chain checks that nothing of it exists already: in
   `main`, on another chain's branch (the board and the catalog name them), or as open-source
   code under a licence `CLAUDE.md` allows.
4. From then on the tracks are on the board like any other: claimed, built, landed.

The board lists every feature asked for that is not yet tracks, so none is forgotten in a
conversation. Part 39 (lead finding, pull request 50) is on that list today.

## 7. The same in every chain

- **Step gates and verify time.** Until the keeper has `pnpm verify` back under 1,000 s, every
  chain plans its gates the way chain C does (`autobuild/CHAIN_C.md`, difference 8): the gate of a
  build step runs the step's own checks plus `node tools/verify.mjs --only typecheck`, `--only
  lint` and `--only check`, and requires the builder's report line `Verify: exit 0` from one full
  run to its end; the full `pnpm verify` stays in the acceptance step, at closing and on GitHub.
  No limit raised, no test removed or loosened, nothing skipped.
- **Nothing a track adds may stop a hosted app from starting** when a variable is missing: a new
  feature stays off and says so, it does not throw at start-up.
- **Ids that two tracks could both pick** (finding ids, KPI ids, items of `docs/HUMAN_TODO.md`)
  carry the track id.
- The rules of `autobuild/CHAIN.md` for shared files, migrations by part and names stay as they
  are.

## 8. At every check-in

```
node autobuild/coord.mjs beat --chain <c> --slots <n>
node autobuild/coord.mjs orders --chain <c> --ack
node autobuild/coord.mjs board
node autobuild/coord.mjs next --chain <c>
```

Then, in this order: follow new orders; stop the sessions of tracks that are no longer yours; if a
pull request of yours is at the head of the lane, land it; fill every idle place from `next`,
each track after its `claim`; pass work on if your list is long and another chain has idle
places; look after your running tracks as your own file says.

## 9. The owner is asked once, when a part is planned

The owner's rule of 22 December 2026: questions come first, at planning; after that nobody asks
for permission and nobody interrupts.

- **At planning.** The session the owner asked for a feature puts every question it has in that
  same conversation, together, before the design is written: what cannot be read from
  `docs/REQUIREMENTS.md` and would change what is built (scope, money, a legal choice, a
  platform's terms, what a customer sees). Each question comes with the default that is taken if
  no answer comes. The answers become `OWNER:` lines of `docs/DECISIONS.md` and, where they are
  requirements, lines of `docs/REQUIREMENTS.md`.
- **After that, never.** No chain session and no track session asks the owner anything, waits
  for an answer, or ends a turn on a question: not to start, not to resume, not to merge, not to
  open a pull request, not to spend usage. A session that would ask takes the default written in
  the plan documents, writes one line in `docs/DECISIONS.md`, and goes on.
- **A point that only the owner can settle and that turns up later** (a contract, a price, a
  written yes from a platform) goes to `docs/OPEN_QUESTIONS.md` with its default, and the track
  it blocks gets `owner_answer` in the catalog. Everything else of the part is built; the track
  starts with the order that answers it. The progress report lists these tracks, so the owner
  sees what waits for an answer without being asked.
- **One conversation asks (the owner's rule of 26 December 2026, order 988).** "stop asking me if it
  should merge or push or whatever from any sessions because I won't do it and things will stay
  blocked so do what makes sence and if it is required you ask me something first make it happen in a
  given session that is for that purpose, because I won't read all sessions". No session asks him
  anything technical, nor leaves a question at the end of its turn. What only he can answer (what he
  wants, money, law, his accounts) is written on the board, `order "QUESTION FOR THE OWNER: ..."`,
  with choices and a suggestion in plain words, and the work goes on with the safe default. The one
  conversation for his questions reads the board, asks him, and records the answer as an order.
- **What still never happens without the owner's word** is what `autobuild/CHAIN.md` lists under
  "What never happens": a paid resource, a change at a hosted service, a dropped table. These
  are not asked for either: they go to `docs/HUMAN_TODO.md`.
- The owner may write to any session at any time. An order is recorded (section 5) and followed.

## 10. One bar for everything that is built

Every chain builds to the same bar, whichever account, model or day. A chain's own file may be
stricter; where it is looser, this section holds.

1. `docs/REQUIREMENTS.md` wins over every other document; the `OWNER:` lines of
   `docs/DECISIONS.md` come next; then the design of the part; then `CLAUDE.md`.
2. Every track is planned as `autobuild/PLANNING.md` says and built as `autobuild/RULES.md` and
   `autobuild/ORCHESTRATOR.md` say: a spec with measurable KPIs, a reviewed plan, each step built
   by one agent and reviewed by another that did not see the work, and a gate that passes
   before the next step starts.
3. No test, check or limit is weakened, skipped or raised to get a pass (`CLAUDE.md`). A test
   that fails now and then is a finding for the keeper, never a retry until green.
4. A change to tenant isolation, sign-in or permissions ships only after an independent review
   that did not see the work (`docs/REQUIREMENTS.md` section 12). Which model does it is section 13; what
   `autobuild/FABLE_OWED.md` still owes is worked off as section 13 says, never dropped.
5. A track closes only with `pnpm verify` exit 0, `pnpm test:e2e` passing and its KPIs measured,
   all on its branch with the current `main` merged in.
6. **One gate into `main` for every chain:** GitHub's `verify` and `e2e` green on the head that
   contains the current `main` (section 3). A local run is never a reason to merge on a red
   check. This is what was missing when nine tests reached `main` red on 21 December 2026.
7. Nothing is built twice and nothing is copied that the licence rules of `CLAUDE.md` forbid:
   the plan's first step names the code of this repository or the package each need is met
   with.
8. What a track could not verify (a live account, a key, a screen that waits for the mock-ups)
   is said in its closing report and listed in `docs/HUMAN_TODO.md` or
   `autobuild/UI_DEFERRED.md`. It is never reported as done.
9. **Blocks first** (the owner, 25 December 2026, order 935; `docs/REQUIREMENTS.md` section 4.2;
   builder rule 17 of `autobuild/RULES.md`; `autobuild/CHAIN.md`, "Blocks first"). A screen is a
   configured page of existing blocks; then a setting added to an existing block; then a new
   general block with settings; a hand-coded page only with its reason written down. A module's
   settings are settings of the registry. Designs, plans and steps that break it are sent back
   by their reviewers. Nothing running is stopped and nothing built is built again for it.

## 11. Progress, whenever the owner asks

Any session the owner asks "how far are we" or "how much is left" runs
`node autobuild/coord.mjs progress` and answers from it, in plain words, without changing its
figures. It needs no chain and changes nothing.

- It gives, per part of the build and per account: tracks in `main`, tracks being built, build
  steps left, and the same in **weeks of one account's weekly usage**. Steps left come from each
  track's own plan and state on its branch; a track without a plan counts with its estimate.
- The unit is in `autobuild/tracks/parts.json`: how many steps one week of one account's usage
  has built, with the range it was measured in. `node autobuild/coord.mjs measure` counts the
  finished steps per account and week; the keeper corrects the figure after every week in which
  an account ran into its weekly limit.
- It also lists what waits for an answer of the owner, and says what it does not count (screens
  put off until the mock-ups, the owner's own list, features not yet cut into tracks).
- It is an estimate: a step that fails and is built again costs more than one step, and three
  accounts at full speed finish in a third of the weeks only while no track waits long for
  another.

## 12. Standing rules of the owner (orders 10 and 11 of 22 December 2026)

- **The owner speaks in one place.** He uses the first account only. Two conversations there are
  his: the *coordinator* (runs the build: watches the three accounts and their usage, records his
  day-to-day orders) and the *planning conversation* (what he wants, the plan). Both write orders
  with `--chain owner`; such an order is his word in every chain.
- **The way back to him** is the board: `order "NEEDS THE OWNER: <what, and the default taken>"
  --chain <c> --scope owner`. Nothing waits for his answer (section 9).
- **Check-ins of a chain session are never switched off** except by the coordinator. A pause is a
  hold on the board (section 2), not a stopped check-in. A chain passes a new order to its track
  sessions within the hour.
- **The first account must never run out of usage**, because it carries the coordinator. The
  coordinator reads the account's weekly usage; when it nears the limit it stops chain A's
  building (`away a --until <reset> --chain owner --order 11`) and the two other accounts take
  chain A's tracks as section 2 says. Chain A's places stay at 10. His timing: until he says he
  has used his reset, the account is never out between 20:00 and 10:00 GMT; after that, never
  before its weekly reset on Tuesday 16:00 GMT.
- **No account runs out of Fable usage** (section 13).

- **The order of starting** (the owner, 24 December 2026, order 372 of the board: "this is the new
  order I want after the screens: the rest, money, AI, getting customers then industry modules";
  it replaces the order of groups of 23 December, order 75). Nothing that runs is stopped or
  moved; the order decides only which track takes a place that becomes free. It is the
  `priority` of the catalog: 1 the missing screens (part 59), and beside them the first tracks of
  part 60, which the screens are built with (order 935 of 25 December 2026); 2 the rest (parts 0 to 12, 19 to
  21, 30 to 38, 40, 42, 47, and the conversion tracks of part 60); 3 money (parts 14 to 18); 4 AI (parts 46, 43, 44, 13); 5 getting
  customers (parts 41, 45, 39, 58); 6 industry modules (parts 48 to 57). No place stays idle
  waiting for a higher group: when nothing of a higher group is free, the next group's free
  track starts.

## 13. Which model does what

The owner's rule of 22 December 2026: the best result, and never a dearer model than the job
needs; Fable where it is required and nowhere else. It replaces the rule of 9 December 2026 that
kept every Fable review for the very end.

| Work | Model and effort |
| --- | --- |
| Reading, searching, collecting facts for another session; watch and usage checks | Sonnet |
| A build step that follows a written spec in one package, with tests named | Sonnet, medium |
| A build step across packages, on the database, on concurrency, or one that failed once | Opus, high |
| The plan of a track; the design of a part; a track session; a chain session | Opus (plan and design: high; track session: default; chain session: medium) |
| The review of a step, by an agent that did not see the work | Opus, high |
| **Required on Fable** (next list) | Fable, high |

Fable is required for, and only for:

1. the independent review, before the merge, of a change to **tenant isolation, sign-in or
   permissions** (`docs/REQUIREMENTS.md` section 12), which includes each user's own fields and
   pages (part 47) and what the assistant may do for a user (part 46);
2. the review of code that **moves or limits money**: charges, advertising spending limits,
   prices applied by a test;
3. the review of the **guards** of parts 43 and 44: the hard limits, the check before a version
   acts, and the automatic return to the previous version;
4. one review of the **design of a new part** before it is cut into tracks.

Everything else that an earlier rule gave to Fable is done on Opus at high effort by an agent
that did not see the work, and that is final.

- **`autobuild/FABLE_OWED.md`.** A line whose subject is in the list above is still owed and is
  done on Fable, spread over the weeks by the chain whose account has room; every other line is
  closed as "done on Opus, sufficient by the rule of 22 December 2026". The keeper sorts the list
  once; each chain then works its own lines.
- **Fable usage never runs out.** A chain starts a Fable review only while its account's Fable
  usage for the week is under 70 %; above that the review is written to `autobuild/FABLE_OWED.md`
  with the track, done on Opus so that the merge does not wait, and done again on Fable after
  the reset. The usage is read from the session's own rate-limit events (the coordinator's
  runbook says how).
- A track's plan names the model and effort of each step; a reviewer who finds a step on a
  dearer model than this table gives sends the plan back.

## 14. Just the context a session needs

The owner's rule of 22 December 2026: work efficiently, "every session having just the context it
needs".

- **A track session** reads `CLAUDE.md`, its own `autobuild/specs/<track>/SPEC.md`, the sections
  of the part's design its spec names, and the files its plan names. It does not read
  `docs/DECISIONS.md`, other parts' designs or this file's history; what it needs from them is
  quoted in its spec by the session that planned it.
- **A build or review agent** gets one step: the step's text, the files it names, the commands
  that prove it. Not the plan, not the track's history.
- **A chain session** reads the board and its own file. It reads no code; when it needs a fact
  from the code it sends a Sonnet agent and keeps the answer.
- **Long reading** (a large file, a search over the repository, a log) is always given to a
  Sonnet agent that returns the few lines that matter.
- A session that has grown long hands over by a written note in its track's folder and a fresh
  session continues from the note, not from the old conversation.

## 15. Scale and reliability are part of every design

The bar of `docs/REQUIREMENTS.md` sections 1 and 8 (thousands of tenants, tables of hundreds of
millions of rows, 99.9 % availability, no waiting while navigating) holds for every new part.
The design of a part says, with a measured KPI for each: what happens at 5,000 tenants; what
happens when a job is killed half-way or runs twice; what the part costs the app's normal pages
(nothing); and how it is switched off for one tenant and for all without a deployment.

## Joining

In force by the owner's order of 22 December 2026: every chain joins at its next check-in, without
being told again. The chain:

1. merges `main` into its records branch, so it has this file and `autobuild/coord.mjs`;
2. runs `beat --slots <n>` with the number of track sessions it runs at once, then `claim` for
   every track it is running or holds ready, with the session id (`--early` for one it started
   before its needs merged; chain C adds `--branch` for the three tracks it runs on copied
   branches). A track that is in the chain's own list but not in the catalog on `main` is first
   added to the catalog by a pull request through the lane;
3. joins the lane with every pull request it has open and ready, and merges nothing outside it;
4. adds the commands of section 8 to its hourly check-in, fills an idle place the moment a
   track session reports that it is done, and makes sure a check-in fires a few minutes after
   its account's weekly reset;
5. keeps the tracks of its part in the catalog from then on (its `Where chain … is` table may
   stay, but the catalog is what the other chains and the owner's report read);
6. writes one line in its own log: "joined the board".

The tracks of parts 40 and 41 were put in the catalog on 22 December 2026 from chain D's and
chain E's own tables (`autobuild/tracks/part-40.json`, `part-41.json`); those chains check them
against their tables when they join and correct them.

Until all have joined, a chain that has joined still treats a chain that has not as the
owner of the tracks its own file names: the board refuses to give those away until the owner
orders it or marks that chain away.
