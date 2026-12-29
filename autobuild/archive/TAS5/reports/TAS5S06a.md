STATUS: DONE

# TAS5S06a · The mail path: one id for a message, a time limit, and what a taken key means

Built, all optional: `messageId`, `signal` and `keyTaken: 'sent'` on `EmailMessage`; `signal` on
`ProviderMessage`; `EmailKeyConflict` and `keyConflict` on `EmailProviderError` (third constructor
argument) and `EmailSendError`.

## Done when

- `pnpm test packages/server/test/email/message-id.test.ts`: passes, `describe('a given message id')`,
  12 tests (row, header and tag; two attempts send equal bytes; a UUID key wins; five values that are
  not a UUID; absent: a new one each time; an id without a key; an id another key's row holds;
  platform mail).
- `pnpm test packages/server/test/email/key-taken.test.ts`: passes against a local HTTP stub that keeps
  key and payload: `describe('a key the provider holds')`, 16 tests, and
  `describe('a call that never answers')`, 5 tests.
  Both files in one run: `Test Files 2 passed (2)`, `Tests 33 passed (33)`.
- `pnpm test packages/server/test/email packages/server/test/workflows packages/server/test/notifications packages/server/test/background/invitation-email.test.ts packages/server/test/auth/emails.test.ts`:
  exit 0, `Test Files 61 passed (61)`, `Tests 746 passed | 2 skipped (748)`. No existing test is edited:
  `git diff --stat HEAD -- packages/server/test` is empty (this step adds the two new files only and
  skips nothing).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

Verify: exit 0 in 2072 s

### The callers

`git grep -ln "sendEmail(" packages/server/src`, besides `adapters/email.ts` itself. None is changed,
and none gives `messageId`, `signal` or `keyTaken`:

- `auth/instance.ts`, `auth/signup-code.ts`, `domain-events.ts`, `staff-access.ts`
- `email/daily.ts`, `email/reputation.ts`, `email/settings.ts`
- `inbox/channels/store.ts`
- `jobs/billing-notice.ts`, `jobs/invitation-email.ts`, `jobs/notifications-deliver.ts`,
  `jobs/notifications-digest.ts`
- `portal/emails.ts`, `workflows/steps/email.ts`
- `adapters/email.type-cases.ts` (type cases only)

Outside that folder: `packages/server-admin/src/auth/instance.ts`, `.../procedures/signin.ts` and
`.../fleet/alerts.ts` (through its `send` dependency); none gives an option either.

Rule 14: everything here is specific to this product or small glue; no search, no new dependency, no
copied file.

Reuse: `sendError`, `record`, `answer` and `countSent` of the mail path as they were; in the tests
`resend-stub.ts` and `tenant-support.ts`. `key-taken.test.ts` has its own small server because
`resend-stub.ts` cannot leave a call unanswered or answer something that is not JSON.

UI deferred: none.

## Deviations

- `packages/server/src/adapters/index.ts` (not under "Owns") exports the new type `EmailKeyConflict`,
  beside the other types of `email-provider.ts`.
- The body of a 409 is also limited in time (2 s), not only to 4 kB. Without it a 409 whose body never
  ends would hold callers of today, which cancelled it at once.
- An abort after a 2xx has arrived, while its body is still read, does not end as `network_error`: the
  provider has answered, so the row is written as `sent`, without a provider id when the id was cut
  off (as any cut body today).
- A given `messageId` that a row of another key already holds gives way to a new id, as a UUID key
  does today.

The choices are in `docs/DECISIONS.md` under TAS5.

## Skipped

None. The names of the two conflicts are the ones in the brief; no live Resend call was made.

## For the chain session:

- No caller of today has a time limit of its own. Where it matters most: the sign-in and sign-up codes
  (`auth/instance.ts`, `auth/signup-code.ts`, `portal/emails.ts`), if a person's request waits for the
  send. `signal: AbortSignal.timeout(...)` is now enough.
- `workflows/steps/email.ts` sends under a key that is not a UUID, so a retry after a killed attempt
  carries a new header and gets 409 from the provider while it holds the key. A stable `messageId`
  would repair that; other callers whose key is not a UUID are open to the same.
- `docs/ARCHITECTURE.md`, "Email from the tenant's domain", does not name the new options yet.
