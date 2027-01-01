# TAS1S10b · after TAS8: speed, many tenants, switched off (KAS3, KAS6, KAS8, KAS10)

Covers Q46.37. Build: opus, high. Needs: TAS1S09b, TAS1S10a.

**Precondition: TAS8 is merged into this branch (its reviewed head is cac16ad20). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts permit-forms.ts && grep -q takeCovered index.ts`. Where the merged code differs from what is said here, the code is right: follow it and name it under `Deviations:`.

## Outcome

`pnpm kpi:assistant` also gives these, with `--only` and `--gate`; without `--only` it runs all, KAS7 included.

| KPI | Measured | Target |
| --- | --- | --- |
| KAS3 | the line `KAS3_RESULT` of `packages/server/test/assistant/injection.test.ts` (a row of `KPIS`, as TAS8's own) | 0 wrong saves of at least 90 cases |
| KAS6 | our own share of one `send` on the stand-in (all time but the stand-in's), 300 calls, 3 reads each | p95 ≤ 400 ms |
| KAS8 | 5,000 tenants, 1,000,000 turns: all statements of one `send` together | p95 ≤ 50 ms; index scans only (`explain`); clean-up ≤ 1 s a tenant |
| KAS10 | the last model request and the last save after switching off, with every cache filled just before | ≤ 30 s (one tenant), ≤ 10 s (all) |

- **KAS8** fills its tables once with `generate_series` and `analyze`, and copies that database with `create database … template` for each run that writes. It also measures rows written: at most 6 audit rows for a turn with four reads (P15), and a clean-up of 5,000 due rows in one tenant with one poisoned row among them.
- **One user with 50,000 turns** among the million: the count of leases and `leftTurns` read all of that user's turns. Give their time and plan apart; the first runs under the lock of the user.
- **KAS10**: a long turn that goes on reading and proposing, and beside it turn after turn of one closed sentence with the switch off, each of which wants one save (a permit allows no more), and a press on Confirm each second; the key is taken in the first second after the cache was filled; once with a provider that answers 429; **once with a request for a permit under way or about to start**. All model requests count, the permit's too.
- **At most 12 minutes for each here** (a target, not measured yet); say the times in the report, the session then lowers the limits of the gate. A smaller run is for development only.
- **No new acceptance suite**: the time budget of acceptance is full. The list of these readings with their times goes into the report under `Question for the chain session:`.

Readings go to `docs/KPI_LOG.md` and `autobuild/kpi.json` as the script does today.

## Read

- `tools/kpi/assistant.mjs`, `tools/kpi/assistant/**` and their tests; `docs/KPI_LOG.md` (last rows); `packages/server/src/assistant/turns/{store,work,call,permit}.ts`; `packages/server/test/assistant/injection.test.ts` (the line `KAS3_RESULT`)

## Owns

- `tools/kpi/assistant.mjs`, new `tools/kpi/assistant/{kas6,kas8,kas10}.mjs`, their tests; repairs in `packages/server/src/assistant/turns/**`

## Do not change

- Targets, `kas7.mjs`, TAS8's KPIs, `tools/accept/**`, migrations: a missing index is `STATUS: BLOCKED` with the plan of the query.

## Done when

- KAS3, KAS6 and KAS10 meet their targets with `--gate`; KAS8 is read and recorded: its clean-up, whole reads and audit rows meet theirs, the 50 ms of a send are missed after one repair and named in `docs/HUMAN_TODO.md` (ruling of chain A, `docs/DECISIONS.md`); each has a row in `docs/KPI_LOG.md` with step TAS1S10b
- Each measurement can fail: a slowed statement, a sequential scan, a save after the stop and a permit asked after the stop are each reported (tests on small numbers)
- The report has the times, the query plans of one `send` and the question for the chain session
- The commands below pass and the report has its `Verify: exit 0` line

## Commands

Start the database first: `pg_ctlcluster 16 main start`. While you work run only this step's own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (the gate
runs them again). Last, when every file is final, one full `pnpm verify` to its end, in the background, nothing edited and nothing else running meanwhile (17 to 27 minutes):

```sh
mkdir -p .tmp/tas1; cat > .tmp/tas1/verify.sh <<'SH'
L=.tmp/tas1/verify-$1; rm -f $L.log; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tas1/verify.sh TAS1S10b > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S10b.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S10b.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Check what is left out of our own share in KAS6, that KAS8 really has a million rows and fresh statistics, and that KAS10 starts from full caches. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

Kills (S10a), live times and costs (S12b), more machines than this one.

## Rules for this step

- **Rule 14 and 15:** the frame is TAS1S10a’s `tools/kpi/assistant/database.mjs`; build no second one. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S10b: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
