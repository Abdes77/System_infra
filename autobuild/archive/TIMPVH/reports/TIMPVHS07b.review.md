# TIMPVHS07b: review

One problem found, in a test; repaired. The product code of the step is right and was not changed.

## Found and changed

1. **Small, honest tests.** `packages/server/test/connectors/account-oauth.test.ts`, first O04 test of the second box. The case `no sign-in host` seals a box without a `connectionId`, so since the id is compared first it is refused for that reason and no longer proves its name. No other test held it either: with `targetFits` changed to let a missing member pass, all 74 tests of the file passed. The case is replaced by four whose box does name its connection and lacks one thing: the connector (fixed hosts, and account hosts), the api host, the sign-in host. With the same change to `targetFits` the test now fails: `timpvhs03_4: no connector, fixed hosts: expected 'ok' to be 'oauth_state_invalid'`. The run stops at that first case, so the three for account hosts were not seen failing one by one.

The gap came with S07, not with this step. No assertion was loosened.

## Each repair taken out

Each change was made to the source, the test file run, and the source put back (compared byte for byte).

| Taken out | Result |
| --- | --- |
| F1, the built part: a box that names no connection is refused | 2 O04 tests fail: `expected 'ok' to be 'oauth_state_invalid'` |
| F2: the check of `hosts.fixed` | V03 "refused definitions" fails: `expected [Function] to throw an error` |
| F2: only the first entry checked | V03 fails, the same words |
| F3: `%` let through (S07's rule) | V02 fails at `abcdefgh%`, and a V01 test |
| F3: `&` let through (S07's rule) | V02 fails at `abcdefgh&`, and a V01 test |

## F1, accepted and open

- The reason holds. With `targetFits` refusing every state without the second box, exactly 37 of the 159 tests of `oauth-golden.test.ts` fail. Its helper `withState` stores the first box only, so such a state looks the same as a stripped one.
- The report line and the DECISIONS line say what stays open, for whom, and how it is ended. Account hosts are refused in that case (O04, `none`).
- I did not run the open sequence (connection made again with another connector, box taken out) again; the builder's words for it stand on the builder's run.

## Also checked

- `targetFits`: a missing id, a wrong id, a missing or other member, a connector that is gone, and a row whose host no longer fits. Only `null` with fixed hosts skips the comparison.
- `platformSecretsIssue`: the forms `label` and `fromSetting` are refused before it, `choices` are full names already, and an operation's own policy cannot widen the hosts. `meta-messaging` is the only connector with a wildcard and has no `platformSecrets`.
- The report's figures against `.tmp/timpvh-verify-TIMPVHS07b.json`: 114,383 tests, 114,320 passed, 0 failed, 63 skipped; 224 in the track's seven files, all passed. The run began after the last change of the step under `packages`.
- The report check in the plan takes `accepted` only for a finding headed `should`, as the DECISIONS line says.
- No secret, no copied file, no stub, no scope of another step. No frozen contract file changed, and none of the paths the builder was barred from.

## Commands

- All twelve checks of the step, after the change: exit 0. The first: 51 files, 2,446 tests passed. Among them `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`.
- No full `pnpm verify`, as the brief says for the reviewer. The builder's full run is therefore older than the change to `account-oauth.test.ts`; no file under `packages/*/src` differs from it.
