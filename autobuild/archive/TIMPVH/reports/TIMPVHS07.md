STATUS: DONE

Every fault put into the track's code is caught by a test, but for one that changes nothing. The three low findings of S02, L1, L2 and L4 of S03 and F1 to F3 of S04c are repaired, each with a test, and three more this step found. The owner's list names what four vendors' terms say.

Verify: exit 0
3,324 s; 2,661 test files (34 skipped); 114,382 tests: 114,319 passed, 0 failed, 63 skipped

One full run, last and alone; its JSON is `.tmp/timpvh-verify-TIMPVHS07.json`. No file under `packages` changed after it began.

## Mutants

Each fault was put into a copy of the repository outside the tree, never into the tree itself, and the track's seven test files were run (249 tests of the code as S06 left it). After the letter: what was changed. Where many tests fail, one or two are named. Test names are cut short.

Mutant M1: a choice (a), a setting (b), an operation's source (c) looked up with `in`. Caught by H11 "a choice outside the list, and the names every object has"; H10 "a value that is no text, or none at all"; P05 "with a prototype name is refused".
Mutant M2: the check of the resulting host left out. Caught by O10 (5,000 settings with the pattern `.*`) and others.
Mutant M3: `policyFor` with the `oauth` host (a), with a wildcard (b). Caught by O02 and O03 "go to the connection's own sign-in host".
Mutant M4: the finish without the sealed hosts (a), without `apiHost` (b), without `oauthHost` (c). Caught by O04 "the host changed by an update in between" (a, b); O04 "a state of before the second box ..." (c).
Mutant M5: `storeTokens` without the host check (a), the box opened before it (b). Caught by O05 "the host changed in the database only while the vendor answers"; O05 "storeTokens looks at the connector, the lease and the host in that order, before the box".
Mutant M6: `openTokens` (a), `prepare` (b) without theirs. Caught by O06 "the host changed in the database only while the vendor answers"; H19 "a hostile setting written into the row reaches no host through callConnector".
Mutant M7: the OAuth policy read from the filled URL, with a wrong fill (a), alone (b). Caught by O01 "fill the host from the settings"; O01 "a filled URL on another host makes no request". A third form (c), the host taken from the URL with the check before it kept, lives: after the check the two are the same text, so it changes nothing.
Mutant M8: the connector not compared at the finish (a), in `storeTokens` (b). Caught by O12 "between the start and the finish"; O12 "while the vendor answers" and "during a refresh".
Mutant M9: the OAuth row kept when the connection moves or its client changes (a), a new client ignored (b). Caught by K05 "a client value given ... drops the token and the OAuth row", K06.
Mutant M10: the refresh with the client read before the lease. Caught by K07 "changed between the first read and the claim".
Mutant M11: the client secret handed to the connector's code and the gate (a), to `deriveSecrets` at a call (b) and at a save (d), to the gate (c); looked for in single scopes only (e); a derived secret may take its name (f). Caught by K03 and K08 (a), K10 (b, d), K09 (c, f), K13 "the cleaning of an answer" (e).
Mutant M12: an answer not cleaned (a); the value left in `scope` (b); one pass with the client's values (c), after them (d); `\u002B` not found (e); the scopes in one pass (f), after the client's (g); the record not cleaned (h). Caught by V01 "an echo in any form is in no answer ..." (a), V01 "a token answer that names it in scope" (b), V01 "a client id or secret that overlaps the value changes no answer and no record" (c, d, e), K13 "a client secret joined to the platform's value tells nothing" (f, g), V01 "a redirect that names it" (h).
Mutant M13: `{{` and `{secret:` looked for in top-level texts only (a), only `{{secret:` (b), only `{{` (c), the names of members not looked at (d), tabs kept (e). Caught by V04 "a setting that could name one is refused at create and at update" (all), V05 (e).
Mutant M14: the platform's client at a typed host (a), `platformSecrets` with `fromSetting` (b), with `label` (c), beside a declared secret a person types (d), client credentials with the platform's client (e). Caught by O11 "the platform's client signs in at no host whose name the tenant typed" (a), V03 "refused definitions" (b, c, d), O11 (e).
Mutant M15: `sources` not checked (a), `bad_answer` of a detail taken (b), `sources` of a definition not checked (c). Caught by P01 "invalid_input, with nothing sent and no call record"; P07 "the word bad_answer keeps today's code"; P05.
Mutant M16: the check for the platform's own hosts on `api` only (a), that and the check of blocked hosts (b). Caught by H17 "a host of the platform itself is refused for api and for oauth"; H20.
Mutant M17 (S04c's own): the step budget of `holds` left out. Caught by K13 "scopes and tokens made to keep the search busy end it in under 200 ms" and "the steps a client secret takes are not counted with those of the platform's value".

A few of these runs also showed a K13 test of time failing, for two runs shared the machine; it is named above for M17 only, where the fault is what it measures.

A second list of 28 faults went into the repaired code: each repair left out or halved, and the living ones the reviews name. All 28 are caught.

- Reviews' living ones, now caught: S03 1 (O06 "changed in the database only while the vendor refuses"), 3 (O04 "the second box is that of the state as it was taken"), 4 and 5 (O04 "a connector that is gone answers oauth_off"), 8 (O04 "a state led to another connection"); S04a `SHORT_SECRET` 7 and 9 (K13 "a secret is found character by character", there since S04c), the names kept back for every connector (K09 "with the platform's client, secrets of those names are the connector's own"); S04c, the detail cleaned by the second pass only (V01 "what a caller asks to have cleaned does not cut the value either").
- Not tested: S03 2 cannot do its harm any more, for the marking itself looks at the row now; S03 6 is unreachable and 7 changes nothing, as that review says; S04a's `%20` variant is of code S04c replaced; S04c's three backslashes for four is "harmless" by its own words.

## Generated settings

Settings tried: 25 further seeds (71,000 + 7,919 i, i = 0 to 24), 5,000 settings each, over three connector shapes: 375,000 settings through the checks of H19 and O10. Hosts outside the constants: 0. The loop was a file of its own, not committed. It ran on the code as S06 left it; the repairs do not touch how a host is made of a setting, and H19 and O10 passed again after them.

## Hardening

Findings:

| Weight | Place | What gave way, and the repair | Test |
|---|---|---|---|
| low (S02 1) | `registry.ts` | `hosts` of no known form was read as a host the tenant gives. Refused by `defineConnector`; `hostsForm` throws | H13 "hosts in no known form" |
| low (S02 2) | `account.ts` | The check of the finished hosts was proven for a typed name only. No code | H01 "the finished hosts are proven for a constant too" |
| low (S02 3) | `account.ts` | One choice's `api` host could be another's sign-in host. Refused | H13 "the sign-in host of one choice ..." |
| low (S03 L1) | `oauth/refresh.ts`, `store.ts` | A refusal was marked, and told, on a row changed meanwhile. `markRefreshFailed` compares connector and host under the lock | O06 "changed in the database only while the vendor refuses" |
| low (S03 L2) | `oauth/start.ts`, `callback.ts` | The second box did not name the connection. It does, and the finish compares | O04 "a state led to another connection" |
| low (S03 L4) | `oauth/refresh.ts` | A broken row cost a lease and two audit rows each time. Refused before the claim | O07 "a refresh of a row that fits no host claims no lease" |
| low (new) | `jobs/connections-oauth-refresh.ts` | Broken rows stay due and sort first: 20 of them kept every other connection of the workspace waiting. They take no place of the 20 now | O06 "twenty broken rows" |
| low (S04c F1) | `registry.ts` | A platform value with `%` or `&` could hold the one thread 17 to 36 s on a hostile answer. Refused | V02 "a value in a form that cannot be cleaned"; V01 "5 MB ..." |
| low (new) | `registry.ts` | `?` cuts a value in a URL, as `#` does; so does a dot segment (left by the first review of S04c). Refused. All 94 signs were tried with `new URL` | V01 "no sign a value may have"; V02 |
| low (S04c F2) | `call.ts` | `response_bytes` told the length of a value. With platform values it counts the body after the first pass, else as before | V01 "the size in the record" |
| low (S04c F3) | `call.ts` | A typed `%` straight before a placeholder let the vendor eat the start of a value. `invalid_input` | V05 "a % and at most one hex digit" |
| low (new) | `call.ts` | A typed `..` after a placeholder takes away the last part of a value that holds a `/`. `invalid_input` | V05 "a .. in a path that holds a placeholder" |

Tried, and held, each with a test now: two updates at once with a refresh (O06), a start and a move at once (O04), a connection disabled between start and finish (O04) and during a refresh (O06), HTML, a form or nothing at the token address, and 301, 302, 307 and 308 from it to four hosts (O02), names of 63, 64, 254, 300 and 8,000 characters (O02).

Known limits:

- Of two platform values that overlap end to start only the first is found whole (S04c F4). It is in the comments of `platformCleaner` and `platformSecrets`.
- A sign-in state without the second box, or with one that names no connection, stays good for fixed hosts (S03 L3). A state lives ten minutes, so after a deployment only a writer of the table could use this; closing it means changing the expectation of O04.
- Time of the first pass on 5 MB made to be slow: 1.3 s at worst for a value of 200 characters, measured on 1 MB and multiplied by five. The time grows with the body, no faster.
- With account hosts, a sign-in begun before this change is deployed has to be started again. No connector in `main` has account hosts.

Open at high: 0

## Done when

- **Sixteen mutants, each with its test.** Above.
- **Generated settings.** 0 hosts outside the constants, above.
- **High findings.** None was found; `Open at high: 0`.
- **All 67 cases pass, none skipped, tests of `main` unchanged.** In the full run the track's seven files have 271 tests, 271 passed (249 before this step), and each of the 67 ids of `account-cases.ts` has a passing test. No test file of `origin/main` differs. The 63 skipped tests of the whole run are in no file of the track; S06 had the same number. `pnpm exec vitest run` over `packages/server/test/connectors`, the OAuth and account isolation tests and `read-error.test.ts`, before the full run: 28 files, 964 tests passed, 0 failed, 0 skipped. `git diff --name-only` names four test files, all new in this track (`account-cases.ts`, `account.test.ts`, `account-oauth.test.ts`, `isolation/account-hosts.test.ts`). They hold no `.skip`, `.only`, `.todo` or `.fails`.
- **Only files of this track.** `git status --short`: seven files of `packages/server/src/connectors`, the refresh job, the four test files, `docs/DECISIONS.md`, `docs/HUMAN_TODO.md`, this report. `autobuild/state.json` was modified before this step began and is not mine.
- **Owner's list.** `git diff --stat docs/HUMAN_TODO.md`: 4 insertions, 0 deletions; T1 to T4 inside 12.TIMP-1 after its `Confirm` line, each with addresses and 2026-12-24.
- **`- TIMPVHS07:` lines.** Four, at the end of the TIMPVH section of `docs/DECISIONS.md`.
- **Three phases.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json` over the seven test files: exit 0.
- **One full verify.** Above.

Deviations:
- Two assertions of the track's own tests changed, because the ordered repairs change what they describe. O02 "the state names ..." expects `connectionId` in the box too (stricter). H17 used one connector whose two choices crossed their `api` and sign-in hosts, which is refused now; it uses two connectors, with the same assertions.
- The refresh job changed beyond the letter of L4: refusing a broken row earlier would not have stopped it from keeping others waiting.
- The refusal of `.` and `..` beside a placeholder, and of `?` in a value, are not in the brief; they are what its order to try `new URL` found.
- The list of faults was fixed before the reviews and reports were read; its runs were still going when they were read.
- The nine descriptions of `account-cases.ts` the brief names are corrected; no id changed.

Rule 14: no search made; this is the platform's own registry, sign-in and cleaning.

Skipped: none (no live check; no vendor is in this step).
