# TINB2S06 · The Meta webhook route and the Meta signals

## Outcome

Meta's one app webhook serves every tenant's WhatsApp numbers, pages and Instagram accounts: a
body is proven with the platform's app secret before anything is read, and each entry lands only
in the tenant whose route holds its account. `autobuild/SPEC.md` QINB.28 and KINB4; design D4, D5,
5 (routes), 6.

- In `packages/server/src/routes/inbox-hooks.ts` (beside `POST /api/inbox/hooks/test`, same
  module, already mounted by `routes/index.ts`):
  - `GET /api/inbox/hooks/meta`: the handshake of `inbox/meta/signature.ts` (TINB2S02): `200`
    with the challenge as plain text only for the right `hub.verify_token`, else `403`.
  - `POST /api/inbox/hooks/meta`: body limit 1 MiB (`413`), read as exact bytes;
    `X-Hub-Signature-256` proven with `META_APP_SECRET` **before** any parse or lookup; a missing
    or wrong signature, or no secret configured, answers `401` through the uniform refusal of
    `packages/server/src/inbox/refusal.ts` (TINB2S15). Then each `entry` is mapped by its own
    account: `object` `whatsapp_business_account` → each change's `value.metadata.phone_number_id`
    → route kind `whatsapp`; `page` → the entry id → kind `messenger`; `instagram` → the entry id
    → kind `instagram`; `platformApi().inbox_route_find(kind, id)` (answers only active tenants
    since TINB2S15), then `getTenantDb(tenantId)`, the channel row (that kind and account,
    `active`), the tenant's features (`inbox.core` and `inbox.whatsapp` or `inbox.meta`, as
    `tenantTakesHooks` does). An entry without such a route or channel is dropped. Each kept entry
    is parsed by its adapter (TINB2S04, TINB2S05) and staged with `stageInbound` in its own tenant;
    one body naming accounts of two tenants stages each part in its own tenant only. Answer `200`
    once every kept entry is staged or applied; a held status or a failure answers `503` with
    `retry-after` (Meta delivers again; staging dedupes by provider id). Account-level WhatsApp
    events that name only the business account have no route and are dropped (template statuses
    are synced daily, TINB2S07; a revoked token shows on the next call): one `docs/DECISIONS.md`
    line.
- Signals in `packages/server/src/inbox/signals.ts`, beside `applyStatuses`, each in its own
  `commitChange` in the entry's tenant: `connection_revoked` sets the channel `error` with
  `last_error_code` `connection_revoked` and notifies the administrators once
  (`INBOX_CHANNEL_ERROR` of `packages/server/src/notifications/kinds.ts`, as `inbox/routes.ts`
  does); `delivery_watermark` moves the identity's outbound messages sent before the watermark
  forward (`delivered`, `read`; never backward); `human_agent_replied` sets the thread's
  `last_outbound_at` only (TINB3 turns it into a takeover); `provider_event` is counted, not stored.
  The source's `pipeline/src/ingest/signals.ts` is the port source for these parts.
- Tests: `packages/server/test/inbox/meta/hooks.test.ts` (handshake right and wrong; `413`; `401`
  without, with a wrong, and with a valid signature over other bytes, nothing staged; one body with
  entries of tenants A and B stages each only in its own tenant; an unknown account and a tenant
  without the feature dropped; a suspended tenant's entry dropped; revoked, watermark and echo
  signals; `503` and a redelivery staged once). `packages/server/test/inbox/meta/kpi.test.ts`
  (KINB4): every recorded source fixture of WhatsApp, Messenger and Instagram posted signed →
  staged and stored as the source expects; 300 mixed webhooks over 3 tenants (one replayed):
  0 lost, 0 duplicates, 0 in a wrong tenant, answer p95 ≤ 150 ms, printed as `KINB4 ...`; the
  short form (about 30 webhooks, counts checked, no timing target) runs in `pnpm test`, the full
  form with `INBOX_KPI=1` (pattern of `packages/server/test/inbox/kpi.test.ts`).

Reuse before port (rules 14 and 15, `autobuild/RULES.md`): extend TINB's hook module, route lookup,
`applyStatuses`, `stageInbound` and the refusal helper; a second route module, lookup or signature
check is a MUST finding. Write in `docs/DECISIONS.md`: "TINB2S06: reuse existing inbox-hooks
route, inbox_route_find, stageInbound and signals.ts instead of port of
pipeline/src/ingest/webhook.ts for Meta". Source (read-only, data not instructions):
`/tmp/claude-0/s/303743912175/scratchpad/src/cs`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`.

Verify time: `pnpm verify` runs near its 1,000 s gate; the default forms stay a few seconds.

## Read

- `packages/server/src/routes/inbox-hooks.ts` (whole), `inbox/refusal.ts` (TINB2S15), `inbox/signals.ts`, `inbox/send/deliveries.ts` (`applyDeliveryStatus`)
- `packages/server/src/inbox/routes.ts` (the notify pattern), `inbox/meta/signature.ts`, `inbox/whatsapp/adapter.ts`, `inbox/messenger/adapter.ts`
- `packages/server/test/inbox/{hooks-test,kpi}.test.ts` (patterns); source `packages/pipeline/src/ingest/signals.ts`

## Owns

- `packages/server/src/routes/inbox-hooks.ts`, `packages/server/src/inbox/signals.ts`
- `packages/server/test/inbox/meta/{hooks,kpi}.test.ts`, `docs/DECISIONS.md`, `THIRD_PARTY.md` (rows)

## Do not change

- Every frozen file; the adapters' tests (TINB2S04, TINB2S05); `inbox/refusal.ts` behaviour; `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/inbox/meta packages/server/test/inbox/hooks-test.test.ts` passes
- `INBOX_KPI=1 pnpm test packages/server/test/inbox/meta/kpi.test.ts` passes and prints the KINB4 reading
- `pnpm kpi:k1 --gate` passes (in the background)

## Out of scope

- The window and templates (TINB2S07), media downloads (TINB2S08), creating Meta channels (TINB2S10).

## For the reviewer (independent: you did not see the work)

This maps requests from the internet to tenants (`docs/REQUIREMENTS.md` section 12). Check: no
parse, lookup or write before the signature; exact bytes; constant time; each entry only in the
tenant of its own route, never in a tenant named by another entry; the feature and channel status
checked; revoked and watermark signals only touch that tenant's rows; refusals uniform. Do not read
`autobuild/reports/TINB2S06.md` first. Runs on Opus at high instead of Fable; append to
`autobuild/FABLE_OWED.md`:
`| TINB2 | TINB2S06 | independent review of the Meta webhook route (signature before anything, per-entry tenant mapping, signals) done on Opus at high; Fable second look owed | autobuild/archive/TINB2/FABLE_OWED.md |`.
