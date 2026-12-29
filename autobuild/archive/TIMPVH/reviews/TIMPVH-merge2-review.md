# TIMPVH: review of the second merge of main, and of the commit after it

Reviewed commits:

- 0f3bae5908acf028480b4f585d4b082e95fc881c, the merge (parents d596e8a9bc, the track, and 5067f0a710, main)
- b85bfdfe2ca5ba5d7f21c2655cbc81b8c456af60, "the search for platform values begins once per run of backslashes"

No `must`. One `should`: a value of a customer's own client, in two forms, is not cleaned from an API answer, and a
line of `docs/DECISIONS.md` says it is. No connector has such a client yet, so nothing of today can show it. Nothing
was repaired here: this report is the only file written.

## Findings

| # | Severity | Finding | Concrete case |
| --- | --- | --- | --- |
| 1 | should | `packages/server/src/connectors/call.ts:582` calls `clientSecretValues(def)` without the client, which gives nothing for `client: 'connection'` (`oauth/flow.ts:178`). So `callConnector` cleans a customer's client secret as typed, percent-encoded and JSON-escaped, but not as a form sends it nor as the Basic header; for the platform's client it cleans all of these. `docs/DECISIONS.md`, "So main's cleaning of the three forms of the secret holds for a customer's client too", is true of the refresh and the finish only. Test K08 says "in every form it can come back in" and has neither form. | Shown by a run. Client `id/with+and"q-08`, secret `secret/with+and"q-08`; the API answers `{"basic":"<base64 of id:secret>"}`: the output holds the whole base64 text. Secret `secret with a space 08`, answer `secret+with+a+space+08`: comes out whole. It needs a vendor that writes back in an API answer what it got at its token address. Repair tried in the copy, both then give `[secret]`: `clientSecretValues(def, own ? { id: values.clientId ?? '', secret: values.clientSecret ?? '' } : undefined)`, with the two forms added to K08. |
| 2 | low | `oauth/refresh.ts:488-491` (`passed`) and `:520-521` (`saidNo`, a refusal of a day) tell staff before the write that checks the row. For a refusal of our client the note comes after the write, and O06 holds "staff hear nothing". | Shown by a run. Account host `eu`, twelve refusals since 30 hours, the row's host changed in the database while the vendor answers `weird_code`: the answer is `secrets_unavailable` and nothing is marked, but staff see `marked_oauth_weird_code`. The same with a vendor away for seven hours: `vendor_away`, which is at least true of the vendor. The order is main's; the row check that can now fail after it is the merge's. |
| 3 | low | No test holds the 3,600 s of a refresh whose `expires_in` is useless, with no default of the connector and no new refresh token. `account.test.ts` (last K13 test) says "it is the platform's hour" and compares no `expiresAt`. The code is right. | Mutant 15: `(fallback ?? null)` in `oauth/flow.ts:589` stores a token without an end, never renewed. 0 of 4,287 tests fail. |
| 4 | low | No test holds the 60 days in the job's statement (`$11`, renumbered by the merge). The number is right by reading. `refreshConnection` refuses such a row by itself, so the vendor is not asked; the row only takes one of the 20 places. | Mutant 21c: with 3,600 days in place of 60, 0 of the 16 tests of `oauth-job.test.ts` fail. |
| 5 | low | `docs/ARCHITECTURE.md:13911`, half of a sentence the merge rewrote, and `types/monday.ts:42-44`: a token sent back in JSON `\u` escapes "reaches a page until the `call.ts` of TIMPVG is in `main`". Main's `call.ts` closed that. | Test A5 of `intake/sources/harden.test.ts`, "JSON escapes of plain letters", expects `[secret]` and passes. |
| 6 | low | `docs/ARCHITECTURE.md`, Airtable, "For TIMPVH": without `intake.airtable` "nothing but the test can use the connection then". | `current_user` has no `sources` (P03 asserts it), so a workflow step can call it with `intake.airtable_token` alone. It gives no rows. |
| 7 | low | The table "Who sees which value" (`docs/ARCHITECTURE.md`) has no line for the secret of the platform's client, which `call.ts` now cleans in the second pass, the one of a tenant's texts. By the section's own reasoning a tenant's text that overlaps it could cut it. | By reading. No connector has both the platform's client and a typed secret, and no API call carries that secret, so nothing can be guessed today. A line in the table, or the secret in the first pass, before a connector has both. |
| 8 | low | `registry.ts`, comment of `characterForms`: "a body of backslashes costs a third to a half of the time" is not so for backslashes alone in the engine's fast mode. | 5 MB of `\`, value `Planted/App+Key-04b`: 27 to 47 ms before, 125 to 196 ms now. With the engine's slow mode 311 and 220 ms. Bodies of `\\u` do gain (below). Bodies of `%75`, `%20`, spaces or `Plan` cost up to 1.6 times what they did, all under 0.35 s for the test's values. |
| 9 | low | `docs/HUMAN_TODO.md` 12.TIMPVA-4 ("alone it still lets a workflow use a token") is out of date once this is in main. Other track's text. | By reading, as finding 6 of the first merge review. |

## The commit after the merge

The claim holds: old and new search replace the same.

- **Why.** A value never holds a backslash (`cleanable`), so no match ends in one, and a run of backslashes is always
  whole when a search reaches it. A start that is left out (inside a run, or the plain character behind a backslash)
  is followed by the same rest as the start at the first backslash, or at the fourth from the end of a longer run. So
  whenever a left-out start finds a value, an earlier one finds one too, for each value and for several at once; at
  the starts that remain the order of the alternatives is the old one.
- **Tried to break it.** Both versions taken from the commits, side by side: 1.4 million random texts, one to six
  values at once (also values that begin with the end of another or hold a part of it), runs of 0 to 12 backslashes,
  every form and mixtures, cut forms, values right behind one another: no difference, some 400,000 texts with a hit.
  The same comparison with a wrong rule (three in place of four) shows 3,289 differences in 30,000 texts, so it can
  see one. No difference either in the 5 MB bodies below.
- **Time**, 5 MB bodies, `node --no-regexp-optimization`, the pieces and values of the test: the worst was 982 ms and
  is 401 ms, as the commit says. With values and bodies of my own (up to 200 characters, 25 bodies): worst for one
  value about 0.7 s, before 1.5 s; for three long values at once 1.3 s, before 2.4 s. Nothing without a bound.
- During the mutant runs on the merge commit the 5 MB test failed 9 times beside other tests, for time only. After
  the commit it did not fail in 6 runs, which had fewer tests beside it.

## Checked and found right in the merge

By reading unless a mutant is named.

- **Waits, `Retry-After`, the healing mark, the store tried again** hold for account hosts and own clients. The wait is
  written under the lease and the row lock, after the check of connector and host; a changed row gives the lease back
  with nothing written. `OAuthHostChangedError` is not tried again.
- **Own client.** Only `client_credentials`, so the 15 minutes hold and the healing mark never applies. No note to
  staff on a refusal, a long absence or a success.
- **Host of the vendor's words.** From the request that is sent, never from `{oauth}`.
- **Token answers.** Platform values first with their own step count, then the tokens, what was sent, the held access
  token and the forms of the client that was sent, before the cut; `cleanTokenAnswer` after it, for errors too. No
  new way to tell a right guess of a platform value from a wrong one: an error or scope that holds either is hidden.
- **Lifetimes.** The connector's default comes before 3,600 s; an unusable refresh token still means the token ends.
- **`callConnector`.** First pass before the size of the record, before `readError`, `read` and `body.read`; what a
  parser made is cleaned in both passes with the values of both tries; the second try keeps every check.
- **The job's statement.** `$1` to `$11` match the array in order and type. A broken row takes no place, connectors
  take turns, rows tried in this run are left out before the turns are counted.
- **Callers elsewhere.** `advertising/transport/{managers,connected}.ts` call the changed functions rightly; the type
  check passes. No caller outside `connectors/oauth` writes a refusal, a pause or a wait.
- **Imports.** Every `import_*` of Airtable, Jobber, monday.com, Notion and Pipedrive is open to `import` only, each
  connection test stays open, and the sources call no operation that is closed to them.
- **Tests that changed.** The turned-round gaps now assert that nothing is asked; `UNTOUCHED` in K06 became the two
  columns that still hold, with the staff and notice assertions added; the order in the job's test follows main's
  turns. Only finding 3 lost something.
- **Documents.** No line of main is lost in THREAT_MODEL, DECISIONS, HOWTO, HUMAN_TODO, RUNBOOK, BUILD_REPORT and
  KPI_LOG but those the merge rewrote on purpose; of ARCHITECTURE only the sentences on the closed workflow gap.

## Mutants

One at a time in a copy outside the repository. `core` is 442 tests (`account`, `account-oauth`, `account-today`,
`oauth` and `oauth-{refresh,job,waits,refusals,client-secret,token-body,flow,changed-token}`), `sources` 528 (`operation-sources`,
`read-error`, `run`, the two Airtable sign-in files, `jobber-connector`), `wide` 4,287 (both, with advertising, the
other `oauth-*` files, `harden`, isolation). The time-only failures of the 5 MB test are not counted.

| Mutant | Failed | Caught by |
| --- | --- | --- |
| 1. `call.ts`: platform client's secret not cleaned | 5 | oauth-client-secret |
| 2. `call.ts`: parsed values cleaned without the sent secrets | 0 in core, 1 in wide | harden A5 |
| 3. `call.ts`: record's size of the answer as received | 2 | account V01 |
| 4. `refresh.ts`: forms of the platform's client only | **0**, wide too | nothing to catch: `cleanTokenAnswer` cleans the same |
| 5. `refresh.ts`: held access token not among what was sent | 1 | oauth-waits |
| 6. `refresh.ts`: own client's long absence told to staff | 1 | account-oauth K06 |
| 7. `refresh.ts`: wait without the target | 1 | account-oauth O06 |
| 8. `refresh.ts`: a changed row stored again | 2 | account-oauth O06, O12 |
| 9. `refresh.ts`: own client pauses as ours | 4 | account-oauth K06, K13, account V01 |
| 10. `refresh.ts`: own client judged before what passes | 1 | account-oauth K06 |
| 11. `refresh.ts`: dead words dropped | 2 | oauth-refusals |
| 12. `refresh.ts`: platform values not looked for first | 1 | account K13 |
| 13. `refresh.ts`: default lifetime dropped | 3 | oauth-token-body B05, B06 |
| 14. `flow.ts`: 3,600 s before the connector's default | 1 | oauth-token-body B05 |
| 15. `flow.ts`: useless lifetime gives none | **0**, wide too | finding 3 |
| 16. `flow.ts`: unusable refresh token does not end | 2 | oauth-waits |
| 17. `flow.ts`: useless lifetime refuses a refresh | 6 | oauth-waits, account K13 |
| 18. `flow.ts`: an error that repeats what was sent is kept | 0 in core, 1 in wide | advertising managers |
| 19. `flow.ts`: Basic form not among the values | 1 | oauth-client-secret |
| 20. Job: the codes of `$9` and `$10` swapped | 1 | oauth-job |
| 21. Job: `$11` read as `$6`; 21c: as `$4` | **0** | finding 4 |
| 22. Job: tried rows asked for again | 1 | account-oauth O06 |
| 23. Job: a broken row takes a place | 1 | account-oauth O06 |
| 24. Job: connectors take no turns | 2 | account-oauth O06, oauth-job |
| 25. `airtable.ts`: imports open | 6 | operation-sources P03, P04, both Airtable files |
| 26. `jobber.ts`: imports open | 3 | operation-sources P03, P04, jobber-connector |
| 27. `run.ts`: reason of `readError` ignored | 10 | read-error P06 |
| 28. `run.ts`: asked wait dropped | 17 | run, read-error |
| 29. `run.ts`: `bad_answer` taken as the reason | 7 | read-error P07 |
| 30. `callback.ts`: the code not among what was sent | 1 | account-oauth K13 |
| 31. `refresh.ts`: pause without the target | 1 | account-oauth O06 |
| 32. `refresh.ts`: host of the definition | 1 | account-oauth O03 |
| R1. `registry.ts`: three from the end of a run, not four | 1 | account V01, the new test |
| R2. `registry.ts`: short run of one or two only | 1 | the new test |
| R3. `registry.ts`: a run over four not looked for | 1 | the new test |
| R4. `registry.ts`: plain character also behind a backslash | **0** | nothing to catch: only slower |
| R5. `registry.ts`: the first character's rule for all | **0** | nothing to catch: finds the same |

R1 to R5 ran against `account.test.ts` (80 tests), 21c against `oauth-job.test.ts` (16).

## Runs

| Run | Tree | Result |
| --- | --- | --- |
| vitest: `packages/server/test/{connectors,jobs,intake/sources}`, `isolation/{oauth,account-hosts,connectors}`, `packages/server-admin/test/connector-types` | 0f3bae590 | 80 files, 4,908 passed |
| vitest: `account`, `account-oauth`, `account-today`, `oauth-{job,waits,refusals,refresh}`, `isolation/account-hosts`, `connector-types` | b85bfdfe2 | 11 files, 371 passed, 115.5 s |
| `node tools/verify.mjs --only typecheck` | b85bfdfe2 | ok, 40.9 s |

Not run, as the task says: the full verify, browser tests. Also not run: `lint` and `check`. Not checked: the 1,026 ms
of GitHub's run and the 6 million texts the decision line names.

## Repairs

Commit 1b4bde2d95e4be0d037100dedb257a599528bce1, "TIMPVH: repairs from the review of the second merge". Read only, no
test was run for this section: the full verify was running.

| Finding | State |
| --- | --- |
| 1 | repaired. `secretsOf` hands `clientSecretValues` the connection's own client from the opened box, and none for the platform's. The forms go to the second pass, after the platform's values, and to a second try; a blank secret adds nothing. K08 holds the Basic form. The line of `docs/DECISIONS.md` is true now. |
| 2 | repaired where a write follows: `passed`, a refusal of a day, and a marked connection with a new code. The write comes first, so a changed row throws before any note. Nobody is told less: if the process ends between the write and the note, the next question notes it again. O06 holds the first two, each with the unchanged row beside it. |
| 3 | repaired: the K13 test compares the hour. Without an end the comparison fails. |
| 4 | repaired: 21 rows marked 61 days ago and one that is due. A longer bound would leave rows behind and end the run with `again`. The update without a `where` stays in the test's own tenant. |
| 5, 6, 7 | repaired, the sentences are true. |
| 8 | repaired. "The slowest there is" is so for most values, not for each: of some, the value's own text is as slow. |
| 9 | open, for its own track |

Two low points that need no change now:

- The form that K08 adds for finding 1 is, for that secret, the same text as `encodeURIComponent` gives, so it proves
  nothing new; a secret with a space would. The same function is held with such a secret by
  `oauth-client-secret.test.ts`, for the platform's client.
- Staff are still told without a check of the row where no check is made or its answer is not looked at: a marked
  connection whose code did not change (nothing is written), and a vendor away for hours whose lease was lost
  meanwhile (`releaseRefreshLease` answers false). Both notes are true of the vendor, and both were so before.

Reviewed on: opus at high
Verdict: approved
