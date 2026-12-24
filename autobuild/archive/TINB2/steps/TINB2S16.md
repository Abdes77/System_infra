# TINB2S16 · Mailbox ownership proof before an email route is claimed

## Outcome

A tenant can no longer claim a mailbox address it does not own (`autobuild/SPEC.md`, must-close
item 1; the squatting finding of `autobuild/archive/TINB/reports/TINBS11.review.md`, "Mailbox
squatting"). An email channel holds no route, and its mailbox is not read into the inbox, until
the platform has sent a verification message **to the claimed address** and the channel's own
IMAP poll has found it: whoever can read mail sent to that address controls it. Requirement
QINB.36 (email part; the Meta part is TINB2S10). Owner's rule (`docs/DECISIONS.md`,
"OWNER-CONFIRMED (11 December 2026 …)"): no `inbox.*` key is switched on before this is merged and
independently reviewed.

- Tenant migration `packages/db/migrations/tenant/3614_inbox_channels_verification.sql`: the check
  `inbox_channels_status_check` replaced (one transaction) by one that also allows `unverified`;
  columns `verify_hash text`, `verify_sent_at timestamptz`, `verify_expires_at timestamptz` added
  to `tenant.inbox_channels` (nullable). Drizzle in `packages/db/src/schema/tenant.ts`.
- `createChannel` (`packages/server/src/inbox/channels/store.ts`) for kind `email`: writes the row
  `unverified` and claims **no** route; a token of 128 random bits goes into the subject of a
  verification message, only its SHA-256 is stored, valid 24 hours. The message is sent after the
  row's commit with no transaction open, by `sendEmail` of `packages/server/src/adapters/email.ts`
  with `platform: true` (`docs/HOWTO.md` "Send email"), catalog subject and text (namespace
  `inbox`, `packages/server/src/inbox/locales/en.json`), idempotency key
  `inbox.verify:<channel id>:<verify_sent_at>`. Abuse limits, each counted with
  `countRequest(authDb(), 'auth', <key>, …)` as `procedures/notifications.ts` does, before sending:
  at most 5 sends a day per channel, 5 a day per claimed address across every tenant (key from the
  SHA-256 of the lower-cased address, never the address itself), and 20 a day per tenant. Before
  sending, the tenant's suppression list is read (`checkEmailSuppression` of
  `packages/server/src/email/log.ts`): a suppressed address gets no message (`state:
  'suppressed'`), because platform mail itself skips suppression.
- The poll (`packages/server/src/inbox/email/poll.ts`), for an `unverified` channel, reads only the
  messages that arrived since `verify_sent_at` (bounded as the poll's slice) and looks for one from
  the platform's `EMAIL_FROM` whose subject holds a token with the stored hash, compared in
  constant time. Found and not expired: `inbox_route_claim` (TINB); success sets `active`, clears
  the `verify_*` columns, and sets the cursor after that message (nothing older is staged, the
  verification message is never staged); `ROUTE_TAKEN` keeps it `unverified` with
  `last_error_code = 'inbox_route_taken'`. Nothing of an unverified mailbox is staged.
- New procedure `inbox.channels.verify` (`{ id }` → `{ state: 'verified' | 'sent' | 'pending' |
  'taken' | 'suppressed' }`; grant `customize`, feature `inbox.core` with the kind's `inbox.email`, `effect`
  `change`): checks the mailbox now (no transaction open while it talks to the servers), else sends
  a new token when none is valid. Contract in `packages/api-contract/src/contract/inbox.ts`
  (status enums gain `unverified`), handler in `packages/server/src/procedures/inbox.ts`, isolation
  input in `packages/server/test/isolation-inputs/inbox.ts` (B's channel id: `NOT_FOUND`).
- `inbox.channels.update` can never move an `unverified` channel to `active` (`VALIDATION`
  `inbox_unverified`); `remove` of an unverified channel releases nothing. A verified channel whose
  IMAP host or IMAP user changes needs a new proof: it goes back to `unverified`, its route is
  released with `inbox_route_release_channel` (TINB2S15a), and a new message is sent.
- `docs/ARCHITECTURE.md`, table "## 10. API contracts" (`packages/api-contract/test/contract.test.ts`
  compares it with the contract): `verify` added to the `inbox.channels` row, with one clause on
  what it does.
- Test kind: no proof (its account id is a free label and a webhook needs the channel's own
  secret); one `docs/DECISIONS.md` line says so.
- Tests: `packages/server/test/inbox/email/ownership.test.ts` (fake IMAP of
  `packages/server/test/inbox/email/mail-server.ts`, the platform mail captured by the test email
  provider): create sends one message to the address and claims nothing; a second tenant can
  create a channel for the same address and neither holds the route; the poll finds the token and
  claims for the one whose mailbox received it; a wrong, expired or foreign token proves nothing;
  messages in the mailbox before verification are never staged; `update` cannot activate; a
  changed IMAP host or user asks for a new proof; each of the three send limits; a suppressed
  address gets nothing. Existing email tests (`poll.test.ts`, `inbox-admin.test.ts`, the K1 world in
  `packages/server/test/isolation/world.ts` if it makes email channels) move onto a verified
  channel through a helper in `packages/server/test/inbox/support.ts` that runs the real flow or
  writes the verified fixture row with its route; no assertion is loosened.

Reuse before port (rules 14 and 15): reuse `sendEmail`, the fake IMAP server, the poll and the
route claim; the source proves mailboxes only through OAuth (out of scope), so the verification
message is new code. A second mail sender or poll is a MUST finding. Write in `docs/DECISIONS.md`:
"TINB2S16: reuse existing sendEmail, the email poll and inbox_route_claim for the mailbox proof
instead of port (the source has no IMAP ownership proof)".

Verify limit: this step's `pnpm verify` must finish within 900 s (`verify_timeout_s` of
`autobuild/plan.json`); never raise that or any other limit (a test's size, a timeout, a suite
limit). The report gives the duration of each new test file. Keep `ownership.test.ts` to a few seconds.

## Read

- `autobuild/archive/TINB/reports/TINBS11.review.md` "Notes for later steps"; `docs/HOWTO.md` "Send email", "Add a migration"
- `packages/server/src/inbox/channels/store.ts` (create, update, remove), `inbox/email/poll.ts`, `inbox/email/mailbox.ts` (`MailboxPort`)
- `packages/server/src/procedures/inbox.ts` (the `channels` handlers), `packages/api-contract/src/contract/inbox.ts` lines 25–60, 143–200
- `packages/server/test/inbox/email/poll.test.ts` (setup), `packages/server/test/inbox/support.ts`

## Owns

- `packages/db/migrations/tenant/3614_*.sql`, `packages/db/src/schema/tenant.ts`
- `packages/server/src/inbox/channels/store.ts`, `inbox/email/poll.ts`, `inbox/locales/en.json`, `procedures/inbox.ts`, `packages/api-contract/src/contract/inbox.ts`
- `packages/server/test/inbox/**`, `packages/server/test/procedures/inbox-admin.test.ts`, `packages/server/test/isolation-inputs/inbox.ts`, `packages/server/test/isolation/world.ts` (email fixtures only), `docs/DECISIONS.md` (lines), `docs/ARCHITECTURE.md` (the "## 10. API contracts" row only)

## Do not change

- Every frozen file; applied migrations; `e2e/**`; the attack cases of `packages/server/test/isolation/inbox.test.ts` (adapt fixtures, never assertions).

## Done when

- `pnpm verify` exits 0 within 900 s
- `pnpm db:migrate` and `--target test` twice each, `pnpm check:migrations` exit 0
- `pnpm test packages/server/test/inbox/email/ownership.test.ts packages/server/test/inbox/email/poll.test.ts packages/server/test/procedures/inbox-admin.test.ts packages/api-contract/test/contract.test.ts` passes
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts` passes
- `pnpm kpi:k1 --gate` and `K4_STEP=TINB2S16 pnpm kpi:k4 --gate` pass (in the background)
- the report shows the ownership test failing when the claim is moved back before the proof

## Out of scope

- Meta accounts' proof (TINB2S10); OAuth mailboxes (TCH); any screen (rule 16: the "verify
  mailbox" screen is a line for `autobuild/UI_DEFERRED.md` in your report).

## For the reviewer (independent: you did not see the work)

This decides which tenant may hold an address (tenant isolation, `docs/REQUIREMENTS.md` section
12). Check: no route and no staged message before the proof; the token is random, hashed,
expiring, compared in constant time, and only accepted from the platform's sender in the claimed
mailbox; no path (update, reconcile, poll, test) activates an unverified channel; the three
send limits (channel, address hash across tenants, tenant) and the suppression read; a changed IMAP
host or user needs a new proof;
no secret or token in an answer, audit row or log. Do not read `autobuild/reports/TINB2S16.md`
first. Runs on Opus at high instead of Fable; append to `autobuild/FABLE_OWED.md`:

    | TINB2 | TINB2S16 | independent review of the mailbox ownership proof (route claim only after a verification message) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S16:'`: <commit hashes> |

