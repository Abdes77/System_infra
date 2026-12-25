# TINB2S06 review: the Meta webhook route, the Meta signals and the human-reply event

Reviewed: `git diff 0a784abd..617eccd7` (route `packages/server/src/routes/inbox-hooks.ts`, `packages/server/src/inbox/signals.ts`, the revoked-token call in `inbox/send/job.ts`, `test/inbox/meta/{hooks,kpi}.test.ts`, DECISIONS and THIRD_PARTY rows). I read the step report only after the review.

## Problems found

1. **Medium (correctness, delivery watermark): fixed.** `applyWatermark` picked every recorded part of the identity's outbound messages that were behind the watermark (up to `WATERMARK_BATCH` = 200, ordered by provider id). `applyDeliveryStatus` only moves a message by its *last* part and answers `ignored` for every earlier part. Earlier parts therefore took places in the batch while changing nothing. With enough split messages behind a watermark, the last parts (and the messages stored without parts) fell outside the batch and were never moved. Messenger and Instagram report delivery and read mostly through watermarks, so those statuses were lost.
   - Change: the parts branch of the query now selects only each message's last part (`p.part = max(part)` of that message). `WATERMARK_BATCH` is exported for the test.
   - Test: `hooks.test.ts`, "a watermark moves a message split into parts by its last part, however many parts come before". It uses a message with `WATERMARK_BATCH + 1` parts that sort before its last part, plus a message without parts that sorts after them. Both must become `delivered`. Without the fix the test fails with `['sent','sent']`, which I checked by disabling the clause and running it again.
2. **Low (noted, not changed): a human-reply event can repeat after a newer outbound.** A redelivered echo is deduplicated only when the thread's `last_outbound_at` still equals the reply's time. Suppose a later outbound (ours or another human reply) moved that time before Meta redelivered the body, for example after a `503` caused by another entry of the same body. Then the same reply writes `inbox.thread.human_replied` a second time, with its original `at`. There is no row keyed by the reply's provider id to deduplicate against, because the design keeps no message row for it. A duplicate takeover signal is harmless, while dropping a real late reply would not be, so I left this as it is. TINB3's subscriber should treat the event as idempotent per `(conversationId, at)`.
3. **Info: accepted deviation.** The route also accepts channels in `error` as well as `active`. This is recorded in DECISIONS and is needed so that Meta's `unblock` reaches a `meta_policy_blocked` channel. `paused`, `disabled` and `unverified` channels are still dropped (tested).

## Checked, no problem

- Signature before anything: the exact bytes go to `verifyMetaSignature` (HMAC over the bytes, fixed-shape header, `timingSafeEqual`) inside `checkSignature` before any `JSON.parse`, route lookup or tenant read. A missing, wrong or other-bytes signature, or no `META_APP_SECRET`, all get the one `refuseAfterFloor` 401 (tested, with identical bodies). `413` comes before the signature; `400` only for a proven body.
- Per-entry tenant mapping: each WhatsApp change is a unit mapped by its own `value.metadata.phone_number_id`. Page and Instagram entries are mapped by their entry id. Account-level changes go through the `whatsapp_account` route. Parsed items are also filtered to the unit's kind and account (`own`), so nothing a parser yields can land in another entry's tenant. `inbox_route_find` answers only active tenants. Each unit also checks that the channel row matches (kind, external id, receiving status) and that the tenant has the features `inbox.core` and `inbox.whatsapp`/`inbox.meta`. Tests: A+B in one body for WhatsApp and Messenger, the wrong kind, an unknown account, a feature off, a paused channel, a suspended tenant.
- Signals touch only that tenant: every query is scoped by `tx.tenantId` and the channel id. `whatsappChannelsOfAccount` joins two tenant tables of the same tenant (no platform join). Revocation was tested against another account in the same tenant and against tenant B.
- `connection_revoked`: sets the channel `error`, notifies once (`inbox.channel.error`), and is idempotent on redelivery. The send job calls the same handler for Graph auth codes (Messenger keeps the subcode, so window-closed `meta_10_<subcode>` is not counted as revoked). Tested end to end with a fake Graph returning 190.
- Policy events: the 4 source cases are ported and posted signed. A block is applied only to an `active` channel and never from before the channel existed. An unblock clears only `meta_policy_blocked`.
- The human-reply event payload is `{ conversationId, at }` (the test asserts the payload exactly and that the text is absent). An echo of our own send changes nothing. The DECISIONS line is present.
- Reuse: one route module and the same `inbox_route_find`, `stageInbound`, `applyStatuses` and refusal helper. There is no second lookup or signature check.
- Licences: THIRD_PARTY rows are present for the ported signal handlers and policy tests (owner's own code). Nothing is copied from n8n or the SPEC section 4 projects.
- Frozen contract files: none changed by the step.

## Commands run (after the fix)

- `pnpm test packages/server/test/inbox/meta packages/server/test/inbox/hooks-test.test.ts packages/server/test/inbox/send/job.test.ts`: 5 files, 79 tests passed before my test was added; `hooks.test.ts` now has 19 tests, all passing (6.5 s).
- `INBOX_KPI=1 pnpm test packages/server/test/inbox/meta/kpi.test.ts --silent=false`: passed and printed `KINB4 full: 300 webhooks + 120 replays over 3 tenants, 360 messages; lost 0, duplicates 0, wrong tenant 0; answer p95 25.1 ms (target 150 ms)`. The default run does not show console output; `--silent=false` is needed to see the line.
- `pnpm verify`: exit 0, `verify: ok in 878.8 s`. This is within the 900 s limit but close to it; this step's own tests add about 25 s.

## Files changed by this review

- `packages/server/src/inbox/signals.ts`: watermark selects last parts only; `WATERMARK_BATCH` exported.
- `packages/server/test/inbox/meta/hooks.test.ts`: the new watermark test.
- `autobuild/FABLE_OWED.md`: the row the brief asks for (commit 617eccd7).
