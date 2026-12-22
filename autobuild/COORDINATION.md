# How the chains work together

Three Claude accounts build in this repository at the same time, as four chains: chain A
(`autobuild/CHAIN.md`), chain B (`autobuild/CHAIN_B.md` on `claude/final-build-b`), and on the
third account chain C (`autobuild/CHAIN_C.md`) and chain D (`autobuild/CHAIN_D.md`, part 40,
since 21 December 2026). The accounts cannot message each other. No chain is in charge of the
others. This file is the rule between them, and for every other session that changes `main`. Where it disagrees with a chain's own file about something two chains share
(who builds a track, how a pull request reaches `main`, the owner's orders, a new feature), this
file wins. Inside one chain, that chain's file holds.

**State: proposed on 21 December 2026, not switched on.** It starts when the owner tells each
chain to join ("Joining" at the end). Until then nothing here changes what a chain does.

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

- **The catalog** is `autobuild/tracks.json` on `main`: id, part, name, `needs`, branch,
  `priority` (the owner's order of starting) and `steps_estimate`. Its `state`, `session`, `pr`
  and `owner` fields are no longer read by anyone; a chain keeps such notes in its own log. A track is added to the catalog by the pull request of its design.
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
  chain C accounting (parts 14 to 18), chain D part 40, chain A the rest. A new part's home is the chain that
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
  each account settles at the most it can carry. Chains C and D share one account's limit: they
  count its stops together and split its places between them.
- The moment a track session reports that it is done, and at every check-in, the chain fills
  every idle place from `next`. It does not wait for the hour. The board lists idle places and
  what could fill them, so an idle place is seen by everyone.
- A chain whose places are full and whose own list is long passes tracks on:
  `pass <track|part:NN>... --to <chain> --chain <c>` gives them to a chain that has idle places
  or a short list. A track it was already building goes with its branch: it stops that session,
  pushes, then passes it, and the other chain continues with `node autobuild/ab.mjs takeover`.

### An account at its weekly limit

- A chain runs `beat` at every check-in. **Not heard from for 6 hours, it is away**: that is
  longer than any five-hour limit, so its account is at its weekly limit or stopped. The owner
  can say so at once, without the wait: `away <chain>... --until <time> --chain <c> --order <n>`
  names every chain of that account (C and D share one). It is also the way to release the work
  of a chain that never joined the board.
- Everything an away chain left is free for the chains that work, in the order of `next`: its
  free tracks, and its claimed tracks once their branch has been quiet for 6 hours (at once when
  it is marked away).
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
- sets the hosting variables a held track needs (T15P, draft pull request 90, is the first), then
  lets it into the lane;
- once a day writes one line for the owner in its log: what works in `main`, what does not.

Other chains still do not repair outside their track (rule 7 of `autobuild/CHAIN.md`): they write
the finding and go on.

## 5. The owner's orders

- Whichever session hears an order of the owner that concerns more than itself records it first:
  `node autobuild/coord.mjs order "<the owner's words>" --chain <c>` (`--scope <chain>` when it is
  for one chain). Then it acts.
- Every chain reads the orders at every check-in (`orders --chain <c> --ack`) and follows the ones
  for it. The board shows, per chain, how many it has read, so the owner sees an order arrive.
- A later order wins over an earlier one. `docs/REQUIREMENTS.md` still wins over everything.
- The chain that hears an order also writes its `OWNER:` line in `docs/DECISIONS.md` on its next
  pull request, as before.

## 6. A new feature

1. The session that hears it records it: `order "<the owner's words>" --chain <c> --feature`.
2. Its home is the chain whose area it extends (accounting: C; business features, security and
   operations: B; platform, scale and AI modules: A); if that is unclear, the chain with the
   fewest tracks claimed and free on the board. That chain takes the part number:
   `part "<name>" --chain <c> --order <n>`. Nobody picks a part number by hand.
3. It designs the part as `autobuild/CHAIN.md` says ("Prepare now"): `docs/design/part-<NN>.md`,
   `autobuild/specs/<track id>/SPEC.md`, and the new tracks added to `autobuild/tracks.json`. That
   is one pull request with no code, landed through the lane.
4. From then on the tracks are on the board like any other: claimed, built, landed.

The board lists every feature asked for that is not yet tracks, so none is forgotten in a
conversation. Parts 39 and 40 are on that list today.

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

## Joining

The owner tells each chain's conversation once: "Read autobuild/COORDINATION.md on main and join."
The chain then:

1. merges `main` into its records branch, so it has this file and `autobuild/coord.mjs`;
2. runs `beat --slots <n>` with the number of track sessions it runs at once, then `claim` for
   every track it is running or holds ready, with the session id (`--early` for one it started
   before its needs merged; chain C adds `--branch` for the three tracks it runs on copied
   branches). A track that is in the chain's own copy of
   `autobuild/tracks.json` but not in `main`'s (TVSP2 today) is first added to `main`'s by a pull
   request through the lane;
3. joins the lane with every pull request it has open and ready, and merges nothing outside it;
4. adds the commands of section 8 to its hourly check-in, and fills an idle place the moment a
   track session reports that it is done;
5. writes one line in its own log: "joined the board".

A chain whose tracks are not in the catalog yet (chain D's `TIMP*`) adds them to
`autobuild/tracks.json` on `main` by pull request before it claims them.

Until all have joined, a chain that has joined still treats a chain that has not as the
owner of the tracks its own file names: the board refuses to give those away until the owner
orders it or marks that chain away.
