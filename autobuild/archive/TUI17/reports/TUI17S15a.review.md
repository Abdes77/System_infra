# TUI17S15a: review

Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).

Reviewed: `git show d43524989`, repaired on top of "wt: S08 review (local only)" in `/home/user/wt-c`. Nothing is committed.

Eleven faults found and repaired. None let one save write over another person's. The core held: what is sent is what is shown, `bindSchedule` sends its request, and nobody without the feature or the right gets the page or causes a read.

## Found and repaired

**Medium**

1. **Rules the server refuses were called "not known whether this was saved".** The server checks them by the contract's schema first and answers `BAD_REQUEST`, with the path as a list and a message in place of a code. The page only knew `VALIDATION`. This can happen when the browser knows a time zone the server does not. Such problems now stand at their fields.
2. **"Somebody else saved these settings" was said when nobody had.** It came when only the version had moved (a colleague pressed "Set up meetings"), or when the page's own unanswered save had arrived late. "Load the new values" would then have thrown away what was typed. At a conflict the page now reads the settings:
   - they are what was sent: it is saved;
   - they are what this page read or sent before: the save goes out once more, with the version just read;
   - anything else: a conflict, as before.
3. **A save pressed offline was held back and sent later, also after "Leave without saving".** Save, bind and "Load the new values" are now tried at once.
4. **Two presses at once sent two saves or two binds**, and the second save was then told as somebody else's.
5. **The keyboard was lost** in four places:
   - after a save from a time field (its row was drawn anew);
   - after choosing a time zone;
   - after "Stay" in the question on leaving;
   - after a refused "Set up meetings", whose button goes away.
6. **Enter in the time zone search, with nothing typed, chose `Africa/Abidjan`.** It now chooses nothing.

**Small**

7. `TENANT_LOCKED`, `NETWORK_NOT_ALLOWED` and `REFRESH_REQUIRED` now use the sentences that the review of S05 added.
8. A read that brings exactly what was typed no longer leaves the page "unsaved".
9. On a phone the times were cut off ("04:00 PN" for "04:00 PM"). They fit now.
10. On a phone the labels "Closed" and "No limit" were 14 to 20 px high. They are 44 px now.
11. The two buttons of the question on leaving were 36 px high on a phone. They are 44 px now.

## Tests

`scheduling.test.tsx` and `scheduling-model.test.ts` have 69 tests, 12 of them new; six older ones were extended and none was loosened. With the old source files 18 of the 69 fail. Repairs 9 to 11 are tested by their classes only, because the test DOM has no layout.

Faults planted one at a time, each caught and taken out again:

| Planted | Tests that failed |
| --- | --- |
| the plain `api.schedule.settings.bind()` | 7 |
| no guard against a second press | 2 |
| saves held back offline | 1 |
| typed values replaced by a read | 3 |
| "Copy to all weekdays" takes Saturday too | 1 |
| a conflict writes over the other save | 1 |
| the right not asked | 1 |

## Files changed

- `apps/client/src/views/settings/scheduling.tsx`
- `apps/client/src/views/settings/scheduling/`: `fields.tsx`, `hours.tsx`, `leave.tsx`, `model.ts`, `numbers.tsx`, `setup.tsx`, `zone.tsx`
- `apps/client/test/scheduling.test.tsx`, `apps/client/test/scheduling-model.test.ts`
- `docs/DECISIONS.md`: one line at the end

No frozen contract file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row. No catalog text was added.

## Looked at, no fault found

- **Hours:** they are sent as clock times with the zone's name, so a daylight-saving change is the server's work alone. The day ends at 23:59, the latest the schema allows; a span over midnight is refused at its field.
- **Rights:** feature `schedule.core` and grant `customize`, as the server asks. Main's part TSCH2 changed nothing in `schedule.settings.*`.
- **Callers:** `bindSchedule` has one caller. The only other procedure with one of the four names is `inbox.settings.bind`. `issuesOf`, `namesCause` and `refusalTextKey` are also used by the Calendly section, whose tests pass.
- **Chunk:** the page is a chunk of its own, 9.2 kB gzipped with S15b, and not in the entry chunk.
- **Layout in Chromium:** at 1280, 800, 390 and 320 px, and right-to-left at 1280 and 390 px, the page does not scroll sideways. Sizes are those of the brief, and "Save" stands above the bottom bar on the phone.

## Left as it is

- **Some time zones are not found by their present name.** In Chromium "Kolkata" and "Kyiv" match nothing; the list has `Asia/Calcutta`. The brief names the browser's own list as the source. A short list of renamed zones would solve it.
- **After a refused "Set up meetings" the button does not come back** until the page is opened again, also when the missing field was added meanwhile.
- **In a read-only workspace "Save" is offered and refused with a reason.** No settings page I searched hides its button there; the shell has a banner.

## For later steps (not changed)

- **S15b, `Calendly.tsx`:** the question "Disconnect Calendly?" has no trigger of its own either, so the keyboard should be lost after "Keep it", as in fault 5. Read, not tried. `onCloseAutoFocus` solves it, as in `zone.tsx`.
- **S15b, `Calendly.tsx`:** connect and disconnect are held back offline as in fault 3 (`networkMode: 'always'` is missing). Read, not tried.
- **Outgoing calendars** (`schedule.calendars.*`, new in main) have no screen on this page; no brief of this step asks for one.

## What I ran

- `pnpm vitest run --project browser apps/client/test packages/runtime/test/meetings packages/i18n`: 632 of 633 passed. The one failure is `page-data-builder.test.tsx`, "keeps the previous page visible until the builder and its draft are ready", which this step does not touch. The machine was loaded; run alone, the file passed twice, 11 of 11. The builder's report names the same file.
- `scheduling.test.tsx`, `scheduling-model.test.ts`, `scheduling-calendly.test.tsx`, `page-data-settings.test.tsx`, `page-data-chunks.test.tsx` and `packages/i18n`: 6 files, 134 tests passed.
- The two test files of this step against the old source and against seven planted faults (above).
- `pnpm typecheck`: 47 of 47 tasks. `pnpm lint`: exit 0. `pnpm check`: ok.
- A page of my own in Chromium, in the real shell frame with a fake server: layout, saving with Enter, two presses, conflict, refusal, offline, leaving, setting up, the time zone list. All servers and browsers I started are stopped.
- A production build of the client into my temporary folder, for the chunk.
- A small script that showed the form of oRPC's answer to refused rules.

## What I read

- The brief, `autobuild/reports/TUI17S15a.md`, `TUI17S15b.md`, `TUI17S05.review.md`, `TUI17S06.review.md`, `TUI17S08.review.md`; parts of `autobuild/SPEC.md`
- The step's diff; all files of `apps/client/src/views/settings/scheduling/` and `scheduling.tsx`; the step's tests; parts of `scheduling-calendly.test.tsx`
- `apps/client/src/{api.ts,page-chunk.tsx,page-data.ts}` and `connections.tsx` in part
- `packages/api-contract/src/{schemas/schedule.ts,contract/schedule.ts}` and `errors.ts` in part
- `packages/server/src/procedures/schedule.ts`, `packages/server/src/schedule/{settings,binding,slots}.ts`, `packages/server/src/middleware/stage.ts`, `errors.ts` in part, and `packages/server/test/procedures/schedule.test.ts` in part
- `packages/blocks/src/{inbox,meetings}/refusals.ts`, `packages/ui/src/layout/app-shell.tsx` in part, and the button, checkbox, dialog, input and label of `@erp/ui`

## Not checked

- `packages/api-contract` tests and every test that needs the database (the brief names the first; they do not run in the browser project). The full `pnpm verify`, K1, K2, the Playwright suites and `pnpm test:a11y`.
- `pnpm bundle:report`: the shell's size was not measured. No shell file changed in this review.
- A real screen reader, a real phone and its keyboard, Firefox and Safari, dark colours, the pack `vanyre`, the page against the real server.
- The free-time calculation of `@erp/scheduling` across daylight-saving changes; it is outside this step.

One empty file is left outside the worktree: `/x`, made by a mistake of mine in a shell command. Removing it was refused by the permission system; it can be deleted.
