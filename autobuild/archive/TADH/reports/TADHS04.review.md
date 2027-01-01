# Review of TADHS04, "TikTok's token exchange"

Verify: not run, pnpm test packages/server/ (it holds packages/server/test/connectors and packages/server/test/isolation/oauth.test.ts); node tools/verify.mjs --only typecheck; --only lint; --only check

All four exited 0 after the change below (`pnpm test packages/server/`: 490 files passed, 20 skipped; 7,962 tests
passed, 30 skipped). Before the change `pnpm test packages/server/test/connectors packages/server/test/isolation/oauth.test.ts`
passed too (16 files, 540 tests). `.tmp/verify-TADHS04.log` of the builder ends with `exit 0`.

## Problems found

1. **Low, fixed.** `packages/server/test/connectors/fixtures/tiktok-token.json`, `wrongCode`: the message is said to be
   that of TikTok's row 40101, but its last sentence, "Please retry with the old auth_code.", was missing. Added. No
   test depends on the text and the code never reads it, so there is no new test.

No fault was found in `flow.ts` or `callback.ts`.

## TikTok's pages, read on 22 December 2026

Read as `https://business-api.tiktok.com/gateway/api/doc/client/node/get/?doc_id=<id>`, the text behind
`https://business-api.tiktok.com/portal/docs?id=<id>` (the portal page itself gives only a title to a fetch tool).

- 1739965703387137, "Obtain a long-term access token", against code and fixture: POST,
  `https://business-api.tiktok.com/open_api/v1.3/oauth2/access_token/` with the closing slash, `application/json` only,
  body `app_id`, `secret`, `auth_code` (texts, required); answer `code` number, `message`, `request_id`,
  `data { access_token string, advertiser_ids string[], scope number[] }`. All the same; the example answer is the
  `success` fixture, member for member.
- 1737172488964097, "Return codes": 40101 (see 1), 40110 and 40001 match the fixtures.
- 1749734684478466, "HTTP Status Codes": a refusal is HTTP 200 with `code` other than 0; the request id matches.

Limit of this comparison: the fetch tool passes the pages through a model that shortens quotes. The missing sentence
came back in two of three readings, the third stopped before it. No live call was made.

## Checked, nothing to change

- Request: the three members only, `JSON.stringify` keeps a hostile code one text, and the gate fills placeholders in
  address and headers only, never in a body. Policy as for every token call. Other grants throw a `TypeError` without a value.
- Answer: `code` before the status, `vendorCode` 1 to 10 digits, each `oauth_bad_answer` case of the brief, 40 scopes
  and 60 ids, so never above `MAX_SCOPES`; unsafe integers dropped as the research document asks.
- Without a dialect the order of checks and the texts are unchanged; `oauth-golden.json` is unchanged
  (sha256 `11e1178d...7c1600`). `refresh.ts` never reaches the vendor for this dialect: no end, no refresh token.
- Tests: every attack case of the brief has one, through both hops; the fake vendor checks method, content type and exact
  members. No test was weakened. No file under "Do not change" is in the diff.
- `THIRD_PARTY.md`: nothing copied, no row needed. Frozen contract files changed: none.

## For later steps (not changed here)

- As the builder reports, an answer over 64 KiB (some thousands of ad accounts) is refused and the code is spent.
  TikTok's page confirms `return_advertiser_ids`, but Q41.404 fixes the body and the limit; the spec's owner decides.
- With `FAKE_EGRESS_DIR` set (local development, browser suites) the file fake writes request bodies, so this body with
  the app secret would be in its file, as for `clientAuth: 'body'` today. Never set real keys together with it.
