STATUS: DONE

# TINB2S06: the Meta webhook route, the Meta signals and the human-reply event

## Done when

1. **`pnpm verify` exits 0 within 900 s.**
   `(time pnpm verify)` in the background: `verify: pnpm check ok in 61.5 s`, `verify: pnpm test ok in 873.3 s`,
   `verify: ok in 873.5 s`, `EXIT 0` (Vitest: 32638 passed, 32 skipped).
   An earlier run that I wrapped in `timeout 900` was cut off by that wrapper at 900.0 s while its last
   browser files were running. It had no failing test. The machine's verify takes 830 to 910 s; TINB2S05
   recorded 829 s and 908 s.

2. **`pnpm test packages/server/test/inbox/meta packages/server/test/inbox/hooks-test.test.ts packages/server/test/inbox/send/job.test.ts` passes.**
   `Test Files  5 passed (5)`, `Tests  79 passed (79)`, 14.3 s.

3. **`INBOX_KPI=1 pnpm test packages/server/test/inbox/meta/kpi.test.ts` passes and prints the KINB4 reading.**
   I ran it with `--silent=false` so the console shows, as TINB2S17 did. `Tests  2 passed (2)`, 18.4 s:
   ```
   KINB4 fixtures: 48 recorded webhooks, 43 messages staged and stored
   KINB4 full: 300 webhooks + 120 replays over 3 tenants, 360 messages; lost 0, duplicates 0, wrong tenant 0; answer p95 25.8 ms (target 150 ms); statuses {"200":420}
   ```
   Short form, inside `pnpm test`: `KINB4 short: 30 webhooks + 12 replays over 3 tenants, 36 messages; lost 0, duplicates 0, wrong tenant 0; answer p95 26.1 ms`.

4. **The source's account-event and policy-event cases mapped to their new tests** (all in
   `packages/server/test/inbox/meta/hooks.test.ts`):

   | Source case | New test |
   |---|---|
   | whatsapp `server.db.test.ts` "revokes every number of an account the business removed the app from, and records quality" (revoke part) | `signals` › "the app removed from a business account: every WhatsApp channel of that account in its tenant is revoked, the admins told once; B's untouched" (a second number on the same account revoked too, a number on another account and other tenants untouched, a redelivery notifies nothing more) |
   | the same case (quality part) and the template status of `webhook.ts` | `signals` › "an account event without a route is dropped; template status and quality updates are counted, nothing changes" (counted, not stored; TINB2S07 keeps template rows) |
   | pipeline `signals.db.test.ts` "revokes the connection and ignores what arrives for it afterwards" | the account revocation test above, and `a revoked token found while sending` › "Graph code 190 on a send: …" |
   | pipeline `signals.db.test.ts` "stores a reply from the provider inbox and hands the conversation over" | `signals` › "a person's reply from WhatsApp's own app sets the thread's last outbound time and writes inbox.thread.human_replied without text, once" (no message row and no lock; the event is TINB3's contract) |
   | pipeline "knows the parts a send step noted…" / "never treats an attributed echo as ours by its text" (the provider-id part) | the same test: an echo whose provider id is one of our outbound messages changes nothing |
   | pipeline "applies a read watermark to what was sent before it, and only that" | `signals` › "a delivery and a read watermark move the messages sent before them forward, never backward" |
   | messenger `server.db.test.ts` "policy enforcement events" 1: "marks only the named connection blocked, and an unblock clears it" | `policy enforcement events` › "marks only the named channel blocked, and an unblock clears it" (also: messages are still staged while blocked) |
   | 2: "ignores an event from before the connection was made, and unknown accounts" | "ignores an event from before the channel was made, and unknown accounts" |
   | 3: "never lets an unblock switch on a connection that was stopped for another reason" | "never lets an unblock switch on a channel that was stopped for another reason" |
   | 4: "keeps a warning on the Instagram connection it names" | "a warning on the Instagram channel it names is counted; no channel changes" (there is no `state` column to keep it in; see Deviations) |

   The brief's other route cases are in the same file. The handshake right and wrong. `413`. One `401` for each of
   these: no signature, a wrong signature, a valid signature over other bytes, a malformed signature, and no app
   secret; all give the same body and nothing is staged. A proven body that is not a webhook gets `400`. One WhatsApp
   body naming numbers of A and B stages each only in its own tenant, and so does one Messenger body (an Instagram
   entry too, and a Page id posted as `instagram` is dropped). Dropped: an unknown account, a tenant with `inbox.meta`
   off, a paused channel, and a suspended (billing `shut`) tenant, which lands again once it pays. `503` with
   `retry-after`, and the redelivered body is staged once.

## Durations of the new test files (from verify's `.tmp/verify/vitest.json`)

- `packages/server/test/inbox/meta/hooks.test.ts`: 3.4 s (18 tests)
- `packages/server/test/inbox/meta/kpi.test.ts`: 9.6 s, short form (2 tests; the KINB1 short form takes 9.0 s in the same run)
- `packages/server/test/inbox/send/job.test.ts` (unchanged): 12.0 s

## What was built

- `packages/server/src/routes/inbox-hooks.ts`: `GET` and `POST /api/inbox/hooks/meta` in the existing hook module.
  - The `POST` reads exact bytes, at most 1 MiB. It then checks `verifyMetaSignature(META_APP_SECRET, bytes, X-Hub-Signature-256)` through `checkSignature`. A refusal is `refuseAfterFloor` (the uniform `401` of `inbox/refusal.ts`).
  - Only then is the body decoded and parsed. Each WhatsApp change maps by its own `phone_number_id`, account changes by the entry's business account (`whatsapp_account`), Page and Instagram entries by their id.
  - For each, the route runs `inbox_route_find`, then `getTenantDb`, the channel row (kind and account match), and the tenant's runtime features. Results are cached per request.
  - Each part is then parsed by `parseWhatsAppEntry` or `parseMetaMessagingEntry` and staged with `stageInbound`. `applyStatuses` and `applySignals` run in that tenant only. Items naming another account are filtered out.
  - Answers: `200`; `503` with `retry-after` on a `retry` status or a failure. A failure is per entry, so other entries still land.
- `packages/server/src/inbox/signals.ts`, beside `applyStatuses`:
  - `applySignals` and `applyAccountSignals`;
  - `markConnectionRevoked` (channel `error` with `connection_revoked`, plus one `inbox.channel.error` notification on the move);
  - `revokesConnection`, which classifies `meta_<code>[_<subcode>]` through `classifyGraphError`/`graphFailureKind`;
  - the human reply (`last_outbound_at` never moved backward, and the event `inbox.thread.human_replied { conversationId, at }` in the same `commitChange`);
  - the watermark (through `applyDeliveryStatus`, in one change);
  - the policy block and unblock (`meta_policy_blocked`).
  Every signal is its own `commitChange` and is rolled back when it changes nothing.
- `packages/server/src/inbox/send/job.ts`: on a send failure that `revokesConnection` judges revoked, it calls `markConnectionRevoked` before failing the message.
- `docs/DECISIONS.md`: six lines. They cover the reuse line the brief gave, the `inbox.thread.human_replied` contract, and the choices below. `THIRD_PARTY.md`: two rows, for the signals port and the ported policy test cases.
- Reuse (rules 14 and 15): no second route module, lookup, signature check or staging. The route reuses `inbox_route_find`, `stageInbound`, `applyStatuses`, `checkSignature`/`refuseAfterFloor` and `inbox/meta/signature.ts`. No generic-library search was needed: Meta's webhook format and signature already exist in the repository from TINB2S02, S04 and S05.

## Deviations

- **A channel in `error` takes Meta's webhooks like an `active` one.** The brief said `active`, but Meta's `unblock` must reach a blocked channel, and the source's ported policy case 1 requires it. The source also stored messages while an account was blocked. `paused`, `disabled` and `unverified` channels take nothing. This is in DECISIONS.
- **The policy `warning` is counted, not kept.** `tenant.inbox_channels` has no `state` column, and adding a migration is outside this step. A `block` also notifies the administrators (`inbox.channel.error`, code `meta_policy_blocked`), the same as every other move into a channel error.
- **Human reply.** No outbound message row and no text are stored; the takeover is TINB3's. An echo is "ours" when its provider id is an outbound message or part of the channel. The source's text matching of unattributed Instagram echoes is not ported, because our sends carry the `inbox.send:` metadata marker, which the adapter already drops. A redelivery that finds its own time in `last_outbound_at` writes nothing. A redelivery after a later outbound message would emit the event again, so TINB3's subscriber must be idempotent.
- **`503` follows the test route's rule.** It is sent for a status answered `retry`, not for a `failed` status kept on its part (`held`), which needs no redelivery.
- **The `whatsapp_account` route is checked against its channel.** It must name a WhatsApp channel of the found tenant. Revocation reaches the tenant's WhatsApp channels whose `whatsapp_cloud` connection settings hold that business account, through a join of two tenant tables.
- **The revoked-token-while-sending test is in `meta/hooks.test.ts`**, which the brief allows. It uses the fake Graph with code 190.
- **No new catalog keys** were needed in `inbox/locales/en.json`.
- **I did not append the `autobuild/FABLE_OWED.md` line.** The brief's "For the reviewer" section puts it with the review, the line needs the commit hashes, and rule 11 lets me write only my report under `autobuild/`.

Skipped:
- The live Meta delivery check, because no Meta app exists. The route is proven with the recorded source fixtures. The existing `docs/HUMAN_TODO.md` entry 9.TINB2-2 (the live Meta connector check, `pnpm test:live inbox-meta`) covers the account. The brief names no new HUMAN_TODO line.

UI deferred (for `autobuild/UI_DEFERRED.md`): none. This step builds no screen; the channel error it sets is shown by existing channel views and notifications.
