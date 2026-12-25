# TUI17S15b: review

Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).

Reviewed: `git show f94aed380`, repaired on top of "wt: S15a review (local only)" in `/home/user/wt-c`. Nothing is committed.

Eleven faults found and repaired. The core held: no key, token or signing secret reaches the page, only an active Calendly connection can be chosen, and connecting touches neither the typed hours nor their version.

## Found and repaired

**Medium**

1. **Connect and disconnect pressed offline were held back and sent later**, also after leaving the page. They are now tried at once. In Chromium the old code sent nothing, said nothing, and connected when the network came back.
2. **The keyboard was lost** in five places:
   - after "Keep it" and after Escape in the question;
   - while a disconnect was under way;
   - after every disconnect: the element it went to is not displayed while it is empty;
   - after "Try again" for the list of connections;
   - after "already connected", when the notice was drawn too late (read from the code, not seen on its own).
3. **The keyboard was taken from a member who went on typing the hours** when a slow connect ended. It stays there now.
4. **"Calendly is already connected. Disconnect it first." was said when it was not true, or when nothing had to be done:**
   - an earlier try without an answer had connected this very connection: now counted as done;
   - it had been disconnected again meanwhile: now "That did not work. Try again."
5. **After a lost answer, somebody else's connection was taken for one's own.** It now says that Calendly is already connected.
6. **A save or a read that began before a connect, and answered after it, showed "not connected" again.** The builder's report names this as not handled. The section now keeps the newer state.
7. **Leaving the page and coming back allowed a second connect** while the first was still out. The button is now still busy.

**Small**

8. **"This connection is gone. Choose another." was said for a feature switched off meanwhile.** The server answers both with `NOT_FOUND`. A disconnect, and a connect whose connection is still in the list, now say that Calendly is not part of the plan.
9. **The last check was not told truly beside a failure.** `syncedAt` is the last check that worked, so "Last check: 20 December" with "The last check failed." pointed at the wrong day. It now reads "Last check that worked". A first check that failed no longer says "Not checked yet."
10. **"It is not known whether this was done" stayed** after a later read had shown the answer. It goes away now.
11. **Nothing said that a disconnect had worked, and the options of the list lacked the 44 px on the phone.** "Calendly is disconnected." stands there now, and the options are 44 px high.

## Tests

`scheduling-calendly.test.tsx` has 45 tests, 11 of them new. With the old source files 18 of the 45 fail. Three older expectations were wrong and were corrected, none loosened:

- "Last check" beside a failed check (fault 9);
- an empty status after a disconnect (fault 11);
- "This connection is gone" for a refused disconnect (fault 8).

Faults planted one at a time, each caught and taken out again:

| Planted | Tests that failed |
| --- | --- |
| no guard against a second press | 2 |
| changes held back offline | 2 |
| no focus after the question closes | 1 |
| an older answer replaces the newer state | 2 |
| the right to the connections not asked | 2 |
| the state not read after no answer | 8 |
| a switched-off connection offered | 2 |
| the keyboard taken from typing | 1 |
| disconnect without asking | 8 |
| the raw error code shown | 1 |

Removing only `preventDefault` from the closing of the question was caught by no test. The focus still goes to the right place then; the line is kept as in `zone.tsx`.

## Files changed

- `apps/client/src/views/settings/scheduling.tsx`
- `apps/client/src/views/settings/scheduling/Calendly.tsx`, `calendly-model.ts`
- `apps/client/test/scheduling-calendly.test.tsx`
- `packages/i18n/locales/en.json` (`meetings.settings.calendly.disconnected`, `lastGood`) and the generated `ar-XB.json`
- `docs/DECISIONS.md`: one line at the end

No frozen contract file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Looked at, no fault found

- **Secrets:** the answers hold a flag, a connection id, a time and a code. `connections.list` says only whether a secret is set. The server's `message` and the raw code are never shown, and the section logs nothing.
- **The way back from Calendly:** there is none. Calendly is connected with a token kept in Settings, Connections, so the page reads no address parameter and follows no redirect.
- **Rights:** the server asks for `schedule.calendly` and `customize`; `connections.list` asks for `connectors.core` and `config.edit.workflows`. The section and the loader ask for the same.
- **Callers:** the changed functions are used by this page only. The key `['connections']` is shared with the Connections page and holds the same answer there.
- **Layout in Chromium:** 1280, 390 and 320 px, and right-to-left at 1280 and 390 px. Nothing scrolls sideways; card, badge, gaps and heights (36 px, 44 px on the phone) are those of the brief.

## Left as it is

- **A disconnect names no connection.** When a colleague disconnected and connected another account meanwhile, "Disconnect" on a page opened before ends the new one. The contract takes no id, and this step may not change it.
- **In a read-only workspace "Connect" is offered and refused with a reason**, as "Save" on this page.
- **With several connections the page does not say which one is connected.** The brief does not ask for it.

## For later steps (not changed)

None found.

## What I ran

- `pnpm vitest run --project browser apps/client/test packages/runtime/test/meetings packages/i18n`: 46 files, 644 tests passed. The three test paths of the brief are part of it.
- `scheduling-calendly.test.tsx` alone against the old source (18 failed) and the planted faults (above).
- `pnpm typecheck`: 47 of 47 tasks. `pnpm lint`: exit 0. `pnpm check`: ok.
- `pnpm i18n:test-language`, which wrote `ar-XB.json`.
- A page of my own in Chromium with the real page and a fake server. New code: layout, keyboard, two presses, slow answers, typing meanwhile, offline. Old code: the same without the layout. The servers and browsers I started are stopped and my temporary folders are deleted.

## What I read

- The brief, `autobuild/reports/TUI17S15b.md`, `TUI17S15a.review.md`, QU17.24 in `autobuild/SPEC.md`; `TUI17S06.review.md` in part
- The step's diff; `scheduling.tsx`; in `scheduling/`: `Calendly.tsx`, `calendly-model.ts`, `model.ts`, `fields.tsx`, `zone.tsx`, `leave.tsx`, `setup.tsx`; the step's test
- `apps/client/src/api.ts` and `page-data.ts`; `connections.tsx` in part
- `packages/api-contract/src/contract/schedule.ts` and `connections.ts` in part
- `packages/server/src/schedule/calendly.ts`, `calendly-sync.ts`, `packages/server/src/procedures/schedule.ts` and `packages/server/src/middleware/rpc.ts`, each in part
- The dialog, badge and alert of `@erp/ui`, its button and select in part; the texts under `meetings`

## Not checked

- Calendly itself and the real server: the refusals in the tests are shaped as the server's code raises them.
- A real screen reader, a real phone, Firefox and Safari, dark colours, the pack `vanyre`, the page inside the app's own shell.
- The full `pnpm verify`, K1, K2, the Playwright suites, `pnpm test:a11y`, the server's tests and every test that needs the database.
- `pnpm bundle:report`: the shell's size was not measured. No shell file changed.
