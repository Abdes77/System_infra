STATUS: DONE

Rows built: none
Verify: exit 0 in 2936 s
Shell gzip: before 320.80 kB, after 320.30 kB (limit 320.62, target <= 320.3)

The faults the look back found in the setup forms are repaired, the thin tests are filled in, and the first load is back under its limit. `IS` = `apps/client/src/views/settings/inbox-setup`. The full verify was one run, with no rerun.

## 1. Repairs

Before the repairs the new tests ran against the old code: 28 failed, 299 passed. After the repairs all passed.

- **AI settings that could not be read** (`IS/ai/ai-page.tsx`): "Save" asks first and says that everything stored is replaced by what the page shows. It stays possible, and a refused save asks again on the next press. Tests: `ai-page.test.tsx`, "stored settings that cannot be read".
- **Instagram on a chosen connection** (`IS/meta/MetaForm.tsx`, `replacedIds` in `meta-flow.ts`): before "Add" it names the connection and the ids that are replaced for every channel that uses it, and says that they stay replaced if the account is refused. It asks nothing about a locked id, on a new connection, or for Messenger. Tests: `meta-form.test.tsx`, "Instagram on a chosen connection".
- **Nothing changed, nothing sent** (mailbox, website chat, test channel, Meta edit): the form closes as after a save. "Changed" is judged against what is stored now, so a typed secret, or an older value left in a field after a conflict, is still sent. The website chat sends `settings` only when the sites or the greeting changed.
- **"New secret"** of the test channel says why it is off while a conflict is being read or could not be read.

The two new questions and the leave question of the AI page share the new `IS/parts/question.tsx`.

## 2. Thin tests: planted faults

One at a time, each taken out again; `IS` was compared with a copy afterwards and was the same.

| Form | Planted | Caught at first | Missed, now caught | Left |
|---|---|---|---|---|
| Channel list | 15 | 7 | 8 | 0 |
| Mailbox | 13 | 10 | 3 | 0 |
| Test channel | 16 | 8 | 6 | 2, no difference to see |
| Meta forms | 15 | 8 | 7 | 0 |

- **Meta, counted fairly:** some tests were added while that run was going. Three of its eight (spaces round the account id, spaces round the token, WhatsApp reading the connections) were caught only by those, and a fourth (old version after a conflict) only by a test of the repair. The older tests caught 4 of 15.
- **The two left change nothing a person or the server can notice.** "Done" without its own way out reaches the "nothing changed" close; the 60-second timer not cleared by hand is cleared by the effect's cleanup.
- **No further real fault** was found in the forms this way.

**What was planted:**
- Channel list: a paused channel that cannot be switched off, the new state not written into the list, the last answer or the message above the list kept, no new reading on `feature_off`, the remove question closing during the removal or opening beside another action, a failure not drawn as one, and others.
- Mailbox: spaces sent, unknown members lost, a dropped password still sent, the port open in a read-only workspace, and others.
- Test channel: spaces in the label, text typed meanwhile lost, a hidden conversation field waited for, an old version on resume, no word for an unknown author, an old failure kept, and others.
- Meta forms: token kept on another connection, typed ids lost, paused or foreign connections offered, a vanished connection still held, a removed one called "left", and others.

**Tests written:** 48 new test blocks in the existing files (channel list 5, mailbox 8, test channel 10, Meta 13 and 2, website chat 3, AI page 7), these numbers including the repairs' tests, and the new `forms-as-stored.test.tsx` (21 tests). `apps/client/test/inbox-setup` and `packages/i18n` went from 795 to 874 tests.

**Own faults in what this step built:** 24 planted, 20 caught at first, all 24 after more tests.
- AI question: saves without asking; asks before the page's own check; stays when the settings can be read; stays open after yes*.
- Shared question: focus not given back; focus lost when nothing held it*; Escape does not close*.
- Nothing changed: a typed password ignored; mailbox, test channel* and Meta compared with what they opened with; a chat rename taken for no change; chat settings always sent; only the greeting counted; only the sites counted.
- "New secret": off without a reason; off only while reading.
- Meta question: names a locked id; asks for Messenger; asks for an id that cannot be one; comes back by itself.
- First load: pending page without its role; `pages.ts` opens the wrong page; the inbox bound by a name the client swallows.

`*` = missed at first.

## 3. First load

| What | Gave, about |
|---|---|
| Classes the app already has instead of near twins, one-off values and repeated variants | 235 to 260 B |
| The three pages reached through the new `IS/pages.ts`, so their preload lists leave the entry | 150 B |
| `bindInbox` moved to `IS/parts/bind-inbox.ts` | 40 B |

- The rest is the drawer's foot without `SheetFooter`, and smaller paddings. The repairs are inside the "after" number. In bytes: 320,801 before, 320,298 after.
- Price of `pages.ts`: one small extra request (0.81 kB) on the first visit of a setup page.
- `SetupPending` was left as it is: a simpler version saved nothing.
- `apps/client/test/reserved-client-names.test.ts` names the new path of `bindInbox`.

**In a real browser** (temporary spec with faked inbox answers, since removed): Channels with its drawers, dialogs, console and templates, all seven AI tabs and Knowledge, at 1280 and 390 px. Old and new screenshots were compared by program, and the pages that differed most by eye.
- No sideways overflow, and no field takes the focus behind the save bar.
- After an untouched save and after each question the focus goes back where it was.
- The AI question and Knowledge were also opened in the right-to-left test language at 390 px; the question is centred and fits.
- **What moved:** 4 px at the head of the drawers and in the list chips; 8 px per row of the channels under "On and off" and between the sections of "Opening hours". Touch sizes, focus rings and colours are the same.
- The browser showed a long connection name running under the close button of the question, so the name now stands in the text and not in the title.

## Forms (board order 330)

`forms-as-stored.test.tsx` checks what the forms send against the contract's input schemas and the server's own schemas and defaults. It uses no database.
1. A new mailbox, website chat, test channel and Meta channel with only what is required equals what the server makes without the form.
2. An untouched save of an existing record sends nothing. In the AI settings "Save" stays off, and one switch changes that switch only.
3. The website's sites, the mailbox's servers and ports, and the AI limits: missing or empty is never read as "no limit".

## Defects:

Server side, known from `autobuild/specs/TUI18/FORMS_LOOKBACK.md`, not repaired here:
- `packages/server/src/inbox/ai/settings.ts`: one member that does not parse makes every AI setting read as its default. The audit row of the save after it (`packages/server/src/procedures/inbox.ts`) says nothing changed.
- Instagram: the connection's ids are stored before the account is proven, and stay when it is refused. The page now says so; it cannot put them back, because the server does not tell it the old ids.
- `packages/server/src/inbox/email/config.ts`: a stored member this version does not know is deleted when a mailbox is saved with any change.
- `packages/server/src/inbox/widget/connection.ts`: such a member refuses a website chat's save when the sites or the greeting change. A rename now works.
- `packages/server/src/inbox/channels/store.ts`: an update that changes nothing still raises the version and writes an audit row. The forms no longer send one.

## Notes

- **Checks:** `pnpm typecheck`, `pnpm lint` and `node tools/verify.mjs --only check` 0; the test language regenerated without a difference; `pnpm bundle:report` 320.3 kB.
- **Existing tests changed:** the untouched-save tests of the mailbox and the website chat now change the name first, because an untouched save sends nothing. One website chat test that expected a rename to send all settings now expects none. The leave test of the AI page finds its button by `data-action`.
- **Searched (RULES 14):** `Question` is the AI page's own leave dialog, taken out of that page and shared. Only afterwards were `packages/ui`, `packages/blocks` and `apps/client/src` searched for an `AlertDialog` or `ConfirmDialog`; there is none. No dependency was added.
- **No lasting browser test:** `e2e` is outside this step.
- Choices are in `docs/DECISIONS.md` under `TUI18S12A`. `autobuild/state.json` was already changed before this step began and was not touched.

Skipped: none.
