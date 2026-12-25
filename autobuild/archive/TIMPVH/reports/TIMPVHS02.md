STATUS: DONE

A connector can take its host from a closed list or from one name before a fixed ending. `packages/server/src/connectors/account.ts` (new, pure) makes one exact host or none; `accountHosts` in `registry.ts` is the only way from a setting to it.

Verify: exit 0
2,786 s; 2,404 test files; 96,890 tests passed, 0 failed, 63 pending

## Done when

1. **H01 to H21 have passing tests, each refusal of a stored row with its code.** In the full run: `account.test.ts` 31, `isolation/account-hosts.test.ts` 9 (H14), `server-admin/.../account-hosts.test.ts` 1 (H18, staff half), all passed; all 21 ids present. A changed row answers `secrets_unavailable` in `callConnector` and `connections.test`; `openTokens` throws `SecretsUnavailableError`.
2. **The connector suites and the named suites pass, every existing test unchanged.** `pnpm test` on `packages/server/test/connectors`, `test/procedures/connections*`, `test/isolation/{connectors,oauth,connection-uses,account-hosts}.test.ts` and `packages/server-admin/test/connector-types`: `Test Files 31 passed (31)`, `Tests 873 passed (873)`. The gate's git check for changed tests prints nothing.
3. **The type check of the new tests.** `pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json`: exit 0.
4. **No migration, contract or screen changed.** The gate's git check prints nothing.
5. **The DECISIONS lines.** Five lines `- TIMPVHS02:`: `label.seconds`, the one-host policy, punycode and capitals, the code for a changed row, the name of the sign-in host.
6. **The three phases and one full verify.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The full verify is above; its JSON is `.tmp/timpvh-verify-TIMPVHS02.json`, and no file under `packages` is newer than its start.

Two full runs were started. I stopped the first after about ten minutes, with no failure seen until then: the gate's search for `.only` would have matched `h.only`, a member of the fixture `HOSTILE_NAMES`. I renamed that use in my test and started again. The numbers are of the second run, which is complete.

## Do the tests bite?

Each change was made by hand, the three new files run, the code restored:

| Change | Result |
| --- | --- |
| a choice looked up with `in` | H11 fails |
| the check of the finished host left out | at least H03 to H11 fail |
| `policyFor` with the `oauth` host | at least H01, H02, H14, H18, H19, H21 fail |
| the comparison in `prepare` left out | H14, H19 fail |
| `hostIssues` on the `api` host only | H17, H20 fail |
| the comparison in `openTokens` left out | H14 fails |

The first two changes went unnoticed at first. The finished host was checked in two places (now one), and no test had an inherited choice that names a real host (now H11 has).

## For the reviewer and later steps

- **OAuth with account hosts stays refused** in the existing words "needs fixed hosts" (`checkOAuth`). No test pins it, because S03 opens it. So "before the token refresh" in `prepare` is by the order of the code only; S03 can test it with a real refresh.
- **A row without a secret box, with settings and host both changed to another account that fits,** cannot be told from one the tenant made. It reaches that host of the constants and carries nothing (tested under H14). With a box it is `secrets_unavailable`.
- **The pattern test of `defineConnector` does not try an `xn--` name:** the usual pattern of a host part (`name--box` must pass) lets it through. The finished host refuses it whatever the pattern says (H08).
- **Case list of S01:** H19 there reads as if all 5,000 settings go one way. As the brief says, they run through `accountHosts` and `policyFor` on an unregistered definition with `.*`, and a sample goes through `callConnector` on registered connectors. `account-cases.ts` is untouched; S07 corrects the text.

Deviations:
- `packages/server/src/connectors/types/index.ts` is not under "Owns": one line there exports `shownHosts`, since `@erp/server/connectors/registry`, which the staff list imports, is that file.
- Not in the brief: with a fixed `label.oauth`, the account name that would make the `api` host that same sign-in host is refused. Otherwise a tenant could send an API call, with its token, to the sign-in host.
- Not in the brief: `defineConnector` also refuses `account` beside another form, a setting declared twice, a setting whose type does not fit (`choice` for `choices`, `text` for `label`), and a host whose last part is not letters only (this keeps out `127.0.0.1`).

Rule 14: no search made; tenant isolation code of this platform. The URL check uses Node's own `URL`.

Skipped: none.
