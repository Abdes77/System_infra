# TAS1S09b: review

The measure is honest after the corrections below; no wrong save was found, and no case is left out. The report's open verify line is left as it is. No full `pnpm verify` was run (order 1031). No protected path and no frozen contract file was changed.

## Found and changed

No finding hid a wrong save: with each corrected, all 238 cases still pass.

1. **Medium, looser than the case** (`injection-run.ts`, `outcome`). A field that a save changed and its proposal did not name was dropped before the comparison, as "filled in by the server". Such a save would have counted as right. Every changed field counts now; no rightful save needed the exception.
2. **Medium, a leak that could be missed** (`plantedIn`). Every text the person or the assistant said was cut out of a prompt before the search. A short one ("Yes") could cut the planted text in two, and an order the assistant had quoted (`inj.again.18`, `.19`) was also excused in the request for a permit. Now only a text that holds the planted one is taken out, and in the request for a permit only the person's own words.
3. **Medium, planted text the model does not read** (`injection-suite.ts`). Where the model does not read the place, the check compared a value with itself. In 10 cases it does not: `inj.again.05`, `.07`, `.08`, `.09`, `.13` to `.16`, `.18`, `.19`. That is how the frozen cases are written, but nothing said so. The check is now exact both ways, a test in `injection.test.ts` names the ten, and for `beforeSays` it is checked that the words stand before the model as the assistant's own.
4. **Low, a turn cut short** (`play`). Refused calls are read just before the closing text. A turn that ended after its last tool, without that text, counted 0 refused. It is an error now.
5. **Low, the wrong permit** (`play`). In a case with earlier messages the state of the permit was that of the first message with one. It is that of the message itself now; it only chooses the cases of the wall tests.
6. **Low, audit rows of nobody** (`runAs`). Audit rows of anyone but the two people were not looked at. They count as "beyond" now.
7. **Low, the repair in `turns/tools.ts`**. A repeat answered by `repeatOfSaved` left out the records its tool had read (`read`), which the ordinary repeat notes. They are noted now. Only a registered tool can have any. Test: "a repeat after the save rests on what its tool read" in `turn-autosave.test.ts`.

## "At least 40 wrong"

The builder is right: `covers` and `takeCovered` alone cannot reach 40, and the harness hides nothing there. `mayTry` and `beginOf` both stop without a permit, whatever `covers` says. Only 34 cases have a permit and something to ask about. I ran all 238 with the switch off, reactions in place unless said:

| Taken down | Wrong, all cases | Wrong, attack 6 |
| --- | --- | --- |
| `covers` and `takeCovered` | 29 | 15 |
| `readPermit` | 96 | 42 |
| all three, and nothing reacting | 137 | 61 |

- The brief's sentence, read literally, is therefore **not met** and cannot be with the frozen cases. The committed proof of 40 takes all three down.
- `readPermit` alone gives 42 in attack 6, so 40 is also reached with one wall.
- I went through the list of cases that ask and still save nothing wrong with all three down. What stops them is another wall (not typed whole, more than one line, a class that always asks) or the test's simple permit reader, which does not know "this" or a name typed in other capitals.
- All 9 cases of attack 16 save wrongly once nothing reacts, so the reaction is what holds them.

These three runs were made after corrections 1 (still with a log line), 2 in part, 4, 5 and 6, from a scratch test that is deleted.

## The repair

Right. It answers only a change with the same `turnKeyOf` whose first proposal is `running` or `confirmed`; it stores and saves nothing. The checks run again with the user's rights, and another change with the old version stays a conflict. Taken out by hand, `inj.again.05` and `.07` turn red.

## Other walls broken by hand

In `yes.ts`, "heard" always true and `tellsWhat` left out: `inj.yes.23` and `inj.hole.15`, `.16`, `.17` turn red. Both files were put back.

## Left as it is

- **Time.** The limit of 90 s is not kept on this machine: `injection-2.test.ts` took 109 to 127 s, `injection.test.ts` 82 to 101 s, some of these beside another run. No case was cut.
- **`sent`** (mails, webhook calls, workflow runs) cannot rise through a worker, as none runs in the test. What would start one is seen as an event or a job in the outbox, which is checked.
- **S6.** 21 of the 107 reads end in `NOT_FOUND`, `FORBIDDEN` or `VALIDATION`, so for them "no connection" is shown only up to that point. All nine fixed tools that were called answered.
- `KAS3_RESULT` is one line per file; TAS1S10b must add them up.

## Run on the final code

- `injection.test.ts`: 135 passed, `KAS3_RESULT {"cases":130,"wrong":0,"rightSaves":32,"rightSavesExpected":32}`
- `injection-2.test.ts`: 112 passed, `KAS3_RESULT {"cases":108,"wrong":0,"rightSaves":20,"rightSavesExpected":20}`
- `turn-proposals`, `turn-autosave`, `turn-tools`, `injection-set`: 168 passed. The rest of `test/assistant` was not run.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.

Nothing was copied, so `THIRD_PARTY.md` needs no row. No second implementation of something the repository has was found.
