STATUS: DONE

A connector may say `tokenBody: 'json'` (token, refresh and revoke requests go out as JSON) and `defaultLifetimeSeconds` (the lifetime of a token whose answer names none). Connectors without the members send the same bytes as before.

Verify: exit 0
3,110 s; 2,659 test files; 114,307 tests, 114,244 passed, 0 failed, 63 pending

## Done when

1. **B01 to B07 have passing tests; earlier cases still pass.** `pnpm exec vitest run packages/server/test/connectors/oauth-token-body.test.ts`: 10 passed (B01, B02, B03, B04, B05 one each, B06 three, B07 two). `pnpm exec vitest run packages/server/test/connectors`: 24 files, 844 passed.
2. **Every existing test passes unchanged.** Full run (`.tmp/timpvh-verify-TIMPVHS05.json`): `oauth-golden` 159, `oauth-tiktok` 63, `oauth-dialects` 69, `account-oauth` 60, `account-hosts` 24, `oauth-flow` 34, `oauth-refresh` 22, `oauth-job` 10, the 18 advertising transport files 1,267, all with 0 failed. `git status` shows no existing test file changed; `oauth/dialects.ts` and `advertising/**` untouched.
3. **Type check of the new test.** `pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json`: exit 0.
4. **DECISIONS lines.** Four lines `- TIMPVHS05:` at the end of the section "## Final build, track TIMPVH": `tokenBody` and the dialect's precedence; the bounds of the lifetime; a useless `expires_in` with and without the member; the code flow without a refresh token. The gate's `awk ... | grep` over that section finds them (count 4).
5. **Three phases and one full verify.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each; `--only check` run again after the lines were moved: exit 0. One `pnpm verify`, 08:04:49 to 08:56:39 UTC, exit 0. No file under `packages` changed after it began (`find packages -newer .tmp/timpvh-S05-start`: nothing).

## For the reviewer

- JSON body: `JSON.stringify(Object.fromEntries(form))`, so the members and their order are those of the form; with `clientAuth: 'body'` `client_id` and `client_secret` come last. The TikTok call uses the same JSON post, bytes unchanged.
- Secrets: the gate fills placeholders in headers and the URL only, never in a body, so a code or token holding `{{secret:...}}` stays as written in a JSON body. B04 looks for the client secret, the code and the tokens of both exchanges (plain and encoded) in every tenant row but the sealed boxes, and in the console: none found. It does not watch raw `process.stdout` writes.
- `readTokenAnswer` has one added optional fifth argument, `TokenAnswerOptions` (exported as a type), passed by the finish and the refresh. `tokenRequest` is unchanged for its callers.
- A TikTok-dialect answer also takes the default, so that with the member no token is stored without an end. No registered connector has both, and no test covers that one line.

Rule 14: no search made; this is small glue inside the platform's own OAuth code (`JSON.stringify`, two definition checks).

Deviations: none.

Skipped: none (no live check; no vendor is in this step).

Attempt 2: the first attempt added the DECISIONS lines at the end of the file, which since the merge of main is another track's section; they were moved. Nothing under `packages` changed, so the full verify of attempt 1 stands.

`autobuild/state.json` was modified before this step began and is not mine.
