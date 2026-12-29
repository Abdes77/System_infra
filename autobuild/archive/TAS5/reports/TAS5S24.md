STATUS: DONE

# TAS5S24 · The words of the mail: whose headline it is

## Built

- The headline of every share mail is the catalog's "A screen was shared with you". A typed title is quoted under "{{sender}} gave it this title:", after the sentence that names the sender and before the note. A share with the catalog's title has no such lines.
- `holdsWebAddress` and `hasSomethingToSee` in `share/plain-line.ts`. A title with an address is left out of the subject; a sender whose name holds one is named by their e-mail address (`send.ts`).
- `missingOne` / `missingOther`; a title or note of nothing to see is none in the mail, in `shareTitle` and in what `screens.share` stores.
- `jsonbHolds` judges a text with `unstorableText`.

## Done when

- `pnpm test packages/server/test/share/mail.test.ts`: 1 file, 45 tests passed (16 before).
  The new cases cover one and two parts, a title and a note of nothing to see, the whole emoji, the locked-account title with a link and a copy, every address form and every non-address, the four hidden forms, and a share without a title.
- Three cases of today changed, as the brief names them:
  - "tells a member who shares what": the `<h1>` is now our headline.
  - "keeps markup and placeholders typed by the sender as text": its title holds `https://`, so the subject has "Shared screen".
  - "leaves out the quote without a note, and with a note of nothing to see": mails with `title: ''`; a new assertion beside it checks that a typed title without a note gives exactly one quote, holding the title, and no `wrote`.
- `share.test.ts` has one new case in `describe('screens.share')`; `send.test.ts` has one in `describe('the send job')`.
- `pnpm test packages/server/test/share packages/server/test/email`: 32 files, 659 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `pnpm verify`: 2639 test files passed, 34 skipped; 114603 tests passed, 63 skipped.

Verify: exit 0 in 3077 s

Rule 14: no search; everything here is product-specific or small glue. No dependency and no copied file.
Reuse: `plainLine`, `unstorableText`, `emailText`, `shareTitle`; the note's quote became one `Quoted` part used for title and note.

Deviations:
- The plain text part writes a zero-width space (U+200B) in a quoted title as a blank: the HTML-to-text converter does that. The HTML quote holds the title as typed, and the test asserts both. The same has always held for the note.
- The host labels of the address rule also take combining marks (`\p{M}`), so host names in scripts that write with marks count too (line in `docs/DECISIONS.md`).
- "Every form as a name": the choice of name is in `send.ts`, so `mail.test.ts` checks the names through `holdsWebAddress` (the hidden forms included, as it is the same function for title and name), and `send.test.ts` checks the whole path with one name.
- `send.ts` also gained the import of `holdsWebAddress` beside the `sender:` line.

Skipped: none.
