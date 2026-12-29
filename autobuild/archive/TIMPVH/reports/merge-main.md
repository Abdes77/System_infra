STATUS: DONE

Merge of `origin/main` (67c333883b) into the track. All 13 conflicts are resolved and staged; nothing is committed, and the merge is still open. No test of `main` is changed; `packages/egress`, `packages/db`, contracts and migrations are main's.

**Look at first:** one expected value of a test of the track is changed (`account-today.test.ts`, case 5, trap 8 below).

## Per file

| File | Decision |
| --- | --- |
| `connectors/oauth/flow.ts` | One context object for `readTokenAnswer` (main's `sent`, `refresh`; the track's `defaultLifetimeSeconds`; new `platform`). Scopes are cleaned with the track's search, which counts its steps, in place of main's `scopesOf`, whose time had no bound; then main's cut (100 scopes, 4,096 characters). |
| `connectors/oauth/callback.ts` | Hands over code, client secret and the platform's values, then `cleanTokenAnswer`. |
| `connectors/oauth/refresh.ts` | Main's marks, pauses and notes for the platform's client; for a client of the connection the track's mark. The vendor's own words go by the host really asked. |
| `connectors/oauth/store.ts` | `markRefreshFailed` has both new arguments; `pauseRefresh` makes the same check under the row lock (`checkRefused`). |
| `connectors/call.ts` | Main's second try of a read, with every check of the track run again and both cleaning passes. |
| `jobs/connections-oauth-refresh.ts` | Both conditions, parameters counted again. |
| `docs/ARCHITECTURE.md`, `THREAT_MODEL.md`, `BUILD_REPORT.md`, `DECISIONS.md` | Main's part first, ours after; our sentences the merge made untrue are corrected. No line of main's is gone (0 removed lines against `MERGE_HEAD`). |
| `docs/KPI_LOG.md` | Main's rows, then our three. |
| `docs/acceptance/suites.json` | Main's; ours where later: `check:selftest`, `kpi:k1`, `kpi:k2`, `frozen:reviewed`, `e2e-gate:reviewed`. |
| `autobuild/kpi.json` | Main's; ours where later: K1, K2, K6. |

Changed without a conflict: `connectors/index.ts` (the exported type); `types/monday.ts`, `types/notion.ts` (`sources`, comments); `intake/sources/monday.ts` (two comments); `connectors/account.ts`, `oauth/flow.ts` and the helper `account-support.ts` (`URL.canParse` replaced by `parseUrl`: main's new check `url-can-parse` refused it).

Read and right as merged: `registry.ts`, `connectors/store.ts`, `oauth/revoke.ts`, `oauth/start.ts`, `procedures/connections.ts`, `advertising/transport/managers.ts`, `tools/ads/manager-sign-in.mjs`, `server-admin/src/fleet/oauth-rules.ts`, `intake/sources/run.ts`.

## Per trap

| Trap | Settled so | Test |
| --- | --- | --- |
| 1 `invalid_client` | A refusal of the customer's own client marks at once, tells administrators once, waits 15 minutes; no staff alert, no outcome noted, a success neither. | `account-oauth`: "K06: what the vendor says of the customer's own client ...", with the platform's client as control |
| 2 Hosts | Host of the request sent. No other reader of a definition's URL meets account hosts. | "O03: a vendor's own word for a dead token counts by the host that answered" |
| 3 Row lock | `pauseRefresh` writes nothing when the row names another connector or host; lease given back, `secrets_unavailable`, staff hear nothing. | "O06: changed in the database only while the vendor refuses our client ..." |
| 4 Retry after 401 | Main's `connectionPin` and also connector, host column and settings (`boxOwner`), since a change made straight in the database leaves the pin as it was. Platform pass first, second pass with the values of both tries. | "K08: a read answered 401 ...", "O07: a read answered 401 ..."; `account`: "V01: a read sent once more ..." (also `response_bytes`), "V02: a value that is missing ..." |
| 5 Token answers | Platform's values first with their own step count, then the others, then the cut. | `account`: four cases "K13: ..." (cut, time under 200 ms, guess by the client secret, unreadable scope and lifetime) |
| 6 The job | Broken rows take no place; paused and ended rows are left out. | "O06: broken, paused and ended rows beside due ones ..." |
| 7 `sources` | On every `import_*` of monday and Notion; `current_user` open. No test of main contradicted it. | `operation-sources` P03 (two more) and the `connections.types` case; `read-error` "P06: the monday connector's own readError reaches the runner ..." |
| 8 `account-today.json` | Unchanged. In `account-today.test.ts`, case 5, the platform's client answered `invalid_request` now expects `oauth_refresh_paused`, not `oauth_refresh_failed`: main changed that on purpose (`oauth-refusals.test.ts`, `oauth-job.test.ts`). The case now also reads the row. | the case itself |
| 9 Merged without conflict | Files listed above. | the runs below |

Faults put in on purpose: 11 runs. 10 were caught, among them each decision of traps 1 to 5. One was not: adding the platform's values to the second pass as well. After the first pass they are gone, so I take it to change nothing; leaving the first pass out was caught. For trap 6 and 7 none was tried.

## Runs (on the final code)

| Command | Result |
| --- | --- |
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate` | ok (before the new tests) |
| `vitest run` on `server/test/{connectors,jobs,intake}`, `isolation/{oauth,account-hosts,connectors}`, `procedures/connections*`, `server-admin/test/connector-types` | 102 files, 4,853 passed, 0 failed, 374 s |
| `tsc --noEmit -p .tmp/timpvh-ts.json` | exit 0 |
| `node tools/verify.mjs --only typecheck` / `lint` / `check` | exit 0 each (35.8 s, 16.2 s, 81.0 s); the first `check` failed on `url-can-parse`, repaired |

Deviations: the brief says no test of the track loses an assertion; one expected value is changed (trap 8). I judged it a pin of behaviour main changed, not two tests in contradiction, which would have been BLOCKED.

Skipped: no full `pnpm verify`, no browser suite and no KPI, as the brief says.

## What I doubt

- With a customer's own client any refusal nobody listed (a 403 block page, HTML) marks at once and an import stops `signed_out`; main would pause there. That is how the track had it.
- A bare 401 to such a client is now marked `http_401` (the track had `oauth_bad_answer`); the settings page has no text of its own for it and shows the general one.
- K1, K2 and K6 in `kpi.json` are the later readings but of the branch before the merge: K1 names 133 tables, main's reading 137.
- The time test (under 200 ms) could miss on a very loaded machine.
- Main's monday.com section in `docs/ARCHITECTURE.md` and 12.TIMPVD-5 in `docs/HUMAN_TODO.md` still say that TIMPVH is missing. I left main's lines; our section of `ARCHITECTURE.md` says what changed.
- An access token sent back in JSON escapes is still readable in the answer to a first try (known, TIMPVG's repair).
- The merge touches sign-in and isolation, so it needs the independent review before it ships.

No process of mine is running.
