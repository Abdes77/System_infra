# 003. API style, contract, versioning, public API and webhooks

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** hard once tenants integrate against it. A published API is a promise.
- **Covers:** API style and contract, validation, versioning, public API and webhooks, rate limits.

## In plain language

The *API* is the set of doors through which anything talks to the platform's data: the platform's own apps, a tenant's other software, staff scripts, the AI assistant. **There is one set of doors for everyone.** The apps use exactly the API that tenants are given. That halves the surface to secure and means the permission rules are tested once.

The API is described by a machine-readable **contract** from which the documentation, the checks on incoming data and the typed client code are all generated, so they cannot drift apart.

Every tenant on every plan can create API keys; the plan decides how many keys and how many calls. Nothing the API returns to a signed-in caller may be stored by a shared cache on the way.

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
| Commands | `POST /v1/t/{tenant}/actions/{name}` for named business actions (post an invoice, approve, convert a lead) |
| Changes | `GET /v1/t/{tenant}/changes?since=…` — the change feed (decision 013) |
| Metadata | `GET /v1/t/{tenant}/bootstrap`, page definitions, record-type definitions, trimmed to the caller's permissions at the moment they are served |
| Configuration | The builder's endpoints: drafts, preview, publish, releases |
| Files | Request an upload address, confirm, request a download address |
| Admin API | A separate service under the admin hostname; never exposed on tenant hosts |

### The tenant is named three times, and all three must agree

The tenant identifier is part of the address (`/v1/t/{tenant}/…`). That keeps the tenant explicit on every request, so two browser tabs on two tenants cannot be confused.

The rule the API applies before doing anything else:

1. **On a subdomain or custom domain,** the edge has already resolved the hostname to a tenant (decision 015). The tenant in the path must equal it.
2. **The session or API key** belongs to exactly one tenant. The tenant in the path must equal that too.
3. **On the shared address** (`app.mydomain.com`) the hostname says nothing, so the path is the only source, and the session presented must be the one for that tenant.
4. **Any mismatch answers "not found".** The path is never trusted on its own, and the hostname is a routing hint, never a permission.

Routing uses the same directory in every case: the edge resolves hostname → tenant → region, or API-key prefix → tenant → region, or (on the shared address) path → tenant → region. The API then picks the database for that tenant and refuses tenants its database does not host (decision 006).

### Repeat-safe writes

Every write accepts an **idempotency key**: a unique label chosen by the caller that makes repeating the same request harmless. The API records the key and the outcome of each named command in a table called `command_log`, in the same database transaction as the change itself. If the same key arrives again (a retry after a lost connection, a double click, an integration that did not see the first answer), the API returns the first result and changes nothing. Entries are kept for 14 days, the same period as the change feed.

### Authentication of callers

- **The apps:** the session cookie and nothing else (decision 014). The cookie is opaque (a random reference, not a container of data), marked HttpOnly so that scripts in the page cannot read it, and bound to one hostname. **There is no token readable by scripts anywhere in the browser**, so a flaw that lets hostile script run in a page cannot carry a credential away. State-changing requests additionally require a custom request header and an exact check of the page's origin (the full hostname the request came from), the standard defence against forged requests. The browser's own "same-site" rule is not relied on by itself, because it cannot tell one tenant subdomain from another (decision 015).
- **Tenant integrations:** API keys created by a tenant admin, each bound to a role, shown once, stored only as a hash, revocable, with last-used tracking. **Available on all plans**, with the number of keys and the call allowance set by plan. The key's prefix encodes the **tenant** (not the cell), so a key keeps working when its tenant is moved to another database or region; the edge looks up where that tenant lives.
- **Staff scripts:** a 60-second token for one tenant and one role (decision 018).
- **Staff working inside a tenant:** a signed access-grant token for one tenant and one role, valid for at most an hour (decisions 006, 012). This is the only way staff reach tenant data; the admin API has no route to it.

API-key use is written to the tenant's audit log as an hourly summary per key (calls, errors, addresses called from), not as one row per call. Creating, changing and revoking a key are audited individually.

### Caching

- **Every authenticated response carries `Cache-Control: private, no-store`.** Nothing that needed a session or key to obtain is ever stored at the edge or by any shared cache in between. This includes file previews and thumbnails.
- Only the app's own static files (the same for every tenant, containing no data) are cached at the edge.
- A tenant's compiled configuration (navigation, pages, translations) is served by the API after the session check, with a version tag so the browser itself can reuse its own copy. It is never placed on a public address.
- Where the server keeps a short-lived cache of its own (for example a shared total on a dashboard), the cache key always starts with the tenant identifier and includes the caller's permission scope.
- The isolation suite checks the response headers of every endpoint in the contract (decision 006).

### Versioning

- The major version is in the path (`/v1`). Within a major version changes are additive only.
- A CI step compares the new contract with the published one and fails on any breaking change.
- A breaking change means `/v2` alongside `/v1`, with at least twelve months' notice. The aim is never to need it.

### Rate limits

Limits are applied in two places, because each place can see different things.

| Where | Limited by | Why there |
| --- | --- | --- |
| At the edge | Hostname, tenant, IP address, API key | Stops floods before they reach the servers. The edge cannot limit per user: the session cookie is opaque and tells it nothing. |
| In the API | User; tenant (a cap on simultaneous database work per tenant, decision 006); a coarse overall limit that protects the database | Only the API knows who the user is and what a request will cost. |

- Limits are set by plan. Limits and remaining allowance are returned in standard response headers. Exceeding one returns a clear "too many requests" error with the wait time.
- Every call is counted into per-tenant usage (decision 019).

### Webhooks (the platform calling a tenant's system)

Available from tier 2.

- Tenants register endpoints and choose event types. Events come from the transactional outbox, so none is lost and none is sent for a change that was rolled back.
- Each delivery is signed so the receiver can verify it came from the platform, carries a unique id, and is retried with increasing delays for 24 hours. Deliveries and failures are visible to the tenant admin; an endpoint that keeps failing is paused and the admin notified.
- Payloads are built under the subscription's role at the moment of delivery, so webhooks cannot leak fields that role may not see. The job that sends a webhook carries identifiers only and loads the data through the record engine (decision 006).
- Built in-house on the job queue. A webhook delivery service (for example Svix) was considered and judged unnecessary at this scale.

## Consequences

- One surface to secure, test, document and meter.
- The apps cannot use private shortcuts; anything the app needs becomes a documented capability of the API.
- A generic record API is less self-describing than hand-written endpoints per module. This is offset by a per-tenant, generated API reference that lists that tenant's own record types and fields.
- "No shared caching of anything authenticated" costs some speed on file previews. It is accepted: a cached response served to the wrong person is a data leak, and the browser's own private copy already covers the common case.
- Tier-1 tenants have API keys, so the brief's assumption that every tenant gets an API (Part 3, assumption 6) holds on every plan. Basic keys and the generated API reference arrive in phase 4 with the first sellable product; webhooks in phase 5.

## When to revisit

- Large customers ask for bulk data interfaces (millions of rows): add asynchronous bulk import/export endpoints rather than stretching the record endpoints.
- Hono 5 (currently a release candidate) has been stable for six months (decision 001): upgrade deliberately.
