# TINBS11 · Administrator procedures: settings, channels, test messages

## Outcome

An administrator binds the inbox and adds, changes, tests and removes mailboxes and test channels
through the API, and a channel's account id is held by exactly one tenant. Design 5 (the
`inbox.settings.*`, `inbox.channels.*` and `inbox.test.receive` rows), D4, D8;
`autobuild/SPEC.md` QINB.13 (claim and release) and the administrator half of QINB.15. The member
procedures (conversations, messages, leads) are TINBS17's: this step creates the contract and
handler files they extend.

- Contract `packages/api-contract/src/contract/inbox.ts` (registered in `contract/index.ts`) and
  handlers `packages/server/src/procedures/inbox.ts` (registered in `procedures/index.ts`), in the
  style of `connections.ts`: `inbox.settings.get`, `inbox.settings.bind` (wraps `bindInbox` of
  TINBS02; issue codes with the key), `inbox.channels.list`, `.create`, `.update`, `.remove`,
  `.test`, `inbox.test.receive` — each with `feature`, `scope: 'tenant'`, grant `customize`,
  `effect` (`docs/HOWTO.md` "Set `effect` on a new procedure") and the documented errors. A
  procedure's `meta.feature` is one key: use `inbox.core` and refuse, in the handler, a `kind`
  whose own key (`inbox.email`, `inbox.test`) the tenant lacks (code `feature_off`);
  `inbox.test.receive` has feature `inbox.test`. Without a binding `create` answers
  `inbox_not_bound`.
- `create` validates `settings` with the kind's schema (email: TINBS05 `config.ts`; test: none
  but a name), seals `secrets` with `sealChannelSecrets` of `inbox/channels/secrets.ts` (TINBS06),
  claims the route (`platformApi().inbox_route_claim`) **before** the channel row is written and
  releases it if the write fails; a claim held by another tenant → `inbox_route_taken`; an email
  channel's `externalId` is the mailbox address in lower case; at most `MAX_CHANNELS_PER_TENANT`.
  `update` re-checks host changes and re-seals (a settings change without new secrets opens the
  old box with the old owner and seals it again for the new one); `remove` releases the route after the row is
  gone. Secrets are write-only: answers and audit rows carry `secretNames` only. `.test`: email
  → IMAP login and SMTP greeting through `checkImap`/`checkSmtp` (TINBS04), `{ ok, code }`, at most
  10 per channel per hour: count the audit rows of `inbox.channels.test` for that channel in the
  last hour plus an in-process slot as `procedures/connections.ts` does (~lines 60–140); the 11th
  call answers `rate_limited`. `inbox.test.receive` stages an inbound message on a test channel
  through the test adapter (TINBS10) and `stageInbound`.
- Isolation inputs `packages/server/test/isolation-inputs/inbox.ts` for every procedure of this
  step (every id swapped to B's: `NOT_FOUND`, B unchanged), with what the isolation world needs
  added to `packages/server/test/isolation/world.ts` and `isolation-inputs/types.ts` (a bound
  inbox and a test channel in each tenant).

## Read

- `docs/design/part-36.md` 5, D4, D8, 6 cases 3, 6, 7; `autobuild/SPEC.md` QINB.13, QINB.15
- `packages/api-contract/src/contract/connections.ts` (whole), `packages/server/src/procedures/connections.ts` (whole) — the exemplar
- `docs/HOWTO.md` "Set `effect` on a new procedure"
- `packages/server/test/isolation-inputs/connections.ts`, `types.ts`; `packages/server/test/isolation/world.ts` around `connectionId`
- `packages/server/src/inbox/binding.ts` (TINBS02), `email/config.ts` (TINBS05), `adapters/mail-socket.ts` (TINBS04), `channels/test/adapter.ts` (TINBS10)

## Owns

- `packages/api-contract/src/contract/inbox.ts`, `packages/api-contract/src/contract/index.ts` (one line)
- `packages/server/src/procedures/inbox.ts`, `packages/server/src/procedures/index.ts` (one line), `packages/server/src/inbox/channels/store.ts` (channel rows and the claim)
- `packages/server/test/procedures/inbox-admin.test.ts`, `packages/server/test/isolation-inputs/inbox.ts`, `packages/server/test/isolation/world.ts`, `packages/server/test/isolation-inputs/types.ts` (additions)

## Do not change

- Every frozen file; the tests of TINBS01–TINBS10; `e2e/**`; no page or block (builder rule 16).

## Interfaces

- Provides the contract and handler files TINBS17 extends, `inbox.channels.*` used by TINBS12's
  reconcile (`routes.ts` reads the same channel store), and the isolation world's inbox ids.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/procedures/inbox-admin.test.ts packages/api-contract/test/contract.test.ts` passes:
  bind with each issue code; create claims first and releases on a failed write; another
  tenant's claim → `inbox_route_taken`; remove releases; no answer or audit row holds a secret;
  `.test` limited to 10 per hour; `feature_off` for a kind whose key is off; `inbox_not_bound`
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts` passes
- `pnpm kpi:k1 --gate` passes with every `inbox.*` procedure of this step covered (run it in the background)

## Out of scope

- Conversations, messages and leads procedures (TINBS17); the reconcile schedule (TINBS12).

## For the reviewer (independent: you did not see the work)

This changes permissions (eight new procedures behind `customize`) and the route claim. Check
the grant and feature on each, claim-before-write and release-on-failure with no window where
two tenants hold one account, write-only secrets (answers, audit rows, errors, logs), the host
re-check on update, the rate limit's key. Do not read `autobuild/reports/TINBS11.md` before you have formed your own findings.
Then append one row to the table of `autobuild/FABLE_OWED.md`, in its format:
`| TINB | TINBS11 | independent review of inbox.settings.*, inbox.channels.*, inbox.test.receive (permissions, route claim, secrets) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md |`.
