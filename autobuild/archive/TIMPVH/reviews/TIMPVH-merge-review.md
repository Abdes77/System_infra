# TIMPVH: review of the merge of main

Reviewed commit: f85d5274965ab6cdb002b1975646b7bf7e4d926c (parents 8478fcd6a7, the track, and 67c333883b, main; merge base b0f3c081fd)

The two sides are right together. No source file needed a repair. One sentence in a document was untrue, and two
guarantees held in the code but by no test; all three are repaired in the working tree.

## Findings

| # | Severity | Finding | State |
| --- | --- | --- | --- |
| 1 | low | `docs/DECISIONS.md`, line "TIMPVH (merge): the second try of a read after a 401": it said the pin holds the row's `updated_at`. `connectionPin` (`packages/server/src/connectors/store.ts`) holds `version` and `created_at`. | repaired |
| 2 | low | No test held that the call record of a second try is cleaned with the values of both tries. With `first.clean` in place of `opened.clean` in `callConnector` all 735 tests of the mutant run passed. A vendor that redirects the second try to an address with the first token in it is the case that matters. | test added, the code was right |
| 3 | low | No test held that the sign-in's code is among the values cleaned from the scopes of the token answer (`sent: [code, client.secret]` in `oauth/callback.ts`). `cleanTokenAnswer` does not know the code, so this is its only cleaning. Without it all 735 passed. | test added, the code was right |
| 4 | low | `changedToken` (`call.ts`) takes a sign-in as the same one when `connectedAt` is not later than the `updatedAt` of the row that was sent. Both are transaction start times. A sign-in whose transaction began before a refresh's, waited for its row lock and was committed after it would pass as the same sign-in, and a read could then go out with another account's token of the same connection. The window is the overlap of two transactions. This is main's design, not the merge's. By reading only, not shown by a run. | open, for the owner of `call.ts` |
| 5 | low | `autobuild/kpi.json` and `docs/acceptance/suites.json` carry the track's readings from before the merge (K1 133 tables, 316 procedures, 69 jobs) over main's (137, 323, 70). `DECISIONS.md`, `BUILD_REPORT.md` and the merge report say so. | open: measure K1, K2 and K6 again after the merge |
| 6 | low | Sentences of main that are out of date once this is in main, left alone because they are other tracks' text: `docs/ARCHITECTURE.md` near line 13744 ("until ConnectorOperation.sources (TIMPVH) is in main") and the F8 lines after it; `docs/HUMAN_TODO.md` TIMPVD-5 ("TIMPVH is not in main") and TIMPVN-5. The track's own section "monday.com and Notion" says what changed. | open, for those tracks |
| 7 | low | A bare 401 to a customer's own client is marked `http_401`, for which `oauth-accounts.tsx` of the client app has no text: it shows the general error. No connector uses an own client yet. | open, for the first connector that does |

No `must` and no `should`.

## Checked and found right

By reading unless a mutant below is named.

- **Second try after a 401.** GET and HEAD only, so no write goes out twice. Everything the first try needed is asked
  again: host, active, features, caller, platform values, box. Then the pin, connector, host column and settings must
  be equal and the sign-in no later. The second answer gets the platform pass first and then a pass with the values of
  both tries. One record is written.
- **Refresh.** What says something of the customer's own client marks the connection at once and tells staff nothing;
  the platform's client pauses and tells staff. A passing fault marks neither. The dead-token words are chosen by the
  host the request went to. Mark, pause and store all compare connector and host under the row lock; the lease is
  given back on that way out.
- **Token answers.** Platform values, then tokens and what was sent, are cleaned before the cut to 100 scopes and 4,096
  characters, in the refresh and in the finish; `cleanTokenAnswer` runs after, also for an error.
- **The job's statement.** `$1` to `$9` match the array in order and in type; a broken row takes no place in the run.
- **Callers new in main** (advertising transport, data sources, inbox, schedule, workflows, staff fleet view, client
  screens): fixed hosts with the platform's client, or through `callConnector`; none goes round a check of the track.
- **monday.com and Notion.** The `import_*` operations are open to `import` only; `current_user` stays open.
- **Tests.** No test file of main changed. The track's tests lost no assertion; what was removed is moved into helpers.
  Case 5 of `account-today.test.ts` (`oauth_refresh_failed` to `oauth_refresh_paused`) is justified: main decided that
  `invalid_request` to the platform's client pauses, and `oauth-refusals.test.ts` and `oauth-job.test.ts` of main hold
  it. The case gained two assertions on the row.
- **Documents.** No line of main is lost in ARCHITECTURE, THREAT_MODEL, BUILD_REPORT, DECISIONS, KPI_LOG, HOWTO,
  HUMAN_TODO, RUNBOOK, THIRD_PARTY or `.env.example`. `packages/egress`, `packages/db`, the contracts and the
  migrations are main's.

## Mutants

Nineteen, one at a time, in a copy outside the repository. Each ran against `account`, `account-oauth`, `account-today`
and every `oauth*` test of `packages/server/test/connectors`, with `isolation/{oauth,account-hosts}`: 735 tests.

| Mutant | Failed | Caught by |
| --- | --- | --- |
| 1. `call.ts`: `boxOwner` not compared | 1 | account-oauth O07 |
| 2. `call.ts`: first try's values not cleaned from the second answer | 4 | account-oauth K08, account V01, oauth-changed-token (2) |
| 3. `call.ts`: second try's values not cleaned | 1 | account V01 |
| 4. `call.ts`: record cleaned with `first.clean` | **0** | survived; now the new K08 test |
| 5. `call.ts`: no platform pass on the second answer | 1 | account V01 |
| 6. `call.ts`: second try sent with the first secrets | 4 | oauth-changed-token (4) |
| 7. `refresh.ts`: own client judged before the passing faults | 1 | account-oauth K06 |
| 8. `refresh.ts`: an own client's success noted for staff | 1 | account-oauth K06 |
| 9. `refresh.ts`: pause without the target | 1 | account-oauth O06 |
| 10. `refresh.ts`: mark without the target | 1 | account-oauth O06 |
| 11. `refresh.ts`: platform values not cleaned first | 1 | account K13 |
| 12. `callback.ts`: the code not among what was sent | **0** | survived; now the new K13 test |
| 13. `callback.ts`: default lifetime dropped | 2 | oauth-token-body B05, B06 |
| 14. `flow.ts`: list cut before it is cleaned | 2 | account K13 (2) |
| 15. Job: a broken row takes a place | 1 | account-oauth O06 |
| 16. Job: the pause not looked at | 2 | account-oauth O06, oauth-job |
| 17. Job: `$9` read as `$1` | 19 | oauth-job (13), account-oauth (4), oauth-token-body, oauth |
| 18. `callback.ts`: `cleanTokenAnswer` skipped | 1 | account-oauth K13 |
| 19. `store.ts`: host that refused not compared | 2 | account-oauth O06 (2) |

Mutants 4 and 12 were run again with the new tests (`account-oauth.test.ts`, 82 tests): each fails exactly one, the
new test made for it.

## Runs

| Run | Tree | Result |
| --- | --- | --- |
| vitest: `packages/server/test/{connectors,jobs}`, `isolation/{oauth,account-hosts,connectors}`, `packages/server-admin/test/connector-types` | the merge commit | 36 files, 1048 passed, 139.7 s |
| the same | final | 36 files, 1050 passed, 128.6 s |
| `node tools/verify.mjs --only typecheck` | final | ok, 34.8 s |
| `node tools/verify.mjs --only lint` | final | ok, 14.1 s |
| `node tools/verify.mjs --only check` | final | ok, 72.9 s |

Not run, as the task says: the full verify. Also not run: browser tests.

## Files changed

- `docs/DECISIONS.md`: finding 1, one sentence of the track's own merge lines.
- `packages/server/test/connectors/account-oauth.test.ts` (the track's file): the two tests, and an operation `moved`
  of the test connector that may follow one redirect.
- This report.

Reviewed on: opus at high
Verdict: approved
