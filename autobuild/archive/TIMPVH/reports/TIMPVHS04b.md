STATUS: DONE

A connector may name values of the platform (`platformSecrets`). The gate fills them in; no answer, record, list or connector code gets one, and no setting or input of a tenant can name one.

Verify: exit 0
2,740 s; 2,405 test files (34 skipped); 96,987 tests passed, 0 failed, 63 skipped

## Done when

1. **V01 to V06 have passing tests; the H, O and K cases still pass.** From the JSON of the full run: `connectors/account.test.ts` 54 passed (22 new), `connectors/account-oauth.test.ts` 60, `isolation/account-hosts.test.ts` 23, `server-admin/test/connector-types/account-hosts.test.ts` 1. Tests per V case: V01 7, V02 2, V03 2, V04 3, V05 5, V06 1. The two other new tests are titled `K13:` (the scope function). All 21 H, 12 O and 13 K ids are present.
2. **Every existing connector, isolation, procedure, advertising and runner test passes unchanged.** 0 failures in the same run, among them `oauth-golden` 159, `account-today` 49, `call` 30, `leak` 15, `isolation/oauth` 22, `isolation/connectors` 8, `procedures/connections` 53, `intake/sources/run` 134. In `account.test.ts` only the header comment, the imports and new cases changed; no other test file did.
3. **Type check of the new tests.** `pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json`, with the brief's file list: exit 0.
4. **No migration, contract, screen or `.env.example` line.** `git status --short` lists `connectors/call.ts`, `connectors/registry.ts`, `connectors/oauth/flow.ts`, `account.test.ts` and `docs/DECISIONS.md`. (`autobuild/state.json` was modified before this step began and is not mine.)
5. **The DECISIONS lines.** Five lines `- TIMPVHS04b:`: reading and cleaning, the refused text and why `}}` passes, the refused `label` and `fromSetting`, who wins a name, the scope function.
6. **The three phases and one full verify.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. After them one comment in `flow.ts` was rewrapped; the full verify ran all three again on the final files, each ok. It ran from 05:38:27 to 06:24:07 UTC, exit 0. `find packages apps tools -newer <its start>` lists nothing. The proof is `.tmp/timpvh-verify-TIMPVHS04b.json`.

A first full run was started and stopped by me after a few seconds, to rewrap that comment. It gave no result and is not counted.

## How it works

| Place | What happens |
| --- | --- |
| `defineConnector` | the refusals of the brief |
| create and update | `settingIssues` refuses the text at `settings.<name>` |
| `prepare` in `call.ts`, before the refresh | after the host check: `platformOf` looks at the settings and the input, then reads the values |
| `secretsOf` | the values join what the gate may fill in, last, so they win a name; they are always among the values cleaned |
| `cleanTokenAnswer` | the values count as secrets in scopes and in `error` |

`store.ts` and `index.ts` are owned but needed no change: the store asks `settingIssues` already, and the index exports the whole registry.

## The scope function

- **Measured first.** With the length check of S04a's review the answer of `cost.mjs` was already fast: 4 ms before this step, 1 to 4 ms after. The test holds it under 200 ms for three such answers.
- **F2 is closed.** Each byte of a secret is looked for as itself or as its `%xx`, so `100%ab~cd%2Fefgh` is dropped. A space also counts as `+`.
- **Slower in one case.** One scope of 4,000 equal letters against a secret of 3,000 of the same took 1 ms and now takes 29 ms; the worst found was 76 ms for one value.
- **Compared with the old function** on 1.48 million random texts: 45,898 more were found. One was no longer found: `%%32F` for the one-character value `/`, where only a digit of the escape was encoded again. A value that short counts only as a whole scope.
- The review's two test gaps for this function are closed: secrets of 7 and 8 characters, and a value with a space.

## Do the tests bite?

28 changes were made to the source by hand, one at a time, the V and K13 tests of `account.test.ts` run, and the code restored (same checksum of the diff). Each made at least one test fail.

Not covered by a test: `platformOf` is asked again after a refresh, of the row as it is then. A row changed in between is refused earlier, because the secret box is sealed for the settings too, so no test reaches the second look.

## Case texts that differ (`account-cases.ts` is untouched; S07 corrects them)

- **V03** names no reason. Built: also the `label` form and `fromSetting`.
- **V04 and V05** name `{{secret:`. Built: `{{` or `{secret:`, nested and in names, also cut in two at any place; `}}` alone passes.

Deviations:
- **Tabs and line ends are passed over in the search.** The URL parser drops them, so `{`, a tab, `{sec`, a line end, `ret:appKey}}` would become a placeholder in a `build` that parses its URL. This only refuses more.
- **White space around a value is cut off when it is read.** A header loses it on the way, and the echo would not be the value that is cleaned.
- **A value is also cleaned in small letters.** The call record holds a redirect's host in small letters.
- **`defineConnector` also refuses a malformed name** (`^[A-Za-z][A-Za-z0-9_]{0,39}$`), one the placeholder could not hold.
- **A setting changed only in the database** answers `invalid_input` when it could name a value. Any other such change answers `secrets_unavailable` as before, once the connection has a box.

Rule 14: no search made; this is tenant isolation code of this platform and small glue.

Skipped: none.
