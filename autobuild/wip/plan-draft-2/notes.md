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
| races 6 | confirmed (`permissionsVersion` holds `configVersion`) | words in S25, S28 and the comment in S11r; the stop stays |
| races 7 | confirmed | a row twice: S21; a row missing: F-TAS5-9, accepted |
| isolation F1 | true, accepted since TAS5S05 | F-TAS5-10, rated in S14r Q9 |
| isolation F2 | true, but the default of the frozen tenancy contract for every table | F-TAS5-11, for the keeper |

## Steps

- **S11m** (sonnet medium, review opus high; depends on S10r; S11r depends on it). The register scan was run on a private copy: exactly the two cases red at a34c17c52, all 50 green with the two entries and the four turned comparisons. Its two checks of the diff were tried there: green on that change; red on a changed assertion and on a new file. One old comment line above the list is reworded, so the check lets lines of that comment through, and nothing else.
- **S26** after S23 (same functions of `store.ts`), before S24 (same `sendTaken`). **S27** after S24, before S13r, which measures the time of a copy.
- Order: S11m, S11r, S12r, S21, S22, S23, S26, S24, S27, S13r, S18, S19, S28, S20, S25, S14r, S16r, S17r (29). S14r depends on S11m, S26, S27 and S28, asks about them in Q1, Q4 to Q6, Q8, Q9 and Q11, and starts its own findings at F-TAS5-14.
- Floors raised, none lowered: asked again before each mail 11 to 13, the share mail 22 to 24, the send job 39 to 40 (S25 on), own shares 12 to 21, the shared page 13 to 17 (S18), 23 (S19), 25 (S28 on), back to the shared screen 10 to 11, the share form 18 to 24, screens.sharedGet 17 to 26, screens.sharedRevoke 9 to 11, TAS5 case 18 4 to 5, screen to page 16 to 26, the copy 20 to 23, the copy from end to end 12 to 14, new: a mail nobody answered for 7, screen.chart 9.

## Installing it

Two parts, each with files ready to copy and its commands: `install-1/COMMANDS.md` (S11m, the brief of S11r after the reading of `sharedGet`, four lines of the SPEC; when S11r is in phase `rescue`) and `install-2/COMMANDS.md` (everything else, when S11r is done and no step is open). Install 2 needs install 1; the form without S11m is gone. `guard.sh` says before each copy whether a file changed since the draft. `RUN.md` is no longer in the files: the session has written it anew since.
Why two: `replan` refuses an open step in phase `build`, and in a rescue every new step becomes a rescue child without a rescue of its own.

## The review of this draft (`plan-review-2.md`)

3 must, 7 should; all checked in the code, all applied, none rejected. The table is in `add/PLAN_REVIEW.add.md`.

## Checked

Played through on a clone without a remote, with S11r's work as it stood at 02:12 UTC and the phase set by hand: install 1 (six lines moved, `docs/DECISIONS.md` as in HEAD, `frozen.mjs` green after the replan, tree clean, S11m issued), then S11r's patch applied as its brief says; install 2 with S11m, without it, and with it when install 1 was left out. `validate`: 26, 28 and 27 steps, no error. All checks parse in bash. S26 and S27 are ordinary steps with a rescue of their own.
No test of a new step exists yet; no full verify and no database test was run.

## Third round: the briefs with screens and sharedGet (25 December 2026)

Sources: `screens-briefs.md` (3 must, 12 should), `sharedget-review.md` (F1 to F5, nine weak or missing tests). The table with every verdict is in `add/PLAN_REVIEW.add.md`. `tools/screens.py`, `screens_plan.py`, `r11.py`, `new_S19.md` and `new_S28.md` make the change; `apply.py` runs them.

- **Not built, with the reason:** S2 (ask again when an open page becomes visible): nothing new is shown and every new opening is refused at once, so it is comfort; F-TAS5-12, and the confirmation says only what is true.
- **Taken with a change:** M1, `screen` is compared by what it holds, else a parent that hands in a new object at each render gets a new command after an error and mails twice. M3, the words say "not certain": after no answer the share may well be taken back. S11, the bundle check asks Vite's manifest for `src/views/settings/shared.tsx`, not for a file name; tried on a small build and on three made reports (good: passes; in the shell and a foreign chunk `shared-…`: red).
- **F1:** D15 decides that dates, times and yes or no stay, and TAS10 pins it; so the clause is made exact (the check of S11r holds the new words) and the words of design section 6 are left behind on purpose, said in the CONTRACT line. **F2:** noted also in a preview, because a header must not open links without a trace. F3, F4: accepted with a line, F4 with a test.
- New for the keeper: F-TAS5-13 (all writes of the app wait for a connection and go out later).

Played through on a clone without a remote, on HEAD 1ce8dd955 with the open work of S11r and the phase set by hand: install 1 (26 steps valid, S11m issued, `frozen.mjs` green, tree clean, the parked patch applies as the brief says), then S11m and S11r set done by hand, install 2 (29 steps valid, S26 to S28 new, S12r issued, tree clean). All checks parse in bash; every step stands after what it depends on; no floor is lower than at a34c17c52. No test of a new step exists yet, and no full verify, database or browser test was run.

Fourth round (`plan-review-3.md`, 1 must, 5 should): all applied in both installs, none rejected; table in `add/PLAN_REVIEW.add.md`. Both installs were played through again in the same way.
