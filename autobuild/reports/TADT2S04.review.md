# Review of TADT2S04

`TTK` is `packages/server/test/advertising/platforms/tiktok`. TikTok's pages were read again on 24 December 2026 (docs 1739052936772610,
1739053563877378, 1771101303285761, 1771100965992450, 1780896521680898, 1861366342223874, 1820826387779586).

## Found and mended

Each has a new test in `TTK/speaker-leads.test.ts`; all 11 new cases fail on the code as it was handed over.

1. **High: speakers shared their state.** `createTiktokSpeaker(world)` without parts used the module's one `PARTS`, so two simulated platforms shared
   tasks, the region asked first, counts and the memory against doubles: an event sent at one was not counted at the other. Parts are now made anew
   for each speaker (`newParts()` in `TTK/speaker.ts`; `PARTS` stays, for checks that walk over the parts).
2. **High: a result could be lost without a word.** When the simulated platform refused an event with a code that is not TikTok's, or said nothing of
   it, the answer was success and the event was counted. This now stops the test. When it refused some events with a code of TikTok, the whole request
   was answered as refused, though the others had been taken; now 20001 is answered and only the taken ones count.
3. **Medium: a file expired from the wrong moment.** TikTok counts the 10 minutes from when the file was generated; the speaker counted from when the
   task was made, so a task that ran longer could never give its file. It now counts from the earliest moment the file may have been written: the task
   made, or its last `RUNNING`.
4. **Medium: an answer could be lost.** Of two questions with one name only the last answer was written. Each now
   has its column.
5. **Medium: a lead of another form passed.** The wire gives each row the form it asked for, so a platform that listed a wrong form went unseen. The
   speaker now stops on it.
6. **Medium: plain identifiers let through.** `to=a%40example.com` and `won +46 70 123 45 67` as an event's key were accepted. Both are refused.
7. **Low: kinder than TikTok.** A currency outside TikTok's list and an event set's name of more than 40 characters, or of spaces only, were accepted;
   a page of forms ignored the `page_size` asked for; the event name `constructor` was heard as a kind. All mended.
8. **Trivial:** an unused helper (`spread`) in the test file is gone.

## Looked at and left

- Losing or doubling a lead over the three files: each region failing, empty, late, or asked in another order gives every lead once or an error.
- The key against doubles (event set, event, `event_id`; 48 hours from the first) is what doc 1771100965992450 says.
- `lost` is taken for a CRM set, against the brief's "`lost` results are not sent": the wire's recorded request sends one. The deviation is right.
- The changed count in `TTK/speaker-change.test.ts` is not weaker: the five new operations are checked in `TTK/speaker-leads.test.ts`.
- The six broken speakers are each found by their own problem. No code was copied; no frozen contract file changed.
- The builder's report says 137 tests for the three files. The code as handed over has 162, all passing; the number in the report is wrong.

## For later steps

The briefs of TADT2S02 and TADT2S13 name one line in `PARTS`: that line now goes into `newParts()` in `TTK/speaker.ts`, just above it.

## Checks

- `node autobuild/steps/tadt2-checks.mjs tests` over `speaker-leads.test.ts`, `speaker.test.ts` and `speaker-change.test.ts`: 173 passed.
- `tadt2-checks.mjs free`, `types`, `contract`, `scope TADT2S04`: ok. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- The full `pnpm verify` was not run: contract section 1 forbids it to a reviewer. So the builder's full run does not cover the changes below.

Changed after the full run: packages/server/test/advertising/platforms/tiktok/speaker.ts, packages/server/test/advertising/platforms/tiktok/speaker-leads.ts, packages/server/test/advertising/platforms/tiktok/speaker-results.ts, packages/server/test/advertising/platforms/tiktok/lead-file.ts, packages/server/test/advertising/platforms/tiktok/speaker-leads.test.ts, docs/DECISIONS.md
