# T09E contract: outgoing webhooks

The names, tables, types and rules every step of T09E builds against. It settles
`docs/design/part-09.md` (2.16 to 2.22, 3.2, 4.3, section 5) against the code on this branch; where
it differs from the design or the spec, this file is right, and where the code differs from this
file, the code is right (say so under "Deviations"). No step edits this file.

Words: an *endpoint* is the address the platform calls, bound to one role; a *delivery* is one
event sent to one endpoint, with its retries; the *event id* is the outbox row id of the event.

## 1. What exists and is reused (never write a second copy)

| Piece | Where it is | Used for |
| --- | --- | --- |
| Standard Webhooks signature (Svix is the same scheme with other header names) | `packages/server/src/adapters/email-provider.ts`: `secretKey`, `signature`, `header`, `verifySvixSignature` | moved into `webhooks/sign.ts` and used by both |
| Sealed secrets | `sealSecrets`, `openSecrets`, `SecretBox`, `SecretsUnavailableError` (`src/connectors/secret-box.ts`); sealing refusal as `sealHook` in `src/workflows/hooks.ts` | endpoint secrets |
| Role store | `principalOf(db, { kind: 'role', userId: null, roleId }, requestId)` and `publishedConfig(tenantId)` (`src/workflows/principal.ts`): `buildServicePolicy`, published schema, `RunFailure('role_gone')` | the payload |
| Delegation check | `serviceRoleIssues` and `callerHolder`, extracted by T09ES01b (section 10) from `src/workflows/publish-check.ts` and `src/procedures/formulas.ts` | create, update, resume |
| Gate | `egress()` (`src/adapters/egress.ts`), `setEgressForTests`; `createTestEgress`, `startTestServer` (`@erp/egress/testing`) | the call |
| The platform's own hosts | `isOwnHost` of `src/domain.ts`, extracted by T09ES01b | refuse a call to a workspace |
| Records a caller may read | `readableRecords(store, items)` (`src/procedures/approvals.ts`), as `workflows.runs` uses it | `recordId` of `webhooks.deliveries` |
| The tenant's state with its billing applied | `runtimeReader()` (`src/middleware/tenant-state.ts`) with a test seam, as `src/jobs/workflows-trigger.ts` (`triggerJobHooks`) | fan-out, deliver |
| Jobs | `defineJob`, `defineSchedule`, `onEvent`, `enqueueJob(tx, name, payload, { runAt })`, `cancelJob`, `ctx.commit` (`@erp/jobs`); `runJobsUntilIdle`, `closeJobsHarness`, `resetJobs` (`@erp/jobs/testing`) | all background work |
| Event row | `outboxRow(tx, id)` (`@erp/db`); processed rows are swept after 14 days | custom events at delivery |
| Quota and usage | `defineQuota`, `quotaRefusal`, `noteLocalUsage` (`src/limits/quota.ts`), `FAIR_USE` (`packages/config/src/fair-use.ts`), `defaultUsageWriter` (`src/usage.ts`) | `webhooks.deliveries_month` |
| Plan limit with a default | `EMAIL_LIMIT_DEFAULTS`, `emailLimit` (`src/email/limits.ts`) | `webhooks.endpoints` |
| Hourly test slot | `takeHourlySlot` of `src/limits/hourly-slots.ts`, extracted by T09ES01b from `takeTestSlot` | `webhooks.test` |
| Fresh sign-in | `assertFreshSignIn`, `SIGNIN_FRESH_SECONDS` (`src/auth/index.ts`), as `signin.policySet` calls it | create, update, rotate |
| Mail to the administrators | `outboxHandlers` (`src/cron.ts`) with a handler as `src/domain-events.ts`; `tenantAdmins`; `sendEmail` tenant mail | the pause alert |
| Cleanup in slices | `src/jobs/workflows-cleanup.ts` (ctid arrays, 1,000 rows, `again`) | `webhooks.cleanup` |
| Statement counter | `countStatements` in `packages/server/test/workflows/triggers.test.ts` | "a save gains no statement" |
| Leak search | `packages/server/test/connectors/needles.ts` and `leak.test.ts` | KC2 |

`src/workflows/hook-signature.ts` (header `x-erp-signature`, incoming calls) is another scheme; it
stays as it is and is not used here.

## 2. Files

New, under `packages/server/src/webhooks/`: `sign.ts`, `events.ts`, `limits.ts`, `payload.ts`,
`deliver.ts`, `store.ts`, `pause-alert.ts`, `text.ts`, `locales/en.json`, `jobs.ts`
(`registerWebhookJobs()`, listed once in `registerServerJobs()`). Handlers of the three jobs:
`packages/server/src/jobs/webhooks-{fanout,deliver,cleanup}.ts`. Tests:
`packages/server/test/webhooks/`. Isolation cases live in
`packages/server/test/isolation/webhooks.test.ts` (the K1 suite reads only that folder), job entries
in `packages/server/test/isolation-jobs/webhooks.ts`, procedure inputs in
`packages/server/test/isolation-inputs/webhooks.ts`.

## 3. Tables: `packages/db/migrations/tenant/0930_webhooks.sql`

The columns, defaults, checks and indexes of design 3.2, and two columns more:
`webhook_deliveries.delivered_at timestamptz` (the claim's time of the last `2xx`; a redelivery and a later failure keep
it) and `webhook_endpoints.url_since timestamptz not null default now()` (set to `clock_timestamp()`,
after the row's lock, when `url` changes).
Named constraints
(`webhook_endpoints_name_length`, `_url_check`, `_events_count`, `_status_check`,
`_paused_reason_check`; `webhook_deliveries_status_check`, `_attempts_check`), both protected with
`tenant_fn.protect`, and one index more:
`webhook_deliveries_record_idx on (tenant_id, endpoint_id, record_id) where delivered_at is not null`
(section 6, deleted records). Plain tables, not dated parts: the unique key
`(tenant_id, endpoint_id, event_id)` cannot be kept on a table cut by time. Both are `keep` in
`TENANT_TABLES`: a sealed credential, and evidence of calls made outside the database.
`created_at` of a delivery is the event's own time (`ctx.event.createdAt`).

## 4. Signature: `webhooks/sign.ts`

```ts
export interface SignatureHeaders { id: string; timestamp: string; signature: string } // header names
export const WEBHOOK_HEADERS: SignatureHeaders; // webhook-id, webhook-timestamp, webhook-signature
export const SVIX_HEADERS: SignatureHeaders;    // svix-id, svix-timestamp, svix-signature
export function newWebhookSecret(): string;     // 'whsec_' + standard base64 of 32 random bytes
export function signWebhook(secrets: readonly string[], id: string, timestamp: number, body: string): string;
export function verifySignature(names: SignatureHeaders, secret: string | undefined, headers: Record<string, string>, body: string, nowSeconds: number): boolean;
export function verifyWebhookSignature(secret: string, headers: Record<string, string>, body: string, nowSeconds: number): boolean;
```

The HMAC key is the **decoded** base64 after `whsec_`; the signed text is `<id>.<timestamp>.<body>`;
the header is `v1,<base64>` per secret, joined by one space; tolerance 300 seconds. The header names
and this scheme were confirmed while planning in the source of the npm package `standardwebhooks`
1.0.0 (MIT, the scheme's own reference library), so the "from memory" line of design section 8 is
not written. The package is not added, installed or run by any step: the merged code
already does it, and the signature is proven with our own vectors and the email provider's tests. "Not
checked against the reference package" is stated in the T09ES01 report and in `docs/HUMAN_TODO.md`.

## 5. Events: `webhooks/events.ts`

```ts
export interface WebhookPayloadContext {
  store: RecordStore; policy: AccessPolicy;
  typeKeyOf(typeId: string): string | null;
  /** Whether this endpoint, at its present URL, already received this record (section 6). */
  deliveredBefore(): Promise<boolean>;
  event: { id: string; topic: string; payload: Json };
}
export interface WebhookEventDef {
  topic: string; feature: FeatureKey; labelKey: string;
  /** false: never offered for subscription (webhook.test). Default true. */
  subscribable?: boolean;
  /** The record the event is about, or null; the fan-out filters `type_ids` with it. */
  subject(payload: Json): { typeId: string; recordId: string } | null;
  payload(ctx: WebhookPayloadContext): Promise<Json | null>; // null: skipped, not_visible
}
export function defineWebhookEvent(def: WebhookEventDef): void; // a topic defined twice throws
export function webhookEvents(): readonly WebhookEventDef[];
export function webhookEvent(topic: string): WebhookEventDef | undefined;
```

`record.created`, `record.updated`, `record.deleted` (feature `core`) and `webhook.test` (feature
`webhooks.core`, `subscribable: false`). `registerWebhookJobs()` subscribes `webhooks.fanout` with
`onEvent` to the exact topic of every subscribable event, so it works again after `resetJobs()`; an
event defined after the job is registered subscribes at once (`jobByName`).

## 6. Payload: `webhooks/payload.ts`

Body: `{ id: <event id>, type: <topic>, createdAt: <ISO>, data }`, built when the call is made and
never stored, logged or put into an event or audit row.

- created, updated: `data = { typeId, typeKey, id, version, record }`; `record` is exactly
  `store.get(typeId, id)` of the role's store and `version` is `record.version` (values at delivery
  time). `null`, `ForbiddenError` or `NotFoundError` from the store: `null` (`skipped`, `not_visible`).
- deleted: `data = { typeId, typeKey, id }`. The record cannot be read any more, so: the role has no
  read on the type → `null`; the read rule has no `when` and no `via` → delivered; the read rule has a
  condition → delivered only when `deliveredBefore()`, else `null`. `deliveredBefore()` is true when a
  delivery of this endpoint and record has `delivered_at >= url_since`: the receiver knows the id. It
  forgets with the rows, after 90 days (written in `docs/API.md` and the threat model).
- `webhook.test`: `data = { endpointId, name }`.

At delivery the event's payload is read with `outboxRow`; when the row is gone (after 14 days), a
record event is rebuilt from the delivery's `type_id` and `record_id`, any other event ends
`expired`, code `event_gone`.

## 7. Jobs

| Job | Queue | Feature | Started by |
| --- | --- | --- | --- |
| `webhooks.fanout` | `automation` | `webhooks.core` | `onEvent` of each subscribable topic |
| `webhooks.deliver` | `webhooks` (new, T09ES01b) | `webhooks.core` | `enqueueJob`, payload `{ deliveryId }` or `{ resume: <endpoint id> }` |
| `webhooks.cleanup` | `bulk` | `core` (as `workflows.cleanup`: rows of a workspace whose key was switched off go too) | `defineSchedule`, 86,400 s |

**Rules for every state change** (they close the races between jobs and procedures; the tables at the end
of this section give every case):

- Lock order: the endpoint's row first, then the delivery's. A transaction that may change the endpoint
  takes it `for update` **from its first statement**: the result commit of a `2xx` and of attempt 7,
  the hold for `role_gone`, and `update`, `rotateSecret`, `remove`, `resume`. All others
  (fan-out, the other ends without a call, the claim, a failure of attempt 1 to 6, `redeliver`, a
  `{ resume }` slice) take it `for share`. Never first `for share` and then an update of the endpoint: two
  jobs that do so wait for each other (40P01). The outcome is known before the result commit begins, so
  the lock is too.
- A status read outside the transaction decides nothing: it is read again inside, under the lock.
- Times that are compared with each other (`url_since`, the claim's time, `next_at` against now) come from
  the database's `clock_timestamp()`, read after the endpoint's lock is held; `now()` is the time the
  transaction began and may be older than a change it waited for.
- Every change of a delivery to `queued` sets `next_at` (now, or the retry time), clears nothing of
  `delivered_at`, and names its job in `outbox_id` (or null for a `{ resume }` slice). `resume` and
  `redeliver` also set `attempts` 0.
- A job changes a delivery only `where status = 'queued' and outbox_id = <its event id>`. No row
  changed: another job or a person was faster. The transaction is then given up (a marker error thrown in
  `apply` and caught by the handler), nothing is written, not even to the endpoint, and the job ends.
- An endpoint becomes `paused` only `where status = 'active'`; `webhook.pause` is written only when that
  update changed a row, so a pause gives one event and one mail. A `disabled` endpoint stays disabled.
  The count of failures changes only on an `active` endpoint.
- No `held` row is ever left on an endpoint that is not `paused`: `resume` and disabling empty them in
  the transaction that changes the status.
- A change to `delivered`, `failed`, `skipped` or `expired` sets `finished_at`; one to `queued` clears it.
- Each commit has at least one event (`commitChange` needs one).

**The workspace's state** comes from `runtimeReader()`. Not `active`, or `webhooks.core` off (a trial's
or a read-only policy's effect included), or stage `restricted` or `shut` (as `startRun` refuses runs):
the fan-out writes nothing, and a queued delivery ends `expired`, code `workspace_off`, without a call;
it can be redelivered when the workspace works again. Limits come from the same state.

**Fan-out.** A read finds whether any endpoint may match (`events` holds the topic, `type_ids` null or
holding the subject's type, status `active` or `paused`; the event's own feature is on). None: return,
no commit. Else one `ctx.commit` (action `webhook.queue`) that selects them again `for share` and per
endpoint runs `insert … on conflict (tenant_id, endpoint_id, event_id) do nothing returning id`: of an
active endpoint `queued`, `next_at` now, with its job through `enqueueJob(tx, 'webhooks.deliver', …)`; of
a paused one `held`, no job. A `resume` at the same moment therefore either sees the new `held` row or is
seen by the fan-out.

**Deliver**, for `{ deliveryId }`:

1. The row is `queued` with this job's `outbox_id`, else return. `next_at` still ahead (a run that ended
   after its claim, step 5): `{ again: { afterSeconds: <what is left> } }`.
2. Ends without a call, each in one guarded `ctx.commit` that decides from the locked endpoint, in this
   order: endpoint gone or `disabled` → `expired`, `endpoint_off`; `paused` → `held`; the workspace's state
   → `expired`, `workspace_off`; `attempts` 7 → `failed`, `interrupted`, **not** counted towards the pause
   (nobody knows what the receiver answered). When the endpoint turns out `active` there after all, nothing
   is written and the run returns `{ again: { afterSeconds: 1 } }`.
3. Role store by `principalOf`; `role_gone` → `held`, code `role_gone`, and the pause, reason `role_gone`.
4. Payload `null` → `skipped`, `not_visible`. Quota (`quotaRefusal` of `webhooks.deliveries_month`) →
   `failed`, `quota`. An event that is gone and cannot be rebuilt (section 6) → `expired`, `event_gone`.
   None counts towards the pause.
5. **Claim**, in one short `commitChange` (action `webhook.claim`, not `ctx.commit`): under the locks,
   endpoint still `active` and its `url_since` the one step 4 judged a deletion by (else `again` after 1
   second), row guarded, `attempts < 7` → `attempts + 1`, and for attempt n of 1 to 6
   `next_at = <claim time> + WEBHOOK_RETRY_SECONDS[n - 1]`. It **returns** `url`, `host`, `secret_box` (with the
   previous secret and its end), the attempt and the claim's time, and the rest of the run uses only these, never the
   endpoint read before. Seven is so a hard cap on calls, and two calls are never closer than the retry
   times: whatever ends the run after the call (a crash, the 20-second limit), the job comes back, waits
   until `next_at` (step 1), claims the next attempt or, at seven, ends `interrupted` without a call.
   `TenantBusyError` at the claim itself has made no call and used no attempt.
6. Secrets: `SecretsUnavailableError` → outcome `secrets_unavailable`: retried like a failure, not
   counted towards the pause. An own host (`isOwnHost` of the claimed host) → outcome `self_host`, a
   failure like any other. Neither makes a call.
7. The call: `egress().request({ method: 'POST', url, headers, body },
   { hosts: [host], timeoutMs: 10_000 })` with **no transaction open**; headers `content-type:
   application/json` and section 4's three; signed with `current`, and with `previous` too while
   `previous_until` is in the future. Redirects are not followed (the gate's default). The answer's body
   and headers are not kept.
8. Right after the call: one `webhook_deliveries` usage item (`defaultUsageWriter`, then
   `noteLocalUsage`; a failed write is logged with `scrubError` and ignored, as `countSent` does).
9. **Result**, one guarded `ctx.commit` (action `webhook.deliver`): `last_status`, `last_code` (null for
   `2xx`, `http_<status>`, or the gate's code), `last_ms`, `payload_bytes`. `2xx` → `delivered`,
   `delivered_at` = **the claim's time**, endpoint count 0. `body_too_large` → `failed` at once (it can
   never succeed), not counted. Otherwise attempt n of 1 to 6 → `queued`,
   `next_at = now + WEBHOOK_RETRY_SECONDS[n - 1]`, a new job with that `runAt`. Attempt 7 → `failed`, the
   endpoint's count + 1; at `WEBHOOK_PAUSE_AFTER` (10) the pause, reason `failing`; that commit's action and
   event are `webhook.pause` `{ endpointId, reason }`.
   **`TenantBusyError` here never repeats the call**: the same commit is tried again, 250 ms after each
   refusal, until it lands or `ctx.signal` is aborted (the run's own limit). Only then does the job come
   back by step 1.

`WEBHOOK_RETRY_SECONDS = [60, 300, 1800, 7200, 21600, 54000] as const`. Only database errors throw. A
crash costs at most one extra call, with the same `webhook-id` (KC4).

**Deliver**, for `{ resume }`: takes the endpoint's `queued` rows without an `outbox_id`, 200 per slice
with `commitChange`, `again` until none is left ("Do bulk work in slices", `docs/HOWTO.md`), and decides
each slice from the endpoint locked `for share`: `active` → each row gets its job; `paused` again → `held`;
`disabled` or gone → `expired`, `endpoint_off`.

**Cleanup.** In slices of 1,000: deletes deliveries older than 90 days and deliveries whose endpoint
is gone. Then **stuck** rows: `queued`, `next_at` more than 24 hours past, **and no live job**: `outbox_id` is
null, or `outboxRow(tx, outbox_id)` (`@erp/db`, both outbox tables) gives null, a `processedAt`, or
`attempts >= 10` (`failEvent`: the job ended for good). They become `expired`, code `stuck`, so that
`webhooks.redeliver` can take them. A row whose event is still open is left alone however old: with one
place per workspace and receivers that hang, a backlog may wait longer than a day. The candidates are
read 200 at a time by `(next_at, id)` with a cursor kept inside the run, so rows left alone are passed over
and never read twice; after 15 seconds the run stops and the next day's goes on. Rows are taken
`for update skip locked` and checked again under the lock; cleanup locks no endpoint.
Stuck rows come from a job that ended for good, a key switched off, or a **tenant restore**: it marks the
outbox events written after its moment processed (`packages/server-admin/src/restore/swap.ts`,
`setAsideEvents`), so the `queued` rows it keeps have no job left; they end `expired`, `stuck`, at the next
cleanup and can be redelivered.

### Every state and event

**Endpoint.** `U`: locked `for update`; `S`: `for share`. "Refused": nothing is written. "–": no effect on the
endpoint's row.

| Event | Lock | `active` | `paused` | `disabled` | gone |
| --- | --- | --- | --- | --- | --- |
| `create` | per-tenant advisory | refused, `id_taken` | refused, `id_taken` | refused, `id_taken` | new row: `active`, count 0 |
| `update` of name, events, `typeIds` | U | changed | changed | changed | `NOT_FOUND` |
| `update` of `url` | U | changed, `url_since = clock_timestamp()` | the same | the same | `NOT_FOUND` |
| `update { status: 'active' }` | U + advisory | stays, no reset | refused, `paused` | `active`, count 0, reason null; limit counted | `NOT_FOUND` |
| `update { status: 'disabled' }` | U | `disabled` | `disabled`, reason null | stays | `NOT_FOUND` |
| `rotateSecret` | U | new `current`, 24 h `previous` | the same | the same | `NOT_FOUND` |
| `resume` | U | refused, `not_paused` | `active`, count 0, reason null | refused, `not_paused` | `NOT_FOUND` |
| `remove` | U | deleted | deleted | deleted | `NOT_FOUND` |
| `test` | none held during the call | – | – | – | `NOT_FOUND` |
| result `2xx` | U | count 0 | – | – | – |
| result: attempt 7 failed | U | count + 1; at 10 `paused`, `failing` | – | – | – |
| hold, `role_gone` | U | `paused`, `role_gone` | – | – | – |
| any other result or end, fan-out, claim, `redeliver`, `{ resume }` slice | S | – | – | – | – |
| cleanup | none | – | – | – | – |
| tenant restore | the restore's own | kept (`keep`) | kept | kept | – |

**Delivery.** `Q+`: `queued` with its job; `Q0`: `queued`, `outbox_id` null, waiting for a `{ resume }` slice;
"final": `delivered`, `failed`, `skipped`, `expired`. The lock is the endpoint's, then the row `for update`.
A job acts only on **its own** `Q+`: for every other state, a superseded job included, it ends quietly.

| Event | Lock | none | `Q+` | `Q0` | `held` | final |
| --- | --- | --- | --- | --- | --- | --- |
| Fan-out, endpoint `active` | S | `Q+` | – (conflict) | – | – | – |
| Fan-out, endpoint `paused` | S | `held` | – (conflict) | – | – | – |
| Fan-out, endpoint `disabled` or gone, or workspace off | S | nothing | – | – | – | – |
| Deliver: `next_at` ahead | none | ends | stays, `again` then | ends | ends | ends |
| Deliver: endpoint gone or `disabled` | S | ends | `expired`, `endpoint_off` | ends | ends | ends |
| Deliver: endpoint `paused` | S | ends | `held` | ends | ends | ends |
| Deliver: workspace off | S | ends | `expired`, `workspace_off` | ends | ends | ends |
| Deliver: `attempts` 7 already | S | ends | `failed`, `interrupted`, not counted | ends | ends | ends |
| Deliver: role gone | U | ends | `held`, `role_gone` (endpoint `disabled` or gone meanwhile: `expired`, `endpoint_off`) | ends | ends | ends |
| Deliver: payload null | S | ends | `skipped`, `not_visible` | ends | ends | ends |
| Deliver: quota | S | ends | `failed`, `quota` | ends | ends | ends |
| Deliver: event gone (not a record event) | S | ends | `expired`, `event_gone` | ends | ends | ends |
| Claim, endpoint `active` | S | ends | stays, `attempts + 1`, `next_at` | ends | ends | ends |
| Claim, endpoint not `active`, or `url_since` changed | S | ends | stays, `again` 1 s | ends | ends | ends |
| Claim: `TenantBusyError` | none | – | stays, no attempt used | – | – | – |
| Result `2xx` | U | nothing | `delivered` (whatever the endpoint's status now) | nothing | nothing | nothing |
| Result: failure of attempt 1 to 6, `secrets_unavailable`, `self_host` | S | nothing | `Q+` with a new job; the next run holds or expires it | nothing | nothing | nothing |
| Result: attempt 7 failed | U | nothing | `failed`, counted unless `secrets_unavailable` | nothing | nothing | nothing |
| Result `body_too_large` | S | nothing | `failed`, not counted | nothing | nothing | nothing |
| Result: `TenantBusyError` | none | – | stays; commit tried again in the run | – | – | – |
| Run cut or crashed after the claim | none | – | stays; next run waits for `next_at` | – | – | – |
| Job ended for good (`failEvent`) | none | – | stays until cleanup | – | – | – |
| `{ resume }` slice, endpoint `active` | S | – | – | `Q+` | – | – |
| `{ resume }` slice, endpoint `paused` | S | – | – | `held` | – | – |
| `{ resume }` slice, endpoint `disabled` or gone | S | – | – | `expired`, `endpoint_off` | – | – |
| `redeliver`, endpoint `active` | S | `NOT_FOUND` | refused | refused | `Q+`, attempts 0 (cannot occur; kept as a way out) | `Q+`, attempts 0; `skipped` refused |
| `redeliver`, endpoint not `active` or gone | S | `NOT_FOUND` | refused | refused | refused | refused |
| `resume`, row at most 24 h old | U | – | stays | stays | `Q0`, attempts 0 | – |
| `resume`, older row | U | – | stays | stays | `expired`, `held_too_long` | – |
| Disable | U | – | stays; its job expires it | `expired`, `endpoint_off` | `expired`, `endpoint_off` | – |
| Enable | U | – | stays (disabled and enabled again before its run: it is delivered) | cannot occur | cannot occur | – |
| `remove` | U | – | stays; its job expires it or cleanup deletes it | the same | cleanup deletes it | cleanup deletes it |
| Pause (attempt 7, `role_gone`) | U | – | the others stay; their next run holds them | the slice holds them | – | – |
| `rotateSecret`, `url` changed | U | – | stays; the next claim reads the new values, a call under way keeps its own | stays | stays | `delivered_at` stays, now before `url_since` |
| `test` | S for its one insert | `delivered` or `failed`, attempts 1 | – | – | – | – |
| Cleanup: older than 90 days, or endpoint gone | none | – | deleted; its job ends | deleted | deleted | deleted |
| Cleanup: stuck, no live job | none | – | `expired`, `stuck` | `expired`, `stuck` | – | – |
| Cleanup: `next_at` 24 h past, event open | none | – | stays | `expired`, `stuck` | – | – |
| Tenant restore | the restore's own | – | stays without a live job, then `stuck` | the same | stays | stays |

A result that finds its row changed ("nothing") changes the endpoint neither. `body_too_large` takes `S`
because it never counts.

**Pause alert.** `outboxHandlers['webhook.pause']` (the job `on.webhook.pause`): one tenant mail
(audience `member`, kind `webhook.alert`, `ref { kind: 'webhook', id: <endpoint id> }`) to each of
`tenantAdmins`, `idempotencyKey` `webhook.pause:<event id>:<user id>`. The mail names the endpoint's
name, its host and the reason; never the URL's path, a payload or a secret.

## 8. Procedures: group `webhooks`, feature `webhooks.core`, grant `manageMembers`, scope `tenant`

Inputs and outputs of design 4.3. Settled beyond it:

- `webhooks.events` leaves out `subscribable: false`; `label` is the text of `labelKey` from
  `webhooks/locales/en.json` (`webhookText`, on `catalogText` of `src/emails/text.ts`).
- Refusals are `VALIDATION` issues `{ path, code }`: `url` `invalid_url` (the gate's code or
  `self_host` in `message`; a URL holding `{{secret:` too), `events` `unknown_event`, `typeIds`
  `unknown_type`, `roleId` `role_not_found`, `roleId` `run_as_exceeds` (`message` the JSON of the
  issues), `id` `id_taken`, `id` `too_many_endpoints`, `secret` `secrets_unavailable`, `id`
  `rate_limited`, `status` `paused` (activate a paused endpoint with `resume`), `id` `not_paused`,
  `deliveryId` `not_redeliverable`. A wrong `expectedVersion`: `CONFLICT`, reason `version`. An id
  that is not this tenant's: `NOT_FOUND`.
- **Delegation.** `create`, `resume`, and `update` when it carries `url`, `events`, `typeIds` or
  `status: 'active'`, need the caller to hold all of the endpoint's role: `serviceRoleIssues` empty
  (`coverIssues` **and** `conditionIssues` on the published schema). Else an administrator could point a
  wider role's endpoint at an address of their own. `role`, `holder` and `schema` come from the
  **published** configuration, never a draft or preview.
- **Staff**: `create`, `rotateSecret`, `update` and `resume` answer `FORBIDDEN` when `t.actor.staffId` is
  set, before any other check: a support session must not leave a lasting copy of tenant data behind, and
  its sign-in time is always "now" (`procedures/push.ts`, `billing.ts`, `offline.ts` refuse alike).
- **Fresh sign-in**: `create`, `rotateSecret`, `resume`, `update` with `url` or `status`.
- **`webhooks.deliveries`**: `recordId` only for a record the caller may read now (`readableRecords` with
  the caller's own store), else null; the row itself is shown.
- `create` and enabling a disabled endpoint count `active` and `paused` endpoints against
  `webhooks.endpoints` (default 10) inside the write transaction, serialized per tenant.
- Enabling resets `consecutive_failures` and `paused_reason`. `rotateSecret`: the old `current`
  becomes `previous` for 24 hours; an older `previous` is dropped.
- `remove` deletes the endpoint's row; its deliveries go with the cleanup job.
- `test`: a delivery row of topic `webhook.test`, sent at once with the code of section 7 step 7,
  recorded `delivered` or `failed` with `attempts` 1; no retry, no quota, no usage item, no change of
  `consecutive_failures`; at most 10 an hour per endpoint; allowed on a paused or disabled endpoint.
- `redeliver`: `failed`, `expired`, `delivered` or `held` of an active endpoint → `queued`, attempts 0,
  `next_at` now, a new job; `delivered_at` stays.
- `resume`: only for `paused`, with the checks of an activation (staff, fresh sign-in, delegation, the
  role exists: `role_not_found`). Under `for update` the endpoint becomes `active` with count 0; `held`
  rows of the last 24 hours (`created_at`) become `queued`, `attempts` 0, `next_at` now, without an
  `outbox_id`, and one job `{ resume }` is queued; older `held` rows become `expired`, code
  `held_too_long`. Answers both counts.
- Disabling (`status: 'disabled'`) turns the endpoint's `held` rows and its `queued` rows without an
  `outbox_id` into `expired`, code `endpoint_off`, in the same `for update` transaction. Otherwise enabling
  it later would leave them `held` for ever: `resume` takes only a `paused` endpoint.
- Audit detail and events hold ids, the host, topics and codes; never the URL's path or query (some
  receivers put a token there), a secret or a payload.

## 9. Limits and keys

Feature key `webhooks.core`, off. Quota `webhooks.deliveries_month`: metric `webhook_deliveries`,
period `month`, default 50,000 as member `webhooksDeliveriesMonth` of `FAIR_USE` and `FairUse`; it is
grown by a job, so `QUOTA_SITES` gets no entry. Plan limit `webhooks.endpoints`: default 10 in
`webhooks/limits.ts`.

## 10. Prepared by T09ES01b

Pure extractions, behaviour unchanged, each used at once by the code it came from:

```ts
// src/domain.ts: a workspace's host or custom domain, or one of the platform's own hosts
export function isOwnHost(host: string): Promise<boolean>;
// src/limits/hourly-slots.ts: takeTestSlot of procedures/connections.ts, the limit an argument
export function takeHourlySlot(slot: string, recorded: number, max: number, now?: number): boolean;
// src/workflows/caller-holder.ts: callerHolder of procedures/formulas.ts, the same lines of workflows.ts
export function callerHolder(t: TenantContext): Promise<PublishHolder | null>;
// src/workflows/publish-check.ts: the two checks it makes for a workflow's service role
export function serviceRoleIssues(holder: PublishHolder, schema: SchemaView, role: RoleDef): CoverIssue[];
```

**The work queue `webhooks`** (`packages/db/src/queue.ts`): `perWorker` 8, `perTenant` 1, `attempts` 5,
retry delay 30 s, at most 3,600 s, polling 0.5 s. Reason: a call may hang for 10 seconds, and on
`automation` (4 places, one per tenant) one dead receiver would stop that workspace's workflows, and four
of them everybody's. A per-endpoint cool-down was the other way: it would write every waiting row again
at each cool-down and still use `automation`. Remaining: a workspace's own endpoints wait for each other,
and eight workspaces with hanging receivers fill one worker's webhook places until their endpoints pause;
workflows go on. No frozen test names the queues; `ensureQueues` creates it at start, so no migration.
`LAG_QUEUES` of `src/health/facts.ts` does **not** get it: slow receivers of customers must not make the
platform answer "not ready".

**Without a worker host** (today: the every-minute call of `packages/server/src/routes/cron.ts`) one receiver
that hangs would use up the 12 seconds in which everybody's jobs run, and a delivery cut off by what is
left would lose its result. So the queue gets **a pass of its own, after the sweep**, and the first pass
keeps its four queues and its options:

- `DrainOptions` (`packages/jobs/src/drain.ts`) gains `minStartMs?: number`, default `DRAIN_MIN_START_MS`: a
  job starts only while that much of the budget is left.
- When the first pass ran (`ran`: no live worker) and at least `WEBHOOK_DRAIN_MIN_MS` (12,000) of the call's
  20 seconds are left after the sweep, the route calls `drainOnce({ budgetMs: <what is left>, role:
  'client', kind: 'worker', queues: ['webhooks'], dispatch: true, minStartMs: WEBHOOK_START_MS })`,
  `WEBHOOK_START_MS` 11,000: a call of 10 seconds and its result. `dispatch` is true so that a delivery made
  by this minute's fan-out goes out in this minute. An error is logged and reported as the first pass's is;
  the answer's `drain` keeps its three numbers of the first pass.
- `CronRouteOptions` gains `webhookDrain?: false | CronDrain`; the default is this pass, or none when `drain`
  is given (tests).

Why not one pass with `webhooks` last: after its start-up work it never has 11 of 12 seconds left.
Remaining, and written in the runbook: without a worker a hanging receiver lets one delivery of the whole
platform through per minute until its endpoint pauses, and a minute whose jobs and sweep take over 8
seconds sends none; nothing is lost, it waits. A hosted worker (8 places) ends both.
