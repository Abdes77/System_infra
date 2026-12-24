# TINB2S10 review

Independent review of the TINB2S10 diff (64a5a739..1fd66061). I read the brief, the diff and the code it touches before reading the builder's report.

## Problems found

1. **MUST (security, cross-tenant route claim): the daily reconcile claimed a `whatsapp_account` route without proof.**
   `reconcileRoutes` (`packages/server/src/inbox/routes.ts`) took a WhatsApp channel's business account from its connection's *current* settings and claimed any "missing" account route straight away. `connections.update` lets an administrator change a connection's `businessAccountId` freely: the host does not change, so no secret is needed again. Nothing proves the account again after that.
   How it could be abused: a workspace proves its own number and account A, then edits the connection to name another business's account V. The next reconcile releases A's route and claims V's route unproven. That workspace then receives V's account-level webhook events, and V's real owner gets `inbox_route_taken` when connecting, so it can never connect.
   This breaks "no tenant can claim an account it cannot prove it holds" (must-close 1).
   **Fix:**
   - New `whatsappAccountProven` in `packages/server/src/inbox/channels/store.ts`. It reuses the store's own `metaAccountOf` and `proveAccount`, so there is no second connection check. It answers true only when the connection is this tenant's, is `whatsapp_cloud`, is active and names both the number and the account, and `account_check` (through `callConnector`, no transaction open) lists the number.
   - The reconcile now calls it, for the account's receiving channels, before it claims a missing account route. `readChannels` also reads `connection_id`. An unproven account is left unclaimed (logged by code only) and tried again on the next run.
   - Moving a route to another channel of an account the tenant already held is unchanged.
   **Tests:**
   - New case in `packages/server/test/inbox/reconcile.test.ts`: "never claims the route of an account its connection now names but does not prove (review)". The connection is edited to another account; the old route is released, the other account is not claimed and the channel stays `active`. Once the fake Graph lists the number, the account is claimed. I confirmed this case fails without the fix.
   - That describe block now has its own fake Graph API (`/{waba}/phone_numbers`) behind the test gate, so the existing "claims it again when missing" and "another tenant holds" cases go through the proof.
   **Records:** a `docs/DECISIONS.md` line.

## Checked, no change needed

- **Connection checks:** `metaAccountOf` reads the connection through the tenant read transaction and also compares `tenantId`. It checks the connector per kind (`whatsapp_cloud` or `meta_messaging`) and `status = 'active'`. `externalId` must equal `phoneNumberId`, `pageId` or `instagramAccountId`, else `inbox_connection_invalid`. The channel's settings hold no account id: Meta settings must be empty.
- **Proof before claim:** `provenAccount` runs `account_check` with the connection's own token before `claimRoute` and `claimAccountRoute`. A failed call, another number, another Page or another Instagram account gives `inbox_account_unproven`, with the call code only. The Page and Instagram pairing is checked before the claim.
- **Update:** `update` with a different `connectionId` proves again and claims the new business account's route first. The old route follows the tenant's channels through `settleAccountRoutes`. `externalId` cannot be changed.
- **Widget:** the key comes from `generateWidgetKey` and the signing secret from `newWidgetSigningSecret`. A given `externalId` or secret is refused. Origins and greeting go through `widgetSettingsSchema`.
- **New procedures:**
  - `inbox.whatsapp.templates.list`: `effect: 'read'`, feature `inbox.whatsapp`, grant `customize`.
  - `inbox.whatsapp.templates.sync`: `change`, feature `inbox.whatsapp`, grant `customize`. At most 10 an hour per tenant and channel through `countRequest`.
  - `inbox.widget.rotateKey`: `change`, feature `inbox.widget`, grant `customize`. Version is checked under the row lock.
  - Each has an isolation input. The `create` swap uses B's connection. The billing matrix and the ARCHITECTURE rows are present.
- **No secrets in output:** answers, audit rows and events carry secret names and connection ids only.
- **Rollback on failed write:** the route release on a failed write covers the account route this call claimed.
- **Licences:** `THIRD_PARTY.md` rows exist for the ported proof rule and the test cases. Nothing is copied from n8n, the SPEC section 4 projects, or under a forbidden licence. There is no duplicate connection check or channel store.
- **Frozen files:** the step changed none (`packages/*/test/contract/**`, `docs/contracts/**`).
- **FABLE_OWED:** I appended the row the brief asks for to `autobuild/FABLE_OWED.md`.

## Commands run

- `pnpm test` on these files: 7 files, 613 tests passed.
  - `packages/server/test/procedures/inbox-channels-2.test.ts`
  - `packages/server/test/procedures/inbox-admin.test.ts`
  - `packages/api-contract/test/contract.test.ts`
  - `packages/server/test/inbox/reconcile.test.ts`
  - `packages/server/test/isolation/procedures.test.ts`
  - `packages/server/test/billing-stage/matrix.test.ts`
  - `packages/server/test/isolation/inbox.test.ts`
- `pnpm verify`: exit 0 in 844 s (within the 900 s limit, with little margin).
- `pnpm kpi:k1 --gate` (in the background): 0 leaks; 1536 cases; tenant procedures covered 135 of 135; jobs 34 of 34.
