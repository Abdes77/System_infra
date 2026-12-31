# TINB2S18 · Widget routes: session, messages in and out, CORS, the origin-guard exemption, limits, signed uploads

## Outcome

A tenant's website can talk to its inbox over open routes, by polling, with the browser allowed
to read answers only on the channel's own origins. `autobuild/SPEC.md` QINB.31 and KINB6; design 5.

- Routes, open on the app host (`stage: 'open'`), in `packages/server/src/routes/inbox-hooks.ts`
  or a sibling module `packages/server/src/routes/inbox-widget.ts` mounted by one line in
  `packages/server/src/routes/index.ts`, each a thin layer over the service of TINB2S09
  (`packages/server/src/inbox/widget/service.ts`):
  - `POST /api/inbox/widget/session`: JSON `{ key, token?, name?, email?, phone? }` and the
    `Origin` header → `{ token, greeting, expiresAt }` (with `token`: the resume of TINB2S09).
  - `POST /api/inbox/widget/messages`: `authorization: Bearer <token>`, JSON body, one of
    `{ text }` (1 to 2,000 characters), `{ uploadStart: { name, size, type, sha256 } }` →
    `{ fileId, upload }`, or `{ text?, fileId }` (send a started upload) → `{ messageId }`.
  - `GET /api/inbox/widget/messages?after=<cursor>`: bearer token → `{ items, cursor }`.
  Every body stays under the platform's 2 MB cap (`MAX_BODY_BYTES` of `packages/server/src/app.ts`);
  no file bytes pass through the API.
- **Uploads reuse main's signed direct upload** (rule 15; no multipart path): `uploadStart` checks
  name, size (at most `MAX_ATTACHMENT_BYTES`) and type as `files.uploadStart`
  (`packages/server/src/procedures/files.ts`) does, writes a `tenant.file_objects` row
  `uploading` with `uploaded_by` null, records its id in the session's `pending_files`
  (TINB2S01, at most 3), and answers the object store's `signUpload` link. Sending `fileId` runs
  the checks of `files.uploadComplete` (stat, size, sha256, `detectType` of the first bytes; bytes
  that do not match make the file `failed` and are removed), sets it `scanning` and queues
  `files.scan` in one `commitChange`, removes it from `pending_files`, and stages the message with
  `{ type: 'storage', fileId }` so `inbox.media.fetch` (TINB2S08b) attaches it. Extract the shared
  completion checks from `procedures/files.ts` into one function both use (for example
  `packages/server/src/files/complete.ts`); `packages/server/test/files` keeps passing unchanged. A
  `fileId` not in the session's `pending_files` is refused.
- **Origin guard (F-08).** `packages/server/src/app.ts` (lines ~122–134) refuses every non-safe
  `/api/*` request whose `Origin` is not the API's own host. Add a narrow exemption for exactly
  `POST /api/inbox/widget/session` and `POST /api/inbox/widget/messages` (exact paths, no prefix
  match): those routes check the origin against the channel's allowed origins instead.
  `packages/server/test/security/F-08-origin.test.ts` keeps passing, and gains a case proving that
  every other `/api/*` POST (including `/api/inbox/widget/sessionx`, `/api/inbox/hooks/meta`,
  `/api/rpc/...`) still refuses a foreign origin.
- CORS as the source's `apps/web/src/server/widget/http.ts`: a preflight (`OPTIONS`) is answered for
  any origin (it carries no key or token) with the methods and headers above and no credentials; a
  real request gets `access-control-allow-origin` only when its `Origin` is allowed for that
  channel; a refused origin gets the uniform refusal without CORS headers; never
  `access-control-allow-credentials`. Use the installed Hono's CORS middleware for the preflight if
  it fits (rule 14), else port the few lines.
- Limits (TINB2S09's `limits.ts`): `429` with `retry-after` past 10 sessions an hour per address and
  key or 30 messages (uploads count) a minute per session. Every other refusal (unknown key, wrong
  origin, a forged, expired, revoked or other-tenant token, a paused channel, a tenant without
  `inbox.widget`) is one identical answer through `inbox/refusal.ts`; no answer echoes the request.
- Tests, `packages/server/test/inbox/widget/`: `routes.test.ts` (each route's success; body over
  the cap; CORS on preflight and real requests; `429` and its counters; resume; an upload started,
  put through the store's test double, sent, scanned and attached after the jobs run; a file whose
  bytes are not its type; a `fileId` of another session) and `tokens.test.ts` (KINB6): forged
  (bad signature, changed claims, other domain prefix, truncated), expired, revoked, rotated-key,
  wrong-origin and other-tenant tokens against both message routes; counts the accepted ones, must
  be 0, printed as `KINB6 ...`.

Reuse before port (rules 14 and 15, `autobuild/RULES.md`): reuse TINB2S09's service, the signed
upload flow and its checks, `files/detect.ts`, `files.scan`, the refusal helper and the route list;
port only the source's CORS rule. A second upload path, service or CORS layer is a MUST finding.
Write in `docs/DECISIONS.md`: "TINB2S18: reuse existing signed upload flow (uploadStart, signUpload,
uploadComplete checks) instead of port of widget/src/uploads.ts and the source's multipart upload;
the source's realtime.ts is not ported (polling until part 6)", and one line naming the F-08
exemption and why it is safe.

Verify limit: this step's `pnpm verify` must finish within 900 s (`verify_timeout_s` of
`autobuild/plan.json`); never raise that or any other limit. The report gives the duration of each
new test file. Uploads in tests are a few bytes.

## Read

- Source `apps/web/src/server/widget/{http,routes}.ts`, `widget.test.ts`
- `packages/server/src/app.ts` lines 55–150; `packages/server/test/security/F-08-origin.test.ts`
- `packages/server/src/procedures/files.ts` lines 139–260; `packages/server/src/adapters/object-store.ts` (`signUpload`, `stat`)
- `packages/server/src/inbox/widget/**` (TINB2S09), `inbox/refusal.ts`, `packages/server/src/routes/{inbox-hooks,index,types}.ts`

## Owns

- `packages/server/src/routes/inbox-hooks.ts` or `routes/inbox-widget.ts`, `routes/index.ts` (one line), `packages/server/src/app.ts` (the exemption only), `packages/server/src/files/complete.ts`, `procedures/files.ts` (use of the extracted checks only), `inbox/widget/**` (wiring)
- `packages/server/test/inbox/widget/{routes,tokens}.test.ts`, `packages/server/test/security/F-08-origin.test.ts` (added case only), `THIRD_PARTY.md`, `docs/DECISIONS.md`

## Do not change

- Every frozen file; TINB2S09's tests; existing cases of `F-08-origin.test.ts` and `packages/server/test/files/**`; the Meta and test hooks; `e2e/**`.

## Done when

- `pnpm verify` exits 0 within 900 s
- `pnpm test packages/server/test/inbox/widget packages/server/test/security/F-08-origin.test.ts packages/server/test/files` passes
- `pnpm test packages/server/test/inbox/widget/tokens.test.ts` prints `KINB6` with 0 accepted
- the report names the exemption's exact paths and the F-08 case that proves nothing else is exempt

## Out of scope

- The embed script, the bubble and every screen (the report gives the `UI_DEFERRED.md` line); channel procedures (TINB2S10); live updates by push.

## For the reviewer (independent: you did not see the work)

Open routes anyone can call (`docs/REQUIREMENTS.md` section 12). Check: the F-08 exemption covers
exactly the two paths and nothing else; CORS never grants a foreign origin on a real request and
never sends credentials; every refusal identical; limits counted before work; an upload only
through a signed link, judged by its bytes, bounded, tied to its session; nothing of another session
or tenant reachable; KINB6's cases really reach the routes; a duplicate implementation is a MUST.
Do not read `autobuild/reports/TINB2S18.md` first. Runs on Opus at high instead of Fable; append to
`autobuild/FABLE_OWED.md`:

    | TINB2 | TINB2S18 | independent review of the widget routes (F-08 exemption, CORS, limits, signed uploads, token refusals) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S18:'`: <commit hashes> |
