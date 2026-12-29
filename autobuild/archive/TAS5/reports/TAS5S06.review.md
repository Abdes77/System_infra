No changes needed.

Nothing under `packages/` or anywhere else was changed by this review, so there is no new full `pnpm verify` run; the
builder's line (`Verify: exit 0 in 1898 s`) is for the same code. No frozen contract file is touched by the step.

## Run again in this review

- `pnpm test` of `packages/server/test/share/{mail,member}.test.ts`, `packages/server/test/notifications/kinds.test.ts`,
  `packages/server/test/auth/emails.test.ts`, `packages/server/test/email` and `packages/server/test/print/email.test.ts`
  in one run: `Test Files 20 passed (20)`, `Tests 250 passed (250)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- A throwaway render (removed again) of a link and a copy with `$&`, `$1`, quotes, angle brackets, tabs, blank lines, a
  typed `> ` and zero-width characters: all stay text, and every note line in the text part starts with `> `.

## Read and found right

- **The mail.** Title, sender and workspace lose the bidi controls and then go through `plainLine`; the note loses the bidi
  controls and is split at every line end. Catalog texts are filled in one pass by a function, so neither `{{link}}` nor
  `$&` typed by a sender is expanded. The only `href` is `link`; a copy has none even when it is handed one.
- **`tenantMemberByEmail`.** It ends in `tenantMember` with the tenant given, so a user of another tenant, an open
  invitation and an unknown address are null. Nothing calls it yet, no procedure exposes it, and its comment says why.
- **The two kinds.** Feature `assistant.share`, inbox only, no link, four texts each, no placeholder in any of them.
- **`plainLine` moved** to `src/share/plain-line.ts`: same code, `print/email.ts` passes both names on, its tests pass.
- **Tests.** Real rendering and real sign-in tables, no mocks of what they prove; every "Done when" case is there; existing
  tests are unedited. Nothing is copied from elsewhere, so no `THIRD_PARTY.md` row is due. The DECISIONS lines are there.

## Noted, not changed

- Minor, the brief's own words and a recorded decision: a copy that lacks one part says "1 parts of the screen are not in it."
- Cosmetic: the plain-text writer shows the title in capitals (its default for a heading), and blank lines in a note become
  several `> ` lines.
- Minor: a title or note of only zero-width characters (U+200B) counts as text, so it shows as empty. The brief names only
  the bidi controls.
