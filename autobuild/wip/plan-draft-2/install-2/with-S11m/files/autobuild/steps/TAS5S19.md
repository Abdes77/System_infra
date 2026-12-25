# TAS5S19 · The share form, and one's own shares with take back

## Outcome

A person who has a screen before them can share it: as a live link or as a fixed copy, with up to five addresses, a title and a note, and
reads before pressing what each of the two means. They find everything they shared on one page, see whether the mails went out, and take
a share back. The form is one component that any part of the app can put beside a screen.

## Where the form stands

The screens people will share are made by the assistant, and **no page of the app shows such a screen yet**: the panel, `/assistant` and the answers in it are track TAS7 (Q46.143 names "Share" beside a screen),
which waits for TAS1 and TAS3. So the form is built as a component of `@erp/runtime`, where TAS7 builds its parts, and is mounted today at the one place that holds a `ScreenDoc`: **the page `/shared/<id>`, for the owner of the share** (share it again, by mail or as a copy).
A colleague gets no "Share" there: a new share of theirs would go on working after the owner took the first one back. TAS7 adds one line where it draws a screen: `<ShareScreen screen={screen} />` beside `AnswerScreen`, not inside it. Build nothing of TAS7.

## Read

- `packages/api-contract/src/contract/screens-shared.ts` (all four procedures and what their states mean), `SCREENS_SHARE_REFUSALS` in `packages/server/src/procedures/screens-shared.ts`, the group `records` `share.error` in `packages/i18n/locales/en.json` (a text for each refusal, TAS5S10r)
- `packages/runtime/src/index.ts` (how `AnswerScreen` is exported lazy), `RuntimeApi` in `packages/runtime/src/data/RuntimeDataProvider.tsx`, `useRuntime` in `render/context.tsx`, `data/errors.ts`, `packages/runtime/test/render/helpers.tsx` (`mountApp`) and `packages/runtime/test/render/answer-screen.test.tsx` lines 60 to 200 (a stand-in that notes every call)
- `apps/client/src/views/shared-screen.tsx` (TAS5S18), `apps/client/src/views/settings/connections.tsx` lines 330 to 700 (a form in a `Dialog`, issues at their fields, `useInfiniteQuery`, a confirmation), `settings/email/common.tsx` lines 60 to 100 (a copy button that says whether it worked)
- for the look: `autobuild/designs/vanyre/mockups/BlockForm.dc.html` (form), `NavSettingsV2.dc.html` (a settings page), `Components.dc.html` (badges, buttons, states)

## Owns

- `packages/runtime/src/share/ShareScreen.tsx`, `packages/runtime/src/share/form.ts` (new), `packages/runtime/test/share/share-screen.test.tsx` (new); in `packages/runtime/src/index.ts` the lazy export, in `RuntimeDataProvider.tsx` the member `screens` of `RuntimeApi`, nothing else there
- `apps/client/src/views/settings/shared.tsx` (new, a chunk of its own), its route in `apps/client/src/router.tsx`, the title row of `apps/client/src/views/shared-screen.tsx`, `apps/client/test/shared-list.test.tsx` (new), new cases in `apps/client/test/shared-screen.test.tsx`
- `packages/i18n/locales/en.json` (group `sharing`) and `ar-XB.json` (`pnpm i18n:test-language`)

## Do not change

- The shell, the navigation and the tokens (`views/shell.tsx`, `packages/ui`): track TUI01. **No menu entry**; the page is reached from the form and from `/shared/<id>`, and the entry is asked from TUI01 on the board by the track session.
- `RuntimeApi.ai`, which main b069e2035 widened (`actionConfirm`, `actionDismiss`): the member for screens stands beside it.
- `AnswerScreen` and everything in `packages/runtime/src/render`; `packages/server`, `packages/api-contract`; the texts under `records` `share.error`; `e2e` (TAS5S20).

## Interfaces

```tsx
// @erp/runtime, lazy like AnswerScreen: a button and its dialog; draws nothing without both features or without api.screens.share
export const ShareScreen: ComponentType<{ screen: ScreenDoc; ownSharesHref?: string }>;
// RuntimeApi: screens?: Pick<ContractRouterClient<TenantContract>['screens'], 'share'>
```

**The form** (a `Dialog`; full width less its margin on a telephone, its content scrolls):

1. What: two radios, "Live link" (chosen first) and "Fixed copy (PDF)", each with its sentence. Link: "Only people of this workspace can open it. Each sees what they may see. They see your name and the title you give it here. The texts written on the screen are not in it, nor any part filtered by a number, an amount or a typed text. It works for 90 days, and you can take it back." Copy: "A PDF with the figures of the moment it is made, of what you may export, and the texts of the screen. Anybody you send it to can read it. It cannot be called back once it is sent."
2. For a link, how: "Get the address" (`to: 'link'`) or "Send by e-mail" (`to: 'email'`). A copy always goes by e-mail.
3. By e-mail: one field for the addresses, one a line or parted by commas or semicolons, up to 5, with the number left; a note (500). A title in every case (120), empty by default, its hint says that "Shared screen" stands there otherwise. **The title of the screen itself is never put in** (Q46.101).
4. "Share", "Cancel". What the browser can say itself (no address, a sixth, too long) is said at the field before anything is sent; whether an address is right is judged by the server alone.
5. `lang` is the language of the app, `timeZone` that of the browser. `commandId` from `newId()`: the same for a second press with nothing changed after an error or no answer, a new one as soon as any field changed. While it is sent both the button and Enter do nothing more.
6. An answer of `VALIDATION`: the text of `records:share.error.<path>.<code>`, `<path>` up to its first dot or number, at the field it names (`emails`, `note`, `kind`) and else above the buttons; a code without a text gives the general one. After `share_no_export` or `share_unavailable` the link stays to be chosen. `FORBIDDEN`, `NOT_FOUND`, `TENANT_READ_ONLY` and anything else: one general text; the input is kept.
7. Done: for a link its whole address in a read-only field with "Copy" (which says whether it worked; without a clipboard the address is selected); by e-mail "The mails are being sent", never "sent". With `ownSharesHref` a link "What you have shared". Focus goes to that text.

Closing the dialog drops everything typed; nothing of it is kept in the browser, put into the address or logged. Escape closes it, and the focus returns to the button.

**One's own shares**: route `/settings/shared`, for every member with the feature (no grant), `NotFound` without it or on the app host. `screens.sharedList` a page at a time with "Show more". A list, newest first, as rows that wrap; no table that scrolls sideways on a telephone. Each: title, "Link" or "Copy", when, until when, a `Badge` with the state in words (all eight of the contract; `rights_changed`: "Stopped, because your rights or the set-up of the workspace changed", never "not sent", because some addresses may have it; `not_sent` and `partly_sent` with at least one address `unconfirmed`: "Not confirmed for every address", never "Not sent", because that mail may be out), each address with its state in words; for a link (`path` is there) in any state but `taken_back` and `expired` "Copy address" and "Open": a mailed link works as well while its mails are `sending`, and when they are `sent`, `partly_sent` or `not_sent`; `open` only says that no mail is to be told of.
While a share on the screen is `sending` the list is asked again every 5 s, and only while the page is visible. Empty: "You have not shared anything yet." with a sentence on how. Loading, error with "Try again", and for `FORBIDDEN` (a support session): "Shares are private to the person who made them."

**Take back**: on each share that has not ended, a button whose name holds the title; a confirmation says, for a link, that it stops working at once, also for those who have the mail; for a copy, that a copy that went out cannot be called back (nothing of a link); for both, that mails not begun are not sent. "Not ended" is any state but `taken_back` and `expired`. Afterwards the row says "Taken back" and a status line says how many mails were out already (`alreadySent`, `_one` and `_other`; none at 0). `NOT_FOUND` (gone meanwhile): the list is asked again. Focus goes to the row.

On `/shared/<id>`, when `mine`: the link "What you have shared", and, unless `screen` is null, `<ShareScreen screen={screen} ownSharesHref="/settings/shared" />`. The features come from `useBlockRuntime().features` of `@erp/blocks` (the runtime's own context has none).

## Done when

- `pnpm test packages/runtime/test/share` passes, with the real catalog and a stand-in that notes every call: `describe('the share form')`, at least 18 tests: the exact input for a link, a mailed link and a copy (a field not shown is not sent); no title of the screen in it; each of the two features off and a client without `screens`: nothing drawn; empty, five and six addresses, with commas and line breaks; each path of a refusal at its place, an unknown code; `share_no_export` and then a link; the same command after an error, a new one after a change; two quick presses give one call; the address and its copy, also without a clipboard; the words after a mail; opened, filled in, sent and closed by keyboard alone, focus back on the button; closed and opened again: empty; labels, descriptions and errors tied to their fields.
- `pnpm test apps/client/test/shared-list.test.tsx` passes: `describe('own shares')`, at least 13 tests: all eight states and four of an address; `not_sent` and `partly_sent` with an address `unconfirmed`: the badge says that not every address is confirmed, and nowhere "not sent" of that address; a second page; asked again while `sending`, not when hidden and not afterwards; empty, loading, error, support session, feature off (no request); take back with 0, 1 and 2 mails out, cancelled, `NOT_FOUND`; the confirmation names the share and, for a copy, no link; a mailed link that is `sent` can be copied and opened. New cases in `describe('the shared page')`: "Share" for the owner, none for a colleague, none without a screen (at least 16 in all).
- `pnpm bundle:report` says at most 350 kB for the shell, and `ShareScreen` and both pages are in lazy files.
- `pnpm test packages/runtime/test/render packages/runtime/test/assistant apps/client/test packages/i18n/test` passes.
- The report has the lines `Rule 14:`, `Reuse:`, `Screens:` (parts and boards used), `For TAS7:` (the line that mounts the form) and `For TUI01:` (the menu entry: address `/settings/shared`, text `sharing:own.title`, feature `assistant.share`, no grant).
- `pnpm verify` exits 0 (last section).

## Out of scope

- The assistant's panel (TAS7), sharing an ordinary page of the app, "Keep as page" (TAS11), pages shown to named people (TUP4), the browser test (TAS5S20).

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold; `Dialog`, `Badge` and the rest are in `@erp/ui`, so no package search is needed. No frozen file, no migration, no new dependency, no variable. No text outside the catalog; start and end, never left and right; colours by token classes. The badge `signal` is for things the AI made: do not use it here.
- Everything stays behind `assistant.share`, which is off and in no plan.
- The browser decides nothing about rights: it shows what the server answered. Never an address, a title, a note or a piece of a screen in a log line, an error text or the address of the page.
- A promise nobody waits for is a lint error in source files too (`noFloatingPromises`, since the merge of main b069e2035): await it, or write `void` with the reason.
- Each choice this brief leaves to you: one line `- TAS5S19: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); last one full `pnpm verify`. It takes 40 to 50 minutes: in the background, output in a file, and do not stop it before 60. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone, then all of it again; neither file nor limit changes (since the merge of main b069e2035 it touches only its own tenants, so a failure there is no longer expected: name it in the report). The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/` or `apps/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
