# Next plan change of TAS5 (draft, 25 December 2026)

Base: a34c17c52. Made by `tools/apply.py` from the committed files; nothing in the repository was changed.
`plan.json`, `SPEC.md`, `steps/` and `add/` are the source; `tools/pack.py` makes the two install folders from them.

## Findings

| Finding | Verdict | Done with it |
| --- | --- | --- |
| races 1 (must) | confirmed, and wider: a 5xx is "nobody knows" too, and a row of refusal written by a later attempt that dies is read as truth by `giveUpRecipient` and `endedRecipients` | new step S26, opus high |
| races 2 (must) | confirmed. The live chart draws every currency, `compare.ts`, `screen.figure` and tables print every currency; only `report.chart` takes the first, by a decision of T10BS12 that `chart.test.ts` pins | new step S27, opus high: a definition `screen.chart` for copies only; `report.chart` and its test untouched; report pages are F-TAS5-7 |
| second currency in S12r's screen | does not pass before the repair | S12r stays without it (its brief says so), S27 adds it to `wired.test.ts` |
| races 3 | confirmed (`packages/jobs/src/run.ts`: `again` makes a new job with a new count) | brief S22: such a run fails, `too_slow` after the last attempt; two cases more |
| races 4 | calendar confirmed, board true but said on paper | calendar in S27; board F-TAS5-8 |
| races 5 | confirmed | brief S24: judged after NFKC, without invisible characters; pattern tried on 11 addresses and 8 others |
| races 6 | confirmed (`permissionsVersion` holds `configVersion`) | words in S25, S19 and the comment in S11r; the stop stays |
| races 7 | confirmed | a row twice: S21; a row missing: F-TAS5-9, accepted |
| isolation F1 | true, accepted since TAS5S05 | F-TAS5-10, rated in S14r Q9 |
| isolation F2 | true, but the default of the frozen tenancy contract for every table | F-TAS5-11, for the keeper |

## Steps

- **S11m** (sonnet medium, review opus high; depends on S10r; S11r depends on it). The register scan was run on a private copy: exactly the two cases red at a34c17c52, all 50 green with the two entries and the four turned comparisons. Its two checks of the diff were tried there: green on that change; red on a changed assertion and on a new file. One old comment line above the list is reworded, so the check lets lines of that comment through, and nothing else.
- **S26** after S23 (same functions of `store.ts`), before S24 (same `sendTaken`). **S27** after S24, before S13r, which measures the time of a copy.
- Order: S11m, S11r, S12r, S21, S22, S23, S26, S24, S27, S13r, S18, S19, S20, S25, S14r, S16r, S17r. S14r depends on S11m, S26 and S27, asks about them in Q4 to Q6, Q8 and Q9, and starts its own findings at F-TAS5-12.
- Floors raised, none lowered: asked again before each mail 11 to 13, the share mail 22 to 24, the send job 39 to 40 (S25 on), own shares 12 to 13, screen to page 16 to 26, the copy 20 to 23, the copy from end to end 12 to 14, new: a mail nobody answered for 7, screen.chart 9.

## Installing it

Two parts, each with files ready to copy and its commands: `install-1/COMMANDS.md` (S11m only, when S11r is in phase `rescue`) and `install-2/COMMANDS.md` (everything else, when S11r is done and no step is open; in a form with S11m and one without). `guard.sh` says before each copy whether a file changed since the draft.
Why two: `replan` refuses an open step in phase `build`, and in a rescue every new step becomes a rescue child without a rescue of its own.

## The review of this draft (`plan-review-2.md`)

3 must, 7 should; all checked in the code, all applied, none rejected. The table is in `add/PLAN_REVIEW.add.md`.

## Checked

Played through on a clone without a remote, with S11r's work as it stood at 02:12 UTC and the phase set by hand: install 1 (six lines moved, `docs/DECISIONS.md` as in HEAD, `frozen.mjs` green after the replan, tree clean, S11m issued), then S11r's patch applied as its brief says; install 2 with S11m, without it, and with it when install 1 was left out. `validate`: 26, 28 and 27 steps, no error. All checks parse in bash. S26 and S27 are ordinary steps with a rescue of their own.
No test of a new step exists yet; no full verify and no database test was run.
