# Public API

The public API lets a customer's own software call a workspace with plain JSON. It is the same
contract as the apps use, restricted to the procedures marked public. Design: `docs/design/part-09.md`
sections 2.3 to 2.12; how it is built: `docs/ARCHITECTURE.md` section 10 ("Public API (track T09D)").

## What it is

- Plain JSON over `POST https://<workspace host>/api/v1/<group>/<name>`, for example
  `POST /api/v1/records/list`. The input is the JSON body; the answer is the JSON output of the
  procedure. The procedures, their rules (permissions, hidden fields, feature keys, locks) and
  their inputs and outputs are those of the apps: nothing is written twice.
- The operations are the procedures marked `publicApi: true` in their meta. Today these are the
  eight of `records`: `records.create`, `records.get`, `records.labels`, `records.list`,
  `records.remove`, `records.search`, `records.totals` and `records.update`.
- The feature key is `api.keys`; a workspace without it gets `NOT_FOUND`, as for an unknown path.
- The keys (creating, listing and revoking them) and the `/api/v1` handler come with track T09A.
  Until then only the document below is served; a call to an operation answers as an unknown path.

## The document

- `GET /api/v1/openapi.json` answers the OpenAPI 3.1 document of the public operations. It holds no
  tenant data, is the same for every host and is cached for five minutes
  (`cache-control: public, max-age=300`). It is served by `packages/server/src/routes/openapi.ts`.
- The document is committed at `packages/api-contract/openapi/v1.json` and regenerated with
  `pnpm api:openapi`. The check `public-api` (part of `pnpm check`) fails when the committed file
  differs from what the contract generates, so it never lags behind.

## Authentication

- Send `Authorization: Bearer <key>`. A key acts as its role: it sees and does what that role may,
  and hidden fields stay hidden.
- No cookie is accepted under `/api/v1`, and no key is accepted on `/api/rpc` (design 2.7 to 2.9).
  The apps keep their cookie sign-in; the two doors never mix.

## Errors

The answer of a refused call is JSON with `code`, `status`, `message` and, for some codes, `data`.
These are the codes of `ERROR_CODES` in `packages/api-contract/src/errors.ts`, with the statuses of
the responses in `v1.json`.

| Code | Status | Meaning |
| --- | --- | --- |
| `UNAUTHENTICATED` | 401 | No valid key. |
| `FORBIDDEN` | 403 | The key's role may not do this; `data.reason` may say why. |
| `NOT_FOUND` | 404 | Unknown path, or the workspace lacks the feature. |
| `VALIDATION` | 422 | The input is invalid; `data.issues` lists what was refused. |
| `CONFLICT` | 409 | The write was based on an outdated state; `data.current` and `data.fields` or `data.reason`. |
| `TENANT_LOCKED` | 402 | The workspace is locked. |
| `TENANT_READ_ONLY` | 402 | The workspace is read-only: only reads answer. |
| `REFRESH_REQUIRED` | 409 | An app-only answer (client build too old); `data.minBuild`. Not expected from a key. |
| `SEAT_LIMIT` | 402 | No seat left; `data.used` and `data.limit`. |
| `QUERY_LIMIT` | 422 | A list or total on a large record type needs an index; `data.code`, `data.typeId`, `data.field`. |
| `SIGNIN_REQUIRED` | 403 | An app-only answer (the session must sign in again); `data.reason`, `data.methods`, `data.secondFactor`. Not expected from a key. |
| `AI_DECLINED` | 422 | The assistant declined the question, also after the fallback; `data.model` answered last. |
| `AI_UNAVAILABLE` | 503 | The assistant cannot answer now; `data.reason` is `route` (not configured) or `provider`. |
| `RATE_LIMITED` | 429 | A request limit is used up; `data.scope` and `data.retryAfterSeconds`, with `Retry-After`. |
| `TENANT_BUSY` | 429 | The workspace has too much work in flight; `data.retryAfterSeconds`, with `Retry-After`. |
| `QUOTA_EXCEEDED` | 402 | A quota of the workspace is used up; `data.key`, `data.used` and `data.limit`. |
| `NETWORK_NOT_ALLOWED` | 403 | An app-only answer: the workspace may only be used from its own networks, and the session's request comes from another or shows no address. Not expected from a key. |

## Rate limits and quota (with T06C and T09A)

Limits arrive with the keys. The limit is `rate.key` (calls a minute for one key) and the quota is
`api.calls_month` (default 100,000 calls a month for a workspace). A call over the limit answers
`RATE_LIMITED`; a call over the quota answers `QUOTA_EXCEEDED`. Track T06C added `RATE_LIMITED`
(429), `TENANT_BUSY` (429) and `QUOTA_EXCEEDED` (402) to `errors.ts`, so they are in `v1.json`; the
workspace's own limits (`rate.tenant`, the front door, the database cap, the quotas of
`docs/ARCHITECTURE.md`, "Tenant limits (track T06C)") already apply to every public procedure on
`/api/rpc`. The `/api/v1` handler of T09A charges `rate.key` as T06C's design charges a key caller
(`chargeRate` with the subject `key`), and defines `api.calls_month`.

## Webhooks

The platform can call your `https` address when records of your workspace change. An administrator
with `manageMembers` registers the address with the `webhooks.*` procedures (feature
`webhooks.core`, off by default; these are app procedures, not part of `/api/v1`). Each address is
bound to a role: it receives only what that role may see, at the moment of the call. There is no
settings screen yet. The secret (`whsec_...`) is shown only by `create` and `rotateSecret`.

### The request

`POST` to your address, on port 443, with `content-type: application/json` and three headers:

| Header | Value |
| --- | --- |
| `webhook-id` | the id of the event; the same on every attempt and on a redelivery |
| `webhook-timestamp` | the time of this attempt, in seconds since 1970 (UTC) |
| `webhook-signature` | `v1,<base64>`; two of them, separated by a space, for 24 hours after a secret was rotated |

The body is `{ "id": <event id>, "type": <event>, "createdAt": <time of the change>, "data": ... }`.

`record.created` and `record.updated`. `record` is the record as your role reads it **now**, not as it
was at the change. `values` is keyed by field id; fields your role may not see are absent.

```json
{
  "id": "0192f0c4-8a11-7c3e-9d52-1f0f5a9b2c10",
  "type": "record.updated",
  "createdAt": "2026-12-23T10:15:30.000Z",
  "data": {
    "typeId": "0192f0a0-1111-7000-8000-000000000001",
    "typeKey": "deal",
    "id": "0192f0b2-2222-7000-8000-000000000002",
    "version": 4,
    "record": {
      "id": "0192f0b2-2222-7000-8000-000000000002",
      "typeId": "0192f0a0-1111-7000-8000-000000000001",
      "ownerId": "0192f0a0-3333-7000-8000-000000000003",
      "createdAt": "2026-12-20T09:00:00.000Z",
      "createdBy": "0192f0a0-3333-7000-8000-000000000003",
      "updatedAt": "2026-12-23T10:15:30.000Z",
      "updatedBy": "0192f0a0-3333-7000-8000-000000000003",
      "version": 4,
      "values": {
        "0192f0a0-4444-7000-8000-000000000004": "Big order",
        "0192f0a0-5555-7000-8000-000000000005": { "amount": 1050, "currency": "EUR" }
      }
    }
  }
}
```

A `record.created` body has the same shape, with `"type": "record.created"`.

`record.deleted` tells the type and the id only:

```json
{
  "id": "0192f0c4-9b22-7c3e-9d52-1f0f5a9b2c11",
  "type": "record.deleted",
  "createdAt": "2026-12-23T11:00:00.000Z",
  "data": { "typeId": "0192f0a0-1111-7000-8000-000000000001", "typeKey": "deal", "id": "0192f0b2-2222-7000-8000-000000000002" }
}
```

When your role reads the type only under a condition, a deletion is announced only if this address
received the record within the last 90 days (and since its address last changed).

`webhook.test` is sent only by `webhooks.test`, once, without retries:

```json
{
  "id": "0192f0c4-aa33-7c3e-9d52-1f0f5a9b2c12",
  "type": "webhook.test",
  "createdAt": "2026-12-23T11:05:00.000Z",
  "data": { "endpointId": "0192f0c4-bb44-7c3e-9d52-1f0f5a9b2c13", "name": "My receiver" }
}
```

A record your role cannot read sends nothing.

### Verify the signature

The signature is the Standard Webhooks one: HMAC-SHA256 over `<webhook-id>.<webhook-timestamp>.<body>`,
with the key that is the **decoded base64** after `whsec_`. Check the raw bytes of the body, before you
parse them. Refuse a timestamp more than 300 seconds from your clock. Accept when any signature of
the header matches. Libraries for Standard Webhooks (https://www.standardwebhooks.com) do the same.

```js
// verify-webhook.mjs (Node 18 or later, no dependencies)
import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyWebhook(secret, headers, rawBody, now = Math.floor(Date.now() / 1000)) {
  const id = headers['webhook-id'];
  const timestamp = headers['webhook-timestamp'];
  const signatures = headers['webhook-signature'];
  if (!id || !timestamp || !signatures || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(now - Number(timestamp)) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const mac = createHmac('sha256', key).update(`${id}.${timestamp}.${rawBody}`).digest('base64');
  const expected = Buffer.from(`v1,${mac}`);
  return signatures.split(' ').some((candidate) => {
    const given = Buffer.from(candidate);
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
```

In a plain Node server, `request.headers` already has lower-case names, and `rawBody` is the whole
body as a UTF-8 string.

### Answer, retries and order

- Answer `2xx` within 10 seconds, with a short body. Do the work afterwards.
- Everything else is a failure: another status (a redirect is not followed), no answer in time, a
  connection or certificate error, or an answer above 1 MiB (even with a `2xx`).
- A failed call is retried after 1 minute, 5 minutes, 30 minutes, 2 hours, 6 hours and 15 hours: seven
  attempts over about 24 hours.
- Delivery is at least once. Every attempt has the same `webhook-id`, and so has a redelivery: keep the
  ids you have handled and drop repeats (a redelivery you asked for is then dropped too).
- No order is guaranteed. Use `data.version` and ignore a record older than the one you have.
  `record.deleted` has no version: a deleted record stays deleted.
- After ten deliveries in a row that failed for good the address is paused; an administrator fixes the
  receiver and resumes it. Events that happen meanwhile are kept for 24 hours.
- A body above 256 KiB is not sent.

## Versioning

- Inside `v1` changes are additive: a new operation, a new optional input or output field.
- A breaking change is made only as `/v2`, announced twelve months ahead; `v1` keeps working
  through the notice.
- An operation that will go is marked `deprecated: true` in the document first.
- `pnpm contract:export` writes the `-public` export (`contracts/<date>-<build id>-public.json`) at
  a release. `pnpm check:contract` compares today's public procedures with every `-public` export of
  the last 365 days: a breaking change, a removed procedure or a lost `publicApi` mark fails.
  How to make or change a public procedure: `docs/HOWTO.md`, "Make a procedure public".
