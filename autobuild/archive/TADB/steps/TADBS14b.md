# TADBS14b · Acceptance run: licences, whole verify, KPI readings

## Outcome

The finished package is measured and the readings are written down. This step changes no code: a
failure is reported, not repaired. The gate then runs the acceptance commands itself.

## Read

- autobuild/SPEC.md: "KPIs of this track", "What changes for people using the app"
- docs/KPI_LOG.md, lines 1 to 8 (the row format)
- the earlier reports, only through `grep -n -A6 -E 'Rule 14:|Deviations|For the chain session:'
  autobuild/reports/TADBS*.md`; do not open them

## Owns

- docs/KPI_LOG.md (two added rows)

## Do not change

- packages/ads-wire-microsoft/** and all other code, tools, the shared lists; the documents of TADBS15b
- Do not run `pnpm accept:run`, `pnpm kpi:k6` or `pnpm test:e2e`: the gate runs the first two after you
  (and writes `docs/acceptance/suites.json`, `autobuild/kpi.json` and the K6 row itself); the browser
  suite runs at the track's closing, by the track session.

## Interfaces

Run `pg_ctlcluster 16 main start` first, then:

1. `pnpm check:licences`. Copy the `Rule 14:` lines that say a file was copied (TADBS15b's reviewer compares
   them with `THIRD_PARTY.md`), or write "nothing copied".
2. `node autobuild/checks/tadb-checks.mjs kpi` prints the `KAD14:` and `Plain contact data:` lines. Copy them into the
   report and add two rows to the table of docs/KPI_LOG.md (never a second pair on a retry):
   `| <today> | TADBS14b | KAD14 | <n> of 31 operations, <c> confirmed on the page | target met |` and
   `| <today> | TADBS14b | KAD14-plain | 0 plain e-mail or phone in <n> built requests | target met |`
   (or `target missed; <what>`).
3. `Before (main):` the entry `K6` of `git show $(git merge-base HEAD origin/main):autobuild/kpi.json`.
4. `Deleted files:` the output of `git diff --name-status --diff-filter=D $(git merge-base HEAD
   origin/main) -- . ':!autobuild/archive'`, which must be empty: write "none".
5. The line `Deploy: nothing`, followed by: no app imports the package; nothing new runs until a feature
   key is on and the platform's variables are set.
6. `For the chain session:` everything earlier steps left there, and: the acceptance gate runs `pnpm
   verify` as its phases, the tests in two halves of 1,000 s each, because the whole takes longer than
   the suite's 1,000 s limit on this machine (T18PS11a's form; no limit raised, no test left out). And: at closing, move `autobuild/checks/` to
   `autobuild/archive/TADB/checks/` with the run.
7. The full `pnpm verify`, once ("Full verify" below).
8. **If something of the package fails:** change nothing; write `STATUS: BLOCKED` and the heading `## Fault in
   the package` with the command and its last lines. (For the orchestrator: answer with a replan that adds
   a repair step before this one, not with `block`.)

- No call to an advertising platform, no real credential, no Fable, no screen, no commit.

## Done when

- the report holds, each at the start of a line: `KAD14:`, `Plain contact data:`, `Before (main):`,
  `Deleted files:`, `Deploy: nothing`, `Rule 14:`, `For the chain session:`
- `pnpm check:licences` exits 0; docs/KPI_LOG.md has exactly one row each for `TADBS14b | KAD14` and
  `TADBS14b | KAD14-plain`
- `node autobuild/checks/tadb-checks.mjs kpi`, `surface`, `fixtures all`, `changed`, `wire` and `scope` pass
- the report has the line `Verify: exit 0` ("Full verify" below)

The gate runs these again, then typecheck, lint, check, all tests in two halves,
`check:selftest`, `frozen:reviewed`, `e2e-gate:reviewed` and `pnpm kpi:k6 --gate`.

## Full verify

Once, after everything above passes (`CLAUDE.md`): `pg_ctlcluster 16 main start`, then in the background
`(pnpm verify > .tmp/v.log 2>&1; echo "exit $?" >> .tmp/v.log) & echo $!`. Wait only with `timeout 590 tail
--pid=<pid> -f /dev/null`, repeated until it ends (about 20 minutes; set no limit of your own), then
`tail -n 5 .tmp/v.log`; search the log with `grep`, never print it whole. Only a run that exited 0 gives the
report line `Verify: exit 0`, on its own, and `Verify time: <n> s`; name every earlier red run too.
If only tests outside this package fail, repair nothing: run those files alone, then verify again.
Known: `packages/server/test/limits/import-start.test.ts` can fail 9 of 9 with 404 NOT_FOUND on a fresh
test database (a fault of `main`, pull request 103); run verify again on the same database. After
three red runs of that kind report `STATUS: BLOCKED` with the names.

## Out of scope

- Repairs; the documents (TADBS15b); merging `main` and the message to the chain session.
