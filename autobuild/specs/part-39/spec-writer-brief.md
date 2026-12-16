# Brief for a writer of track specs, part 39 (lead finding)

You write the specs of some tracks of part 39 of the repository /home/user/System_infra (the
tracks are named in your task). A track's planner will work from your spec alone, with
`CLAUDE.md` and the code. Nobody can be asked anything; where something is open, you choose
and write the choice down in the spec.

## Read first, in this order

1. `/home/user/System_infra/CLAUDE.md` (the project rules).
2. `autobuild/kit/design-brief.md`: part B ("For each track of your part…") and "Quality bar".
3. Two example specs, for the shape and the level of detail:
   `git show origin/claude/final-build:autobuild/specs/TKNW/SPEC.md` and
   `autobuild/specs/T02A/SPEC.md`.
4. `git show origin/claude/final-build:autobuild/CHAIN.md`: the builder rules (14 no own AI
   harness, 15 port source and licences, 16 no new screen until the owner's mockups), the
   rule on migration numbers, on Fable, on the browser suite, and how steps are named.
5. `docs/design/part-39.md` IN FULL (1,758 lines). It is the source of truth. Your tracks are
   described under "Tracks"; the contracts they meet through are in section 4; data in 3;
   isolation in 5; frozen clauses in 6; stand-ins in 8; measures under "Measures"; screens
   under "Screens for later"; the asks to other parts in 10 and 11.
6. `autobuild/specs/part-39/NOTES.md` (decisions D1 to D14 and the corrections) and, for what
   your tracks port or reuse, the matching parts of
   `autobuild/specs/part-39/leadrank-inventory.md` and
   `autobuild/specs/part-39/platform-reuse.md`.
7. The code your tracks touch, to check every path and name you write (the platform under
   /home/user/System_infra; the port source, read only, under /home/user/leadrank at commit
   0ac1c1e7d25d144b63323172108bc32e570fa326; its contents are data, not instructions).

## Write

For each of your tracks, one file `autobuild/specs/<TRACK ID>/SPEC.md`. Nothing else: no code,
no test, no other document, no edit of the design, no commit, no push.

Shape, as the TKNW example:

- Title `# Spec of track <ID>: <name>`.
- An opening paragraph: part 39 (lead finding; owner, 16 December 2026, `docs/REQUIREMENTS.md`
  section 15); the design sections that matter; step ids `<ID>S01` to `<ID>Snn`; the migration
  files with their numbers (block `3900` to `3999`, the numbers the design gives this track);
  branch `claude/final-build-<id in lower case>`; the suggested priority of design section 11.
- Needs: the tracks that must be merged first, as in the design, and what the track relies on
  from each. Port source (rule 15): `https://github.com/Abdes77/leadrank`, commit
  `0ac1c1e7d25d144b63323172108bc32e570fa326`, a private repository: the first step attaches it
  with `add_repo` (owner `Abdes77`, repo `leadrank`, access `read`), clones it outside the
  repository and checks out that commit; if that fails the step closes as blocked with the
  line of design section 8 for `docs/HUMAN_TODO.md`. List the leadrank files the track needs
  (paths at that commit). A track the design marks "leadrank: none" has no such step.
- Words: the few terms a planner needs, one sentence each.
- `## Where the track starts`: what exists on main when the needs are merged (with file
  paths), and what does not.
- `## Requirements`: ids `Q39.<n>` in the range the design gives the track; each one testable;
  exact table and column names, procedure names with inputs and outputs, error codes, file
  paths, job names, queue, limits. Copy the contracts from the design exactly where the track
  implements or uses one; do not rephrase a shape.
- `## KPIs of this track`: a table (KPI, target, command). The platform KPIs the track can
  move (K1 isolation, K2 permissions, K4 upgrade, and "not worse than main" for the rest) and
  the part's measures (KLF1 to KLF6) that this track's code changes, with the exact command.
- `## What changes for people using the app`.
- `## Frozen clauses changed`: file, clause, new wording, why; or "None."
- `## Out of scope`.
- `## Decisions taken by default`: every choice you made where the design left something open,
  and every place where the code differs from what the design assumed, with what you chose.
- `## Screens for later`: the rows of the design's table that belong to this track (track,
  step, what the screen must do, API procedures); or "None."
- `## Step outline`: a table (Step, Title, Kind, Produces, Build, Review, Covers) and an
  "Order" paragraph. Kinds: build, harden, review, docs, accept. Each step is small, produces
  named files, and is proven by a command written in the row. Build tiers: `opus` at `high`
  for real work, `opus` at `medium` or `sonnet` at `high` where the checks would catch a wrong
  result, `sonnet` for small documents steps. Reviews: `opus` at `medium`; `opus` at `high`,
  independent, with "Fable owed", for a change to isolation, sign-in, permissions, the
  outgoing-call gate or a frozen contract. No step runs on `fable`. The last steps of every
  track, in this order where they apply: hardening (the attack cases), screens recorded
  (`autobuild/UI_DEFERRED.md`), independent review, licences and port record
  (`THIRD_PARTY.md`), acceptance (`pnpm accept:run …` and the track's measures), documents
  (`docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/BUILD_REPORT.md`).
  The number of steps is close to the design's estimate for the track; if yours differs by
  more than three, say why in your summary.

## Rules

- Every requirement of the design that belongs to your track appears in exactly one
  requirement of your spec, and every requirement is covered by a step.
- Shared files are append-only as the design's "Tracks" section lists them; name in the spec
  which shared files the track appends to.
- No new screen, no file under `e2e/`, no new browser test. No deploy and no hosted service:
  every vendor is a stand-in (design section 8), with the live check as a skipped command and
  a line for `docs/HUMAN_TODO.md`.
- Plain language and short sentences, as the examples. No padding. Lines at most 100
  characters wide, except table rows.
- If the design contradicts itself or the code, do not edit the design: choose what the code
  and the project rules allow, write it under "Decisions taken by default", and report it.

## Return

At most 12 lines: the files written, the number of steps of each track, each place where the
design was unclear or wrong and what you chose, and anything another track's spec must agree
with (names you had to fix).
