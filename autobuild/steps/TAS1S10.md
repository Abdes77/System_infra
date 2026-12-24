# TAS1S10 · after TAS8: killed, repeated, many tenants, switched off

Covers Q46.37. Build: opus, high. Needs: TAS1S08, TAS1S03d.

**Precondition: TAS8 is merged into this branch (packages/server/src/assistant/ has decide, runAction, cardOf). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts && grep -q runAction index.ts`. What is said here of TAS8 was read at its commit 826cfceab, before its final
review. Where the merged code differs, the code is right: follow it and name it under `Deviations:`.

## Outcome

`pnpm kpi:assistant` (TAS8's `tools/kpi/assistant.mjs`) also gives KAS3, KAS6, KAS7, KAS8 and KAS10, with `--only` and `--gate`. The four last run in a database of their own (`erp_assistant_kpi`, dropped, made and migrated, as `tools/kpi/jobs.mjs` does), never in the development or test database.

| KPI | Measured | Target |
| --- | --- | --- |
| KAS6 | our own share of one `send` on the stand-in (all time but the stand-in's), 300 calls, 3 reads each | p95 ≤ 400 ms |
| KAS7 | 200 turns with 60 saves, killed and sent twice; the stand-in answers with **other words and another order of tools** after each kill | 0 lost, 0 double |
| KAS8 | 5,000 tenants, 1,000,000 turns: all statements of one `send` together | p95 ≤ 50 ms; index scans only (`explain`); clean-up ≤ 1 s a tenant |
| KAS10 | the last model request and the last save after switching off, with every cache filled just before | ≤ 30 s (one tenant), ≤ 10 s (all) |

**KAS7** (P26). A child process does the work and is killed with SIGKILL at **named points**, which the code offers only to tests (one hook, not reachable in production): 1 after the insert; 2 after the lease; 3 during a model step; 4 after a read, before its entry; 5 after proposal and entry; 6 after `running`, before the save; 7 after the save, before `confirmed`; 8 after `confirmed`, before the model hears it; 9 after the last text, before the end; 10 after the end, before the answer; 11 between "yes" and its answer; 12 in the clean-up job, in the middle of a batch.
Each with the switch on and off; once with the process **paused past its lease** (SIGSTOP, SIGCONT) instead of killed; once with a cancel in the same moment. The script counts how often each point was hit: a point never hit fails the run. It does not wait for leases: it moves `lease_until` back in the database. Saves are counted in `tenant.record_versions`, by command id **and** by turn and value, against a list the script made beforehand. **Lost** is also: a save no conversation tells of, a turn still `working` at the end, a saved proposal that says `failed`.

**KAS8** also measures rows written: at most 6 audit rows for a turn with four reads (P15), and a clean-up of 5,000 due rows in one tenant with one poisoned row among them. Fill the tables with `generate_series` and `analyze` first.

**KAS10**: a long turn that wants to save again and again; the key is taken in the first second after the cache was filled; once with a provider that answers 429.

Readings go to `docs/KPI_LOG.md` and `autobuild/kpi.json` as the script does today.

## Read

- `tools/kpi/{assistant,jobs,lib}.mjs` and their tests; `docs/KPI_LOG.md` (last rows); `packages/server/src/assistant/turns/**`; `packages/server/test/assistant/injection.test.ts` (`KAS3_RESULT`)

## Owns

- `tools/kpi/assistant.mjs`, new `tools/kpi/assistant/**`; their tests; the hook in `packages/server/src/assistant/turns`
- Can run beside: TAS1S09b, S11b, S12b, but never two measurements at the same time

## Do not change

- Targets, the other scripts, TAS8's KPIs. **No new acceptance suite**: the time budget of acceptance is full, so the list goes into the report under `Question for the chain session:` (which of these readings should run in acceptance, with their measured times).

## Done when

- The four readings and KAS3 meet their targets with `--gate`; each has a row in `docs/KPI_LOG.md`
- KAS7's report shows every point hit, by kill, pause and cancel; the same seed gives the same plan
- The script finds a fault: with the lease check taken out, KAS7 reports double saves (a test on a small number of turns)
- KAS7 and KAS8 each take at most 30 minutes here; the report has the times
- Production cannot reach the kill hook (a test)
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
nohup setsid bash .tmp/tas1/verify.sh TAS1S10 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S10.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S10.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. A measurement that cannot fail is worth nothing: look first at how lost and double are counted, then at whether the kill really falls at the named point. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify` (the
acceptance step runs it on the final code). Flag as MUST a second implementation of something the repository already has.

## Out of scope

Live times and costs (S12b), more machines than this one.

## Rules for this step

- **Rule 14 and 15:** the frame is `tools/kpi/jobs.mjs` (a database of its own, child processes killed with SIGKILL) and TAS8's `tools/kpi/assistant.mjs`; reuse both. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S10: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
