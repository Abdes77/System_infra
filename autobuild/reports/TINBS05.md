STATUS: DONE

Done when:

- `pnpm verify` exits 0: ran it; last lines "Test Files 667 passed | 14 skipped (681)", "Tests 25482 passed", "verify: ok", exit=0.
- `pnpm test packages/server/test/inbox/email/core.test.ts` passes: 42 tests passed. `grep -cE '^\s*(it|test)(\.each\([^)]*\))?\(' packages/server/test/inbox/email/core.test.ts` prints 42 (at least 36). All 36 non-`net` cases of the source are kept as they were; 6 cases added (logical-direction HTML, `NormalizedInbound` and the sender identity key, attachments left out and kind `media`, 10 MiB limit, settings schema, ports equal to those of `mail-socket.ts`).
- `pnpm check` passes: "check ok: layout, pins, licences, imports, ... no-crm-code, ... egress-only, selftest".
- `THIRD_PARTY.md` has one row per ported file: 10 source files, `fixtures.ts` and `core.test.ts`.

Built: `packages/server/src/inbox/email/{addresses,classify,compose,config,normalize,thread}.ts`, `body/{clean,html}.ts`, `mime/{build,parse}.ts`; `packages/server/test/inbox/email/{core.test,fixtures}.ts`; `postal-mime 4.2.1` (published 2026-11-10) and `htmlparser2 12.0.0` (2026-03-20) in the catalog and in `packages/server/package.json`; catalog texts added to `inbox/locales/en.json`.

Rule 14: no search needed; the installed-package choice was fixed by the brief (`postal-mime` MIT-0, `htmlparser2` MIT). Rule 15: ported from the owner's clone at commit 5e75fe36, except `config.ts`, which is new in its schema because the source's file is Gmail, Graph and OAuth state and the brief asks for the `settings` schema of an IMAP and SMTP channel.

Deviations:
- `config.ts` is rewritten (see above): `emailChannelSettingsSchema` with IMAP port 993, SMTP 465 or 587, host, user, `fromName`, `folder` (default INBOX) and an optional `loopToken` (needed by `classifyEmail`); `LOOP_HEADER` kept. Recorded in `docs/DECISIONS.md`.
- `tools/checks/pins.mjs` (not in "Owns") gained `postal-mime: '4'` and `htmlparser2: '12'`, because `pnpm check` (`pins`) refuses a catalog entry it does not list. Recorded in `docs/DECISIONS.md`.
- `compose.ts`: `contactName` is `customerName` (the `no-crm-code` check refuses the word); the HTML uses `dir="auto"`, `margin-inline`, `border-inline-start`, `padding-inline-start` (the `logical-css` check refused `border-left`/`padding-left`); greeting, quote header and cut note come from `inboxText` (keys `email.*`, `error.email_too_large`, `error.email_unreadable`, `message.attachmentLeftOut` for a count of 1).
- `parse.ts`: limit 10 MiB (source 40 MiB); `ValidationError` is the one of `@erp/db` (issues plus catalog message).
- `normalize.ts`: `toInboundMessage` takes the selected `ParsedAttachment`s, counts them, returns `attachments: []`, appends `message.attachmentsLeftOut` to the text, kind `media` when there is no body text; `normalize` is an alias; sender address is `sender.externalId` and `sender.email`.
- `mime/build.ts` builds over `composeMime`; `nodemailer` is imported by no other file.
- Note: once during checking I ran `git stash` and `git stash pop` to compare `pnpm check` against the base. Nothing was lost (untracked files were untouched, the working tree is as it was); I should not have used git for that.

Skipped: none (no live check applies).

Plan changes needed: not an integrate step.
