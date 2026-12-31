# The website chat's wire contract, as TINB2 has it

Read on 22 December 2026 at commit `617c668335a82477c381f83552509a89dc92fcda` of
`claude/final-build-tinb2` (track TINB2, **not merged then**). Group A (TWEMS01 to TWEMS04) builds against this
page. TWEMS05 checks it against the real routes, by test.

Read from: `packages/server/src/routes/inbox-widget.ts`, `packages/server/src/inbox/widget/{contract,limits,token,origins,connection,service}.ts`,
`packages/server/src/inbox/refusal.ts`, and (in `main` already) `packages/server/src/middleware/{route-limiter,errors}.ts`.

## 1. Routes

Any host. No cookie is read or set. Bodies are JSON, at most 2 MiB.

| Call | Request | `200` body (exactly these members) |
| --- | --- | --- |
| `POST /api/inbox/widget/session` | `content-type: application/json`; `{ key, token?, name?, email?, phone? }`, any other member is refused | `{ token, greeting, expiresAt, resumed }`: text, text, ISO instant, boolean |
| `POST /api/inbox/widget/messages` | `authorization: Bearer <token>`, `content-type: application/json`; `{ text }` (also `{ text?, fileId }` and `{ uploadStart }`: not used by this track) | `{ messageId }`: a UUID, the id the message later has in the list |
| `GET /api/inbox/widget/messages?after=<cursor>` | `authorization: Bearer <token>`; `after` optional, once, at most 200 characters, no other parameter | `{ items, cursor }`; an item is exactly `{ id, author, body, at }`, `author` one of `customer`, `member`, `ai` |

The browser adds `Origin`; the server needs it on **every** call, the `GET` included.

- `key`: `/^wpk_[A-Za-z0-9]{24}$/`.
- Token: `<base64url>.<base64url>`, at most 2,000 characters; the bearer rule is `/^Bearer\s+([A-Za-z0-9._-]{1,2000})$/`.
  Opaque to the client.
- `text`: trimmed, 1 to 2,000 characters (JavaScript `length`, after trimming), no U+0000, no lone surrogate.
- `name`: trimmed, 1 to 80; no U+0000, no lone surrogate, no control character except whitespace (each run of
  whitespace becomes one space). `email`: trimmed, lower case, at most 254, Zod 4's `z.email()`:
  `/^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/`.
  `phone`: trimmed, 5 to 25, `/^\+?[0-9 ().-]+$/`.

## 2. Session and token

- Token and session live **24 hours**. Only `POST session` with the token moves the end on (`resumed: true`, a
  **new token**, a new `expiresAt`). Sending and listing do **not**. The older token of the same session works
  until its own end.
- With a token that is forged, expired, revoked, of another channel, or started on another site, `POST session`
  is **not refused**: it starts a new session, `resumed: false`. The new session has an empty conversation; the old
  one is out of reach.
- `name`, `email`, `phone` are stored only when a **new** session starts. On `resumed: true` they are ignored.
- A session belongs to the `Origin` it started on. The same token from another allowed site is refused on messages.

## 3. Answers that are not 200

| Status | When | CORS headers |
| --- | --- | --- |
| `401` | **Every** refusal, always the same body (`{"json":{"defined":false,"code":"UNAUTHENTICATED",...}}`), sent 60 ms or more after the start: unknown key, site not allowed or no `Origin`, dead token, paused channel, feature off, **and a body, text or parameter the shapes refuse** | **none** |
| `429` of the service | more than 10 **new** sessions an hour per address and key (a resume is not counted); more than 30 messages a minute per session | `access-control-allow-origin`, `access-control-expose-headers: retry-after`; header `retry-after` in whole seconds, at least 1 |
| `429` of the limiter in memory | more than 20 calls a minute per address on the session path, **every method**: a first session call costs two, `OPTIONS` and `POST` (the browser keeps the preflight 600 s). The preflight itself can get it | **none** (`retry-after` is there, a browser cannot read it) |
| `429` `TENANT_BUSY` | the tenant's database work is at its cap (any route) | **none** |
| `413`, `500`, `503` | body over 2 MiB; a fault; settings unfit for production | **none** |

There is no `403` and no `404`. Listing has no limit of its own.

**What this means in a browser.** Without `access-control-allow-origin` a cross-origin `fetch` **rejects with a
`TypeError`**; the script never sees the status. So on a customer's website a `401` looks exactly like being
offline. A `200` and the service's `429` are readable. A page on the API's own origin sends no `Origin` with a
`GET`, so its list is refused: the widget must stand on another origin than the API.

Preflight (`OPTIONS`, both paths): `204`, any origin echoed (never `null`), `access-control-allow-methods: GET,POST,OPTIONS`,
`access-control-allow-headers: authorization,content-type`, `access-control-max-age: 600`, never
`access-control-allow-credentials`. So the client sends **no other header**.

`200` and the service's `429` carry `access-control-allow-origin: <the origin>`, `vary: Origin`, `cache-control: no-store`.

## 4. The list

- At most 100 items, oldest first by the moment each became visible; `at` is the message's own time and is not
  always the sort key. A visitor's message appears only after a background job stored it, a reply once it was sent.
- The list shows **one** conversation: the visitor's open one, else the newest. A closed conversation is never reopened; the visitor's next
  message starts a new one, and the older messages are then in no list, though the session is the same.
- `cursor` is opaque text. No conversation yet: `items: []`, `cursor: ""`. Nothing new: `items: []`, the cursor given.
  Hidden messages (`system`) are taken out after the 100 were read, so a page can be short or **empty while the cursor moved** and more waits.
  Missing, empty or unreadable `after` starts from the beginning.
- **The cursor waits.** While a message is on its way (a reply queued or sending, a visitor's message not stored
  yet) the cursor stops before it. The items after it come **again** in each answer, and a message can appear later
  than one with a later time. Nothing is skipped; the client drops repeats by `id`.
- **Known limit (TINB2 merge report).** If a message stays in sending, the answer repeats the first 100 items after the
  cursor; more than 100 newer ones do not show until it is settled. The client cannot repair that; it must not
  duplicate, and must not poll without a pause because of it.
- **Known limit.** A visitor's message can be put aside by the server (a blocked sender, a payload it cannot use). It was answered `200` and never
  appears in the list.
- `body` is plain text and may hold anything a person wrote. No attachments are listed, and a member's image to a
  website visitor is refused by TINB2.
- `system` messages are never listed.

There is no message id chosen by the client and no idempotency key: the same text sent twice is two messages.
