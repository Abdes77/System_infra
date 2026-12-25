# TPO1S20 · Acceptance: the suites, once

## Outcome

The track's measures are read and written down, and what `autobuild/CHAIN.md` asks under "A track is finished when" is green. This step collects and reports; it repairs nothing and runs no suite: its gate does, once.

## Read

- autobuild/SPEC.md, "KPIs of this track"
- of the reports only what these print: `grep -nE '^(Open points|For the live check|Pictures|Browser seconds):' autobuild/reports/TPO1S*.md` and `grep -LE '^(Verify|Verdict): ' autobuild/reports/TPO1S*.review.md`
- the reports of TPO1S09b and TPO1S09c for the seconds of KPO15 and KPO11; THIRD_PARTY.md, its head

## Owns

- THIRD_PARTY.md (one row per copied file, none if none); the report

## Do not change

- Everything else, docs/DECISIONS.md too: a choice you make goes into the report under `Open points:`, and TPO1S21 copies it. Nothing is repaired here: a failing command is `STATUS: BLOCKED` with its name and last thirty lines.

## What you do

1. `git rev-parse --is-shallow-repository`; if `true`, `git fetch --unshallow origin` (the frozen check looks for old commits).
2. The readings at the start: `git show $(git merge-base HEAD origin/main):autobuild/kpi.json`, entries K1, K2, K4, K6, under `Before (main):`. Beside them, from docs/KPI_LOG.md of the same commit, that `main` and what was merged into it last are over two limits already: K1 to its end 243 to 392 s of 240, K2 83 to 129 s of 100 (24 and 25 December). The browser suite took 2,150 s (213 tests) and 2,180 s (216) of 2,400 on 25 December. Only what is above that is this track's.
3. Every planned review has its report; a missing one is `STATUS: BLOCKED`.
4. The migrations of the track are 5800 to 5808, no other number.
5. The files of the track that its spec's "Owns" does not name (`git diff --name-only origin/main...HEAD`; TPO9's come with its merge), each with the step that needed it: `Files beyond the spec:`.

**The gate** then runs alone on the machine: the full `pnpm verify` (it holds typecheck, lint, every check and the licences; 35 to 65 minutes here), K1, K2, K4, K6, KPO11, KPO15, the whole browser suite with its count, `check:selftest` and both
`--reviewed` checks. Do not run these yourself. **No new acceptance suite is added**: the time for acceptance is used up (order 461).

The report has these lines, each followed by its content: `Before (main):`, `Files beyond the spec:`, `Not verified:` (what only the live check can show), `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`, and
`For the chain session:` with

- `Deploy:` migrations 5800 to 5808; no variable is needed to start; the new ones by name; nothing new runs until `posts.core` is on;
- KPO11 and KPO15 have a command and no suite, with the seconds from the two reports;
- the pictures of the screens for the owner's page (section 23), and the requests R1 to R5 of design 14.5 for the board;
- TPO9's own closing: what it may still bring to tools/kpi/posts.mjs and its test;
- `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`, which must print nothing.

## Done when

- no planned review is missing
- the report has the eight lines above

## Out of scope

- Repairs; documents and the rows of docs/KPI_LOG.md (TPO1S21); merging `main` and the message to the chain session (the track session).
