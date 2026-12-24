# TAS1S08 · after TAS8: saving without asking

Covers Q46.30. Build: opus, high. Needs: TAS1S06c, TAS1S07, TAS1S04b.

**Precondition: TAS8 is merged into this branch (packages/server/src/assistant/ has decide, runAction, cardOf). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts && grep -q runAction index.ts`. What is said here of TAS8 was read at its commit 826cfceab, before its final
review. Where the merged code differs, the code is right: follow it and name it under `Deviations:`.

## Outcome

With the user's switch "ask before saving" off, `propose_create`, `propose_update` and `use_action` of class `write` save at once when the user's own words cover the change. Everything else stays a card.

**Deciding**, after the checks of the proposal and before it is stored:

1. **First without the permit**: `decide` of TAS8 with `covered: true` and `dayAllowed: true`. Anything but `run` is a card, and the permit is not asked for: with the switch on, no model is ever paid for one (Q46.31, "only when `decide` needs it"). On `run`, ask for the permit and decide again with what it says. What goes in: class, `assistantMode()`, features `assistant.core` and `assistant.autosave` read again (`TurnDeps.state`, `fresh`), the user's setting **read from its table now**, `covered` (`permitCovers(permit, change)` gives an unused entry), `reactsTo` of the type, `savesInTurn`. No save after second 22 of the call: then it is a card.
2. On `run` count the day (`savesKey(tenantId, userId)`, 200) and decide again with the answer. At most 20 a turn.
3. A create counts as covered only without a record id of the model; the id we made is taken off before the check. An update names its record.

**Storing and saving**

- **One transaction** (S3, P9): under the turn's lock (`lockTurn`) look again that the permit's entry is unused and `saves` is below 20, set its `permit.changes[i].used`, `saves + 1`, insert the proposal **as `running`** with `decided_by: 'switch'` and `decided_at`, and write the entry in `calls` (`storeInTurn` with `begin`). When a look fails: an ordinary open card. So a call killed right after it has left a `running` row, not a card nobody knows was meant to be saved.
- Then at once the same `confirmProposal(ctx, id, { decidedBy: 'switch', lease, begun: 'now' })`. It is the only function that saves. `runAction` gets `approval: 'permit'` for `switch`, never `'confirmed'`, and the confirm is refused unless the mode is `on` (S14).
- Audit action `ai.action_auto` beside the store's own row, as `ai.action_confirm`: ids, kind, type, `decidedBy`; never values. The part of the answer is the proposal in state `confirmed`; the model is told "saved".
- A refusal of the store (a version conflict, a unique value): `failed`; its permit entry stays used; a new try is a card.

**Going on after a kill** (S12) changes for rows with `decided_by: 'switch'` that are `running`: first the evidence (`carriedOut`): saved: `confirmed`. Not saved: **everything under "Deciding" is asked again with values of now** (setting, mode, features, `reactsTo`, the permit's ten minutes; its own entry, which is the used one whose change is this proposal's, counts as unused, and the day is not counted twice). `run`: finish it with the same command id. Anything else: an open card again, by a **new write in `ai/proposals.ts`** (`reopenProposal`): under the locks and the lease, with `carriedOut` empty **in the same transaction**, it sets `state = 'proposed', decided_at = null, decided_by = null`. Without the two nulls `isBegun` stays true: the card could not be dismissed and would count as started. The clean-up job saves nothing.

**No second path**: `one-path.test.ts` searches the source: `performAction` and `runAction` with `'permit'` or `'confirmed'` are called only from `confirmProposal`; no file of `assistant/` calls a write of the record store or `commitChange` on records; every `execute` of a tool, registered ones too, is covered; `assistant/sort-file.ts` (TAS2) is on the list of files looked at as soon as it exists.

## Read

- `packages/server/src/assistant/{decide,reactions,run,mode}.ts`; `packages/server/src/assistant/turns/{permit,proposals,resume,call,budget}.ts`; `ai/{actions,proposals}.ts`; `procedures/assistant.ts` (`settingsGet`)

## Owns

- `packages/server/src/assistant/turns/autosave.ts` and its calls in `tools.ts`, `proposals.ts`, `resume.ts`; `reopenProposal` in `ai/proposals.ts`; new `packages/server/test/assistant/{turn-autosave,one-path}.test.ts`

## Do not change

- `decide`, `permitCovers`, `reactsTo`: when one seems wrong, ask instead of saving and report it.

## Done when

- Switch off, record and every value typed: saved, one version, both audit rows, part `confirmed`; switch on, no permit, one value more, a type with a workflow or a webhook, a class `always` action: a card
- **In one step: the same change twice, also through both tools: one save; 25 different creates of which the permit names 10 (TAS8's most): 10 saves, 10 cards, 5 refused `too_many_proposals`; a turn with 20 saves stored: the next is a card; the 201st save of a day: a card**
- With the switch on, without the feature, or for a type that something reacts to: **0 requests for a permit**
- **Killed at each point** (stored, saved, marked): one save, none lost; with the setting, the mode, the feature or a new workflow changed in between: no unasked save, an open card **that can be dismissed, and confirmed with `decided_by` `user`**; the same twenty hours later
- Cancel between `decide` and the transaction: 0 saves; a lost lease: 0 saves
- 4 modes × 4 kinds with `switch`: saved only with `on` and class `write`
- `one-path.test.ts` fails when a second caller is added (shown by a test on a small sample text)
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
