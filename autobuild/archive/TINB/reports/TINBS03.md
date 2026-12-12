STATUS: DONE

Done when:
- `pnpm verify`: exit 0 (final run printed `verify: ok`, `EXIT 0`).
- `pnpm test packages/server/test/inbox/contract.test.ts`: 26 tests passed (the source's channel contract cases, registry duplicate throws, unknown kind throws, `inboxText` of a missing key throws, plus schema, limits and text cases).
- `pnpm check`: `check ok: layout, pins, licences, ..., feature-keys, ..., no-crm-code, literal-text, ...`.
- `grep -c "owner's own code" THIRD_PARTY.md`: 3 (was 1); the new rows name `packages/server/src/inbox/channels/contract.ts` and the test.

Built: three feature keys (off), `inbox/locales/en.json` + `text.ts` (`inboxText(key, vars?)`, missing key or value throws), `channels/contract.ts` (port of the source's channel contract, zod schemas), `channels/registry.ts` (`registerChannel`, `channelAdapter`, duplicate throws, plus `resetChannelRegistryForTests`), `limits.ts`, `packages/server/test/inbox/contract.test.ts`.

Port used (rule 15): `packages/core/src/contracts/channel.ts` and `channel.test.ts` from commit 5e75fe36. Nothing searched on npm (rule 14 does not apply: platform glue and the owner's own contract).

Deviations:
- Outside the Owns list, needed so existing tests stay green with three new keys: `packages/server/src/testing.ts` and `packages/server/test/billing/support.ts` (test plans do not get `inbox.*`, a test grants them by override; without this the `standard` plan of the test database gained them and `tools/seed/platform.test.ts` failed), and `packages/api-contract/test/contract.test.ts` (the expected key list gains the three keys; not a frozen file).
- `ChannelAdapter.send(channel, parts, idempotencyKey)`: `parts` is one `SendParts` (message plus target), not an array, since the send job splits text and calls `send` once per part; `verify(req, ctx)` takes `ChannelContext | null`. Recorded in `docs/DECISIONS.md`.
- Source's `WindowFallbackResolver`/`WindowFallbackRequest` (agency and business ids, WhatsApp templates) not ported; left to TINB2. `contactExternalId` is `identityExternalId`; `sender` kept as the field name. Source's ids replaced by `Uuid` (lower-case) and `tenantId`/`channelId`.
- Catalog also has a few extra error texts (`inbox_no_channel`, `inbox_channel_limit`, `inbox_send_limit`, `window_closed`, `send_failed`, `login_failed`, `connection_failed`) and the registry's two error texts; notification texts left to TINBS12.

Skipped: none.

UI deferred: none (no screen in this step).
