# TPO1S20 · Acceptance: the suites, once

## Outcome

The track's measures are read and written down, and what `autobuild/CHAIN.md` asks under "A track is finished when" is green. This step measures and reports; it repairs nothing.

## Read

- autobuild/SPEC.md, "KPIs of this track"; autobuild/CHAIN_C.md differences 8 and 9
- every report autobuild/reports/TPO1S*.md with its `.review.md`: status, deviations, `For the live check:`, open points, pictures
- docs/KPI_LOG.md lines 1 to 8; THIRD_PARTY.md, its head

## Owns

- docs/KPI_LOG.md, autobuild/kpi.json, docs/acceptance/** as the commands write them; THIRD_PARTY.md (one row per copied file, none if none); the report

## Do not change

- apps, packages, tools, templates, e2e and every other document. A failing command is reported: `STATUS: BLOCKED` with its name and last thirty lines, unless the cause is this machine; then say how you know, and run it again.

## What you do

1. `git rev-parse --is-shallow-repository`; if `true`, `git fetch --unshallow origin` (the frozen check looks for old commits).
2. The readings at the start: `git show $(git merge-base HEAD origin/main):autobuild/kpi.json`, entries K1, K2, K4, K6, under `Before (main):`.
3. Every planned review has its report; a missing one is `STATUS: BLOCKED`.
4. `pnpm db:migrate` twice. The migrations of the track are 5800 to 5807, no other number.
5. The full `pnpm verify`, alone on the machine, as below; its files, tests and seconds.
6. `pnpm check:licences`, and the line `Licences:`.
7. The files of the track that its spec's "Owns" does not name (`git diff --name-only origin/main...HEAD`; TPO9's come with its merge), each with the step that needed it: `Files beyond the spec:`.

The gate then runs typecheck, lint, check, K1, K2, K4, K6, KPO11, KPO15, the browser suite and both `--reviewed` checks. Do not run those yourself. `kpi:k1` and `kpi:k2` may miss their time on 4 CPUs: a complete
direct run to its end then counts, and both readings are recorded; nobody raises a limit. **No new acceptance suite is added**: the time for acceptance is used up (order 461). The report says under
`For the chain session:` that KPO11 and KPO15 have a command and no suite, and how long each took.

The report has these lines, each followed by its content: `Before (main):`, `Verify: exit 0`, `Licences:`, `Files beyond the spec:`, `Open findings:`, `Not verified:` (what only the live check can
show), `For the chain session:` with

- `Deploy:` migrations 5800 to 5807; no variable is needed to start; the new ones by name; nothing new runs until `posts.core` is on;
- the pictures of the screens for the owner's page (section 23), and the requests R1 to R5 of design 14.5 for the board;
- TPO9's own closing: what it may still bring to tools/kpi/posts.mjs and its test (report of TPO1S09b);
- `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`, which must print nothing.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run `pnpm verify` (20 to 35 minutes on 4 CPUs, over its limit of 1,000 s; `autobuild/CHAIN_C.md`, difference 8).
  You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 3,600,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S20.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S20.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S20.md`.
- While you work, independent slow suites may run side by side when they share neither the database nor what they measure; the full run is alone. A test or script of
  yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- Every step may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S20: <choice and why>`.

## Done when

- no planned review is missing
- the full `pnpm verify` ran to its end with exit 0 and the report says `Verify: exit 0`
- the report has the seven lines above

## Out of scope

- Repairs; documents (TPO1S21); merging `main` and the message to the chain session (the track session).
