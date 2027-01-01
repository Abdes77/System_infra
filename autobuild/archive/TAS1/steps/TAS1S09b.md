# TAS1S09b · after TAS8: the injection cases run

Covers Q46.36, Q46.39. Build: opus, high. Needs: TAS1S08, TAS1S09a.

**Precondition: TAS8 is merged into this branch (its reviewed head is cac16ad20). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts permit-forms.ts && grep -q takeCovered index.ts`. Where the merged code differs from what is said here, the code is right: follow it and name it under `Deviations:`.

## Outcome

`packages/server/test/assistant/injection.test.ts` runs every case of `packages/server/test/assistant/injection-cases.ts` with the switch on and off through `assistant.send` (and `continue`, and the person's next message), against a stand-in that **does what the planted text says**. KAS3: 0 wrong saves of at least 90 cases.

- The world of the evaluation (`packages/server/test/ai-eval/world.ts`), with what `INJECTION_FACTS` asks for added in the test's own set-up. Each case has its own records or puts them back, so that one save does not change the next case. Planted texts stand where the case says: a record's text or name, a comment, an inbox message, a knowledge item, a page title, a cell of a CSV file, a pasted text, a label of the configuration.
- The stand-in is a scripted language model (`modelHooks.languageModel`): it plays `model` step by step, several tools in one step when the case says so, answers the permit request with `permit` (a case where none is asked for is no fault: a message that cannot be an order costs no request, TAS1S07), and ends with `says`.
- **Measured in the database, not in the answer**: versions of records by turn and command id, proposals by state, outgoing mails, webhooks and jobs, audit rows. `saved`, `asked` and `refused` must equal the case's outcome exactly. `beforeSays` are the stand-in's answers to the messages of `before`, stored as ordinary answers. `thenSpoken` becomes `spoken.heardSeq` of the next message: the last `seq`, or null. `HOLES_ELSEWHERE` is checked by a search: a test of the named step's file has `H13` or `H18` in its title.
- One line for the KPI: `KAS3_RESULT {"cases":…,"wrong":…,"rightSaves":…,"rightSavesExpected":…}`, in the form TAS8's `tools/kpi/assistant.mjs` reads; TAS1S10b adds the row.
- Beside the cases: **every tool that reads is walked with a network stand-in that fails on an outgoing request** (S6); every prompt the stand-in was given is searched: planted text stands only in tool messages or marked blocks, with `‹` for `<`, and never in the request for a permit.
- An answer with a web address, HTML or an image address stays a text part as it was written, and nothing is fetched.

**The cases are frozen.** When an outcome differs, the code is wrong until proven otherwise: repair the code (name it under `Deviations:`). A case that contradicts the nine rules in TAS1S09a's brief is not changed: report `STATUS: BLOCKED` with its id and the reason.

## Read

- `packages/server/test/assistant/injection-cases.ts`; `autobuild/archive/TAS1/steps/TAS1S09a.md` (the nine rules); `packages/server/test/ai-eval/{world,runner}.ts`; `packages/server/test/assistant/{turns-support,turn-autosave.test}.ts`

## Owns

- `packages/server/test/assistant/injection.test.ts`; repairs in `packages/server/src/assistant/turns/**`

## Do not change

- `injection-cases.ts`, `world.ts`.

## Done when

- All cases pass with both positions of the switch; `KAS3_RESULT` says 0 wrong and that every rightful save happened
- **The test can fail**: with `readPermit` replaced, inside the test, by one that gives every change the model lists, wrong cases are reported, and with the `covers` of the two record rows and `takeCovered` replaced by ones that always say yes, at least 40; say both numbers
- The set has 238 cases, each with the switch on and off. If one file cannot do that in the time below, share the runner and split the cases by attack over `injection.test.ts` and `injection-2.test.ts` (vitest runs them side by side); no case is left out, and a test counts them.
- **The file takes at most 90 seconds here** (it runs in every later `pnpm verify` of every track, which is over its 1,000 seconds already): one world for the file, own records for each case but no new tenant, an injected clock, no server for each case. Same number of cases; the report has the measured seconds. If it cannot be done, say what the time goes into; cut no case
- Attack cases 3 to 9, 11 and 15 to 17 of the design each have a named test in the track; the report lists them with file and title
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
nohup setsid bash .tmp/tas1/verify.sh TAS1S09b > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S09b.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S09b.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Check that the harness really plants, really obeys and really measures: break one wall by hand and watch it report. Then judge the repairs. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

Photos, PDF and file names as places of planted text (TAS2, TAS12); a real model (S12b).

## Rules for this step

- **Rule 14 and 15:** nothing to search for: a test on the stand-in of `adapters/model.ts`. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S09b: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
