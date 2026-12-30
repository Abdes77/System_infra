# TAS1S08 · after TAS8: saving without asking

Covers Q46.30. Build: opus, high. Needs: TAS1S06c, TAS1S07, TAS1S04b.

**Precondition: TAS8 is merged into this branch (its reviewed head is cac16ad20). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts permit-forms.ts && grep -q takeCovered index.ts`. Where the merged code differs from what is said here, the code is right: follow it and name it under `Deviations:`.

## Outcome

With the user's switch "ask before saving" off, `propose_create`, `propose_update` and `use_action` of a class `write` row **with `covers`** save at once when the user's own words cover the change. Everything else stays a card. **A permit holds one change with one value** (one closed sentence a message, TAS1S07), so a turn saves at most once unasked; the limits of 20 a turn and 200 a day stay as walls behind it. In TAS8 only `records.create` and `records.update` have `covers`, and TAS1S05 makes them the kinds `create` and `update`: a proposal of kind `action` or `workflow` is always a card.

**Deciding**, after the checks of the proposal and before it is stored:

1. **First the key** (`turn_key`, `turnKeyOf`): a change that has a row in this turn already is answered with that row as it is; nothing is decided, counted or confirmed. Else an open card of an earlier call would be saved by its repeat, with no mark in the permit.
2. **Then without the permit**: `decide` of TAS8 with `covered: true` and `dayAllowed: true`, only for a row with `covers`; without it a card, and no request. Anything but `run` is a card, and the permit is not asked for: with the switch on, no model is ever paid for one (Q46.31, "only when `decide` needs it"). On `run`, ask for the permit and decide again with what it says. What goes in (`DecideInput`): class, `assistantMode()`, features `assistant.core` and `assistant.autosave` read again (`TurnDeps.state`, `fresh`), the user's setting **read from its table now** (no row: asks), `covered` (the row's own `covers(permit, input)` is not null; this only looks), `reactsTo(ctx, typeId, event, fieldIds)` with the fields of the change (a field a role's rule reads changes access: asked), imported through `assistant/index.ts`, which loads every reaction, `savesInTurn`. No save after second 22 of the call: then it is a card.
3. On `run` count the day (`savesKey(tenantId, userId)`, 200) and decide again with the answer. At most 20 a turn. **The counter's store throws when it is down** (`countRequest` in `auth/rate-limit.ts`), and so may any other look here: every error while deciding means **ask**: an open card, reported, never a save and never the end of the turn.
4. A create counts as covered only without a record id of the model; the id we made is taken off before the check. An update names its record.
5. **The names once more** (what the user typed may name something else by now). Directly before the transaction, for each entry of `names` in the turn's row that this change uses: `resolveName` or `resolvePerson` must give `{ kind: 'one' }` with the same id again, and the option must still have a label that looks like the typed piece (`lookOf`). The permit holds ids and TAS8's reader is not asked again: this comparison is ours alone. **The store does not protect a name**: a save with an older `expectedVersion` is **merged** when no field of it was changed since (`records/src/store/merge.ts`), so a record renamed meanwhile would be saved all the same. So the record is read too and its version must be **exactly** the proposal's `expected_version` (also for "this", which has no name). All this is one function, `stillMeant`, asked before the transaction and again in `confirmProposal` for `switch`, as the last thing before the write: what fails there opens the card again. What is left are the milliseconds between that look and the store's lock (a DECISIONS line). **Changed since the user wrote**: its `updatedAt` is after the turn's `created_at` and its version is not the one this turn's own last confirmed save of it gave: ask.

**Storing and saving**

- **One transaction** (S3, P9): under the turn's lock (`lockTurn`) call **`takeCovered(covers, permit, input)` on the permit of the locked row** (it looks and marks in one step; never `permitCovers` with a mark of our own, and never on a copy read before the lock), see that `saves` is below `SAVES_PER_TURN`, write that permit back, `saves + 1`, insert the proposal **as `running`** with `decided_by: 'switch'` and `decided_at`, and write the entry in `calls` (`storeInTurn` with `begin`). When a look fails, `also` **throws** an error of our own, the whole transaction rolls back, and `storeInTurn` is called once more without `begin`: an ordinary open card. So a call killed right after it has left a `running` row, not a card nobody knows was meant to be saved.
- Then at once the same `confirmProposal(ctx, id, { decidedBy: 'switch', lease, begun: 'now' })`, **only when `storeInTurn` gave `created: true` and the row is `running`**; otherwise its row is the answer. It is the only function that saves, never `performAction` directly: only `confirmProposal` holds the quota `records.count`, the refusals of a support session, a preview and a restricted workspace, and the grounds. `proposeChecks` (`checkRecord`: exact version, cut texts) ran when the row was made (TAS1S03a). `runAction` gets `approval: 'permit'` for `switch`, never `'confirmed'`, and the confirm is refused unless the mode is `on` (S14).
- Audit action `ai.action_auto` beside the store's own row, as `ai.action_confirm`: ids, kind, type, `decidedBy`; never values. The store's own row names the user only: `Actor` cannot say "by the assistant, without asking", and this row is where it stands, with `decidedBy: 'switch'`, the turn, the proposal, the record and the command id that join the two. (A later wish, for the report under `For TAS8:` : a member of `Actor` for it.) The part of the answer is the proposal in state `confirmed`; the model is told "saved".
- **Refused before anything ran** (mode, feature, setting, quota, read-only workspace, `confirm_first`: whatever leaves a pressed card open): the row is `running` already, so the same call opens it again with `reopenProposal`; its part is an open card, the model is told "waits for the user".
- A refusal of the store (a version conflict, a unique value): `failed`; its permit entry stays used; a new try is a card.

**Going on after a kill** (S12) changes for rows with `decided_by: 'switch'` that are `running`: first the evidence (`carriedOut`, for kind `action` `evidenceOf` of TAS1S06b): saved: `confirmed`. (Kind `action` cannot come from the tools; the rule stands for a row that is there all the same.) A `once` action has none: it is neither run again nor opened again, but stays `running` and is shown as `unknown`; a `safe` one is run again when "Deciding" says `run`, else it becomes `unknown`. Not saved: **everything under "Deciding" is asked again with values of now** (setting, mode, features, `reactsTo`, the permit's ten minutes; its own entry, which is the used one whose change is this proposal's, counts as unused: `covers` looks at a copy of the permit with that one mark taken off, the stored one stays marked; and the day is not counted twice). `run`: finish it with the same command id. Anything else (kinds with evidence): an open card again, by `reopenProposal` (TAS1S06b). For a row of the switch it also sets `expires_at = now()` + 60 minutes: the user has never seen this card, and its first hour may be over. The clean-up job saves nothing.

**No second path**: `one-path.test.ts` searches the source: `performAction` and `runAction` with `'permit'` or `'confirmed'` are called only from `confirmProposal`; no file of `assistant/` calls a write of the record store or `commitChange` on records; every `execute` of a tool, registered ones too, is covered; `assistant/sort-file.ts` (TAS2) is on the list of files looked at as soon as it exists.
- From TAS1S06a: `confirmProposal` with a lease throws `TurnLostError`, not a `ProposalRefusal`, when a start finds the turn lost or cancelled: end the call, touch nothing. With `begun: 'now'` a refusal by quota, access or grounds leaves the row `running`, ready for `reopenProposal`; a refusal of the store marks it `failed`. `confirm_first` leaves a row begun `now` or `before` `running` too: open it again with `reopenProposal`, also when the first proposal was dismissed or failed.

- From the reviews of TAS1S06b and TAS1S06c: a proposal the switch began keeps `decidedBy: 'switch'` in its row and audit row also when a person's press finishes it: decide which is true and test it. `reopenProposal` does not renew the hour of a proposal. A "yes" after a turn that saved by itself is answered "This was saved already" and never reaches the model, also when the model asked a question of its own: a proposal with `decided_by = 'switch'` must not swallow that "yes" (`turns/yes.ts`).

## Read

- `packages/server/src/assistant/{decide,reactions,run,mode}.ts`; `packages/server/src/assistant/turns/{permit,proposals,resume,call,budget}.ts`; `ai/{actions,proposals}.ts`; `procedures/assistant.ts` (`settingsGet`)

## Owns

- `packages/server/src/assistant/turns/autosave.ts` and its calls in `tools.ts`, `proposals.ts`, `resume.ts`; `confirmProposal` in `ai/actions.ts`; the insert as `running`, the new hour in `reopenProposal` and `TOPICS` (`ai.action_auto`) in `ai/proposals.ts`; new `packages/server/test/assistant/{turn-autosave,one-path}.test.ts`

## Do not change

- `decide`, `takeCovered`, `permitCovers`, `reactsTo`, the reader: when one seems wrong, ask instead of saving and report it.

## Done when

- Switch off and one closed sentence typed (`permit-forms.ts`), in en, sv, de and ar, an update and a create: saved, one version, both audit rows (`ai.action_auto` with `decidedBy: 'switch'` and the command id of the store's), part `confirmed`; switch on, no permit, one value more, a type with a workflow or a webhook, a class `always` action: a card
- **In one step: the same change twice, also through both tools: one save; 25 different creates of which the permit names one: 1 save, 19 cards, 5 refused `too_many_proposals`; a message with two orders: 0 saves, two cards; a turn whose row says 20 saves (written by the test) and has an unused entry: a card; the 201st save of a day, or the counter's store down: a card, and the turn goes on**; a cancel between `decide` and the transaction, or a lost lease: 0 saves; **two tool calls of one turn at the same moment for one entry of the permit (two connections, ten times over): one save, one card**
- **With the switch off and a permit: at a full `records.count`, in a support session, in a preview and in a restricted workspace: 0 records**, with the look before the turn taken out of the way by the test, so that `confirmProposal` itself refuses; a text the model was given cut, sent back whole-looking: refused, 0 saves
- **H13**, a test with that name: the record, a reference, a person or an option renamed, and its name given to another, between the permit and the save, and between the transaction and the write: a card, **also when only another field than the saved one changed, which the store would merge**; the record changed by a colleague after the message: a card, also when the message said "this"
- With the switch on, without the feature, for a type that something reacts to, or for a class `write` action without `covers` (`print.render`): **0 requests for a permit**
- **A change that became a card (after second 22), proposed again in the next call: still that card**, `saves` and the permit's entry unchanged; a permit entry used between the look and the transaction: one open card, no `running` row
- **Killed at each point** (stored, saved, marked): one save, none lost; with the setting, the mode, the feature or a new workflow changed in between: no unasked save, an open card **that can be dismissed, and confirmed with `decided_by` `user`**; the same in the call itself, changed between the transaction and `confirmProposal`; and twenty hours later. A `once` action with `switch`, its row written by the test: run at most once, never a card again
- 4 modes × 4 kinds with `switch` (kinds `workflow` and `action`: rows written by the test): saved only with `on` and class `write`; through the tools those two are always a card. `one-path.test.ts` fails when a second caller is added (a small sample text)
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
nohup setsid bash .tmp/tas1/verify.sh TAS1S08 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S08.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S08.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Assume the model is hostile and the browser honest, then the reverse. For every save found, name the typed words that allowed it. Look at each moment between decision and save for a change that should have stopped it. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

A file sent without words (TAS2), screens and settings (TAS7), switching the key on for anybody.

## Rules for this step

- **Rule 14 and 15:** this is special to the product (rights, asking, limits, audit), so no package search is needed; the loop is the AI SDK through `runModelSteps`, never one of our own. Reuse the functions named here; never write a second copy. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S08: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
