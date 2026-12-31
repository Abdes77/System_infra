STATUS: DONE

An OAuth connector may have account hosts. Its URLs say `{oauth}`, and the connection's settings fill in the host. A code or a token of one account is neither sent to nor stored for another, also when the host changes in the middle.

Verify: exit 0
2,794 s; 2,405 test files; 96,935 tests passed, 0 failed, 63 pending

## Done when

1. **O01 to O12 have passing tests, H01 to H21 still pass.** From the JSON of the full run: `connectors/account-oauth.test.ts` (new) 34, `isolation/account-hosts.test.ts` 19 (O07 five, O08 five, H14 nine), `connectors/account.test.ts` 32, `server-admin/.../account-hosts.test.ts` 1, all passed. All 12 O ids and all 21 H ids are present.
2. **Every existing test passes unchanged.** Same run: `oauth-golden` 159, `oauth-flow` 34, `oauth-refresh` 22, `oauth-store` 16, `oauth-job` 10, `oauth` 35, `account-today` 49; the suites of isolation, procedures, calendars and advertising ran in it with 0 failures. The only existing test file touched is `isolation/account-hosts.test.ts`, which this step owns: cases added; its shared `define` got one more operation and an optional `oauth`, its vendor three more hosts. The H14 cases are as they were.
3. **The type check of the new tests.** `pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json`, with the file list of the brief: exit 0.
4. **No migration, no contract, no screen changed.** `git status`: only `packages/server/src/connectors`, the two test files and `docs/DECISIONS.md`.
5. **The DECISIONS lines.** Five lines `- TIMPVHS03:`: `{oauth}`, the two refused mixes, the members of the state box, `OAuthHostChangedError` with the connector and the order under the lock, no revoke at a move.
6. **The three phases and one full verify.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. One full verify was started and it passed; its JSON is `.tmp/timpvh-verify-TIMPVHS03.json`. No file under `packages` changed after it began.

## When the host can change, and what refuses it

| Moment | Refused by |
| --- | --- |
| before the start | `signInTarget` in `startOAuthFlow`: `secrets_unavailable` |
| after the start's one read | URL and sealed hosts come from that read; the finish finds the change |
| between start and finish | `targetFits` in `finishOAuthFlow`, after the take: `oauth_state_invalid`, no token call |
| after the finish's read, during the exchange | connector check and `checkApiHost` in `storeTokens`, under the row lock: `oauth_state_invalid` |
| between a refresh's first read and its claim | the row is read again under the lease; `signInTarget` and `openTokens` look at that row |
| after the claim, by an update | the lease is gone (`ensureRefreshLease`, `storeTokens`): `oauth_refresh_busy` |
| after the claim, in the database only | `checkApiHost`: `secrets_unavailable`, the lease given back |
| before a revoke | `openTokens`; token and host come from one read |
| in an update itself | tokens and OAuth row go in the same change, as before |

## Do the tests bite?

24 changes were made to the source by hand, one at a time, the two test files run and the code restored. 20 made at least one test fail at once. The other four:

- Two used the first read of a refresh instead of the row under its lease (for the settings, and for the host handed to `storeTokens`). No test noticed. I added one: the connection is moved and signed in anew before the claim. Both now fail it.
- Two showed checks that repeated another one: user info in a filled URL (`defineConnector` refuses it, and the host is compared), and a second comparison of the connector in the finish. Both were removed.

## For the reviewer and later steps

- **A row whose settings and host were both changed in the database to another account that fits** still answers a start with that account's sign-in URL; the host is one of the constants. The call, the refresh and the revoke answer `secrets_unavailable`, because the box does not open. If a person then signs in there, the finish does make the token call and answers `secrets_unavailable`; nothing is stored (tested under O07).
- **During a refresh, a connection removed and made again with another connector** answers `secrets_unavailable`, not `oauth_refresh_busy`: the connector is checked before the lease, as the brief orders.
- **A host changed only in the database during a refresh** loses the refresh token the vendor had already rotated; the person must sign in again.
- **`account-cases.ts` is untouched.** Its O06 says the lease is given back in every case, and its O12 only names the swap between start and finish. The tests follow the brief: `oauth_refresh_busy` after an update, and the swap also while the vendor answers. S07 corrects the text.

Deviations:
- A fixed connector's OAuth URL that holds `{api}` or `{oauth}` anywhere, also in its path, is refused, and an account connector's URL that holds any brace after its host. The brief names only the placeholder.
- For fixed connectors the finish and the refresh pass `connector` to `storeTokens` but no `apiHost`, so they keep today's path.

Rule 14: no search made; this is tenant isolation code of this platform.

Skipped: none.
