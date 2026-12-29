# Join 2: tracks TIMPVG and TIMPVM with main 4117a99956 (29 December 2026)

Both sides had rebuilt the cleaning of secrets in `packages/server/src/connectors/call.ts` since b0f3c081fd. Nothing is committed or pushed.

## What holds each promise now

| Promise (side) | Mechanism | Planted fault, and the test that turned red |
| --- | --- | --- |
| Platform values before all others (main) | `secretsOf`: `ours`, then `others`, everywhere | order turned in `clean`: account.test.ts "does not cut it in the record of a call that failed on its way" (**new**: no test saw it before). Order turned for the answer: 5 V01 tests |
| One search for a call (both) | main's lazy `cleanOf` with `secretRedactor` | a search for each text: call.test.ts "one search for a call", clean-output.test.ts "costs no search per text" |
| Refresh token and own client cleaned (main) | `kept` in `named` | left out: 8 red (call, clean-output, account-oauth) |
| What was read is cleaned of the sent secrets (both) | `cleanRead` | left out: 13 red |
| A number that holds a value is null (main) | `cleanData` | kept: 3 red |
| `Retry-After` (main) | unchanged | turned off: 8 red |
| A read is sent once more, a write never (main) | `changedToken`, `REPEATABLE` | writes added: 4 red; no second try: 8 red (oauth-changed-token) |
| Account hosts, `sources` (main) | `accountHostFits`, `mayCall` | left out: 2 and 2 red (account, operation-sources) |
| Size in the record without platform values (main) | `answered` | size as received: 2 red |
| `[secret]` is a key replaced by itself (tracks) | `CLEANED` in `cleanOf`, second pass only | left out: 13 red |
| Names are cleaned (both) | `cleanData` | left out: 22 red |
| Equal names lose nothing | `objectOfNames`: `[secret] (2)` | left out: "names that become equal lose nothing" (**new**) |
| Declared names and `status` not cleaned of a token (tracks) | `cleanOutput`, `cleanDeclared` | cleaned of it: 4 red; the same after a second try: "the tokens of a second try rename no declared output" (**new**) |
| Detail and `body.read` through the same cleaning (both) | `cleanData` | left out: 8 and 6 red |

## Decisions (also in docs/DECISIONS.md, "TIMPVG join 2")

- Text by text, not main's joined texts: a secret of private-use characters cuts the mark, and with one search it saves nothing.
- The first pass has no placeholder key: a placeholder in a text could then cut a value of ours. A value that begins or ends with `[` or `]` can take
  the edge of a placeholder; nothing of the value is left.
- Two tests said opposite things. A5 of harden.test.ts: cleaned; main's rows stay and ours for every letter are added. "numbers stay" of call.test.ts: turned
  round to null, main's promise.
- **Equal names**: the task calls it a promise of the tracks, but neither side held it (THREAT_MODEL named the loss as a limit). Built now.
- **An answer nested without end** still throws `RangeError` out of `callConnector` (TIMPVG-F1), as on both sides and by the chain's ruling; `body.read` gives
  `response_unreadable`, the source runner `bad_answer`. No fault was planted for it.
- `replacer` is no longer exported; the index is main's. replace.test.ts imports it from `replace.ts` again, as main has it.

## Workflow gap and connectors

- `import_*` lists `['import']`. `check_access` (Google) and `current_user` (Outlook) list `['test']`. Main leaves the test operation of its connectors open to
  all; not followed, for `current_user` of Outlook gives the colleague's name and addresses.
- The two "GAP until TIMPVH" tests (5 cases) expect the refusal, with a positive control. New: every other caller is refused, for all three connectors.
- `retryAfterSeconds`: our sources handle no 429 or 503 wait themselves; main's runner (`askedWait` in `run.ts`) reads it for them. No change was needed.
- Lists that lacked ours: three of alert-rules.test.ts (connectors with a sign-in). The other lists held them already.
- Main's undo block is in the 14 test files of ours that need it; all 16 share their worker now.
- `tools/test/count-baseline.json` is main's plus the report of this run. One name of main is gone: the title in contract.test.ts that lists the keys.
- TIMPVM-F3: main's code no longer marks a connection for a wrong client secret of ours (it pauses and tells staff; `oauth-refusals.test.ts`). The row in
  FINDINGS is still open and was not touched; `intake.microsoft_contacts` waits for its owner to close it. All keys stay off.

## Figures: the cleaning alone, plain JSON, 2 secrets, 8 runs each, lowest to highest (middle), another job on the machine

| | main | HEAD | join |
| --- | --- | --- | --- |
| 1.25 MB | 18 to 36 ms (19) | 10 to 15 (12) | 11 to 20 (15) |
| 1.25 MB with `body.read` | 30 to 34 (31) | 15 to 22 (16) | 16 to 21 (18) |
| 5 MiB | 79 to 133 (85) | 42 to 71 (45) | 43 to 54 (47) |
| 5 MiB with `body.read` | 122 to 175 (136) | 67 to 134 (94) | 70 to 117 (74) |

## Tests

- The named folders, `server-admin/test/fleet`, `vitest-projects` and every test of main outside `test/live` that names `callConnector`, `sources: ['import']` or
  connector steps: 253 files, 10,334 passed, 0 failed, 3 skipped. typecheck 0, lint 0, check 0.
- **`frozen.mjs --reviewed` ends at 1 until the merge is committed.** Two of main's merge lines (tenancy.md, permissions.md) name merges that are not reachable
  from HEAD yet; a2106c72a0 and 5a31e2e80d in main's history hold them (read from git). Without `--reviewed` it is 0. Run it again after the commit.

## Changed of other tracks

- Tests added: account.test.ts (2), operation-sources.test.ts (3 cases, 3 lines), oauth-changed-token.test.ts (1, and an optional token for two helpers).
- alert-rules.test.ts: our three connectors in three lists. harden.test.ts: the A5 rows use one helper.
- THREAT_MODEL: known limits 1 and 2 of TIMPV1 are longer; one Jobber sentence (the `\u` form is open) was false and is changed.
- ARCHITECTURE: the list of exports of `@erp/egress`.

## Not verified

- No full verify, no browser suite, no K1 or K6. Nothing was checked against Google or Microsoft.
- The change touches tenant sign-ins and secrets: CLAUDE.md asks for an independent review that did not see this work.
