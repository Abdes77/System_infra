STATUS: DONE

Step TADHS04, "TikTok's token exchange".

Verify: exit 0

(`pnpm verify > .tmp/verify-TADHS04.log`, once, in full, after the last change to any file but this report:
`Test Files 1387 passed | 26 skipped`, `Tests 50745 passed | 46 skipped`, `verify: ok in 1319.8 s`, last line `exit 0`.)

## Files

- `packages/server/src/connectors/oauth/flow.ts`: `tokenRequest` builds TikTok's JSON request; `readTokenAnswer` has the
  optional fourth argument `dialect` and reads TikTok's envelope; `TokenAnswer` has the optional `vendorCode`. The checks of
  a code grant moved into `checkCodeGrant`, used by both forms; order and texts are the same.
- `packages/server/src/connectors/oauth/callback.ts`: the one call of `readTokenAnswer` passes the dialect.
- `packages/server/test/connectors/fixtures/tiktok-token.json` (new): four answers with page, day read and a note.
- `packages/server/test/connectors/oauth-tiktok.test.ts` (new, 60 tests).
- `packages/server/test/connectors/oauth-fake.ts`: option `tokenEndpoint` (default none). `ads-fake.ts`: TikTok's token
  endpoint, and the option `tiktokAnswer`. `oauth-dialects.test.ts`: one comment line that was no longer true; no case changed.
- `docs/DECISIONS.md`: seven lines at the end, under `## Final build, track TADH`.

## Done when

1. **`oauth-tiktok.test.ts` holds a whole sign-in through both hops against the fake vendor, which checks method, content
   type and the body's exact members.** `pnpm test packages/server/test/connectors/oauth-tiktok.test.ts`: 60 passed.
   The attack cases, each through both hops unless said otherwise:
   - `code` and `auth_code` with different values: only `auth_code` is forwarded and exchanged.
   - The finish repeated (400) and twice at once (one sign-in): one request each.
   - `code` 0 with a `message` that names the app secret: signed in, the text is nowhere.
   - An answer that sends the app secret and the auth code back in every member with room for text (message, request id,
     `error`, extra members, both lists; not as the access token): neither is kept; also with 40101, a text as `code`,
     and HTTP 500.
   - 10,000 `advertiser_ids`, 500 scopes: 40 scopes and 60 ids stored. Nested lists, texts, numbers, repeats: read alone.
   - The auth code used twice (a second flow): `oauth_vendor_error`, nothing stored. Also an unknown code, a wrong app
     secret and a missing permission.
   - `needles.ts` over finish answers, locations, status answers, console lines, every row of the tenant in every tenant
     table (audit and outbox included) and `platform.oauth_states`, for app secret, both codes, verifier, state, token.
   - Never refreshed (also with an end forced into the past) and never revoked at the vendor; an answer over 64 KiB and
     a 307 are refused by the gate.
   - Six deliberate breaks, tried and undone, each made tests fail: ids read without a type check, 41 scopes, a fourth body
     member, the dialect not passed, the secret handed to the gate, the HTTP status not read.
2. **`pnpm test packages/server/test/connectors packages/server/test/isolation/oauth.test.ts` passes.**
   `Test Files 16 passed (16)`, `Tests 540 passed (540)`, the golden test in it. `oauth-golden.json` still has sha256
   `11e1178da9895c90f1cc625fd56c137e391a3dd40d39903da5698f0fba7c1600`; no file under "Do not change" is changed.
3. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0.** Each exited 0 on its own. After
   that one comment in `flow.ts` changed; the full run above came after it.

## For the reviewer and later steps

- **A limit of the contract:** a person with some thousands of ad accounts cannot sign in. By our estimate about 2,900 ids
  of 19 digits fill the 64 KiB of the policy; beyond that the finish answers `response_too_large` and the code is spent.
  TikTok's page offers `return_advertiser_ids: false`, but the spec fixes the body to three members and then no id would come
  back. Nothing was changed; the spec's owner decides.
- **Fixtures:** method, address, body and answer members were compared with TikTok's page on 22 December 2026. The page
  prints no refusal of this call, so the three refusals join code and message of "Return codes" with the envelope of "HTTP
  Status Codes" (that envelope is taken from `docs/research/advertising-sign-in.md`). The page's text came through a
  fetch tool that summarises, so the reviewer should compare the messages with the page itself.
- `vendorCode` ends at `readTokenAnswer`; nothing shows, stores or logs it.
- How TikTok's access is ended at the vendor is not in `docs/HUMAN_TODO.md` yet: the brief of TADHS18 names that line.
- No new `test/contract` or `docs/contracts` change. The independent review of `CLAUDE.md` applies (connection sign-in).
- Rule 14: one npm search ("tiktok business api"). `tiktok-business-api-sdk-official` (Unlicense) and others exist; none
  used, because vendor clients open their own connections past the gate (as the research document says). Nothing copied.

Deviations: the comment line in `oauth-dialects.test.ts`, where the brief allows added cases only.

Skipped: no live call to TikTok. The address of its sign-in page waits for 41-TADH-1 in `docs/HUMAN_TODO.md`.
