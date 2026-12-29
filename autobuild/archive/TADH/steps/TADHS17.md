# TADHS17 · Licences and the acceptance run

## Outcome

The track's measures are read and written down, and the acceptance commands of the spec and of
`autobuild/CHAIN.md`, "A track is finished when", are green. This step measures and reports; it repairs nothing.

## Read

- autobuild/SPEC.md: "KPIs of this track"; autobuild/CHAIN_C.md difference 8
- every report `autobuild/reports/TADHS*.md` with its `.review.md`: status, deviations, what was copied or added as a
  package, `For TADS:`, `Probed:`, `Verdict:`
- docs/KPI_LOG.md lines 1 to 8; THIRD_PARTY.md: its head and last rows

## Owns

- THIRD_PARTY.md (one row for each file this track copied, none if none), docs/acceptance/** and docs/KPI_LOG.md as the
  commands write them; your report

## Do not change

- apps/**, packages/**, tools/**, every other document. A failing command is reported, not repaired: `STATUS: BLOCKED`
  with the command and the failing tests or the last thirty lines, unless the cause is this machine (then say how you
  know, and run it again).

## What the gate runs after you

`pnpm verify` does not fit its fixed 1,000 s here, so **your full run is the proof**: the gate reads the last line of
`.tmp/verify-TADHS17.log`. It then runs typecheck, lint, check, `pnpm check:licences`, `check:selftest`, both `--reviewed`
checks, the golden comparison and `pnpm kpi:k1`, `k2`, `k4`, `k6` with `--gate`. Do not run those yourself. No limit is
raised. `pnpm test:e2e` is the track session's, at closing: the track adds no screen.

## What you do

1. `git rev-parse --is-shallow-repository`: if `true`, `git fetch --unshallow origin` (the frozen check looks for old
   merge commits; a shallow clone fails for that reason alone).
2. The readings at the start: `git show $(git merge-base HEAD origin/main):autobuild/kpi.json`, entries K1, K2, K4, K6
   (`value`, `pass`, `detail`), under `Before (main):`.
3. **Every step with a planned review has its report**: 02 to 13 (without 12a), 14a, 14b, 15 and 16, plus the verdict of 16b.
   A missing one means `STATUS: BLOCKED` with the step's name.
4. `pnpm db:migrate`, twice.
5. `git diff --name-only origin/main...HEAD` against the spec's table "Existing files the track edits": name every file
   that is not in it, with the step that needed it, under `Files beyond the table:`.
6. The full `pnpm verify`, once, as below. Write its files, tests passed and skipped, and seconds.

The report (`STATUS: DONE` first) has these lines, each followed by its content: `Before (main):`, `Verify: exit 0`,
`Licences:`, `Files beyond the table:`, `Open findings:` ("none", or each with its severity), `Not verified:` (each fact of
the `41-TADH-` lines), `For the chain session:` (with `Deploy: nothing new runs until a feature key is on and the
platform's variables are set; migrations 4100 and 4101; no variable is needed to start; the admin API refuses to start
while ADS_MANAGER_PRIVATE_KEY is set on it`).

## Verify on this machine

`pg_ctlcluster 16 main start` first. The gate does not run `pnpm verify` (about 20 minutes on these 4
CPUs, over its 1,000 s limit; `autobuild/CHAIN_C.md`, difference 8). **You run it once, in full, when your
work is complete**, as a background command with a timeout of 3,600,000 ms:
`mkdir -p .tmp; pnpm verify > .tmp/verify-TADHS17.log 2>&1; echo "exit $?" >> .tmp/verify-TADHS17.log`.
Wait with foreground commands under ten minutes until the log's last line starts with `exit`. Only when it
is `exit 0`, write the line `Verify: exit 0` (alone on its line) into your report; the gate reads both.
A failing test is reported, not repaired: `STATUS: BLOCKED` with its name and output, unless the cause is this machine.
Known cause: `packages/server/test/limits/import-start.test.ts` fails on a fresh `erp_test` (the plan row
`records.csv` is missing). After a rebuild run `pnpm test tools/seed/platform.test.ts` once before any other test; when that file fails
for this reason, seed and repeat the run. No limit raised, no test loosened, no skip, no retry. Leave no
process of yours running.

## Done when

- no planned review is missing
- the full `pnpm verify` ran to its end with exit 0, its log ends with `exit 0`, the report says `Verify: exit 0`
- the report has the seven lines above

## Out of scope

- Repairs, documents (TADHS18), the merge of `main` and the message to the chain session (the track session).
