# TINBS06 review

## Problems found

1. **A vanished message was reported as "too large" (minor, correctness).**
   `mailboxOverSession` in `packages/server/src/inbox/email/mailbox.ts` treated every listed
   message without bytes as `tooLarge`. The mail socket also answers `source: null` when a message
   was expunged between the size listing and the download (`fetchOne` finds nothing). So the poll
   (TINBS08) would have recorded an "email too large" for a message that no longer exists, and
   `fetch(uid)` would have answered it as a too-large message instead of `null` ("no longer
   there", as the port documents).
   Fix: a message with no bytes and a size of 10 MiB or less is now treated as gone. `listAfter`
   leaves it out (the cursor still moves past it, and it does not count towards the limit), and
   `fetch` answers `null`. A message over 10 MiB is still listed as `tooLarge` and fetched with
   `raw: null`.
   Test: `leaves out a message expunged between its listing and its download, not as too large`
   in `packages/server/test/inbox/email/transport.test.ts`. It runs over a fake `ImapSession` and
   fails with the old code.

## Checked, no change needed

- **Box owner (D8).** `channelBoxOwner` is
  `["inbox_channel", id, kind, externalId, <canonical settings>]`. Every part is JSON-quoted, so
  two different channels cannot produce the same owner string. The tenant id is in the AEAD
  additional data (`tenantId:ownerId`, and a UUID has no colon). The tests show that a box does
  not open for:
  - another tenant, channel id, kind or external id;
  - a changed SMTP or IMAP host, port or user, a changed folder or an extra key;
  - a missing box, an altered box, or missing keys.
  The tag keeps a channel's box from opening as a connector connection's box.
- **No secrets or server text leak.**
  - `MailSocketError` and `EgressError` carry only codes.
  - The adapter maps every failure to a code and a catalog text.
  - The tests show that a wrong password, a server's 535/550 text and the customer's address
    appear in no error or result, and that nothing is written to the console.
  - `buildEmail` and nodemailer strip CR/LF from the subject, the names, In-Reply-To and
    References, so a customer-controlled header value cannot inject headers.
- **Only the checked socket is used.** The production transport uses only `openImap`, `openSmtp`
  and `checkSmtp` from `adapters/mail-socket.ts`, which is unchanged. The test seams
  (`setMailTransportForTests`, `setMailSocketForTests`) are refused unless `APP_ENV=test`, and
  they are ignored if `APP_ENV` changes afterwards.
- **Adapter behaviour.**
  - The Message-ID is deterministic per idempotency key.
  - The CC list leaves out the customer, the inbox and duplicates.
  - A refused customer with an accepted copy gives `recipient_refused` and is not retried.
  - A total refusal gives `smtp_550` and is not retried; a 4xx refusal would be retried.
  - The SMTP session is closed on every path.
- **Registration.** The email adapter is registered in `registry.ts`. The `beforeEach` reset
  added to `test/inbox/contract.test.ts` removes an order dependence; it does not weaken the test
  (that file is not a frozen contract file).
- **Brief coverage.** Every "Done when" item is covered by the tests:
  - login and a wrong password (IMAP and SMTP);
  - the UID listing after a cursor, and its limit;
  - a message over 10 MiB that is skipped;
  - a send with threading headers;
  - a refused recipient's code;
  - a changed SMTP host or port making the box unopenable.
- **Third-party rows.** `THIRD_PARTY.md` has a row for each of the four ported files. The source
  files carry no copyright notice. Nothing is copied from n8n or from the projects in SPEC
  section 4. `imapkit` and `smtp-server` are imported only under `test/`.
- **Frozen files.** None were changed (`packages/*/test/contract/**` and `docs/contracts/**` are
  untouched).

## Noted, not changed

- **Slow on a large backlog.** `listAfter` makes one size listing per message (`UID FETCH n:*`),
  so a big backlog is slow. This is recorded in `docs/DECISIONS.md`, and TINBS08 should start
  from a recent cursor.

## Commands run

- `pnpm test packages/server/test/inbox/email/transport.test.ts packages/server/test/inbox/email/core.test.ts packages/server/test/inbox/channels/secrets.test.ts packages/server/test/inbox/contract.test.ts`: 4 files, 88 tests passed.
- `pnpm verify` (this includes `pnpm check`): exit 0, with 669 test files passed and 14 skipped,
  and 25501 tests passed and 23 skipped.
