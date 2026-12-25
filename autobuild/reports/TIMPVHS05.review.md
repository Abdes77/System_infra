# Review of TIMPVHS05

No fault found in the source code. Two gaps in the step's tests, both closed in `packages/server/test/connectors/oauth-token-body.test.ts`. No source file, existing test or frozen contract file changed.

## Found and changed

1. **Low: a recorded behaviour had no test.** DECISIONS says a TikTok-dialect answer takes `defaultLifetimeSeconds` too; the report said no test covers it. Added `B06: an answer of the TikTok dialect, ...`: no end without the member, the default with it. It fails when that line is taken out.
2. **Low: the leak check of B04 saw accepted requests only.** Added `B04: a refused JSON refresh whose answer repeats the body ...`: the vendor refuses the JSON refresh, and its error text repeats the refresh token and the client secret. The row keeps `oauth_invalid_grant` alone, and no tenant row (the sealed box left out), console line or stdout/stderr write holds the secret or a token. It passed at once; the code needed no change.

## Checked, no change needed

- **JSON body against design 6.4 and the brief:** the form's members in the form's order as one object of texts, `content-type: application/json`; the client only in the header with `basic`, last in the body with `body`; the same for token, refresh and revoke, with the policy of the form. The TikTok call sends the same bytes through the one JSON post.
- **Secrets:** read in `packages/egress/src/request.ts`: no body is searched for placeholders or put in an error or record. Vendor text reaches a row only as a code, after `cleanTokenAnswer`.
- **Lifetime:** passed from the finish and the refresh; bad `expires_in` with and without the member; a refresh answer with neither lifetime nor refresh token. The tests fail when the option is taken out of the finish (2 tests) or of the refresh (3 tests).
- **Definition checks:** bounds, unknown values, a `tokenBody` beside a dialect with its own token request. The new import in `registry.ts` makes no cycle (`dialects.ts` imports nothing).
- **Callers:** `advertising/transport/managers.ts` is unchanged and calls both functions as before.
- **Scope:** no path of the "Do not change" list is in the diff; the four DECISIONS lines match the code; nothing was copied, so no `THIRD_PARTY.md` row is due.

## Commands

- `pnpm exec vitest run packages/server/test/connectors`: 24 files, 846 passed (844 before, 2 new).
- `pnpm exec vitest run packages/server/test/advertising/transport`: 18 files, 1,267 passed.
- Type check of the new test file (`.tmp/timpvh-ts.json`): exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- No full `pnpm verify`, as the brief says for the reviewer. The builder's full run is older than the changed test file.
- `flow.ts`, `callback.ts` and `refresh.ts` were changed for a moment to see the tests fail, then put back: `git diff` shows no change in them, but their file times are newer than the builder's full run.

`autobuild/state.json` was modified before this review began and is not mine.
