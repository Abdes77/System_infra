STATUS: DONE

# TINBS14: independent isolation review of the whole track (design 6 and 13 L7)

This review ran on Opus at high, by an agent that had not seen the work. I read the brief, design
part-36 sections 6, 13 (L1 to L7) and D3 to D6 and D8, the SPEC items QINB.17 and QINB.95, the
`git diff origin/main --stat` and the code paths the brief names. I read no step report.

## Mutation spot-check of TINBS13's attack cases (before my own reading)

For each case I broke the guarding line, ran `pnpm vitest run packages/server/test/isolation/inbox.test.ts -t "attack <n>:"`, and then copied the original file back (checked with `diff`).

| Case | Guarding line I broke | Result |
| --- | --- | --- |
| 1 | `routes/inbox-hooks.ts` `findChannel`: `getTenantDb(route.tenantId)`. I changed it to take the tenant from the request host (`resolveTenant(hostname)`) when the host names one. | fails: `k1….erp.test: expected 401 to be 204` |
| 2 | `routes/inbox-hooks.ts` step 3: I removed `verification.outcome !== 'verified'` from the 401 condition. | fails: `expected 204 to be 401` |
| 5 | `inbox/leads.ts` `conversationMessages`: I replaced `readableConversation(store, b, input.conversationId)` with `{ id: input.conversationId }`. | fails: `expected 200 to be 404` |
| 9 | `inbox/leads.ts` `leadTimeline`: I replaced `readable(store, b.lead.typeId, input.leadId)` plus its `NotFoundError` with `{ id: input.leadId }`. | fails: `inbox.leads.timeline {…}: expected 200 to be 404` |
| 11a | `inbox/leads.ts` `leadConversations`: I removed the `filter: expr(eq(c.lead, lead.id))` filter and its post-filter `r.values[c.lead] === lead.id`. | fails: the other lead's message is in the answer |
| 11b | `inbox/leads.ts` `leadTimeline`: I added the conversation ids of the lead's threads (`inbox_threads` joined to `inbox_identities.lead_id`) to the ids the store returned. | **still passed**, so this is finding F-20 (below). After the repair it fails: the closed conversation's message is in the answer. |

## The eight points

1. **Route lookup and claim functions** (`3600_inbox_routes.sql`, `platform-api.ts`, `channels/store.ts`, `inbox/routes.ts`)
   - The primary key `(kind, external_id)` gives each account id one tenant.
   - `inbox_route_claim` inserts with `on conflict do nothing`. It raises `ROUTE_TAKEN` unless the existing row is this tenant's and this channel's. It locks an active tenant row.
   - `_release` deletes only `where tenant_id = p_tenant_id`.
   - `_find` returns tenant and channel only. `erp_client` has no table privilege.
   - `createChannel` claims with a fresh `newId()` before `commitChange`, and releases in the `catch` around the change. The `beforeWrite` seam is tested.
   - `removeChannel` releases only when `_find` still names this tenant and channel.
   - Reconcile works from `inbox_routes_of(ctx.tenantId)`, releases only its own orphans older than 15 minutes, and its audit and event hold channel ids and counts only.
   - Tenant deletion removes the routes.
   - No defect found. A low note: `_find` also answers for a suspended tenant. The hook then reads that tenant's channel row and secret before the proof, and refuses after it (401). Nothing is written.
2. **"Verify, then write" in `routes/inbox-hooks.ts`**
   - Before the HMAC, the route reads only the route (`_find`), the channel row of `route.channelId` in `getTenantDb(route.tenantId)` (kind `test`, same account) and its opened secret. Nothing is written.
   - The tenant status and features are checked after the proof, and so are the channel status and every item's `externalAccountId`.
   - An unknown account, a missing secret and a bad signature give the same `UNAUTHENTICATED` 401 body, checked with a dummy secret.
   - Low note, not repaired: the response time can tell an unknown account from a routed one. A routed account also costs one tenant read and one secret-box open, which the unknown path skips, so D5's "after the same work" holds for the answer but not for the timing. Only the existence of a test-channel account id can be learned. Rated low.
3. **HMAC** (`channels/test/webhook.ts`)
   - The body is read as bytes and decoded with `fatal: true, ignoreBOM: true`, so re-encoding it gives the exact bytes.
   - The signature is `v1=` plus hex HMAC-SHA256 of `<ts>.<body>`.
   - The comparison is `timingSafeEqual` after a length check.
   - The timestamp is `^\d{1,12}$`, and the `Math.abs` skew must be at most 300 s, so the window applies on both sides. `test-channel.test.ts` checks it at ±301 s.
   - No defect.
4. **System store**
   - In `packages/server/src`, only `inbox/records.ts` (and the existing `usage-sweep.ts`) import `@erp/records/system`.
   - `only()` refuses any type id that is not one of the three bound ids, on every method. The query is copied with the checked id.
   - Writers keep ids first with `commandId`: ingest `createOnce`, which covers lead, conversation and message (stored ids and command ids), and `outbound.ts` `store.create(typeId, { id: messageId, commandId, … })`.
   - `update` calls go by `expectedVersion`.
   - No defect.
5. **Socket check** (`egress/src/socket.ts`, `adapters/mail-socket.ts`)
   - IP literals in every spelling, private names, the block list and own domains are refused before DNS. There is one lookup and every answer must be public.
   - The clients get `checked.address` as host and a `pinnedLookup`. I confirmed that imapflow and nodemailer do no DNS for an IP host.
   - `servername` is the checked host and `rejectUnauthorized: true` is set. I confirmed in both libraries' source that `servername` reaches `tls.connect`. Tests cover a wrong name and an untrusted certificate on 993, 465 and 587.
   - The seam is refused by `setMailSocketForTests` and ignored by `activeSeam()` unless `APP_ENV=test`.
   - `createSocketResolver`, the only way to pass a resolver, port map or allowed addresses, is not exported from `@erp/egress`; only `@erp/egress/testing` uses it.
   - No defect.
6. **Ids re-checked before operational state** (`procedures/inbox.ts`, `inbox/leads.ts`)
   - Thread, delivery and lead state are read only for `idsOf(rows)` the caller's store returned, with `type_id` bound.
   - The timeline's message filter is built from conversation ids the store returned for a lead the store returned, then filtered again.
   - **Defect F-19 (medium), repaired.** In `inbox.leads.list` with `unreadOnly`, `nextCursor` was built from the last *state row read*, even when `store.getMany` had dropped that lead. A member who may not read a lead got its id and its `last_message_at` in the base64url cursor. TINBS13's case 13 checked only the raw text, so it missed this.
7. **Lead resolution** (`inbox/leads-resolve.ts`)
   - Keys come only from `provenKeys`. The email channel gives the sender address (the identity). The test channel gives the signed body's `from.email` and `from.phone`. Messenger and Instagram give none, and message text is never used.
   - `normalizeLeadKeys` drops kinds the channel (its kind comes from the channel row) does not prove.
   - Every statement names `db.tenantId` in the caller's single-tenant transaction, and the tables are protected.
   - No defect. Low note: an email `From` can be forged, so a forged sender joins the lead of that address within the same tenant. This is design L2's accepted rule and not cross-tenant. TINB4's auto-merge rule ("proven on both sides") should keep it in mind.
8. **Secrets**
   - Channel answers carry `secretNames` only.
   - Audit rows hold kind, account, setting names and secret names. Events hold ids.
   - Errors are coded (`MailSocketError`, `ValidationError` with path and code, `safeCode` for sends). Logs go through `scrubError`, and job messages through the runner's `scrubMessage`.
   - Case 7 plants secrets and searches answers, audit, outbox and logs.
   - No defect. Low note: the email route claims the mailbox address (`externalId`), not the IMAP account (host and user). So "two tenants never poll the same mailbox" holds for the address only, and polling the same IMAP account under another address needs that account's password.

## Findings

| Id | Severity | What | Repair | Test that fails without it |
| --- | --- | --- | --- | --- |
| F-19 | medium | The `unreadOnly` cursor named a lead the caller may not read (its id and last message time) | `packages/server/src/inbox/leads.ts` `unreadLeads`. It reads state rows in chunks until `limit` rows the store returned meet the filter, the rows end, or `UNREAD_SCAN_MAX` (1000) were read. The cursor names only the last state row whose lead the store returned in the call. With none to name, the list ends (decision line in `docs/DECISIONS.md`). | `TINB attack 14 (F-19)` in `packages/server/test/isolation/inbox.test.ts`. With the old `leads.ts` it fails: the decoded cursor holds the hidden lead's id. |
| F-20 | low | Case 11 passed with a timeline built from the operational rows | The case's setup gives the closed conversation its thread on the world lead's identity, as the ingest makes every conversation. No assertion was loosened. | Mutation 11b above fails after the change and passed before it. |

- Both findings have `"step": "TINBS14"`, `closedBy` set to `packages/server/test/isolation/inbox.test.ts` (which names F-19 and F-20), and matching lock entries.
- The build report was rewritten by `node tools/checks/findings.mjs --report --write`.
- No finding is left open, so there are no new `docs/HUMAN_TODO.md` items.
- `autobuild/FABLE_OWED.md` has the brief's row.

## Done when

- `pnpm verify` ran in the background and exited 0:
  - `check ok: … findings, notify-only, egress-only, selftest`
  - `Test Files  687 passed | 15 skipped (702)`, `Tests  25875 passed | 24 skipped (25899)`, `verify: ok`, `exit 0`
- `node tools/checks/findings.mjs --closed TINBS14` printed `findings ok: every finding of TINBS14 is closed by its test`.
- `--schema` printed `findings ok: docs/security/findings.json, docs/security/findings.lock.json and docs/THREAT_MODEL.md agree`.
- `--report` printed `findings ok: docs/BUILD_REPORT.md tells what docs/security/findings.json says`. All three exited 0.
- `pnpm test packages/server/test/isolation/inbox.test.ts packages/server/test/inbox` (no `INBOX_KPI`) gave `Test Files  20 passed (20)`, `Tests  247 passed (247)`. `packages/server/test/procedures/inbox.test.ts`, which covers the existing `unreadOnly` paging, also passes.
- `pnpm kpi:k1 --gate` ran in the background and printed `K1: 0 leaks (1246 cases, 0 failed; tenant tables covered 47 of 47; tenant procedures covered 106 of 106; tenant jobs covered 20 of 20)`, exit 0.
- The eight points are listed above, and `For the chain session:` is below.

Deviations:
- To repair F-19 I added a new attack case (14) instead of changing case 13, because the brief says to add cases and never loosen one.
- The F-20 repair adds setup in the attack file's `beforeAll` (a closed thread row) and changes no existing assertion.
- Besides the files the brief lists, I added one line to `docs/DECISIONS.md` for the `UNREAD_SCAN_MAX` choice, as the rules require for a choice.

Skipped: none (no live check in this step).

Search for existing code (rule 14): not applicable. This step is a platform-specific isolation review and its repair, and nothing was copied.

For the chain session: none. I found no problem outside the track. The low notes in points 1, 2, 7 and 8 are inside the track, below medium, and recorded here only:
- the hook's timing tells a routed account from an unknown one;
- `_find` answers for a suspended tenant;
- an email `From` can be forged within a tenant;
- the email route is keyed by address, not IMAP account.
