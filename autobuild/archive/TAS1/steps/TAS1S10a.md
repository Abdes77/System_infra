# TAS1S10a · after TAS8: killed and repeated (KAS7)

Covers Q46.37. Build: opus, high. Needs: TAS1S08, TAS1S03d.

**Precondition: TAS8 is merged into this branch (its reviewed head is cac16ad20). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts permit-forms.ts && grep -q takeCovered index.ts`. Where the merged code differs from what is said here, the code is right: follow it and name it under `Deviations:`.

## Outcome

`pnpm kpi:assistant --only KAS7 --gate`: 200 turns with 60 saves, killed and sent twice, the stand-in answering with **other words and another order of tools** after each kill: 0 lost, 0 double. TAS8's `tools/kpi/assistant.mjs` runs test files only; this step adds the second kind of KPI, a run in a database of its own (`erp_assistant_kpi`, dropped, made and migrated as `tools/kpi/jobs.mjs` does), never in the development or test database. TAS1S10b uses the same frame, so keep it apart from KAS7: `tools/kpi/assistant/database.mjs` and `kas7.mjs`.

A child process does the work and is killed with SIGKILL at **named points** (P26), which the code offers through one hook that production cannot reach:

1 after the insert; 2 after the lease; 3 during a model step; 4 after a read, before its entry; 5 after proposal and entry; 6 after `running`, before the save; 7 after the save, before `confirmed`; 8 after `confirmed`, before the model hears it; 9 after the last text, before the end; 10 after the end, before the answer; 11 between "yes" and its answer; 12 in the clean-up job, in the middle of a batch; **13 between a cancel and its end**.

- **A turn saves at most once unasked**, and only after a message that is one closed sentence (`Set deal … stage to Lost`, `permit-forms.ts`): the turns with the switch off use such messages, one save each; the other saves are pressed or said with "yes". The stand-in answers the permit's request as the sentence says. The 60 saves are all three kinds, at least 20 unasked.
- Each with the switch on and off; once with the process **paused past its lease** (SIGSTOP, SIGCONT) instead of killed; once with a cancel in the same moment. The script counts how often each point was hit: a point never hit fails the run.
- It does not wait for leases: it moves `lease_until` back in the database (200 waits of 40 seconds would be over two hours).
- Saves are counted in `tenant.record_versions`, by command id **and** by turn and value, against a list made beforehand. **Lost** is also: a save no conversation tells of, a turn still `working` or owing its end when all is done, a saved proposal that says `failed`.
- `--turns <n>` is for development only; `--gate` always runs all 200. **At most 12 minutes here** (this is a target, not measured yet; the measurement runs in your work, in the gate and after the review): several children side by side, one migrated database copied with `create database … template`, an injected clock for waits. Say the time in the report; the session then lowers the limit of the gate.

The reading goes to `docs/KPI_LOG.md` and `autobuild/kpi.json` as the script does today.

## Read

- `tools/kpi/{assistant,jobs,lib}.mjs`, their tests and `tools/kpi/test/assistant.test.ts`; `packages/server/src/assistant/turns/**`; `jobs/assistant-turns-expire.ts`

## Owns

- `tools/kpi/assistant.mjs`, new `tools/kpi/assistant/{database,kas7}.mjs` and what they start; their tests; the hook in `packages/server/src/assistant/turns`, new `packages/server/test/assistant/kill-points.test.ts`; repairs in `packages/server/src/assistant/turns/**`

## Do not change

- The target, TAS8's KPIs, the other scripts.

## Done when

- KAS7 meets its target with `--gate` and has a row in `docs/KPI_LOG.md`
- The report shows for every point how often it was hit by kill, pause and cancel; the same seed gives the same plan
- **The script finds a fault**: with the lease check taken out it reports double saves, with the end of cancelled turns taken out it reports lost ones (tests on a small number of turns)
- Production cannot reach the hook (a test)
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
nohup setsid bash .tmp/tas1/verify.sh TAS1S10a > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S10a.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S10a.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. A measurement that cannot fail is worth nothing: look first at how lost and double are counted, then at whether the kill really falls at the named point. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

Speed, scale, the stop (S10b); a new acceptance suite.

## Rules for this step

- **Rule 14 and 15:** the frame is `tools/kpi/jobs.mjs` (a database of its own, child processes killed with SIGKILL) and TAS8’s `tools/kpi/assistant.mjs`; reuse both. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S10a: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
