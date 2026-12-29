# Review of TIMPVHS03

No changes needed.

I did not see the work being made. No product code, test or document was changed by this review. The step changed no frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`), no protected path, no migration and no screen.

## Each moment the host can change, and the line that refuses it

Paths are under `packages/server/src/connectors/`. No moment is without a line.

| Operation | The host changes | Refused at |
| --- | --- | --- |
| start | before its read | `oauth/start.ts:119` (`signInTarget`, `oauth/store.ts:346`): `secrets_unavailable` |
| start | after its read | the sealed hosts and the URL come from that one read; the finish compares: `oauth/callback.ts:316` |
| finish | between start and its read of the row | `oauth/callback.ts:316`, after the take and before the token request: `oauth_state_invalid` |
| finish | after that read, until the tokens are stored | `oauth/store.ts:234` (connector) and `:249`, `:332` (host), under the row lock; answered at `oauth/callback.ts:358` |
| refresh | between its first read and the claim | the row is read again under the lease (`oauth/refresh.ts:197`) and checked at `:204`; a token opens only for that row (`:219`) |
| refresh | between the claim and the vendor call | by an update or a removal: the OAuth row is gone, `ensureRefreshLease` (`oauth/refresh.ts:227`, `oauth/store.ts:592`), no call. In the database only: the request goes to the host its token belongs to, and the answer is refused as in the next row |
| refresh | while the vendor answers | by an update: `oauth/store.ts:246`. In the database only: `oauth/store.ts:249`; the lease is given back, no failure marked |
| refresh, finish | the connection is removed and made again with another connector | `oauth/store.ts:234`, before the flow; before the vendor call `oauth/callback.ts:316` and `oauth/refresh.ts:227` |
| revoke | before its read | `oauth/revoke.ts:34` (`openTokens`, `oauth/store.ts:362`) |
| revoke | after its read | token and host are of one read, so the old token goes to its own host |
| update | another update or a move between its read and its lock | `store.ts:568` (version) |
| update | in the database only between its read and its lock | the kept box does not open for the changed row: `secrets_unavailable` |
| update | the update itself moves the host | `store.ts:536`, `:578`, `:635`: tokens and OAuth row go in the same change |
| any request | the filled URL is on another host than `accountHosts().oauth` | `oauth/flow.ts:122`, before the gate |

## Checked, nothing to change

- **Two accounts that share a sign-in host.** `apiHost` is what tells them apart, and no two choices may have the same `api` host, so comparing it under the lock also settles the sign-in host.
- **The platform's client secret.** With `label` and no fixed `oauth` host the definition is refused; with one, `{api}` is refused too. With `choices` every host is a constant. `client_credentials` on account hosts is refused. No connector on main uses account hosts with OAuth yet.
- **The second state box.** Its owner holds the state's hash, so a box of another state or another tenant does not open. One that is there and does not open is refused, for fixed connectors too. The first box still has its three names, and a finish by the code of before the deploy ignores the new member.
- **The callers this step may not change.** `advertising/transport/managers.ts` calls `tokenRequest` without settings and works as before.
- **`callConnector` after a refresh** reads the row and checks its host again; without a refresh, host, settings and box are of one read.
- **Do the tests bite?** Eight changes of my own to the source, one at a time, `account-oauth.test.ts` and `isolation/account-hosts.test.ts` run each time. All eight made tests fail: each half of the host check under the lock, `signInTarget` without its check, a second box that does not open, the finish without `apiHost`, the finish without the connector, the refresh without the new class, `storeTokens` without the connector. The files were put back and are the same as in the commit; their file times are newer than the builder's full run, their content is not.
- **The builder's deviations** (any placeholder in a fixed connector's URL refused; no `apiHost` passed for fixed connectors) are stricter than the brief or equal to it.

## For the later steps

- **S09:** `docs/ARCHITECTURE.md` line 7040 says what `platform.oauth_states` holds "exactly": one sealed box. There are two now (`connection` beside the first). The file is not this step's; S09 owns it.
- **S07:** O06 and O12 of `account-cases.ts` still differ from the brief, as the builder says.
- **Known and as the brief orders:** a connection removed and made again under its id with the same connector and the same host, while the vendor answers, does get the token. It is the same tenant, account and vendor.

## Commands run

- The gate's suites (`test/connectors`, `isolation/account-hosts`, `isolation/oauth`, `procedures/connections-oauth`, `advertising/transport`, `schedule/calendars-flow`) and `isolation/connectors`: 46 files, 2,144 tests passed. This was after the eight changes were put back.
- `server-admin/test/connector-types/account-hosts.test.ts` and `procedures/connections*`: passed, in an earlier run of 15 files and 614 tests
- `pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json`: exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- No `.skip`, `.only`, `.todo` or `.fails` in the two test files of this step
- No full `pnpm verify`: the brief excludes it for the reviewer
