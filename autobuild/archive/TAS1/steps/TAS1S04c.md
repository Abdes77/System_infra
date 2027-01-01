# TAS1S04c · after TAS8: the limits of a day

Covers Q46.33. Build: opus, high. Needs: TAS1S04.

**Precondition: TAS8 is merged into this branch (its reviewed head is cac16ad20). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts permit-forms.ts && grep -q takeCovered index.ts`. Where the merged code differs from what is said here, the code is right: follow it and name it under `Deviations:`.

## Outcome

`assistant.user_day` (200 turns of a user) and `assistant.tenant_day` (5,000 of a tenant) hold, counted once a turn and before any model request.

- Both are members of `FAIR_USE` (`packages/config/src/fair-use.ts`), read by `fairUseOf(ctx.limits)` with their defaults, so staff can raise them for one tenant as they do the others.
- Counted with `countDailyKey` (`packages/server/src/ai-limit.ts`) in `startTurn`'s `counted`: **after** the insert of a new row and only then, so a repeated message is never counted twice and a call killed in between costs at most one uncounted turn. It counts when it is asked: ask for the user first, and for the tenant only when the user has room.
- **The counter's store is down** (`countDailyKey` throws): the turn is **not** ended for it. It runs, reported once, not counted, as a call killed in between is; and because the count is what a save without asking leans on, TAS1S08 then only asks. The row stays, so the same id never runs twice.
- Refused: the inserted row ends as `failed` with the code `user_day` or `tenant_day`, and the answer is the `VALIDATION` issue with that code. The same `turnId` again answers the same refusal and never runs for free.
- What counts nothing: every refusal of TAS1S04 before the insert, `continue`, `turn`, `cancel`. A turn that waits for room (3 at a time) is counted once, at `send`.
- Usage metric `assistant_turns`, one a counted turn, registered where the other metrics are (the AI metrics are the pattern).
- From the merge of main c235e15c79: `ai/usage.ts` counts an ask that was cut off as one `ai_turns_unmetered` (`AI_TURNS_UNMETERED`), because its tokens are not known. A step of a turn that our own end cut is written with an **estimate** (TAS1S02e), which the limits need. Keep the estimate and count `ai_turns_unmetered` beside it, so that the staff's figures say how many turns are estimates; a test and a DECISIONS line.
- From TAS1S04: `counted` is the third argument of `startTurn` in `send` (`procedures/assistant.ts`); a refused count ends the row as `failed` and `send` answers that turn, so the `VALIDATION` issue is made there.

## Read

- `docs/HOWTO.md`, "Add a fair-use limit key"; `packages/config/src/fair-use.ts` and its test; `packages/server/src/ai-limit.ts`; `packages/server/src/assistant/turns/work.ts` (`startTurn`); `procedures/{assistant,ai}.ts` (`countDaily`)

## Owns

- `fair-use.ts` and its test, the `counted` of `send` in `procedures/assistant.ts`, the metric; new `packages/server/test/assistant/turn-limits.test.ts`

## Do not change

- The present limits and their defaults; `aiRequests` (the assistant does not count towards it).

## Done when

- The 201st turn of a user and the 5,001st of a tenant (counters set by the test, not 5,000 calls): the refusal, no model request, no conversation; the same id again: the same
- The counter's store fails: the turn is answered, the error is reported once, nothing is saved unasked
- Ten sends at once with one place left: exactly one is counted and runs
- A limit raised for one tenant holds for it alone; another user and another tenant are not touched
- A turn that goes on six times, one sent twice and one refused before the insert are counted once, once and never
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
nohup setsid bash .tmp/tas1/verify.sh TAS1S04c > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S04c.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S04c.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Look for a way to get a model request without being counted, and for one to be counted twice. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

The limits of one turn (S02c), the monthly quota (S04), prices of plans.

## Rules for this step

- **Rule 14 and 15:** this is special to the product (rights, asking, limits, audit), so no package search is needed; the loop is the AI SDK through `runModelSteps`, never one of our own. Reuse the functions named here; never write a second copy. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S04c: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
