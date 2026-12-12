No changes needed.

Checked (diff 283e7210..8bccc6e3):
- Feature keys: `inbox.core`, `inbox.email`, `inbox.test` added as `{ key, description }`, off (no plan gets them; the test plans in `packages/server/src/testing.ts` and `packages/server/test/billing/support.ts` exclude `inbox.*` like the other later keys; the expected list in `packages/api-contract/test/contract.test.ts` gained the three keys, not loosened).
- Catalog `packages/server/src/inbox/locales/en.json`: channel kind names for all six kinds, the error codes of design 5 and QINB.3 (`inbox_not_bound`, `inbox_type_missing`, `inbox_field_missing`, `inbox_field_type`, `inbox_binding_stale`, `inbox_route_taken`, `inbox_no_channel`, `suppressed`), `conversation.untitled`, `lead.unknown`, `message.attachmentsLeftOut` with `{count}`; no notification texts.
- `inboxText`: own-property lookup (no prototype keys such as `constructor`), missing key and missing value both throw; tested.
- `channels/contract.ts` against the source `packages/core/src/contracts/channel.ts` at 5e75fe36 (clone HEAD checked): capabilities identical apart from quoting and the added `test` kind; `contactExternalId` renamed `identityExternalId`; no `contact` word left in code; ids are lower-case `Uuid`; `ChannelAdapter` has design 11's `{ kind, capabilities, verify?(req, ctx), parse?(req), send(channel, parts, idempotencyKey) }`; zod schemas present for every named type. The `parts`-is-one-`SendParts` choice is recorded in `docs/DECISIONS.md` and consistent with the per-part idempotency key of D11.
- `NormalizedInbound.sender` carries external id, display name, phone and email for lead matching.
- Registry: duplicate kind throws, unknown kind throws; tested.
- Limits 20 and 2000 as in the spec.
- Tests: every case of the source `channel.test.ts` is ported (all `it` blocks matched), plus registry, text, schema and limits cases; none assert nothing.
- `THIRD_PARTY.md`: two rows "owner's own code" (count 1 → 3) naming `contract.ts` and the test; no third-party copy, nothing from n8n or SPEC section 4. No frozen contract file changed.

Commands run: `pnpm test packages/server/test/inbox/contract.test.ts` (26 passed), `pnpm check` (check ok, includes feature-keys, no-crm-code, literal-text, licences), `pnpm verify` (`verify: ok`, exit 0).
