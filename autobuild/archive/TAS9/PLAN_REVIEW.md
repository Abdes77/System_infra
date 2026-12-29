# Review of the plan of track TAS9

One round, 23 December 2026: three critics that did not write the plan. Each finding was checked against the code. "Settled" is a decision of the track session.

## Completeness and architecture

| # | Finding | Result |
| --- | --- | --- |
| 1 | The clean-up deletes the hash TAS2 needs; which bytes `sha256` covers | applied: S04, S05, S07; a held file loses `lines`, keeps row and hash for a day; hash of the stored original |
| 2 | Attack case 8 cannot pass: `files.uploadStart` writes the name into its audit row | applied: S07 looks only at what this track writes after the upload |
| 3 | Limits only in the text reader | applied: S03 `limits.ts` for every reader; S05 makes `from` and `count` safe. Added: a first line that alone is too long is cut inside, else nothing would remain |
| 4 | `csv-parse` with its defaults refuses ordinary files | applied: S03 names the options; tried with 7.0.3, rows are kept with `on_record` |
| 5 | `files.attachments` not checked by the procedures | applied: S04 `mayUseFiles`, used by S05 |
| 6 | 25 MB loaded where 1 MB is needed | applied: S04 `readStored` with `readRange`; hash from the row |
| 7 | The stop for all | applied: S04, conditional on TAS1 |
| 8 | The new text is never loaded | applied: S06 adds `assistantFiles` to `NAMESPACES`, with a test |
| 9 | `FileForModel` lacks a name, stops at a page, no page pictures | applied: S05 name and several blocks; S03, S07 allow optional members later |
| 10 | Photos attached to records are mostly refused | applied: said and tested in S05, decision line in S09 |
| 11 | `prepareFile` reads a file of any size | applied: S06 `file_size` before reading |
| 12 | "Loaded only when used" unproven | applied: S06, inside the one browser test |

## Step design

| # | Finding | Result |
| --- | --- | --- |
| 1 | S04 breaks the contract test that reads section 10 of `docs/ARCHITECTURE.md` | applied: row and test in S04, test in S09 |
| 2 | Three exact lists break in S01 | applied: named with their edits; adding an entry keeps them as strict |
| 3 | `ASSISTANT_FILES_KPI` missing in `.env.example` | applied: S05 |
| 4 | `frozen.mjs --reviewed` red in a shallow checkout | settled: the checkout is complete and the check exits 0; the guard stays as the first check of S08 |
| 5 | S08 has no way out when red | applied: `BLOCKED` in the brief, the repair steps in `SPEC.md`, "When the acceptance is red" |
| 6 | Retries build on Fable | applied: `models` is `sonnet`, `opus` |
| 7 | The usage rule stands where the session never sees it | applied: `SPEC.md`, "Independent review"; pointer in the title of S07. The session's start prompt is not a file of the plan |
| 8 | K1 can pass here and time out in S08 | applied: 240 s in the gates of S04 and S07 |
| 9 | The verify log can be stale or lost | applied: refused when code is newer; the review gate reads only the report line |
| 10 | No exit when a foreign test is red | applied: block "Commands" of S01 to S07 |
| 11 | S08's copied commands contradict its order | applied: one order; lint and check in the gate |
| 12 | KPI rows doubled or under a wrong step | applied: `K4_STEP`, five columns, exact row check |
| 13 | Report lines fail on form | applied |
| 14 | The count of decision lines passes falsely | applied: `- TAS9: `, at least 8 |

## Model, effort and cost

| # | Finding | Result |
| --- | --- | --- |
| 1, 2 | Escalation to Fable; the 70 % rule the wrong way round | applied, with Opus as the planned review; sequence tried in a scratch copy of `ab.mjs` |
| 3 | No fallback when Fable refuses | applied: `SPEC.md`, point 5; tried in the same copy |
| 4 | S02, S03, S05 on a dearer model than the table | S02 and S03 applied (Sonnet, medium). S05 not applied, settled: it opens a new way to attachments (permissions) |
| 5 | Review of S09 too cheap | applied: Opus, high |
| 6 | Wrong line numbers of `procedures/files.ts` | applied |
| 7 | Clause 5.4 not in S05's reading | applied |
| 8 | The acceptance runs twice | applied: the gate reads `docs/acceptance/suites.json`, newer than the last code commit |
| 9 | Merge `main` before S08 | not applied, settled: `CHAIN.md` step 6 b merges `main` once, at closing |
| 10 | S08's commands | applied, with step design 11 |
| 11 | Pause before every Sonnet gate, second try on Opus | not applied, settled: the ladder's own escalation stays |
| 12 | Which usage meter | applied: `usageScopes.*.utilization`; no figure means Opus |
| 13 | "Strongest model" in a rescue | applied: `SPEC.md` |
| 14 | `RULES.md` in reading lists | applied: S02, S03, S06 |
| 15 | K4 three times in S01 | applied: only the gate runs it |

`node autobuild/ab.mjs validate`: 0 errors. One warning, "the last step should be kind accept": the documents come last, as the assignment asks.

## Which model reviewed TAS9S07

Fable at high (23 December 2026; `usageScopes` 0.37, below 0.70). Afterwards `models` and `review` were set back to Opus, so no later step can reach Fable. Nothing is owed.
