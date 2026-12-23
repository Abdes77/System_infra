# TINB2S18 review

Independent review on Opus at high (I did not see the work). I read the diff 13cb8523..516bbf6c before the builder's report.

## Problems found

1. **The production bucket's CORS rule would block every widget upload (moderate, operational, outside the code).**
   A visitor's browser PUTs the file to the signed link from the tenant's website. `docs/HUMAN_TODO.md` 2.11 sets the bucket's CORS rule to allow `PUT` only from the app's domains, so in production the browser's preflight to the bucket fails. The code is correct: no file byte passes through the API, as the brief requires. What has to change is the bucket rule. It must also allow `PUT` from the widget channels' allowed origins, or from any origin, because the signed link is the only credential and carries no cookie.
   Changed: added one line at the end of `docs/DECISIONS.md` that records this. HUMAN_TODO 2.11 is left for the trunk to amend, because only a line the brief names may go there. **Trunk: please amend 2.11.**
   The same line records a smaller point. The local stand-in's upload link is a path on the tenant's host and is meant for tests. A browser on another site would be refused there by F-08.
2. **Verify duration is close to the limit (note).**
   My `pnpm verify` run took 867.7 s against the 900 s limit. Nothing in this step is slow: the widget, F-08 and files tests together take about 15 s. Later steps on this track have little room left.

No code defects found, so no code changed.

## What I checked

- **F-08 exemption.** `ORIGIN_CHECKED_ROUTES` in `packages/server/src/app.ts` compares method and path as one exact string. It holds exactly:
  - `POST /api/inbox/widget/session`
  - `POST /api/inbox/widget/messages`

  There is no prefix match. `c.req.path` is the same decoded path the router matches, so the exemption reaches only these two handlers. The handlers read no cookie, and the routes are mounted at stage `open`, before host and session.
  The new case in `packages/server/test/security/F-08-origin.test.ts` proves nothing else is exempt: "F-08: only POST /api/inbox/widget/session and /api/inbox/widget/messages, exactly, skip the guard; every other /api/* call still refuses a foreign origin". It covers `sessionx`, a trailing slash, `sessions`, `messagesx`, `messages/x`, PUT, PATCH and DELETE on the exempt paths, the Meta and test hooks, `/api/rpc/...`, the local upload path, `/api/hooks/...` and `/api/auth/...`. The existing cases are unchanged.
- **CORS.**
  - The preflight is Hono's `cors` middleware. It answers any origin except `null`, with no credentials.
  - On a real request, `access-control-allow-origin` is set only on a `200` or `429`. The service returns those only after it has checked the origin against the channel's allowed list, and for a token also against the session's own origin.
  - Every refusal is the single response from `refuseAfterFloor`, with no CORS headers.
  - No answer sets `access-control-allow-credentials`.
  - `routes.test.ts` and `tokens.test.ts` cover each of these points.
- **Identical refusals.** Unknown key, wrong origin, bad body, missing bearer, and forged, expired, revoked, other-tenant or rotated-key tokens all give the same `401`, after the floor. The tests compare status, headers and body. No answer echoes the request, apart from the required echo of the allowed origin.
- **Limits are counted before any work.**
  - Sessions: counted after the key, origin and resume checks and before the insert.
  - Messages and upload starts: counted after the token check and before the upload checks, the store calls and staging.
  - `429` answers carry `retry-after`, plus `access-control-expose-headers`.
- **Uploads.** The widget reuses `checkUploadStart` and `completeUpload` from `files/complete.ts`. This code was extracted unchanged from `procedures/files.ts`, which now calls it; the only change is that the uploader is bound with `is not distinct from`, so a null uploader works. `packages/server/test/files` passes unchanged.
  - Bytes arrive only through `signUpload`.
  - A file is judged by its stat, its SHA-256 and `detectType` of its first bytes. A file that fails is set to `failed`, its bytes are removed, and it is taken off `pending_files`.
  - Uploads are bounded: zod and `checkUploadStart` cap the size, and the cap of 3 pending files is applied atomically in the session row update.
  - Each upload is tied to its session in three places: the session snapshot, the `guard` in the completing transaction, and `alsoApply` at staging.
  - A double send is refused, and another session's `fileId` is refused without touching the file.
  - `files.uploadComplete` (members) cannot complete a visitor's file, because it filters on `uploaded_by`.
- **No duplicate implementation.** There is one upload path, one service (the routes call `post` and `listMessages` of the S09 service) and one CORS layer, the installed Hono middleware.
- **KINB6.** All 22 token cases are sent through `app.fetch` to both message routes, and the test checks that nothing is staged. A positive control (live tokens of both tenants and the rotated key accepted on both routes) proves the cases reach the routes. Output: `KINB6 widget tokens: 0 accepted of 44 requests`.
- **Licences.** `THIRD_PARTY.md` has rows for `routes/inbox-widget.ts` and `routes.test.ts`; both are the owner's code. Nothing is copied from n8n or the SPEC section 4 projects.
- **Frozen files.** No frozen contract file changed.

## Commands run

- `pnpm test packages/server/test/inbox/widget packages/server/test/security/F-08-origin.test.ts packages/server/test/files`: 14 files and 148 tests passed in 14.6 s. The output includes `KINB6 widget tokens: 0 accepted of 44 requests`.
- `pnpm verify`: exit 0, "verify: ok in 867.7 s" (911 test files passed, 18 skipped).

## Files changed by this review

- `docs/DECISIONS.md`: one line at the end, about the bucket CORS rule.
- `autobuild/FABLE_OWED.md`: the TINB2S18 row the brief asks for (commit 516bbf6c).
