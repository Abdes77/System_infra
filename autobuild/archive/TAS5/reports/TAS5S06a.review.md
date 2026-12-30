No changes needed.

I changed nothing under `packages/`, so the brief asks for no new full `pnpm verify`, and I did not run
one. The builder's report gives `Verify: exit 0 in 2072 s` on the same code.

## What I ran

- `message-id.test.ts`, `key-taken.test.ts`, `provider-resend.test.ts`, `tenant-mail.test.ts`: exit 0,
  84 tests passed.
- The third "Done when" command (email, workflows, notifications, invitation email, auth emails): exit 0,
  61 files, 746 passed, 2 skipped. The step changes no existing test file, so the skips are not its own.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

## What I checked by reading

- **`messageId`**: checked before anything is read or sent, and used for the row, the header and the tag.
  A UUID key wins. An id held by a row of another key gives way to a new one, as before.
- **`signal`**: checked just before the provider call on both paths. An abort during the call is a
  transient `network_error` with no row. After a 2xx the row is still written.
- **`keyConflict`**: only a 409's body is read, up to 4 kB and 2 s, and only `name` is used. Other
  statuses cancel the body as before. Nothing of the body reaches an error or a log.
- **`keyTaken`**: acts only with `other_payload`. It then uses the ordinary `sent` path: one row, counted
  once, no provider id noted, and another call's row of the key wins. Its comment names who may use it
  and that delivery events cannot find the row.
- **Callers**: I searched `packages/*/src` and `apps` for `sendEmail(`. The report's list is complete. No
  call names one of the options, `inbox/channels/store.ts` included; the spread objects I saw there are
  mail content.
- **Tenant boundary**: the provider key still starts with the tenant id, and rows are read and written per
  tenant.
- **Tests**: they use a local HTTP server and the real database, and cover each "Done when" item.
- **Scope**: no frozen file, migration, dependency or copied file. The one file outside "Owns" that is
  source code, `adapters/index.ts`, only gains a type export.

## Notes, no defect

- An abort while the body of a 409 is still being read ends as `provider_409` without a conflict, not as
  `network_error`. For tenant mail it is transient with no row either way, so the caller's next step is
  the same. No test covers it.
- For callers of today a 409 whose body never ends now takes up to 2 s longer. The builder recorded this
  limit in `docs/DECISIONS.md`.
