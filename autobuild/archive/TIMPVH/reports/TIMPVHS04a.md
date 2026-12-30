STATUS: DONE

A connector may say `client: 'connection'`: the OAuth client id and secret are then two of the connection's own secrets, used only for its token and revoke requests. Giving or clearing either ends the old token at once, also while a refresh runs.

Verify: exit 0
2,685 s; 2,405 test files; 96,964 tests passed, 0 failed, 63 pending

## Done when

1. **K01 to K13 have passing tests; the H and O cases still pass.** From the JSON of the full run: `connectors/account-oauth.test.ts` 59 (25 new), `isolation/account-hosts.test.ts` 23 (4 new), `connectors/account.test.ts` 32, `server-admin/.../account-hosts.test.ts` 1, all passed. All 13 K, 12 O and 21 H ids are present. Tests per K case: K01 2, K05 3, K07 7, K10 2, K12 2, K13 4, the others 1 each.
2. **Every existing test passes unchanged.** Same run: `oauth-golden` 159, `oauth-dialects` 69, `oauth-tiktok` 63, `account-today` 49, `oauth` 35, `oauth-flow` 34, `oauth-refresh` 22, `oauth-store` 16, `oauth-job` 10, `isolation/oauth` 22, `isolation/connectors` 8, `procedures/connections` 53, `procedures/connections-oauth` 18; the advertising and runner suites ran in it with 0 failures. Only the two test files this step owns were touched, with cases, imports and header lines added; no existing case changed.
3. **Type check of the new tests.** `pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json`, with the brief's file list: exit 0.
4. **No migration, contract, screen or `.env.example` line.** `git status` shows `packages/server/src/connectors`, the refresh job, the two test files and `docs/DECISIONS.md`. (`autobuild/state.json` was modified before this step began and is not mine.)
5. **The DECISIONS lines.** Six lines `- TIMPVHS04a:`: the definition, the drop also for the same value, the client read twice, the one split of the opened values, the dropped scopes and the hidden `error`, the busy answer after a refresh.
6. **The three phases and one full verify.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. One full verify, started 03:56:14 UTC, ended 04:40:59, exit 0; its JSON is `.tmp/timpvh-verify-TIMPVHS04a.json`. No file under `packages` changed after it began.

## Where the client goes

| Place | What happens |
| --- | --- |
| token and revoke request | `clientOf` (`oauth/store.ts`) opens it from the box, with the checks of `openTokens` |
| `callConnector`: gate, `deriveSecrets`, `cleanSecrets` | kept back by `splitSecrets` (`registry.ts`), only cleaned from answers and records |
| create and update: `deriveSecrets` | the same split |
| scopes and `error` of a token answer | `cleanTokenAnswer` (`oauth/flow.ts`), at the finish and at the refresh, before anything is stored, marked or answered |
| refresh job, advertising | `oauthClient(def)` answers null |

## When the client changes beside a refresh

| Moment of the update | Answer |
| --- | --- |
| between the first read and the claim | the refresh goes on with the new client; cleared: `oauth_not_configured`, the lease given back |
| between the claim and the token request | `oauth_refresh_busy`, nothing sent |
| while the vendor answers, also with a refusal | `oauth_refresh_busy`, nothing stored or marked |
| between the refresh and the second read of the row | `oauth_refresh_busy`, no request to the API, no call record |

An API call that had already passed the refresh check when the update came still goes out with the token it read.

## Do the tests bite?

21 changes were made to the source by hand, one at a time, the K cases and the tests of the box run, and the code restored (compared with the diff from before). Each made at least one test fail. Among them: the client of the first read used under the lease, either half of the drop left out, the check after a refresh left out or asked of every connector, the unsplit values given to `deriveSecrets`, and the finish without the cleaning.

## Case texts that differ (`account-cases.ts` is untouched; S07 corrects them)

- **K07** says that no token of the old client is kept. The brief adds the moment between the refresh and the second read, and the answers in the table above.
- **K13** names only `scope`. The brief adds `error`, every connector, and both the finish and the refresh.

Deviations:
- The check after a refresh looks at the row's `secret_names`, not at its opened box. The store writes both in one statement, and `readOAuthStatus` decides `connected` by the same column.
- The search for repeated secrets does a little more than the brief: it also decodes the scope, so mixed encodings are found, and it looks for the Basic value without its `=` padding.
- The gate already replaces the Basic value in a token answer with `[secret]`. A scope that repeated it may therefore be stored with that mark in it, never with the value.
- An encoded value with a space inside one scope drops every scope, as the brief's words say, though dropping that one would do.
- `deriveSecrets` no longer gets the refresh token when an update seals the box again. This follows from the one split the brief asks for.
- `connectors/index.ts` and `oauth/start.ts` are owned but needed no change: the new types leave through `export * from './registry.ts'`, and the start refuses the flow before it asks for a client.

For the reviewer:
- One comment line above `updateConnection` in `connectors/store.ts` is longer than 100 characters. Lint passes; it was seen after the full run began and left, because a change would have needed a new run.
- `docs/THREAT_MODEL.md`, row "OAuth client credentials (track TOAU)", still says that a client per connection is to be added. It is not among this step's files.

Rule 14: no search made; this is tenant isolation code of this platform. Percent- and form-encoding use Node's `URLSearchParams` and `Buffer`.

Skipped: none.
