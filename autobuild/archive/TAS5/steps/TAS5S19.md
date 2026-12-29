# TAS5S19 · The share form

## Outcome

A person who has a screen before them can share it: as a live link or as a fixed copy, with up to five addresses, a title and a note, and
reads before pressing what each of the two means. A press shares once or fails at once, never later by itself. The form is one component
that any part of the app can put beside a screen. The page of one's own shares, with take back, is the step after this one (TAS5S28).

## Where the form stands

The screens people will share are made by the assistant, and **no page of the app shows such a screen yet**: the panel, `/assistant` and the answers in it are track TAS7 (Q46.143 names "Share" beside a screen),
which waits for TAS1 and TAS3. So the form is built as a component of `@erp/runtime`, where TAS7 builds its parts, and is mounted today at the one place that holds a `ScreenDoc`: **the page `/shared/<id>`, for the owner of the share** (share it again, by mail or as a copy).
A colleague gets no "Share" there: a new share of theirs would go on working after the owner took the first one back. TAS7 adds one line where it draws a screen: `<ShareScreen screen={screen} />` beside `AnswerScreen`, not inside it. Build nothing of TAS7.

## What the form is made of (Blocks first, rule 17)

The parts of `@erp/ui` (`Dialog`, radios, fields, buttons), not a block. What it does is an operation of a module that asks for values, takes the screen in front of the person along and shows an answer (an address, or that nothing is known). For that the blocks have no piece yet: the action `runOperation` with asked values is TBLK3 of part 60 (`docs/design/part-60.md`), which is not in `main` c235e15c7. A `form` block writes records of a type and no more; one more setting would not make it send a screen, and a general block for it is TBLK3 itself. So it is coded, as rule 17 says for that case, and the report has the line
`NOT FROM BLOCKS: share form: it runs a module operation with asked values, which needs runOperation (TBLK3 of part 60)`.

## Read

- `packages/api-contract/src/contract/screens-shared.ts` (`share`), `SCREENS_SHARE_REFUSALS` in `packages/server/src/procedures/screens-shared.ts`, `shareAddresses` in `packages/server/src/share/addresses.ts` (what `emails.<n>` counts), the group `records` `share.error` in `packages/i18n/locales/en.json` (a text for each refusal, TAS5S10r)
- `packages/runtime/src/index.ts` (how `AnswerScreen` is exported lazy), the type `RuntimeApi` in `packages/runtime/src/data/RuntimeDataProvider.tsx` (changed again by main c235e15c7), `useRuntime` in `render/context.tsx`, `data/errors.ts`, `packages/runtime/test/render/helpers.tsx` (`mountApp`) and `packages/runtime/test/render/answer-screen.test.tsx` lines 60 to 200 (a stand-in that notes every call)
- `apps/client/src/views/shared-screen.tsx` (TAS5S18), `apps/client/src/views/settings/connections.tsx` (the forms in a `Dialog`: issues at their fields, `dir` of a field), `CopyButton` in `settings/email/common.tsx` (says whether it worked)
- for the look: `autobuild/designs/vanyre/mockups/BlockForm.dc.html` (form), `Components.dc.html` (badges, buttons, states)

## Owns

- `packages/runtime/src/share/ShareScreen.tsx`, `packages/runtime/src/share/form.ts` (new), `packages/runtime/test/share/share-screen.test.tsx` (new); in `packages/runtime/src/index.ts` the lazy export, in `RuntimeDataProvider.tsx` the member `screens` of `RuntimeApi`, nothing else there
- the title row of `apps/client/src/views/shared-screen.tsx`, new cases in `apps/client/test/shared-screen.test.tsx`
- `packages/i18n/locales/en.json` (group `sharing`) and `ar-XB.json` (`pnpm i18n:test-language`)

## Do not change

- The shell, the navigation and the tokens (`views/shell.tsx`, `packages/ui`): track TUI01. No page and no menu entry.
- The other members of `RuntimeApi`: the member for screens stands beside them. `askFor`, `sendOnce` and `followRefusals`, new there, are not for this form: `sendOnce` sends a write again by itself, and here only a person presses again.
- `AnswerScreen` and everything in `packages/runtime/src/render`; `packages/server`, `packages/api-contract`; the texts under `records` `share.error`; `e2e` (TAS5S20).

## Interfaces

```tsx
// @erp/runtime, lazy like AnswerScreen: a button and its dialog; draws nothing without both features or without api.screens.share
export const ShareScreen: ComponentType<{ screen: ScreenDoc; ownSharesHref?: string }>;
// RuntimeApi: screens?: Pick<ContractRouterClient<TenantContract>['screens'], 'share'>
```

**The form** (a `Dialog`; full width less its margin on a telephone, its content scrolls):

1. What: two radios, "Live link" (chosen first) and "Fixed copy (PDF)", each with its sentence. Link: "Only people of this workspace can open it. Each sees what they may see. They see your name and the title you give it here. The texts written on the screen are not in it, nor any part filtered by a number, an amount, a typed text or a chosen person; a date in a filter stays. It works for 90 days, and you can take it back." Copy: "A PDF with the figures of the moment it is made, of what you may export, and the texts of the screen. Amounts stand in their own currencies, not converted. Anybody you send it to can read it. It cannot be called back once it is sent."
2. For a link, how: "Get the address" (`to: 'link'`) or "Send by e-mail" (`to: 'email'`). A copy always goes by e-mail.
3. By e-mail: one field for the addresses, one a line or parted by commas or semicolons, up to 5, with the number left; a note (500). A title in every case (120), empty by default, its hint says that "Shared screen" stands there otherwise. **The title of the screen itself is never put in** (Q46.101).
4. "Share", "Cancel". What the browser can say itself (no address, a sixth, too long) is said at the field before anything is sent; whether an address is right is judged by the server alone.
5. `lang` is the language of the app, `timeZone` that of the browser. While it is sent both the button and Enter do nothing more.
   **`commandId`** from `newId()`: a new one each time the form is opened, after every answer that made a share, and as soon as a field, the language or the `screen` handed in changed (compared by what it holds: a parent may hand in a new object with the same content at every render); the same only for a further press in the same opening after an error or no answer, with nothing changed. The server answers a known command with the first share without comparing the screen or the texts, also when that share was taken back: an id used too long shows a dead link, or that of another screen, as a success.
   **Sent at once or failed at once:** `networkMode: 'always'` on the mutation. Main's two query clients do so by default since b0f3c081f; name it here all the same, because a press that is kept and sent later, after the dialog was closed, would share without a word. Nothing is sent later by itself. An answer that comes after the dialog was closed changes nothing in a form opened since.
6. An answer of `VALIDATION`: the text of `records:share.error.<path>.<code>`, `<path>` up to its first dot or number, at the field it names (`emails`, `note`, `kind`) and else above the buttons; a code without a text gives the general one. For `emails.<n>` the address the form sent at that place stands before the text, on the page only. After `share_no_export` or `share_unavailable` the link stays to be chosen.
   `FORBIDDEN`, `NOT_FOUND`, `TENANT_READ_ONLY` and any other answer of the server below 500: one general text; the input is kept. **No answer at all** (the network), **or a 5xx** (also of a proxy: the share may exist all the same; `endedWithoutAnswer` in `data/errors.ts` calls that an answer, so look at the status too): "It is not known whether this was shared. Press Share again without changing anything: nothing is sent twice." and, with `ownSharesHref`, "Or look at what you have shared first." with the link.
7. Done: for a link its whole address in a read-only field with "Copy" (which says whether it worked; without a clipboard the address is selected); by e-mail "The mails are being sent", never "sent". With `ownSharesHref` a link "What you have shared". Focus goes to that text.

The field for the addresses, the read-only address and an address in an error have `dir="ltr"`; the title and the note `dir="auto"`.
Closing the dialog drops everything typed; nothing of it is kept in the browser, put into the address or logged. Escape closes it, and the focus returns to the button.

**On `/shared/<id>`**, when `mine` and unless `screen` is null: `<ShareScreen key={shareId} screen={screen} />`. None in a read-only workspace (`me.stage` is `restricted`: `share` answers `TENANT_READ_ONLY` there although the features may stay on) and none in a support session (`me.support`: `mine` can be true there, and `share` is `FORBIDDEN`). `ownSharesHref` is handed in by TAS5S28, which builds the page behind it. The features come from `useBlockRuntime().features` of `@erp/blocks` (the runtime's own context has none).

## Done when

- `pnpm test packages/runtime/test/share` passes, with the real catalog and a stand-in that notes every call: `describe('the share form')`, at least 24 tests: the exact input for a link, a mailed link and a copy (a field not shown is not sent); no title of the screen in it; each of the two features off and a client without `screens`: nothing drawn; empty, five and six addresses, with commas and line breaks; each path of a refusal at its place, an unknown code; the third of four addresses refused: that one and no other is named; `share_no_export` and then a link; two quick presses give one call; the address and its copy, also without a clipboard; the words after a mail; opened, filled in, sent and closed by keyboard alone, focus back on the button; closed and opened again: empty; labels, descriptions and errors tied to their fields; `ownSharesHref` given and left out.
  The command: the same after an error, also when the parent hands in an equal screen as a new object; a new one after a change of a field and after another `screen`; shared, closed, opened and shared again with the same fields: two different ones.
  The network: `onlineManager.setOnline(false)` and a stand-in that rejects: one call at once and the text for no answer, which a refusal does not show; closed, then `setOnline(true)`: still one call; a stand-in that answers 503: the same text, and the same command at the next press.
  In `ar-XB`: the `dir` of the fields named above.
- `pnpm test apps/client/test/shared-screen.test.tsx`: new cases in `describe('the shared page')`: "Share" for the owner; none for a colleague, without a screen, in a read-only workspace, in a support session; from the address of one share to that of another with the form open: the form of the second is closed and empty (at least 23 in all).
- `pnpm bundle:report` says at most 350 kB for the shell, and `ShareScreen` is in a lazy file.
- `pnpm test packages/runtime/test/render packages/runtime/test/assistant apps/client/test packages/i18n/test` passes.
- The report has the lines `Rule 14:`, `Reuse:`, `Screens:` (parts and boards used), `NOT FROM BLOCKS:` (above) and `For TAS7:` (the line that mounts the form, and that a second screen at the same place gets a `key`).
- `pnpm verify` exits 0 (last section).

## Out of scope

- `/settings/shared`, take back and the link "What you have shared" on `/shared/<id>` (TAS5S28); the assistant's panel (TAS7), sharing an ordinary page of the app, "Keep as page" (TAS11), pages shown to named people (TUP4), the browser test (TAS5S20).

## Rules for this step

- Rules 4, 14, 15, 16 and 17 of `autobuild/RULES.md` hold; `Dialog`, `Badge` and the rest are in `@erp/ui`, so no package search is needed. No frozen file, no migration, no new dependency, no variable. No text outside the catalog; start and end, never left and right; colours by token classes. The badge `signal` is for things the AI made: do not use it here.
- Everything stays behind `assistant.share`, which is off and in no plan.
- The browser decides nothing about rights: it shows what the server answered. Never an address, a title, a note or a piece of a screen in a log line, an error text or the address of the page.
- A promise nobody waits for is a lint error in source files too (`noFloatingPromises`, since the merge of main b069e2035): await it, or write `void` with the reason.
- Each choice this brief leaves to you: one line `- TAS5S19: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); last one full `pnpm verify`. It takes 90 to 100 minutes (93 after the merge of main c235e15c7): in the background with the time limit of the call at 7200000 ms (its default stops at 30 minutes), output in a file, and do not stop it before 115. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone, then all of it again; neither file nor limit changes (since the merge of main b069e2035 it touches only its own tenants, so a failure there is no longer expected: name it in the report). The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/` or `apps/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
