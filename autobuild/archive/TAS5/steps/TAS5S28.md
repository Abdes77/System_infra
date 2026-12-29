# TAS5S28 · One's own shares, with take back

## Outcome

A person finds everything they shared on one page, sees whether the mails went out, and takes a share back. The page never says more than
the server answered: a take back that failed says so and can be tried again, and a mail that may be out is never called "not sent".

## What the page is made of (Blocks first, rule 17)

The parts the settings pages share (`PageFrame` of `views/settings/parts`, `Dialog`, `Badge` and buttons of `@erp/ui`), not blocks. As blocks it would be a `list` over a view of the module with an action on the row, and the pieces for that are TBLK2 (module views), TBLK3 (`runOperation`) and TBLK5 (`list` over a view, with row actions) of part 60 (`docs/design/part-60.md`), none of which is in `main` c235e15c7. Today's `list` reads records only. So it is coded, as rule 17 says for that case, and part 60 (TBLK12) turns it into a configured page later: keep the reading, the states and the take back apart from the drawing, so that they can go into a view and an operation. The report has the line
`NOT FROM BLOCKS: /settings/shared: a list over a module's data with row actions, which needs TBLK2, TBLK3 and TBLK5 of part 60`.

## Read

- `packages/api-contract/src/contract/screens-shared.ts` (`sharedList`, `sharedRevoke` and what the states mean); `publicState`, `shareWord` and `revokeShare` in `packages/server/src/share/store.ts` (`alreadySent` counts `sending` and `sent`, not `unconfirmed`)
- `apps/client/src/views/shared-screen.tsx` (TAS5S18, S19), `packages/runtime/src/share/ShareScreen.tsx` (its prop `ownSharesHref`), the group `sharing` in `packages/i18n/locales/en.json`
- `docs/HOWTO.md` "Add a screen to the shell", parts 1 and 3; `packages/server/src/procedures/voice.ts` (an entry in Settings for every member) with `packages/server/test/shell/entries.test.ts`, and `apps/client/src/screens/settings.voice.tsx` (its page); `page-chunk.tsx`, `page-data.ts` (`loadFresh`)
- as models in `apps/client/src/views/settings/`: `parts/PageFrame.tsx`, `staff-access.tsx` (an infinite query read by `loadData`), `device.tsx` (`refetchOnMount: false, retryOnMount: false`; `ownCache`), `scheduling.tsx` (a failed save says what is not known), the confirmations in `connections.tsx`, `CopyButton` in `email/common.tsx`; `apps/client/test/page-data-chunks.test.tsx` and `shell-of.ts`
- for the look: `autobuild/designs/vanyre/mockups/NavSettingsV2.dc.html` (a settings page), `Components.dc.html` (badges, buttons, states)

## Owns

- `apps/client/src/screens/settings.shared.tsx` and `apps/client/src/views/settings/shared.tsx` (new, together a chunk of their own), `apps/client/test/shared-list.test.tsx` (new); rows in `page-data-chunks.test.tsx` and `shell-of.ts` when those files ask for them; the comment at the top of `router.tsx` that lists the addresses
- in `packages/server/src/procedures/screens-shared.ts` the call of `registerShellEntries` and its import, nothing else; in `packages/server/test/shell/entries.test.ts` the new entry
- the title row of `apps/client/src/views/shared-screen.tsx`, new cases in `apps/client/test/shared-screen.test.tsx`
- `packages/i18n/locales/en.json` (group `sharing`) and `ar-XB.json` (`pnpm i18n:test-language`)

## Do not change

- The shell, the navigation and the tokens (`views/shell.tsx`, `packages/ui`): track TUI01. No route in `router.tsx`: the file name is the address.
- `packages/runtime` (the form takes `ownSharesHref` already), the rest of `packages/server` (no line of `screens-shared.ts` is changed or removed), `packages/api-contract`; the sign-in (`next-path.ts`, `views/login.tsx`, `views/root.tsx`); `e2e` (TAS5S20). A fault there goes under `For the chain session:`.

## Interfaces

**The entry** in Settings, registered where the module's procedures are: `{ key: 'shared', place: 'settings', labelKey: 'sharing:own.title', icon: 'share-2', opens: { route: '/settings/shared' }, feature: 'assistant.share', order: 99 }`, no `right`: every member has shares of their own. In `entries.test.ts` `assistant.share` joins `KEYS`, with the rows "only assistant.share" and "all but assistant.share", and `shared` stands between `voice` and `device` wherever it belongs; members without a grant now have two entries, `voice shared`. Every row that is there keeps its entries and their order and gains at most `shared`; the gate does not look at that, the reviewer reads this diff line by line.

**The page**: the file `screens/settings.shared.tsx` with `default`, `loadData` and `Pending`, as `settings.voice.tsx`. **No `access` and no `entry` export**: the page follows its own entry, so without the feature and on the app host `NotFound` stands there and `loadData` is not called. `screens.sharedList` a page at a time with "Show more", in the app's own query client. Asked once at a visit, by the loader; `staleTime` 0, `networkMode: 'always'`.

A list, newest first, as rows that wrap; no table that scrolls sideways on a telephone. Each row:

- the title (`dir="auto"`, plain text, breaking anywhere), "Link" or "Copy", when, until when;
- a `Badge` with the state in words, all eight of the contract. `rights_changed`: "Stopped, because your rights or the set-up of the workspace changed", never "not sent", because some addresses may have it; `not_sent` and `partly_sent` with at least one address `unconfirmed`: "Not confirmed for every address", never "Not sent", because that mail may be out;
- each address (`dir="ltr"`) with its state in words;
- for a link (`path` is there) in any state but `taken_back` and `expired` "Copy address" and "Open": a mailed link works as well while its mails are `sending`, and when they are `sent`, `partly_sent` or `not_sent`; `open` only says that no mail is to be told of.

**Asked again**, only while a share on the screen is `sending` and the page is visible: every 5 s when the newest such share is younger than 2 minutes, else every 60 s. Each round reads every page loaded so far, and a share can stay `sending` for a day. A failed round leaves the list as it stands and the next one comes; the error text is for a list that was never loaded, and "Show more" has its own.

`PageFrame` draws the four states. Empty: "You have not shared anything yet." with a sentence on how. Loading, error with "Try again", and for `FORBIDDEN` (a support session): "Shares are private to the person who made them."

**Take back**: on each share that has not ended (any state but `taken_back` and `expired`) a button whose name holds the title. A confirmation says, for a link, that from now on nobody can open it, also those who have the mail; for a copy, that a copy that went out cannot be called back (nothing of a link); for both, that mails not begun are not sent.

- `networkMode: 'always'` on the mutation (the default of the app's client since main b0f3c081f; name it here all the same): a press that waits for a connection without a word would leave the link working. While the call runs the button does nothing more.
- **The row changes only after an answer of the server, never before it.** Then it says "Taken back", and a status line says how many mails were out already (`alreadySent`, `_one` and `_other`; none at 0) and, when an address of the row is `unconfirmed`, "For some addresses it is not known whether the mail went out." Focus goes to the row.
- **Every read and write of the cache by the take back goes through `ownCache(queryClient)` of `@erp/runtime`, taken when the button is pressed** (`onMutate: () => ownCache(queryClient)`, then the third argument of `onSuccess` and `onError`, as in `settings/device.tsx`): `cancelQueries`, `setQueryData` and `invalidateQueries` of that object do nothing once somebody else is signed in at this browser. An answer that comes after that is not theirs (`docs/DECISIONS.md`, K4R2).
- **The list and the take back do not overtake each other:** a round of the list under way is cancelled (`cancelQueries`) before the row is changed, and the list is asked once more after the answer, because the addresses that waited are cancelled now. Without it a round begun before writes the old badge back, and nothing asks again.
- `NOT_FOUND` (gone meanwhile): the confirmation closes, the list is asked again.
- **Any other failure, no answer included:** the confirmation stays open and says in a `role="alert"` "It is not certain that this share was taken back. It may still work." with "Take back" to press again; for a copy "It is not certain that this was taken back. Mails not yet sent may still go out." Pressing again is safe: a second call answers the first time and writes nothing. A failure that arrives after the confirmation was closed is said in the status line of the page, in the same words.

**On `/shared/<id>`**, when `mine`: the link "What you have shared", also when `screen` is null and in a read-only workspace (taking back works there), but not in a support session (`me.support`), where the list is `FORBIDDEN`; and `ownSharesHref="/settings/shared"` on `ShareScreen`.

## Done when

- `pnpm test apps/client/test/shared-list.test.tsx` passes with the real catalog and a stand-in that notes every call: `describe('own shares')`, at least 22 tests: all eight states and four of an address; `not_sent` and `partly_sent` with an address `unconfirmed`: the badge says that not every address is confirmed, and nowhere "not sent" of that address; a second page; one call at a visit and one more at the next; with fake timers 5 s for a young share and 60 s for an old one, none when hidden and none afterwards; a failed round: the rows are still there and no error text; empty, loading, error, support session, feature off (no request); a mailed link that is `sent` can be copied and opened; in `ar-XB` the `dir` of title and address.
  Take back with 0, 1 and 2 mails out; `alreadySent` 0 with an address `unconfirmed`: that sentence; cancelled; `NOT_FOUND`; the confirmation names the share and, for a copy, no link. **A failure**: with a network error and with `FORBIDDEN` the confirmation is open, its text is there, the row is as before and nowhere "Taken back", and a second press succeeds; with `onlineManager.setOnline(false)` and a stand-in that rejects one call at once, closed, `setOnline(true)`: still one call; closed while the call runs, then an error: the text is on the page. A round of the list begun before and answered after the take back: the row says "Taken back", and the addresses are those of the round asked after it.
  Somebody else signed in: take back pressed, `['me']` of the app's own query client (`src/api.ts`, which follows its user) set to another user, the next one's `sharedList` is held open, then the answer of the take back comes: that read is not cancelled (its answer stands in the list) and `sharedList` was called once for the next one, not twice. With `NOT_FOUND` as the answer: the same. Tried by hand with `queryClient` in place of `ownCache(queryClient)` the case is red; say so in the report. As models `apps/client/test/another-user.test.ts` and in `members-roles.test.tsx` "a change that fails after somebody else signed in puts no listing of the first back".
- `pnpm test apps/client/test/shared-screen.test.tsx`: new cases in `describe('the shared page')`: the link for the owner, also with `screen: null` and in a read-only workspace; none for a colleague and in a support session (at least 25 in all).
- `pnpm bundle:report` says at most 350 kB for the shell, and `src/screens/settings.shared.tsx` is a lazy file of its own.
- `pnpm test apps/client/test packages/i18n/test packages/runtime/test/share` passes.
- `pnpm test packages/server/test/shell` passes (`describe('me.get shell')`, at least 36 tests: two features rows more than today's 34).
- The report has the lines `Rule 14:`, `Reuse:`, `Screens:` (parts and boards used) and `NOT FROM BLOCKS:` (above).
- `pnpm verify` exits 0 (last section).

## Out of scope

- A page that is already open somewhere when the share is taken back (F-TAS5-12), the words and the address of the notifications (TAS5S25), the browser test (TAS5S20).

## Rules for this step

- Rules 4, 14, 15, 16 and 17 of `autobuild/RULES.md` hold; `Dialog`, `Badge` and the rest are in `@erp/ui`, so no package search is needed. No frozen file, no migration, no new dependency, no variable. No text outside the catalog; start and end, never left and right; colours by token classes. The badge `signal` is for things the AI made: do not use it here.
- Everything stays behind `assistant.share`, which is off and in no plan.
- The browser decides nothing about rights: it shows what the server answered. Never an address, a title, a note or a piece of a screen in a log line, an error text or the address of the page.
- A promise nobody waits for is a lint error in source files too (`noFloatingPromises`, since the merge of main b069e2035): await it, or write `void` with the reason.
- Each choice this brief leaves to you: one line `- TAS5S28: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); last one full `pnpm verify`. It takes 90 to 100 minutes (93 after the merge of main c235e15c7): in the background with the time limit of the call at 7200000 ms (its default stops at 30 minutes), output in a file, and do not stop it before 115. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone, then all of it again; neither file nor limit changes (since the merge of main b069e2035 it touches only its own tenants, so a failure there is no longer expected: name it in the report). The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/` or `apps/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
