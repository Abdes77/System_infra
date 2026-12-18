STATUS: DONE

# TINB2S18 · Widget routes: session, messages in and out, CORS, the origin-guard exemption, limits, signed uploads

## Done when

1. `pnpm verify` exits 0 within 900 s.
   Command: `time pnpm verify` (run in the background, waited for).
   Output: `Test Files  911 passed | 18 skipped (929)`, `Tests  32749 passed | 32 skipped (32781)`, `verify: pnpm test ok in 864.3 s`, `verify: ok in 864.4 s`, exit 0 (`real 14m24.7s`). That is under the 900 s limit, but only by 36 s. The test phase alone takes 863 s on this machine.
   Durations of the new and changed test files in that run:
   - `packages/server/test/inbox/widget/routes.test.ts`: 10 tests, 1982 ms
   - `packages/server/test/inbox/widget/tokens.test.ts`: 1 test, 1231 ms
   - `packages/server/test/security/F-08-origin.test.ts`: 5 tests, 777 ms

2. `pnpm test packages/server/test/inbox/widget packages/server/test/security/F-08-origin.test.ts packages/server/test/files` passes.
   Output: `Test Files  14 passed (14)`, `Tests  148 passed (148)`. The files in `packages/server/test/files/**` and TINB2S09's `service.test.ts` and `units.test.ts` were not changed and still pass.

3. `pnpm test packages/server/test/inbox/widget/tokens.test.ts` prints `KINB6` with 0 accepted.
   Output: `KINB6 widget tokens: 0 accepted of 44 requests (22 forged, expired, revoked, rotated-key, wrong-origin and other-tenant tokens, each on POST and GET /api/inbox/widget/messages)`, `Tests  1 passed (1)`.
   - The 22 tokens cover four groups:
     - Forged: bad signature, no signature, changed claims (another session; a later expiry), signed under another domain prefix, signed with no prefix, signed with a secret of its own.
     - Truncated: three forms.
     - Expired, revoked or rotated: an expired token, an expired session row, a revoked session, the token from before a key rotation, and the old secret signing a session from after the rotation.
     - Wrong origin or other tenant: two wrong origins, four other-tenant mixes, and an unknown session.
   - Every refusal has the same status, headers (apart from `x-request-id`) and body, with no CORS headers, and nothing is staged.
   - The same test also shows that live tokens of both tenants are accepted on both routes, so the cases really reach the routes.

4. The exemption's exact paths, and the F-08 case that proves nothing else is exempt:
   - **The exemption** is `ORIGIN_CHECKED_ROUTES` in `packages/server/src/app.ts`. It covers exactly `POST /api/inbox/widget/session` and `POST /api/inbox/widget/messages`. The guard compares `${method} ${path}` as one exact string: there is no prefix match and no other method.
   - **The proving case** is `F-08: only POST /api/inbox/widget/session and /api/inbox/widget/messages, exactly, skip the guard; every other /api/* call still refuses a foreign origin` in `packages/server/test/security/F-08-origin.test.ts`.
     - These calls with a foreign origin answer `403 FORBIDDEN`:
       - POST to near paths: `/api/inbox/widget/sessionx`, `/session/`, `/sessions`, `/messages/x`, `/messagesx`, `/api/inbox/widget`, `/api/inbox/widget/`, and a dot-segment path to `hooks/meta`.
       - PUT, PATCH or DELETE on the exempt paths themselves.
       - POST to `/api/inbox/hooks/meta`, `/api/inbox/hooks/test`, `/api/rpc/records/create`, `/api/rpc/inbox/widget/session`, `/api/files/local/upload/token`, `/api/hooks/<id>` and `/api/auth/sign-out`.
     - The two exempt POSTs reach their routes and answer the route's own `401` refusal, without CORS.
     - No audit, outbox or record row is written.
   - The case was added to the file. Its existing four cases are unchanged and pass.

## What was built

- **`packages/server/src/routes/inbox-widget.ts`** (`stage: 'open'`, mounted in `routes/index.ts`). It is a thin layer over the service:
  - `POST /api/inbox/widget/session`, `POST /api/inbox/widget/messages` and `GET /api/inbox/widget/messages?after=`.
  - The preflight is Hono's `cors` middleware. It answers any origin except `null`, with methods `GET,POST,OPTIONS`, headers `authorization,content-type`, max-age 600 and no credentials.
  - On real requests, `access-control-allow-origin` is sent only on a `200` or `429`. The service gives either one only after it has found the origin allowed for the channel. The `429` also carries `retry-after` and `access-control-expose-headers: retry-after`.
  - Every refusal is the one refusal of `inbox/refusal.ts` (`refuseAfterFloor`), with no CORS headers. This includes a body that is not JSON or not of the expected shapes.
  - `access-control-allow-credentials` is never sent, and no answer echoes the request.
  - Bodies are capped by the app's 2 MB `bodyLimit` (`413`).
- **`packages/server/src/files/complete.ts`** holds the checks that `files.uploadStart` / `files.uploadComplete` and the widget now share:
  - `checkUploadStart` checks name, type and size.
  - `completeUpload` checks stat, size, sha256 and `detectType` of the first bytes. On a mismatch it marks the file `failed` and removes the bytes. Otherwise it sets `scanning` and queues `files.scan` in one `commitChange`.
  - It also holds `FILES_SCAN_JOB`, which `procedures/files.ts` re-exports.
  - `procedures/files.ts` now calls these functions; its behaviour and audit rows are unchanged.
- **`inbox/widget/service.ts`** gains `post({ token, origin, body })` and `WIDGET_MAX_PENDING_FILES = 3`:
  - **Upload start:** after the token and origin checks it counts the message limit. `checkUploadStart` then runs. One `commitChange` adds the id to the live session's `pending_files` (at most 3) and inserts the `file_objects` row (`uploading`, `uploaded_by` null). It answers the store's `signUpload` link.
  - **Sending a `fileId`:**
    - A `fileId` not in the session's `pending_files` is refused.
    - `completeUpload` runs, with a guard in the same transaction: the session must be live and must hold the file.
    - Bytes that fail make the file `failed`, remove it and take it off `pending_files`.
    - The message is then staged with `{ type: 'storage', fileId }` through the existing path, which removes the id from `pending_files`.
  - `inbox/widget/contract.ts` gains `WidgetUploadStartBody`, `WidgetPostRequest` and `WidgetUploadAnswer`.
- **Tests:**
  - `routes.test.ts` covers:
    - each route's success, with CORS for the site
    - resume
    - a body over 2 MB (`413`)
    - the preflight from any origin, and real requests refused from a foreign origin, no origin, or another listed site
    - the uniform refusal for bad bodies
    - `429` past 10 sessions per address and key
    - `429` past 30 messages per session, with uploads counted
    - an upload started, put through the local store's signed link, sent, then ingested, media-fetched, scanned `clean` and attached to the message record
    - bytes that are not their type (`failed`, bytes removed, taken off `pending_files`)
    - another session's `fileId`
    - an attachment type that is not allowed, and a fourth pending upload
  - `tokens.test.ts` is KINB6 (above).
- **Docs:** `docs/DECISIONS.md` gets five lines, including the two required ones (signed-upload reuse and no `realtime.ts`; the F-08 exemption and why it is safe). `THIRD_PARTY.md` gets two rows.

Rules 14 and 15 (reuse before port):
- No search was needed: the CORS preflight uses the installed `hono/cors`. From the source's `http.ts` only the CORS rule was ported.
- Reused rather than ported:
  - TINB2S09's service, token, origins and limits
  - the existing signed-upload flow (`signUpload`, the local stand-in's upload route), `files/detect.ts`, `files.scan`, and `inbox.media.fetch` for attaching
  - the refusal helper and the route list
- Not ported:
  - the source's multipart upload, `uploads.ts`, the edge limiter, the capped reader and `realtime.ts`
  - the source's config and profile routes (out of scope)

## Deviations

- **Body checks happen in the service.** `post` checks the shape of the body after the token check, so a bad body still does one box open and one signature check, the same work as any other refusal. The route passes the raw JSON through.
- **Refusal status and CORS differ from the source's:**
  - A malformed or wrongly shaped body gets the uniform `401` instead of the source's `400` / `403`. The brief asks for one identical refusal.
  - The `429` carries CORS headers. It is given only after the origin check.
- **Upload start refusals are the uniform refusal.** A refused name, type or size, a fourth pending upload, or no configured object store all give the same `401`, not a validation code.
- **Upload start answer has one more field.** It is `{ fileId, upload, expiresAt }`, the same shape as `files.uploadStart`'s; the brief listed `{ fileId, upload }`.
- **The local stand-in's upload link is a path on the tenant's host**, exactly as `files.uploadStart` answers it. That stand-in exists only in development and tests; S3 links are absolute.
- **Wiring the route took two lines in `routes/index.ts`** (an import and the list entry), not one.
- **One file outside "Owns":** a shared helper, `packages/server/test/inbox/widget/http-support.ts`, used by both new test files instead of copying the code twice. It is recorded in DECISIONS.
- **`FILES_SCAN_JOB` moved** to `files/complete.ts` and is re-exported from `procedures/files.ts`, so the two modules do not import each other.

Skipped: none. Everything runs locally with the local object store; no live account is involved.

UI_DEFERRED line (for the trunk's `autobuild/UI_DEFERRED.md`):
- TINB2 | TINB2S18 | The website chat's embed script and bubble on a tenant's site:
  - Start or resume a visitor session with the start form (`POST /api/inbox/widget/session`).
  - Show the greeting.
  - Poll the conversation (`GET /api/inbox/widget/messages?after=<cursor>`).
  - Send text (`POST /api/inbox/widget/messages { text }`).
  - Send a photo or file: `POST /api/inbox/widget/messages { uploadStart }`, then `PUT` the bytes to the signed link, then `POST { text?, fileId }`.
  - Show `429` with its `retry-after`.
