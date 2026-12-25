# TAS5S24 · The words of the mail: whose headline it is

## Outcome

A stranger who gets a mail from us can tell our words from the sender's. The headline is always ours; the title the sender typed stands quoted under
the sender's name, like the note. A web address typed as a title or as a name stands neither in the subject nor among our sentences. One missing part is "1 part", and a title or a note of nothing to see is none.

## Read

- `packages/server/src/emails/screen-share.tsx`, `screen-share-title.tsx`, `layout.tsx`, the group `sharedScreen` in `packages/server/src/emails/locales/en.json`; `packages/server/src/share/plain-line.ts`
- `packages/server/test/share/mail.test.ts` whole; `describe('screens.share')` in `share.test.ts` (the cases on title and note); the line `sender:` in `sendTaken` of `packages/server/src/share/send.ts`
- `packages/server/src/print/locales/en.json` (`filesOne`, `filesOther`: how one and many are told apart here)

## Owns

- `packages/server/src/emails/locales/en.json` (the group `sharedScreen` only), `packages/server/src/emails/{screen-share,screen-share-title}.tsx`, `packages/server/src/share/plain-line.ts`, `packages/server/src/procedures/screens-shared.ts` (what is stored for title and note), `packages/server/src/share/screen-types.ts` (`jsonbHolds` only), in `send.ts` the one line `sender:`
- `packages/server/test/share/{mail,share,send}.test.ts`

## Do not change

- `emails/layout.tsx` and any other mail; the store, the copy, the contract; the texts of `packages/i18n`.

## Interfaces

1. **The headline is ours**: `heading` "A screen was shared with you" for every share. The typed title follows the sentence that names the sender: `titled` "{{sender}} gave it this title:" and the title in the same quote as the note, so the plain text has `> ` before it. A share with the catalog's title has no such lines: the template counts a title as typed when, after cleaning, it is not the catalog's `defaultTitle` in the mail's language; `send.ts` goes on passing `shareTitle(...)`.
2. **The subject** keeps `{{sender}} shared "{{title}}" with you`. When the title holds a web address the subject has the catalog's "Shared screen" in its place; the title stays readable in the quote. The preview is the sentence that names the sender, as today, without the title.
3. **A web address**, decided by one function beside `plainLine` for title and name alike: `://`, `www.` or a host name with a path, a port or a question behind it (`evil.test/login`, `evil.test:8080`, `evil.test?x=1`), whatever the case of the letters. A bare name with a dot (`Report v2.final`, `Node.js`), numbers (`Meeting 12.30/13.00`) and an e-mail address are none.
   **It judges what a mail program would read, not the characters as typed**: on a copy of the text after `normalize('NFKC')`, without `\p{Default_Ignorable_Code_Point}`, with U+3002 read as a dot. So `https:` with full-width slashes, `evil。test/login`, `w` + U+200B + `ww.evil.test` and `https:` + U+2060 + `//evil.test` are addresses, and so are `Sign in @evil.test/login`, `Sign in now...evil.test/login` and `.evil.test/a`: what stands before the host hides nothing. That copy decides and is thrown away: what is stored, quoted and shown stays as typed.
   Tried on 24 December 2026 with all examples here: `/:\/\/|(^|[^\p{L}\p{N}])www\.|(^|[^\p{L}\p{N}-])(?:[\p{L}\p{N}-]+\.)+\p{L}[\p{L}\p{N}-]+(?::\d|\/|\?[^\s]|#[^\s])/iu`; write it clearer if you can, the examples are the test.
4. **A sender whose name holds one** is named by their e-mail address in the mail, as somebody without a name is today. The name in the app does not change.
5. **One part missing.** The mail of a copy says "1 parts of the screen are not in it." `missing` becomes `missingOne` ("{{count}} part of the screen is not in it.") and `missingOther` (the words of today) in every file of `packages/server/src/emails/locales/` (only `en.json` exists), and the code picks by `count === 1`: the server's catalogs have no plural forms of their own (the `_one` and `_other` of `packages/i18n/locales` belong to i18next and do nothing here).
6. **Nothing to see is nothing.** A title or a note of zero-width characters only (U+200B, U+200D, U+2060, U+FEFF, a soft hyphen, alone, together or between blanks) counts as empty: the title is the catalog's, the note is no note and gets no quote. One function decides it (blanks and `\p{Default_Ignorable_Code_Point}`), beside `plainLine`, and `shareTitle`, `noteLines` and what `screens.share` stores (null) use it. A text that has something to see keeps every character: an emoji held together by U+200D stays whole.

7. **One rule for what the database can hold.** `jsonbHolds` (`packages/server/src/share/screen-types.ts`) judges a text with main's `unstorableText` (`packages/server/src/storable-text.ts`, since the merge of b069e2035) and keeps only the walk over the parts of a screen; its cases stay as they are.

- Lines for `docs/DECISIONS.md`: "the headline of a share mail is a catalog text and the typed title is quoted under the sender's name: 120 free characters as our own headline could imitate us (this narrows TAS5S06, which accepted web addresses for the quoted note)."; "a title with a web address (judged after NFKC and without invisible characters, because mail programs do the same) is left out of the subject, and a name with one gives way to the e-mail address; the name of the workspace, which stands in our sentences, stays as it is typed: whoever runs the workspace chose it, it is on every mail of theirs, and a trial holds mail to outsiders by default; a bare name with a dot is not taken for an address, or 'Report v2.final' would be."; "no limit of mails to one address and none of strangers a person: Q46.101 fixes 50 shares of 5 addresses a day and no document names another number; what stands behind it is `email.perDay` and the pause of `email/reputation.ts`; the question is in `docs/OPEN_QUESTIONS.md` (C46-1), and its default is what is built."

## Done when

- `pnpm test packages/server/test/share/mail.test.ts` passes: `describe('the share mail')`, at least 24 tests (16 today). New: one part and two parts; a title of nothing to see; such a note, and an emoji that stays whole; the title "Your account is locked. Sign in at https://evil.test/login" with a link and a copy: the headline is ours, and in subject, preview and every line outside a quote nothing matches `https?://|www\.` but our own link; every form of an address named above and every one that is none, as title and as name; the four hidden ones (full-width, U+3002, U+200B, U+2060) in a title: the subject has the catalog's title and the quote still holds the title as typed; a share without a title has no `titled`.
- Three cases of today change; the report names them: "tells a member who shares what" (the headline); "keeps markup and placeholders typed by the sender as text" (its title holds `https://`, so the subject has the catalog's title); "leaves out the quote without a note, and with a note of nothing to see": it mails with the catalog's title (`title: ''`), its assertions stay as they are, and a new assertion stands beside it: with a typed title and no note there is exactly one quote, it holds the title, and `wrote` is not there. All other lines of the three stay.
- `share.test.ts`: one case more in `describe('screens.share')` (such a title and note are stored as null); `send.test.ts`: one more in `describe('the send job')` (a sender named `Support https://evil.test/a` is named by their address in subject and text).
- `pnpm test packages/server/test/share packages/server/test/email` passes; no other case of today is edited.
- `pnpm verify` exits 0 (last section).

## Out of scope

- A link made harmless inside the note (accepted in TAS5S06: it is quoted), a limit of mails, other mails of the product.

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold; no screen belongs to this step (`apps` and `e2e` are protected). Everything here is specific to this product or small glue, so no package search is needed. The report has the lines `Rule 14:` and `Reuse:`.
- No change of a frozen file, no migration, no new dependency.
- A test of today is changed only where this brief names it, and the report says why; no limit, count or check is loosened. Where a name differs from this brief, the code wins and the report says so.
- **Other tracks' files** are used, never changed: TAS10 (`packages/server/src/assistant/screen*.ts`, `schemas/screen.ts`, `contract/screens.ts`, `procedures/screens.ts`, `packages/server/test/assistant/**`, `packages/runtime/**`), TAS8 and TAS9 (the rest of `packages/server/src/assistant/`).
- A promise nobody waits for is a lint error in source files too (`noFloatingPromises`): await it, or write `void` with the reason.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Every line for `docs/DECISIONS.md` this brief gives, and each choice it leaves to you: `- TAS5S24: ...` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); last one full `pnpm verify`. It takes 40 to 50 minutes: in the background, output in a file, and do not stop it before 60. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone, then all of it again; neither file nor limit changes (since the merge of main b069e2035 it touches only its own tenants, so a failure there is no longer expected: name it in the report). The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
