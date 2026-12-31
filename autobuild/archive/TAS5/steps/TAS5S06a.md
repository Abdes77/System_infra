# TAS5S06a · The mail path: one id for a message, a time limit, and what a taken key means

## Outcome

A job that may be killed between the provider's answer and our log row needs three things the mail path does not give today: the same
message id at every attempt, an end to a provider call that never answers, and the difference between "this key was used
with another payload" (the mail is out) and "a call with this key is under way" (nobody knows yet). All three are optional; every caller
of today behaves exactly as before.

## Read

- `packages/server/src/adapters/email.ts` lines 20 to 167 (the platform's sender comes from `platformFrom()`), `packages/server/src/adapters/email-provider.ts` lines 25 to 85 and 205 to 330
- `packages/server/src/email/tenant-mail.ts` whole (lines 60 to 70: a 409 today; lines 382 to 486: `sendOrRefuse`)
- `packages/server/test/email/resend-stub.ts`, `packages/server/test/email/provider-resend.test.ts` lines 60 to 130, `packages/server/test/email/tenant-mail.test.ts` lines 366 to 500
- who sends for a tenant: `git grep -ln "sendEmail(" packages/server/src`

## Owns

- the three source files above; `packages/server/test/email/message-id.test.ts`, `packages/server/test/email/key-taken.test.ts` (new)

## Do not change

- Any caller of `sendEmail`, any existing test under `packages/server/test`, the stand-in provider's behaviour, the table `tenant.email_messages`.

## Interfaces

```ts
// email-provider.ts
ProviderMessage: signal?: AbortSignal | undefined;                       // handed to fetch by the Resend driver
export type EmailKeyConflict = 'other_payload' | 'in_flight';
EmailProviderError: readonly keyConflict?: EmailKeyConflict | undefined; // third, optional constructor argument
// adapters/email.ts
EmailMessage: messageId?: string; signal?: AbortSignal; keyTaken?: 'sent';
EmailSendError: readonly keyConflict?: EmailKeyConflict | undefined;     // `code` stays `provider_409`, `transient` as today
```

- **`messageId`**: a UUID, else `invalid_message`; used in place of `newId()` for the row, the header `x-erp-message` and the tag `erp_message`. A key that is itself a UUID still wins, as today. Reason: without it each attempt sends another header, so the payload differs and the provider answers 409 to every retry, also to one of an unchanged mail.
- **`signal`**: an abort during the call ends as a transient `EmailSendError` `network_error` (that is what `sendError` makes of it already): the provider may have the mail. Already aborted before the call: the same, and no call is made. An abort never stops the writing of the row after the provider answered.
- **`keyConflict`**: on a 409 only, the Resend driver reads at most 4 kB of the body and takes the member `name`: `invalid_idempotent_request` is `other_payload`, `concurrent_idempotent_requests` is `in_flight`, anything else or no JSON is undefined. The error's message stays as it is; nothing of the body is logged or kept. Every other status cancels the body as today.
- **`keyTaken: 'sent'`** (tenant mail only): when the provider answers `other_payload`, the row is written as `sent` with `provider_id` null, counted once as `emails_sent`, and the answer is `{ status: 'sent', messageId, providerId: null }`; when another call wrote the key's row first, its outcome is answered. Without the option, and for `in_flight` or an unnamed conflict, everything is as today: transient, no row. The comment says who may use it: a caller that knows that an earlier attempt of its own used this key and is dead. Without a provider id later delivery events cannot find the row; say so.

## Done when

- `pnpm test packages/server/test/email/message-id.test.ts` passes: `describe('a given message id')`, at least 5 (row, header and tag; two attempts send equal bytes; a UUID key wins; not a UUID; absent: a new one each time).
- `pnpm test packages/server/test/email/key-taken.test.ts` passes against a stub that keeps key and payload: `describe('a key the provider holds')`, at least 7 (both names; no name; no JSON; a body of 1 MB; with and without the option; the row, the count and a repeat afterwards), `describe('a call that never answers')`, at least 3 (ends at the signal, transient, no row; aborted before; an answer that came is still written).
- `pnpm test packages/server/test/email packages/server/test/workflows packages/server/test/notifications packages/server/test/background/invitation-email.test.ts packages/server/test/auth/emails.test.ts` passes with no existing test edited (against the last commit, the merge of main included); the report names each caller found, `packages/server/src/inbox/channels/store.ts` among them, and that it gives none of the options.
- `pnpm verify` exits 0 (last section).

## Out of scope

- The send job (S07), a time limit for the callers of today (a line under `For the chain session:` if you find one that needs it).

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold (tests, existing code first, licences, no screen and no browser test). Everything here is specific to this product or small glue, so no package search is needed. The report has the lines `Rule 14:`, `Reuse:` and, when a person would see something, `UI deferred:`.
- No change of a frozen file, no migration, no new dependency.
- **Track TAS10 (the shape of a screen, checking and cutting it) is not on this branch**: `packages/server/src/assistant/`, `packages/api-contract/src/schemas/screen.ts` and the feature `assistant.screens` do not exist here; do not import, imitate or create them. A screen is a JSON value `{ format: 1, title, root }` whose `root` is a `BlockNode` of `@erp/config`.
- TAS8 (`packages/server/src/assistant/{rules/**,decide.ts,reactions.ts}`, `middleware/gate.ts`) and TAS9 (all named `assistant-files`) are built at the same time: touch none of it. New files lie in `packages/server/{src,test}/share/` or carry `share` in their name.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Each choice this brief leaves to you: one line `- TAS5S06a: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); then the K commands; last one full `pnpm verify`. It takes 35 to 45 minutes: in the background, output in a file, and do not stop it before 60. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone more than 5 minutes after the last run (it clears what earlier runs left), then all of it again; neither file nor limit changes. The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
