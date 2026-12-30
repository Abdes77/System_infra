# Public API

The public API lets a customer's own software call a workspace with plain JSON. It is the same
contract as the apps use, restricted to the procedures marked public. Design: `docs/design/part-09.md`
sections 2.3 to 2.12; how it is built: `docs/ARCHITECTURE.md` section 10 ("Public API (track T09D)") and
"API keys and the public API (track T09A)".

## What it is

- Plain JSON over `POST https://<workspace host>/api/v1/<group>/<name>`, for example
  `POST /api/v1/records/list`. The input is the JSON body; the answer is the JSON output of the
  procedure. The procedures, their rules (permissions, hidden fields, feature keys, locks) and
  their inputs and outputs are those of the apps: nothing is written twice.
- The operations are the procedures marked `publicApi: true` in their meta. Today there are ten: the
  eight of `records` (`records.create`, `records.get`, `records.labels`, `records.list`,
  `records.remove`, `records.search`, `records.totals` and `records.update`) and `publicApi.self` and
  `publicApi.schema`. `publicApi.self` answers which key is calling (`id`, `name`, `expiresAt`), its
  role and the workspace. `publicApi.schema` answers `{ recordTypes }`: the record types and fields the
  key's role may see in the published configuration. Both answer a key only.
- The feature key is `api.keys`; a workspace without it gets `NOT_FOUND`, as for an unknown path.
- A member who holds `manageMembers` makes, renames, lists and revokes the keys of a workspace
  (`apiKeys.*`, on `/api/rpc`; there is no screen yet). A key acts as one role.

## The document

- `GET /api/v1/openapi.json` answers the OpenAPI 3.1 document of the public operations. It holds no
  tenant data, is the same for every host and is cached for five minutes
  (`cache-control: public, max-age=300`). It is served by `packages/server/src/routes/openapi.ts`.
- The document is committed at `packages/api-contract/openapi/v1.json` and regenerated with
  `pnpm api:openapi`. The check `public-api` (part of `pnpm check`) fails when the committed file
  differs from what the contract generates, so it never lags behind.

## Authentication

- A key looks like `erpk1_<workspace id, 32 hex>_<key id, 32 hex>_<secret, 43 characters>`. It is shown
  once, by `apiKeys.create`; the workspace keeps only a hash of the secret and the last four characters. A
  lost key cannot be read again: revoke it and make a new one.
- Send it as `Authorization: Bearer <key>` to the workspace's own host. A key is refused on every other
  host. A key acts as its role: it sees and does what that role may, and hidden fields stay hidden. It is no
  user: a rule that compares with the signed-in user allows a key nothing.
- No cookie is accepted under `/api/v1`, and no key is accepted on `/api/rpc` (design 2.7 to 2.9).
  The apps keep their cookie sign-in; the two doors never mix.
- A workspace may allow only its own networks (a saved list; the feature `signin.network` opens its editor). Then a key works
  only from an address in the list, as its members do: from any other, or when the server can read no address,
  a good key gets `403 NETWORK_NOT_ALLOWED`, whatever it calls. A program that runs elsewhere needs a fixed
  address, and an administrator who adds it to the list. A saved change of the list is seen at the next call,
  at most 30 seconds later on another server process.
- A key is for programs on a server. A browser page on another origin cannot use it: a call with a
  foreign `Origin` is refused (`403`) and no CORS headers are sent. Never put a key in a web page.
- A change is seen at the next call: a revoked or expired key, a changed role, a locked workspace or a
  switched-off feature.

An example with a made-up, shortened key (the workspace host and the record type id are made up too):

```sh
KEY='erpk1_0190aaaa…_0190bbbb…_Zm9v…'   # the whole text that apiKeys.create showed

# Which key is this, and what is it allowed to see?
curl -sS -X POST https://acme.example.com/api/v1/publicApi/self \
  -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' -d '{}'
curl -sS -X POST https://acme.example.com/api/v1/publicApi/schema \
  -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' -d '{}'

# List records of one type (take the type id from publicApi/schema).
curl -sS -X POST https://acme.example.com/api/v1/records/list \
  -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
  -d '{"typeId":"00000000-0000-7000-8000-000000000001","limit":20}'
```

### Writing safely twice

`records.create`, `records.update` and `records.remove` take an optional `commandId` (a UUID you choose). If
an answer is lost, send the same call again with the same `commandId`: the write is done once and the answer
is repeated. The server keeps command ids for 14 days. The id belongs to the key that sent it: the same id
from another key, or for another call, is refused with `VALIDATION`, issue `key_reused` at `commandId`, and
nothing is written or told.

## Errors

The answer of a refused call is JSON with `code`, `status`, `message` and, for some codes, `data`.
These are the codes of `ERROR_CODES` in `packages/api-contract/src/errors.ts`, with the statuses of
the responses in `v1.json`. `BAD_REQUEST`, `PAYLOAD_TOO_LARGE` and `TOO_MANY_REQUESTS` are answered too; they
are not in `ERROR_CODES` or `v1.json`.

| Code | Status | Meaning |
| --- | --- | --- |
| `UNAUTHENTICATED` | 401 | No valid key: none or malformed, of another workspace, unknown, revoked or expired. The answer is the same for all, with `WWW-Authenticate: Bearer`. |
| `FORBIDDEN` | 403 | The key's role may not do this (`data.reason` may say why), its role no longer exists, or the call comes from another origin. |
| `NOT_FOUND` | 404 | An unknown path, a method other than `POST`, a host that is no workspace, a closed workspace or one without `api.keys` or the operation's feature, or a write to a record that is not there for the role (`records.get` answers `null`). |
| `BAD_REQUEST` | 400 | The body is not JSON or does not fit the operation's input schema. |
| `PAYLOAD_TOO_LARGE` | 413 | The body is larger than 2 MB. |
| `TOO_MANY_REQUESTS` | 429 | More than 6,000 calls a minute from one address to one workspace; with `Retry-After`. |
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
| `TENANT_MOVING` | 503 | The workspace is being moved or restored; `data.retryAfterSeconds`, with `Retry-After`. Reads may go on answering while writes get this. Nothing was written: send the call again after the wait (a write with the same `commandId`). |
| `SERVICE_UNAVAILABLE` | 503 | The database could not be reached; `data.retryAfterSeconds`, with `Retry-After`. It says nothing about the key: send the call again after the wait (a write with the same `commandId`). |
| `RECORD_TYPE_MOVING` | 503 | Saving records of this type is paused for a few seconds, the refused record was not written; send the same call again after `data.retryAfterSeconds` (`data.typeId`, with `Retry-After`). Reads go on. `records.importCsv` writes row by row: once it has written a row it answers 200 instead, and `errors` names the rows it did not write with the reason `record_type_moving`. The list ends at 100 errors, `failed` counts them all: no row from the first one named so on was written, so send that row and all after it again. |
| `NETWORK_NOT_ALLOWED` | 403 | The key is good, but the workspace may only be used from its own networks, and the call comes from another or shows no address. The same for every path; the call counts in `apiKeys.usage`, not in the month's calls. |

A caller without a valid key learns nothing about paths or payment: it gets `401`. (A well-formed key of a
workspace that is closed or lacks `api.keys` gets `404`.) Nor does it learn that the workspace limits its
networks: a bad key gets the same `401` from every address. The `402` codes are the workspace's payment or
quota state: `TENANT_LOCKED`, `TENANT_READ_ONLY` (writes only), `QUOTA_EXCEEDED` (also the month's calls).

## Rate limits and quota (with T06C and T09A)

| Limit | Default | What it counts |
| --- | --- | --- |
| `rate.key` | 300 a minute | the calls of one key |
| `rate.tenant` | 6,000 a minute | all requests of the workspace |
| `api.calls_month` | 100,000 a month | the calls made with keys, per workspace and UTC calendar month |
| `api.keys_max` | 10 | the keys of a workspace that still work |

A plan or a per-workspace override changes these. There are two `429` codes for a request limit (`TENANT_BUSY`,
also `429`, is about work in flight, above):

- `RATE_LIMITED`: `rate.key` or `rate.tenant` is used up. `data.scope` says which (`key` or `tenant`) and
  `data.retryAfterSeconds` when to try again, as `Retry-After` does.
- `TOO_MANY_REQUESTS`: more than 6,000 calls a minute from one address to one workspace, accepted or not,
  whatever the workspace's own limits are, and also while limits only observe. It has `Retry-After`.

Answers to an accepted key carry `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` (seconds) of
the bucket with the least left. The workspace's limits (`rate.key`, `rate.tenant`, `api.calls_month`) only
count until the deployment sets `LIMITS_ENFORCE=1` or the workspace's `limits.enforce` says so; until then they
refuse nothing. `api.keys_max` is always enforced, when a key is made (`too_many_keys`). A call over the month's
quota answers `QUOTA_EXCEEDED`. The front door, the database cap and the quotas of `docs/ARCHITECTURE.md`,
"Tenant limits (track T06C)", apply as on `/api/rpc`.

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
