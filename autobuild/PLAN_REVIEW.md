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
