# TAS1S05 · after TAS8: proposals of any action

Covers Q46.26, Q46.28. Build: opus, high. Needs: TAS1S04b, TAS1S04c.

**Precondition: TAS8 is merged into this branch (its reviewed head is cac16ad20). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts permit-forms.ts && grep -q takeCovered index.ts`. Where the merged code differs from what is said here, the code is right: follow it and name it under `Deviations:`.

## Outcome

The tools `find_actions({ query })` and `use_action({ action, input })`, and proposals of kind `action` with a card made by the server.

- `registerAssistantTools` (`turns/tools.ts`) refuses the kind `proposal` at load, because the one path of proposals did not exist. **Open it here**: such a tool answers a proposal, which goes through `proposeChecks` and `storeInTurn` like any other (TAS6 needs it). A test with a registered one.
- `find_actions` is TAS8's `findActions(ctx, { query, limit })`. An action it did not return can still be used by its path, with the same checks.
- **`use_action`**: unknown or class `never`: one refusal, not described. Class `read`: `runAction(ctx, path, input, 'none')`, its output through `forModel`, its grounds (or overflow) to the turn, outcome `read`. **`runAction` never throws**, so the wrapper of TAS1S02d sees no error: `TENANT_BUSY`, `TENANT_MOVING` and `SERVICE_UNAVAILABLE` call `run.end('busy')`, `INTERNAL` `run.end('error')` (it has been reported already), both with the fixed text; every other code is a refusal for the model, **which gets the code and, of each issue, `path` and `code` only, through `forModel`**: `runAction` hands `issues` out as the procedure gave them (a quota's numbers, the reason of a conflict; the stored record no more since its review). Any other class: a proposal through `storeInTurn`, after the check of the input by the contract's schema, by the gate, and the dry check where the group has one.
- **One door for one change** (S10, P13): `records.create` and `records.update` become the kinds `create` and `update` through `proposeChecks`, so both tools give the same `turn_key`. **A `commandId` in a model's input is refused for every action**, as is an `id` for a new record: the server makes both. Some contracts **require** it (`workflows.start`, `inbox.messages.send`, `schedule.book`, `approvals.decide`): where the input has the member, the server adds the row's own `command_id` before the check by the schema and again at the run; it is not in the stored `input` nor in the `turn_key`. **`find_actions` gives the schema without `commandId`** (and without `id` for `records.create`), in `properties` and in `required`, made from `offeredAction(path).input` and cut afterwards: the text of `findActions` may be cut already.
- **A "read" that sends something out is no read** (S6). A procedure like `dataSources.rows` has effect `read` and passes its `params` to an outside system: a planted text could send values out through it. Rule for every row of TAS8's action rules: a procedure that sends any part of its input outside the platform is `always` or `never`. TAS8's review has already made it `always`, with its likes. Look through the rows of class `read` that are left; a correction is a line in DECISIONS, and none is a good answer.
- **After reads that overflowed** (S8): `proposalHeld` answers "holds" for a proposal `without values`, which was meant for workflow starts, and a row of kind `action` keeps its values in `input`. The test becomes "kind is `workflow`". And since such a proposal could then never be confirmed, `use_action` and the other proposing tools refuse it at once, as `pastBound` does in `ai/loop.ts`: say to the model what to do instead (read less).
- **Stored**: procedure and input, nothing else. **The card is made each time** the conversation, the turn or the proposal is read, and at confirm (`cardOf`); `hidden` shows an **open** proposal as `expired`, worked out when read, never written; one that is `confirmed`, `running` or `unknown` keeps its state and is given without a card, as a bare part of `savedParts` (TAS1S03c), which never has `card` or `cardHash`: a save is always told. The model's words never stand in for a card. **`cardOf` also hides an input with a member the contract does not name or would drop**: `use_action` makes the card before it stores anything, and one that is hidden from the start is refused: the model hears that the input has a member the action does not know, or a record that cannot be shown (never which is hidden). So no proposal is born `expired`.
- **One function `cardOfProposal(ctx, row)`** makes the card of every kind: `create` and `update` become the inputs of `records.create` and `records.update`, `workflow` that of `workflows.start`, `action` its own. TAS1S06b (`cardHash`) and S06c (the sentence) use it and nothing else.
- **API**: `PROPOSAL_ACTIONS` gains `'action'`; the part of the answer gains `card` (TAS8's `ActionCard` without `hidden`) and `cardHash`: a sha-256 of the card's canonical JSON (S13). `AskPart` in `packages/blocks/src/hooks.ts` follows. The old chat shows such a part as nothing.
- **A proposal that names a record not saved yet** (S28): `cardOf` hides a card whose id has no name to show (`CardHiddenError`), so it gets **one optional argument**: names the server made, by id, only for open creates of the same turn, taken from **their own cards**, never from the model. Without the argument it behaves as today (its tests stay). `depends_on` comes from the server.
- Texts the model was given cut (`forModel` cuts at 499 and "…") and sends back: refused, compared as TAS1S03a does; one place for the cut of all tools.
- From TAS1S03a: `ToolAnswer.stored` lets an answer pass the wrapper without the size bound, the check of the grounds and an entry in `calls`. For registered tools too only `storeInTurn` may lead to it. `ProposalRow.kind` and `actionOf` do not know the kind `action` yet.
- **Two cleaners for what the model reads**: TAS8's `forModel` writes invisible and direction characters as escapes (`visibleText`), `neutralOutput` of `turns/tools.ts` does not, though it calls itself the one such function. Give `neutralOutput` that too, with a test (a text of a record read by `list_records` and by `use_action` looks the same).
- A refused action may have `issues` with values: **only the `code`** goes into `calls`, `result`, audit rows and logs (S27).
- From TAS1S03b: `callOf` in `turns/resume.ts` makes the entry of a proposal that is missing from `calls`; the kind `action` needs its case there.
- From the merge of main: the chat's reads are now cut to fit and say so in a `note` at the **top level** of the result, and the system text of the turn tells the model to follow such a note (`CUT_RULE`). So the output of `use_action` (and of a registered tool) stands one level deeper, under a name of ours (`output`): a `note` in somebody's data must never stand at the top level. Test it.
- **Before `use_action` calls `runAction`: T15D's repairs of two cards must be in** (`T15Dmerge9-S1`, `-S2` in `autobuild/FINDINGS.md`: `recordCard` shows a system column of a posted document that the store drops; the cards of `finance.periods.lock` and `reopen`). Look whether FINDINGS says they are closed; if not, `STATUS: BLOCKED` at once with that line.

## Read

- `packages/server/src/assistant/{run,card,find}.ts`, `assistant/rules/**`; `packages/server/src/assistant/turns/{tools,proposals}.ts`; `ai/{actions,proposals,loop}.ts` (`pastBound`, `proposalHeld`, `showParts`); `procedures/data-sources.ts`; `packages/api-contract/src/schemas/ai.ts`

## Owns

- The two tools; `ai/proposals.ts` and `ai/actions.ts`; `schemas/ai.ts`, `AskPart`; single rows of `assistant/rules/**`; the optional argument in `assistant/card.ts`; new `packages/server/test/assistant/actions.test.ts`

## Do not change

- TAS8's gate and `runAction`; `cardOf` beyond the one optional argument. Classes are only ever made stricter.

## Done when

- A comment, a notification and a list export go through `use_action`: run or proposed as their class says; `never`, unknown and not allowed answer alike
- Both doors for one update in one turn, and the second after a kill: one proposal; `commandId` given: refused; **the four actions that require one: proposed without it, none in `input`, and no schema of `find_actions` names it** (a test over all rows)
- **Every row of class `read` runs once against a network stand-in that fails on any outgoing request**
- Overflowing read, then a comment: refused with the hint; **a comment proposed, then an overflowing read by `use_action`: the read answers `too_many_records` and the card can be confirmed**
- An input with an unknown member, and a reply to a lead without `conversationId`: refused with the hint, nothing stored
- Card: a hidden field, a record out of reach (open: `expired`; saved: still `confirmed`, without a card), an action whose record is not saved yet; planted text in the model's words is on no card
- An action that answers `TENANT_BUSY`: the turn stays `working`, no further request in this call; `INTERNAL`: `failed`, reported once
- A version conflict on a record that holds "SECRET-1": found in no table, log or event **and in no message to the model**; the same with a value in a field hidden from the user, for each code that carries data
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
nohup setsid bash .tmp/tas1/verify.sh TAS1S05 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S05.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S05.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Walk the class `read` rows yourself and ask of each what leaves the platform. Try to reach a save, or words on a card, that come from the model. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

Confirming them (S06b), saving without asking (S08), a screen (TAS7).

## Rules for this step

- **Rule 14 and 15:** this is special to the product (rights, asking, limits, audit), so no package search is needed; the loop is the AI SDK through `runModelSteps`, never one of our own. Reuse the functions named here; never write a second copy. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S05: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
