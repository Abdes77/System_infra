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
| `RECORD_TYPE_MOVING` | 503 | Saving records of this type is paused for a few seconds, the refused record was not written; send the same call again after `data.retryAfterSeconds` (`data.typeId`, with `Retry-After`). Reads go on. `records.importCsv` writes row by row: rows written before the refusal stay, so look before sending the file again. |

## Rate limits and quota (with T06C and T09A)

Limits arrive with the keys. The limit is `rate.key` (calls a minute for one key) and the quota is
`api.calls_month` (default 100,000 calls a month for a workspace). A call over the limit answers
`RATE_LIMITED`; a call over the quota answers `QUOTA_EXCEEDED`. Track T06C added `RATE_LIMITED`
(429), `TENANT_BUSY` (429) and `QUOTA_EXCEEDED` (402) to `errors.ts`, so they are in `v1.json`; the
workspace's own limits (`rate.tenant`, the front door, the database cap, the quotas of
`docs/ARCHITECTURE.md`, "Tenant limits (track T06C)") already apply to every public procedure on
`/api/rpc`. The `/api/v1` handler of T09A charges `rate.key` as T06C's design charges a key caller
(`chargeRate` with the subject `key`), and defines `api.calls_month`.

## Versioning

- Inside `v1` changes are additive: a new operation, a new optional input or output field.
- A breaking change is made only as `/v2`, announced twelve months ahead; `v1` keeps working
  through the notice.
- An operation that will go is marked `deprecated: true` in the document first.
- `pnpm contract:export` writes the `-public` export (`contracts/<date>-<build id>-public.json`) at
  a release. `pnpm check:contract` compares today's public procedures with every `-public` export of
  the last 365 days: a breaking change, a removed procedure or a lost `publicApi` mark fails.
  How to make or change a public procedure: `docs/HOWTO.md`, "Make a procedure public".
