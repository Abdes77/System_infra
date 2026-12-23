STATUS: DONE

# TAS5S06 · The words of the mail, and who counts as a member

Built: `screenShareMessage` (`packages/server/src/emails/screen-share.tsx`, texts in the group
`sharedScreen`), `tenantMemberByEmail` (`packages/server/src/auth/members.ts`, exported from
`auth/index.ts`), and the notification kinds `screens.share.rights_changed` and
`screens.share.not_sent` (feature `assistant.share`, inbox only, no link).

## Done when

- `pnpm test packages/server/test/share/mail.test.ts`: passes, `describe('the share mail')`, 16 tests
  covering every case the brief lists.
- `pnpm test packages/server/test/share/member.test.ts`: passes, `describe('member or not')`, 7 tests.
- `pnpm test packages/server/test/notifications/kinds.test.ts`: passes, with one test for each new kind.
- `packages/server/test/auth/emails.test.ts` and `packages/server/test/email` pass unedited.
  All of the above in one run: `Test Files 19 passed (19)`, `Tests 240 passed (240)`.
- `pnpm check` passes: `node tools/verify.mjs --only check` exit 0 (`typecheck` and `lint` too).
- `pnpm verify` exits 0: `Test Files 1800 passed | 27 skipped`, `Tests 72642 passed | 50 skipped`.

Verify: exit 0 in 1898 s

Rule 14: nothing generic is in this step; no search beyond what is installed. React Email
(`render`, `toPlainText`, `Button`, `Text`) writes the HTML and the plain text. No new dependency,
no copied file.

Reuse: `plainLine`, `catalogText`/`emailText`, `EmailLayout`, `shareTitle`, `message` of
`emails/index.ts`, `tenantMember`, the auth adapter's `user` lookup, `defineNotificationKind`.

UI deferred: none new in this step (a mail and two inbox notices, which the existing inbox shows).
The two kinds get a `link` when the page of own shares exists.

## Deviations

- `plainLine` and `EMAIL_LINE_MAX` moved from `print/email.ts` to the new file
  `src/share/plain-line.ts`; `print/email.ts` imports and re-exports them, so its callers are
  unchanged. Reason: sign-in imports `emails/index.ts`, and importing `print/email.ts` from a mail
  would have pulled the print renderer (and a likely import cycle) into sign-in.
- A title, sender or workspace name is therefore cut at 200 characters in the mail (tested; a share
  title is at most 120).
- "{{count}} parts of the screen are not in it." reads "1 parts" for one part: the brief gives the
  words and the catalog has no plural forms. See `docs/DECISIONS.md`.

## Skipped

None.
