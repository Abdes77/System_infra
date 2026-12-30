# TPO1S20 · Acceptance: the suites, once

## Outcome

The track's measures are read and written down, and what `autobuild/CHAIN.md` asks under "A track is finished when" is green. This step collects and reports; it repairs nothing and runs no suite: its gate does, once.

## Read

- autobuild/SPEC.md, "KPIs of this track"
- of the reports only what these print: `grep -nE '^(Open points|For the live check|Pictures|Browser seconds):' autobuild/reports/TPO1S*.md` and `grep -LE '^(Verify|Verdict): ' autobuild/reports/TPO1S*.review.md`
- the report of TPO1S09b for the seconds of KPO15 and KPO11

## Owns

- the report, and nothing else: **the gate takes its readings on one commit with a clean tree**, and ends at once when another file differs

## Do not change

- Everything else, docs/DECISIONS.md and THIRD_PARTY.md too (their lines are TPO1S21's): a choice you make goes into the report under `Open points:`, and TPO1S21 copies it. Nothing is repaired here: a failing command is `STATUS: BLOCKED` with its name and last thirty lines.

## What you do

1. `git rev-parse --is-shallow-repository`; if `true`, `git fetch --unshallow origin` (the frozen check looks for old commits).
2. The readings at the start: `git show $(git merge-base HEAD origin/main):autobuild/kpi.json`, entries K1, K2, K4, K6, under `Before (main):`. Beside them, from docs/KPI_LOG.md of the same commit, that `main` and what was merged into it last are over two limits already: K1 to its end 188 to 392 s of 240, K2 79 to 129 s of 100 (24 and 25 December), by the machine. The browser suite took 2,150 s (213 tests), 2,180 and 2,292 s (216) of 2,400 on 25 December; `main` 5656e4d24a has 262 tests and fewer waits ("repairs 23"), without a reading in one piece: so it runs in three parts here, as on GitHub, and their sum is the reading. Only what is above that is this track's.
3. Every planned review has its report, those of TPO1S07f and TPO1S07g among them; a missing one is `STATUS: BLOCKED`.
4. The migrations of the track are 5800 to 5808, no other number.
5. The files of the track that its spec's "Owns" does not name (`git diff --name-only origin/main...HEAD`; TPO9's come with its merge), each with the step that needed it: `Files beyond the spec:`. The spec names those of S07f and S07g in files of others (`packages/posts-wire-{meta,linkedin}/src/accounts.ts`, advertising's `request.test.ts`); look that nothing more changed there.

**The gate** then runs alone on the machine, on one commit, which its lines name: the full verify in parts (`autobuild/steps/tpo1-verify.mjs`: typecheck, lint, every check with the licences, all tests in eight shards; about 111 minutes here), the whole browser suite with its count in the three parts GitHub uses (`autobuild/steps/tpo1-e2e.mjs`: each within the 1,800 s of GitHub's job; the sum is written beside the 2,400 s of the suite in one piece), then K1, K2, K4, K6, KPO11, KPO15, `check:selftest` and both
`--reviewed` checks. A red part makes its whole suite red; only a run that was cut off goes on (tpo1-parts.mjs). GitHub's full run on the final head of the pull request is the last word, and `For the chain session:` says so. Do not run these yourself. **No new acceptance suite is added**: the time for acceptance is used up (order 461).

The report has these lines, each followed by its content: `Before (main):`, `Files beyond the spec:`, `Not verified:` (what only the live check can show), `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`, and
`For the chain session:` with

- `Deploy:` migrations 5800 to 5808; no variable is needed to start; the new ones by name; nothing new runs until `posts.core` is on;
- `Blocks first:` each `NOT FROM BLOCKS:` line of the reports (`grep -h '^NOT FROM BLOCKS:' autobuild/reports/TPO1S*.md`), for TBLK12;
- `pnpm test:second-factor` is a suite and a job of its own on GitHub since bundle 2. This track changes nothing it opens, so the gate does not run it, and GitHub's run on the final head is its reading;
- KPO11 and KPO15 have a command and no suite, with the seconds from that report;
- the pictures of the screens for the owner's page (section 23): `pnpm test:pictures tpo1`, which writes to `.tmp/pictures/TPO1/`. Requests R1 to R4 of design 14.5 are built (track TUI01); this track uses R1, and TPO2 the others;
- TPO9's own closing: what it may still bring to tools/kpi/posts.mjs and its test;
- `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`, which must print nothing.

## Done when

- no planned review is missing
- the report has the eight lines above

## Out of scope

- Repairs; documents and the rows of docs/KPI_LOG.md (TPO1S21); merging `main` and the message to the chain session (the track session).
