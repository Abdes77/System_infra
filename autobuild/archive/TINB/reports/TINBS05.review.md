# TINBS05 review

## Checked

- The ten ported files, `fixtures.ts` and `core.test.ts` against the source at commit 5e75fe36 (`/home/user/abdes77/customer-support/packages/channels/email/src`). Each one matches the source except for the changes listed in `THIRD_PARTY.md`: `.ts` imports, `customerName`, catalog text through `inboxText`, logical CSS and `dir="auto"`, the 10 MiB limit, `ValidationError` from `@erp/db`, and attachments counted but not stored.
- `core.test.ts` keeps all 36 non-`net` source cases. None was weakened; only names and imports changed. The step added 6 cases, and this review adds one assertion block, so 43 cases in all.
- `normalize.ts`: the sender's address is `sender.externalId` and `sender.email`. Kind is `media` only when there is no body text and at least one attachment. The output passes `NormalizedInbound`.
- `inboxText` interpolation runs in one pass with a function replacer, so a name that contains `{x}` or `$&` cannot inject text.
- `mime/build.ts` imports only `composeMime`, and no other file imports `nodemailer`. Header values are cleaned of CR and LF.
- `tools/checks/pins.mjs` is outside "Owns". The step added the allowed majors for the two new catalog packages because `pnpm check` needs them; this is wiring and is recorded in `docs/DECISIONS.md`. It is not a weakened check.
- The `THIRD_PARTY.md` rows are present: one per ported file, plus the fixtures and the test file. No n8n code and nothing from the projects in SPEC section 4. The licences of `postal-mime` (MIT-0) and `htmlparser2` (MIT) pass `pnpm check`.
- No frozen contract file was changed.
- The builder's report says it ran `git stash` and `git stash pop` once, which breaks builder rule 10. The working tree is consistent with the diff, so nothing was lost.

## Problems found and fixed

1. **Medium (security, input handling): `emailChannelSettingsSchema` let control characters through.**
   `folder`, `imap.username`, `smtp.username` and `fromName` were only trimmed. A folder such as `INBOX\r\nA1 DELETE INBOX` or a username containing CR or LF would reach IMAP commands and SMTP authentication in TINBS06/08, which are planned to use these settings. A `fromName` with CR or LF would reach mail headers.
   - Fix in `packages/server/src/inbox/email/config.ts`: these fields now refuse every character below U+0020 and U+007F (`oneLineText`). The check is a function, not a regex, because the lint rule bans control characters in regexes.
   - Test added in `packages/server/test/inbox/email/core.test.ts` (case "refuses other ports, empty users and hosts that are not names"): four bad inputs are refused.

## Commands run

- `pnpm test packages/server/test/inbox/email/core.test.ts`: 43 passed.
- The `grep -cE` count from the brief prints 43, which meets the "at least 36" in the brief.
- `pnpm check`: ok, including `pins`, `licences`, `logical-css` and `no-crm-code`.
- `pnpm verify`: `verify: ok`, exit 0.
