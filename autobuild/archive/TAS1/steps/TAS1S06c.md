# TAS1S06c · after TAS8: yes in words

Covers Q46.32. Build: opus, high. Needs: TAS1S06b.

**Precondition: TAS8 is merged into this branch (its reviewed head is cac16ad20). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts permit-forms.ts && grep -q takeCovered index.ts`. Where the merged code differs from what is said here, the code is right: follow it and name it under `Deviations:`.

## Outcome

"Yes", typed or spoken, confirms one proposal the server itself has put into one sentence. No model decides or is asked.

- **When a sentence is given**: a turn ends with exactly one open proposal, of class `write` (a create or an update of a record; not a workflow, not `always`), and `statementOf(card, lang)` is not null (a hidden card, or a sentence over 400 characters, gives null). **No sentence either** (the user presses Confirm) when hearing it would not tell what is saved: a name in it is not the only one (`resolveName` or `resolvePerson` for the record, each reference and person is not `one`; an option or field label that the type has twice), or an update replaces a text or long text that is not empty (`old` of the card's row: `statementOf` does not say it). This is one function, `sentenceOf(ctx, row)`, asked at the end of the turn and again at the "yes". Then the end of the turn sets `yes_proposal_id` and `yes_statement_hash` (sha-256 of the sentence), and `showTurn` adds `statement`. It is made by the server each time it is read; the model's words are never in it. **Reading never writes the hash**: another tab or a poll would replace it while this one still shows the old sentence. When the sentence made now no longer has the stored hash, the answer is given without `statement`.
- **What counts as yes**: the whole message, without spaces at its ends and without `.`, `!` and `,` (U+060C too), is one entry of the list for the user's language, or of the English one. The lists are data of the server, `packages/server/src/assistant/turns/yes-words.ts`, for `en`, `sv`, `de` and `ar`; a language without a list uses English only. (The spec says "catalog list `assistant:yes`"; the catalogs exist in English only and hold single texts, no lists. DECISIONS line.) No file with it. "Yes, and also…" is an ordinary question, and so is every message with a question mark (`?`, U+061F, U+FF1F): "Ja?" means "what?".
- **A spoken yes counts only when the sentence was heard**: with `spoken` in the input, `spoken.heardSeq` must equal `lastSeq`; otherwise "press Confirm". "Ja" said into the model's own question confirms nothing. `spoken` is a word of the browser, as `typed` is: it protects the user from a mistake and authorises nothing.
- **`lastSeq` is stored** (it has no column): a message that is a yes is inserted with the first entry of `calls`, `{ n: 1, name: 'yes', outcome: 'asked', input: { lastSeq, heardSeq } }` (null when the browser gave none; `heardSeq` left out when nothing was spoken), in the insert of the turn, also when there is no room for it. `continue` gets only the turn's id: as long as this entry is the turn's only one and no step has run, it makes **every check below again with these two**, exactly as `send` does, and decides again between confirming, a catalog answer and the model. Entries named `yes` are never read again (`readAgain`) nor given to the model.
- **What must hold, checked under the conversation's lock** (S13, P20): the input's `lastSeq` is the highest `seq` of the conversation; **the turn that wrote that answer** (its question's id is the turn's id) has a `yes_proposal_id`; that proposal is open; no other turn of the conversation is `working`; the card and the sentence made **now** (`sentenceOf`) have that turn's `yes_statement_hash`. The proposal's own `message_seq` is not compared: after a repeated question it is an older one. Then `confirmProposal` with `decidedBy: 'words'` and the lease of **this new** turn, which asks the stop too.
- **The sentence changed** (a renamed record, person or option, another language): nothing is saved; the answer gives the new sentence and asks again, and **this** turn gets `yes_proposal_id` and the hash of the new sentence, so that the next "yes" confirms it.
- **In every other case with an open proposal in the last answer** such a message is answered "press Confirm" from the catalog, without the model. When the last answer's proposal is **already confirmed**, the answer says so from the catalog (a "yes" sent twice). With no proposal in the last answer it is an ordinary message for the model.
- **Killed in between** (P19): in the transaction that sets `running` (`also` of `confirmProposal`) the new turn gets a second entry `{ name: 'yes', outcome: 'yes', input: { proposalId } }`. `continue` sees it and never asks the model: a `running` proposal is finished (`begun: 'before'`); then the catalog answer says the state of now: `confirmed`: saved; still `running`: not known yet; `failed`: why; `proposed` again: "press Confirm", never confirmed a second time from the entry.
- A "yes" is a turn like any other (same id rules, counted once, stored as question and answer), with no model request. **Its message carries the grounds of the conversation's history** (`resumeTurn`), the answer it confirms included: its part and its sentence hold the same values, so they are withheld when that answer would be.
- When a sentence is refused at the press, the user reads why, from the catalog.
- From TAS1S06a: `confirmProposal` with a lease throws `TurnLostError`, not a `ProposalRefusal`, when a start finds the turn lost or cancelled: end the call, touch nothing.

## Read

- `packages/server/src/assistant/{card,text}.ts` (`statementOf`), `assistant/locales`; `packages/server/src/assistant/turns/{work,end,resume}.ts`; `ai/actions.ts`; `docs/design/part-46.md`, D8 only

## Owns

- `packages/server/src/assistant/turns/{yes,yes-words}.ts` and their calls in `work.ts` (`startTurn` gives the entry to `insertTurn`), `end.ts`, `resume.ts`; the call of `confirmProposal`; `ai/{actions,proposals}.ts` only if `also` needs a repair; the keys of the answers in `packages/i18n/locales/en.json` (`pnpm i18n:test-language`) and in the server catalog; new `packages/server/test/assistant/turn-yes.test.ts`

## Do not change

- `statementOf`, `confirmProposal`'s order of checks.

## Done when

- "Yes", "Ja!", "ja." and "YES" in English, Swedish, German and Arabic ("نعم"), and a user of a language without a list with "yes"; not "Ja?", "yes?" or "نعم؟", not "yes please change Acme too", not with a file, not with another script's look-alike letters
- **No sentence, and a "yes" then answered "press Confirm"**: two deals Acme, a reference or a person of a name that is there twice, two fields of one label, a filled note replaced (an empty one: a sentence); a second Acme made between sentence and "yes"
- **Spoken**: `heardSeq` equal to `lastSeq`: confirmed; null or older: "press Confirm"; the same after a kill and `continue`
- Two open proposals, a class `always` one, a workflow, none; an hour later; a dismissed one
- **The record, the person and the option renamed between sentence and "yes": nothing saved, the new sentence is given, and a second "yes" then saves**; a tab that still shows the old sentence while another has read the new one: nothing saved
- **An answer added by a second tab, or by `ai.converse`, between the two; a `lastSeq` that is missing or older; another turn `working`: nothing saved, "press Confirm"**; a new conversation, a colleague's conversation id
- A model text that names another change than the card: what the card says is saved; a record of the confirmed answer out of reach later: the answer to the "yes" shows no value either
- Killed after the insert, after `running`, after the save and before the answer, and **left without room (three other turns at work) and then gone on with: one save, the answer from the catalog, 0 model requests**; confirmed by a press, or an answer added, between the kill and `continue`: no second save; a "yes" with no proposal in the last answer, killed: the model answers it; "yes" sent twice with two ids: one save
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
nohup setsid bash .tmp/tas1/verify.sh TAS1S06c > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S06c.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S06c.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Try to make a "yes" confirm something the user did not read. Check that no path of this file asks a model. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

Speaking and hearing (TAS3).

## Rules for this step

- **Rule 14 and 15:** this is special to the product (rights, asking, limits, audit), so no package search is needed; the loop is the AI SDK through `runModelSteps`, never one of our own. Reuse the functions named here; never write a second copy. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S06c: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
