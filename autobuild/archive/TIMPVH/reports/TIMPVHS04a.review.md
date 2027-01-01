# Review of TIMPVHS04a: a client per connection

## Found and changed

1. **Medium: one token answer could stop the whole process for about 12 seconds.** `cleanTokenAnswer` (`packages/server/src/connectors/oauth/flow.ts`) encoded every token again for every scope. An answer within the gate's limit of 64 KB (tokens of 16 KB full of `/` or non-ASCII letters, 2,048 scopes of one letter) took 11.5 to 12 s of the one thread, for every tenant, at a refresh or a finish. `repeats` now answers false at once when the value is longer than the text. This changes no result: decoding never makes a text longer, and no encoded form is shorter than its value. New test in `packages/server/test/connectors/account-oauth.test.ts`: "K13: the longest tokens beside the most scopes one answer can hold are cleaned at once". It takes milliseconds with the guard and fails without it (14 s).

Nothing else was changed. No frozen contract file and no protected path was touched, by the step or by this review.

## Followed by reading

- **Client id and secret from the box.** Three places open a connection's box for this feature: `openBox` (tokens, client), `secretsOf`, and `updateConnection`. The client goes only to `tokenRequest` and `revokeRequest`. `splitSecrets` keeps it from the gate, `deriveSecrets` (call, create, update) and `cleanSecrets`; the kept values are cleaned from answers and call records. A derived secret under a kept name is dropped.
- **Refresh token.** It goes to the form body of the refresh and of the revoke, and to the cleaning; `deriveSecrets` no longer gets it at an update.
- **Scopes and `error`.** Both callers for connections (finish and refresh) clean the answer before it is stored, marked or answered. The third caller of `readTokenAnswer`, `advertising/transport/managers.ts`, is protected in this step; it stores no scopes.
- **An update beside a refresh**, at each point: before the first read, before the claim, before the read under the lease, before the token request, during the vendor's answer (accepted or refused), and before the second read of the row. In each case either the new client is used, or the lease is lost and the answer is `oauth_refresh_busy`. A second caller that claims after the update has another lease id, so the first caller can neither store, mark nor release over it.
- **Definition rules**, the null of `oauthClient` for the job and advertising, the drop for the same value, and the lock order: as the brief says.

## Do the tests bite?

Two changes to the source, one at a time, then restored: the client of the first read used under the lease (2 K07 tests failed), and the check after a refresh left out (2 K07 tests failed).

## Left as it is

- `docs/THREAT_MODEL.md`, row "OAuth client credentials (track TOAU)", is out of date. The brief of TIMPVHS09 names it.
- Two comment lines longer than 100 characters (`connectors/store.ts`, `oauth/revoke.ts`): style only.
- An answer with more than 100 scopes still ends in a `TypeError` of `storeTokens`. It did before this step.

## Run

- `tsc --noEmit -p .tmp/timpvh-ts.json`: exit 0.
- The connector account and OAuth tests, `call.test.ts`, the isolation tests of account hosts, OAuth and connectors, the connection procedures, and the connector types of `server-admin`: 20 files, 712 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- No full verify, as the brief says for the reviewer. The builder's full run is from before this change.
