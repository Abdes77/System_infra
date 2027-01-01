# TAS1S11b · after TAS8: the runner meets the real client

Covers Q46.40. Build: sonnet, medium. Needs: TAS1S06c, TAS1S11a.

**Precondition: TAS8 is merged into this branch (its reviewed head is cac16ad20). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts permit-forms.ts && grep -q takeCovered index.ts`. Where the merged code differs from what is said here, the code is right: follow it and name it under `Deviations:`.

## Outcome

The runner of TAS1S11a works with the real API client, is loaded only when it is used, and is given only to a user who has `assistant.core`.

- `packages/runtime/src/index.ts`: `loadAssistantRunner` on the pattern of `loadAssistantFiles` (a dynamic `import`), so the start of the app grows by at most 1 kB. What it gives: `createAssistantRunner` wired to a port, `speakable`, `createTypedParts`.
- **The port**: `assistant.send`, `.continue`, `.turn`, `.cancel`; `ai.actionConfirm` (**always with the `cardHash` of the part**: the server refuses a turn's proposal without it, TAS1S06b), `ai.actionDismiss`; `changed` refreshes the queries of the touched types by `typeKey(tenantId, typeId)` (`src/data/keys.ts`), and those of the conversation list. Types come from the confirmed proposals of the answer and from what a confirm answers.
- Without `assistant.core` in the user's features it gives nothing and asks the server nothing.
- Errors keep their codes: a `VALIDATION` issue of `TURN_REFUSALS` arrives as its code, `AI_UNAVAILABLE` as such; a lost connection as the runner's own case (it tries again with the same turn id).
- `lastSeq` is the caller's to give: the `seq` of the last answer **on the screen**. Say so in the type's comment; without it a "yes" confirms nothing.
- From TAS1S11a: a final refusal on `continue` (`AI_UNAVAILABLE` above all) is thrown without a cancel and the turn stays `working`. Whoever uses the runner (TAS7's screen) must offer `goOn` or `cancel` then: say so in the comment of the hook and test both.

## Read

- `packages/runtime/src/assistant/{runner,typedParts,files}.ts`, `src/index.ts`, `src/data/{keys,RuntimeDataProvider}`; `packages/api-contract/src/contract/{assistant,ai}.ts`; how `loadAssistantFiles` is tested

## Owns

- `packages/runtime/src/assistant/client.ts` (new), one export in `src/index.ts`; new `packages/runtime/test/assistant/client.test.ts`

## Do not change

- The rules in `runner.ts` and `typedParts.ts`; `RuntimeDataProvider` beyond what the pattern needs. No screen, no button, no text.

## Interfaces

- TAS7 builds the panel on it, TAS3 the microphone (`spoken`), TAS2 the files.

## Done when

- With a client whose transport is a test's own: a turn that goes on twice; a connection lost after the server took the message; a confirm that refreshes the lists of its type and no other; `confirmAll`; a refusal by code; no feature: no request
- A test proves that the start of the app does not import the runner; `pnpm kpi:k5 --gate` passes (say the size before and after)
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
nohup setsid bash .tmp/tas1/verify.sh TAS1S11b > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S11b.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S11b.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Check the size of the start, that nothing is asked without the feature, and that a refresh touches the types of the save only. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

Every screen (TAS7), sound (TAS3).

## Rules for this step

- **Rule 14 and 15:** nothing new: the client and the query cache of `packages/runtime` are used as they are. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S11b: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
