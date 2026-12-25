# Plan review, track TAS1

Round one. Three critics (opus, high) read the plan of 28 steps; each finding was checked against the code of `main` and, for TAS8, against `826cfceab`. The plan now has 30 steps. `node autobuild/ab.mjs validate`: 0 errors. 42 findings: 41 applied, 1 (D14) applied in another way. No test, review or check was dropped; no code was run to prove a corrected brief.

A = completeness and architecture, D = step design, C = model, effort and cost.

| Finding | Weight | Applied | Where, or why not |
| --- | --- | --- | --- |
| A1: an answer whose reads overflowed is never shown | MUST | applied | S03c: `workOn` gives back the message just written, `showTurn` shows it once through `showParts`, later looks withhold it; S04 with a case |
| A2: a large read after a proposal kills its card | MUST | applied | S02d: `holdsValues`, such a read answers `too_many_records`; S03a sets it; S05 for `use_action` |
| A3: a cancelled turn whose ending call dies is deleted untold | MUST | applied | S02c: `owesEnd`, one condition for the cancel, `leftTurns` and the job; S03c, S03d; kill point 13 in S10a |
| A4: "yes" cannot be built on the interface of S06a | MUST | applied | S06a: `lease` is the caller's turn, `also` runs in the transaction that sets `running`; S06c uses it |
| A5: a sentence hash stored on read | MUST | applied | S06c: reading writes nothing; the turn that asks again holds proposal and hash; checked against the turn of the last answer |
| A6: "back to `proposed`" leaves the row begun | MUST | applied | S08: `reopenProposal` clears `decided_at` and `decided_by`, with `carriedOut` empty in the same transaction |
| A7: 25 saves with a permit that names at most 10 | MUST | applied | S08: 10 saves, 10 cards, 5 refused; the limit of 20 is tried with `saves` stored as 20 |
| A8: the permit's request is outside the stop and the clock | MUST | applied | S07: state asked before it, no retries, at most 5 s, the call's signal; S08: `decide` first without the permit; S10b measures it |
| A9: the stored permit does not fit TAS8's type | MUST | applied | S07, S08: TAS8's `Permit` as it is, "used" only in `changes[i].used` |
| A10: `command_log` does not hold every evidence | SHOULD | applied | S06b: `evidenceOf(row)` with one lookup a path; a test walks every row with `repeat: 'command'`. Checked further: `schedule.cancel` is in the command log, only `schedule.book` is not |
| A11: waits the browser does not count | SHOULD | applied | S02c, S02e: `unused` takes `attempts` back; S03b: eight 429s, then an answer |
| A12: `code` cannot stand for `cut_steps` | SHOULD | applied | S01: column `cut_steps` (five extra columns, DECISIONS line); S02c, S02e, S03b |
| A13: "3 turns at a time" is not atomic | SHOULD | applied | S02c: counted under an advisory lock where the lease is given; S04 answers `working` |
| A14: the card of a dependent proposal | SHOULD | applied | S05: one optional argument of `cardOf`, and one `cardOfProposal` for every kind |
| D1: yes-words in catalogs that do not exist | MUST | applied | S06c: `yes-words.ts` on the server for en, sv, de, ar; DECISIONS line |
| D2: S10 needs S09b | MUST | applied | S10b (KAS3) needs S09b; its gate has `--only KAS3 --gate` |
| D3: S02d needs S02c | MUST | applied | dependency and reading list |
| D4: findings in a form the tool refuses | MUST | applied | S13: both forms written out; open ones point at items `46.11` to `46.19` |
| D5: S13 may not repair what its brief allows | MUST | applied | S13: `tools/kpi` free; the frozen cases protected; a contract is a finding, never an edit |
| D6: S10 is too big | MUST | applied | S10a (frame, KAS7), S10b (KAS3, KAS6, KAS8, KAS10); each gate runs its own only. The critic's halves are in the other order: the kill harness needs nothing of S09b |
| D7: "Can run beside" does not work with this gate | MUST | applied | lines deleted; the notes of the plan list pairs, only in a separate worktree with its own database |
| D8: the report check of S14 passes almost empty | SHOULD | applied | S14: numbers for K3, K5, K6, K7 and a K3 row; S15: a `KPI:` line with a number for each id, where the numbers exist |
| D9: S14 lacks how to run and what may change | SHOULD | applied | S14: commands, files the run writes, a red gate gets a repair step and no second try |
| D10: vacuous `46.TAS1` checks | SHOULD | applied | S12b looks for `46.TAS1-2` with `assistant.autosave`, S15 for `46.TAS1-3` with `ai.tokens_month` |
| D11: false dependencies of S04 | SHOULD | applied | S04 needs S02a, S02b, S03c; S09b needs S09a; the order before TAS8 holds by the order of the plan |
| D12: S04 is too wide | SHOULD | applied | S04c: limits of a day and the metric; the rule of three at a time went to S02c, because the lock belongs where the lease is given |
| D13: frozen data guarded in one step only | SHOULD | applied | `protect` of every step from S04 to S15 |
| D14: contradicting orders about verify | SHOULD | applied differently | `RULES.md` is build tooling and is not edited (the session's decision); each brief says what reviewers run and that this replaces the line of the prompt |
| D15: S01 does not name `tenant-tables.test.ts` | SHOULD | applied | S01: both `keep` counts rise by one |
| C1: retries climb to Fable | MUST | applied | `models` is sonnet and opus; S13's review is opus in the plan, the session switches it to fable just before it is issued, or writes the FABLE_OWED line (notes and brief) |
| C2: acceptance runs twice | MUST | applied | S14: the gate is the one real run |
| C3: S02b on Sonnet across packages | MUST | applied | opus, high |
| C4: the review of S15 on Sonnet | MUST | applied | opus, high; DECISIONS line on the difference from the spec |
| C5: S10's slow runs at least three times | MUST | applied | as D6; at most 12 minutes a measurement as the target, database copied from a template, limits lowered once measured; sizes unchanged |
| C6: isolation twice in one gate | SHOULD | applied | S04, S13, S03d: only through `kpi:k1 --gate` |
| C7: full K1 where nothing is new | SHOULD | applied | S05, S08: the two procedure files instead; K1 whole in S13 and S14 |
| C8: later verifies get longer | SHOULD | applied | S09b at most 90 s, S12b at most 60 s, same number of cases, measured in the report |
| C9: S13 reads too much | SHOULD | applied | data left out of the difference, files for each question, points table drafted by the session and checked by the builder |
| C10: false dependencies of S04 and S05 | SHOULD | applied | as D11; S05 without S03d, S08 names S04b |
| C11: waiting for TAS8 by BLOCKED | SHOULD | applied | notes: the session tests it and pauses the run; the test stays in the briefs |
| C12: "Can run beside" saves nothing | SHOULD | applied | as D7 |
| C13: reading lists too wide | SHOULD | applied | S06a, S02d, S14, S15 |

## Round two: a second look at the corrected briefs, and the two drafts


## Round two

A second read-only look at the corrected briefs found twelve contradictions between them (E1 to E12); reading S02a to S03c once more found six (F1 to F6). Each was checked against the code of `main`. S01, its columns and `plan.json` did not change. Nothing was run.

| Finding | Weight | Applied | Where, or why not |
| --- | --- | --- | --- |
| E1: tools cannot reach the lease; a resumed call cannot start with `holdsValues` | MUST | applied | S02d: `ToolRun` has `held`, `clock`, `signal`; S02e makes it, adds `deps`, takes `holdsValues`; S03a: `storeInTurn(ctx, run, …)`; S03b: `Resumed.holdsValues`; S07 |
| E2: a save told by an end without a model's answer can be withheld for ever | MUST | applied differently | S03c: one rule for every end and every read, `savedParts`: a withheld or closed answer of a turn still says what was saved, as a bare part without value, name, card or text; after `access_changed` the message is stored as overflowed. Not taken: storing empty grounds and dismissing open proposals, because `showParts` would show the values of a confirmed proposal again, which may come from a record or field out of reach. S03d, S05, S06a, S15 follow |
| E3: S02c forbids the writes that end a turn without a lease | MUST | applied | S02c: `lockLeft`, for `endTurn` only; S03c, S03d use it |
| E4: the history is not in the grounds `holdsValues` is checked against | MUST | applied | S03b: the collector starts with the history's grounds, in the first call too; S03a stores them with a proposal; S03c reads no history at the end |
| E5: "no grounds means overflow" hits refusals and tools that read no record | MUST | applied | S02d: only a successful answer of a registered tool or an action; the fixed tools without records are named (`find_actions` added) |
| E6: the key rule of S03a and the code it reuses disagree | MUST | applied | S03a: the key leaves `expectedVersion` out, `sameAs` stays as it is for the chat; `made` without failed rows; the stored key has the last word |
| E7: `attempts` has no start value, and the rule at 7 contradicts itself | MUST | applied | S02c: 1 with the first lease, 0 without; S03b: exactly 7, more than 7; a busy seventh call does not end the turn |
| E8: refused repeat `failed` or `unknown`; `owesEnd` ignores `unknown` | SHOULD | applied | S06a: `failed` for create, update, workflow with sure evidence; S06b: `unknown` for kind `action`; S02c, S03c: four states |
| E9: `EndPort` and `endTurn` cannot do what S03c asks | SHOULD | applied | S03c: `digest`, `written` |
| E10: the waiting rules of S06b block the turn's own calls | SHOULD | applied | S06b: 40 seconds only for a press; `once` never again; S03b: result for `running` and `unknown`; S08: a `once` action is neither run nor opened again |
| E11: `addCalls` without `cutSteps`, `state()` without `fresh` | SHOULD | applied | S02c, S02e, S04b |
| E12: size of `calls`; meaning of `retryAfterMs` | SHOULD | applied | S02c measures as the constraint does; S02b, S11a name the user's three other turns |
| F1: nobody writes the tokens and parts of the last step, and two briefs give the lease back | MUST | applied | S02c: `LastWrite`; S02e: `runCall` releases for `working`, otherwise hands `last` to the end; S03c writes it |
| F2: a cancelled turn that owes no end keeps its text | MUST | applied | S02c: `cancelTurn` empties it in the same write |
| F3: S06a says `not_open` for a proposal of an `access_changed` turn, but its end gives it a conversation | SHOULD | applied | S06a: `not_open` before the end, `answer_withheld` after it |
| F4: a hidden card shows a saved action as `expired` | MUST | applied | S05: only an open one; a saved one keeps its state, without a card |
| F5: `readAgain` runs tools that need a `ToolRun` before there is one; `CallClock` is used but not exported | SHOULD | applied | S02d: a run of its own, nothing of it written; S02c exports the type |
| F6: the answer to a "yes" repeats values without the grounds of the answer it confirms | MUST | applied | S06c: its message carries the history's grounds |
- Draft of S09a, open points: A and B settled by design D6 (type named: one record of that type; not named: one readable record of any type). C: a pasted line between two typed ones; new rule, all pieces of one change in one line (S07, S09a). D stays the remaining risk of design 5.3, measured by KAS16.
- Drafts of S09a and S12a, open point "do not set ...": TAS8's `readPermit` has no rule for denied, asked or quoted messages. New rule in S07, in code: such a line gives no permit; cases in S09a. S12b measures KAS16 on the permit function itself.

## Round three: the briefs of the steps after TAS8

## Round three

A second read-only look at the briefs of the steps after TAS8 found fourteen problems (G1 to G14, the numbers of `third-look.md`). Each was checked against the code of `main` and TAS8 at 826cfceab; no table changes. No test or build was run; the method of G1 to G3 and the 162 draft cases of S09a were held against a copy of TAS8's `readPermit` (a pure function) in the scratchpad.

| Finding | Weight | Applied | Where, or why not |
| --- | --- | --- | --- |
| G1: a shortened value saves the wrong record, person or option | MUST | applied differently | S07: the longest name wins for references, people and options too. Not taken: looking up every run of words, up to 20 lookups a name and type, over 200 with the CRM's twelve types, so that "set Acme status to Lost" would often be asked for no reason. Instead one lookup a name and type for labels that contain it, and a plain look whether the line holds the longer one. S09a rule 9 and new cases |
| G2: three rules need places that `readPermit` does not tell | MUST | applied differently | S07, "How": `readPermit` over all lines, then once a line with the **whole** answer; a change stays when one passing line gives it. Not taken: one change at a time, which lets two changes use the same words ("… stage to Lost", below it "Lost cause anyway") and drops two types on one line. A failed check takes the whole line; "quoted" is defined |
| G3: names of types the user cannot read | MUST | applied differently | S07: from the published configuration; only `readPermit` gets them, without rights or fields and with `none` in its map of names, so TAS8's own rule drops the change and other changes are not asked. The user sees the ordinary card; row, model and logs as without a permit. Left, and written down: who tries words one by one sees which is asked |
| G4: a begun save refused in the same call; a reopened card already expired | MUST | applied | S06b: `reopenProposal` lives there (needed for `ASSISTANT_OFF` and `NOT_APPROVED` of kind `action`, `once` included), a repeat without evidence stays `running`; S08: every refusal before the run opens the card again, with a new hour; S06a, S04b follow |
| G5: a repeat saves an open card without marking the permit | MUST | applied | S08: the key first; confirm only after `created: true` and `running`; S03a: what `also` throws rolls back and comes out |
| G6: `lastSeq` is not stored | MUST | applied differently | S06c, S02c: the entry `asked` in the insert. Not taken: "never asks the model": a "yes" with no proposal in the last answer is an ordinary message, so `continue` decides again as `send` does |
| G7: a `commandId` the contract requires | MUST | applied | S05; the schema is made from `offeredAction(path).input`, because the text of `findActions` may be cut |
| G8: a confirmed `action` has no result | MUST | applied | S06b: `{ done: true }`, `state` only, code only, the contract's comment |
| G9: a permit asked for nothing; tests nobody can reach | SHOULD | applied | S08 |
| G10: the cases are judged by eight rules | SHOULD | applied | S09a: rule 9, the draft's cases to change (`changed.09`, `changed.32`, `again.05`, `.08`, `.09`, `name.13`, comments) and to add; S09b; S12b: the wide answer as several of one change each |
| G11: files a step does not own | SHOULD | applied | S07 `deny-words.ts`; S08; `reopenProposal` first in S06b |
| G12: a busy database read as a refusal | SHOULD | applied | S05, with a test |
| G13: the clean-up waits for itself | SHOULD | applied | S03d, with a test |
| G14: two gates pass without the work | SHOULD | applied | `plan.json`: S11b, S12b (folder of scripts, KAS4 and KAS16 in `kpi.json`) |
