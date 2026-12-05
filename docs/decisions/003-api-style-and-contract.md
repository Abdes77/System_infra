# 003. API style, contract, versioning, public API and webhooks

- **Status:** accepted, 5 December 2026
- **Reversibility:** hard once tenants integrate against it. A published API is a promise.
- **Covers:** API style and contract, validation, versioning, public API and webhooks, rate limits.

## In plain language

The *API* is the set of doors through which anything talks to the platform's data: the platform's own apps, a tenant's other software, staff scripts, the AI assistant. **There is one set of doors for everyone.** The apps use exactly the API that tenants are given. That halves the surface to secure and means the permission rules are tested once.

The API is described by a machine-readable **contract** from which the documentation, the checks on incoming data and the typed client code are all generated, so they cannot drift apart.

## Options considered (versions checked 5 December 2026)

| Option | Finding | Verdict |
| --- | --- | --- |
| tRPC 11 | Excellent for a TypeScript app talking to its own server, but it is not a public, language-neutral API. Tenants would need a second API. | Rejected: two surfaces |
| GraphQL | Flexible queries, but permission checks per field resolver, query-cost control and caching add complexity that a solo builder does not need. The record engine already offers a controlled query language. | Rejected |
| oRPC 1.17 | Contract-first with OpenAPI output; technically a good fit, stable since April 2025, 2.0 in beta. Smaller community. | Runner-up |
| **REST with an OpenAPI 3.1 contract, built with Hono 4 and Zod 4** | Hono 4.13 is a small, fast, mainstream web framework; `@hono/zod-openapi` produces the OpenAPI document from the same schemas that validate requests. | **Chosen** |

*REST* is the conventional style of web API (addresses for things, standard verbs for actions). *OpenAPI* is the standard format for describing one.

## Decision

### Contract

- `packages/contract` holds the Zod schemas for every request and response and the list of error codes. The server routes are declared from them; the OpenAPI document and the browser's typed client are generated from them.
- Every request is validated against the contract before any code runs; every response is validated in tests.
- **Errors** follow one shape (the "problem details" standard): a stable code, a human message in the caller's language, and field-level details. A request for something that exists in another tenant returns "not found", never "forbidden", so existence is not leaked.

### Shape

Because record types are defined by tenants at run time, most of the API is **generic over record types**:

| Area | Examples |
| --- | --- |
| Records | `GET /v1/t/{tenant}/records/{type}` (filter, sort, page), `POST …`, `GET/PATCH/DELETE …/{id}`, `POST /v1/t/{tenant}/query` (several queries and aggregates in one call, used by pages) |
| Commands | `POST /v1/t/{tenant}/actions/{name}` for named business actions (post an invoice, approve, convert a lead). Every write accepts an **idempotency key**, a unique label that makes repeating the same request harmless. |
| Changes | `GET /v1/t/{tenant}/changes?since=…` — the change feed (decision 013) |
| Metadata | `GET /v1/t/{tenant}/bootstrap`, page definitions, record-type definitions, trimmed to the caller's permissions |
| Configuration | The builder's endpoints: drafts, preview, publish, releases |
| Files | Request an upload address, confirm, request a download address |
| Admin API | A separate service under the admin hostname; never exposed on tenant hosts |

The tenant identifier is part of the address. That makes the tenant explicit on every request (two browser tabs on two tenants cannot be confused) and lets the edge router send the request to the right cell without looking anything up in a session. The server still checks that the caller belongs to that tenant.

### Authentication of callers

- **The apps:** a short-lived access token (decision 014).
- **Tenant integrations:** API keys created by a tenant admin, each bound to a role, shown once, stored only as a hash, revocable, with last-used tracking. The key's prefix names the cell.
- **Staff scripts:** a 60-second token for one tenant and one role (decision 018).

### Versioning

- The major version is in the path (`/v1`). Within a major version changes are additive only.
- A CI step compares the new contract with the published one and fails on any breaking change.
- A breaking change means `/v2` alongside `/v1`, with at least twelve months' notice. The aim is never to need it.

### Rate limits

- Enforced at the edge per API key, per user and per tenant, with limits set by plan; a second, coarser limit in the API protects the database.
- Limits and remaining allowance are returned in standard response headers. Exceeding a limit returns a clear "too many requests" error with the wait time.
- Every call is counted into per-tenant usage (decision 019).

### Webhooks (the platform calling a tenant's system)

- Tenants register endpoints and choose event types. Events come from the transactional outbox, so none is lost and none is sent for a change that was rolled back.
- Each delivery is signed so the receiver can verify it came from the platform, carries a unique id, and is retried with increasing delays for 24 hours. Deliveries and failures are visible to the tenant admin; an endpoint that keeps failing is paused and the admin notified.
- Payloads are built under the subscription's role, so webhooks cannot leak fields that role may not see.
- Built in-house on the job queue. A webhook delivery service (for example Svix) was considered and judged unnecessary at this scale.

## Consequences

- One surface to secure, test, document and meter.
- The apps cannot use private shortcuts; anything the app needs becomes a documented capability of the API.
- A generic record API is less self-describing than hand-written endpoints per module. This is offset by a per-tenant, generated API reference that lists that tenant's own record types and fields.

## When to revisit

- Large customers ask for bulk data interfaces (millions of rows): add asynchronous bulk import/export endpoints rather than stretching the record endpoints.
- Hono 5 (currently a release candidate) becomes stable: upgrade deliberately.
