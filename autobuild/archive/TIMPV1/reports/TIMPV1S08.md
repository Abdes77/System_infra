STATUS: DONE

# TIMPV1S08: Harden: ways out of the connection, the host and the read operations

No way was found to another tenant's data, to another host, or to anything but a GET. Ten findings are repaired, none high. One more, medium, stays open because its right place is `call.ts` (finding 11).

Open at high: 0

Verify: exit 0 in 1816 s. 1,560 test files: 1,534 passed, 0 failed, 26 skipped. 59,965 tests: 59,917 passed, 0 failed, 48 skipped.

This was one full run, last, `taskset -c 0-2 pnpm verify` with nothing else running. No file of the step changed after it except this report. The copy is `.tmp/timpv1-verify-TIMPV1S08.json`: `harden.test.ts` passed (72 tests), and `import-start.test.ts` too (9 of 9). No skipped file is under `intake`. An earlier full run was lost when the container restarted; it never finished and counts for nothing.

## Done when

| Item | Command | Result |
| --- | --- | --- |
| `harden.test.ts` with the four describes; the kit, its breakers, Pipedrive | `pnpm exec vitest run` on `harden`, `kit` and `pipedrive.test.ts`, after the full verify | 325 tests passed (72, 129, 124), none failed, none skipped |
| Sources and connectors | `pnpm test packages/server/test/intake/sources packages/server/test/connectors` | exit 0; 21 files, 926 tests passed |
| Every finding has a test that failed before | see "How the failures were seen" | 33 tests failed on the old code |
| KIMP figures | `.tmp/intake-sources/*.json` | sample: 18 rows, 648 requests; pipedrive: 2,682 rows, 885 requests; in both missing, repeated, badRequests, badBuilds and found are 0 |
| `cases.ts` is S03's | `git diff --quiet 1d6983408 -- packages/server/test/intake/sources/cases.ts` | no difference |
| `call.ts` and `registry.ts` | diff against the merge base with `origin/main` | `call.ts` 1 line (`'import'`), `registry.ts` none |
| Types of the test files | `pnpm exec tsc --noEmit -p .tmp/kit-ts.json` | exit 0 |
| Decisions | `grep -c '^- TIMPV1S08' docs/DECISIONS.md` | 9 |
| Phases | `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| Full `pnpm verify` | above | exit 0 |

## Looked at

- `packages/server/src/intake/sources/`: all files. `connectors/types/pipedrive.ts`, `connectors/call.ts`, `connectors/oauth/refresh.ts`; the parts of `registry.ts` and of the gate's `request.ts` that this uses.
- `packages/server/test/intake/sources/`: `kit.ts`, `cases.ts`, `breakers.ts`, `kit.test.ts`, `run.test.ts`, the three `long` files and `fakes/sample.ts` whole; `fakes/pipedrive.ts`, `define`, `pipedrive` and `pipedrive-connector.test.ts` in part.
- Design part 40 sections 3 to 5, the review's V lines, and the reports of S03 to S07a.

Tests are in `harden.test.ts` unless another file or "kit" is named; a kit case runs for both sources. Four of them have nothing to look at in Pipedrive, and its figures file says why: `mark`, `expired-mark`, `notices`, `hostile-param`.

| Row | Tried | Result | Test |
| --- | --- | --- | --- |
| A1 | Another tenant's connection id; a connection swapped, disabled or removed | Holds. The other tenant gets `connection_off`. After a swap in the middle of a slice the secrets stay sealed: `signed_out`, nothing sent; the next slice gives `connection_off` | "A1: ..." (3 tests); disabled: `run.test.ts` "V5: a connection switched off, or removed ..." |
| A2 | Unlisted, not `import_*`, kept `ctx` | Finding 5: a source that was never registered could list `current_user` and call it. A kept `ctx` is refused | "A2: only import_* operations go through ...", "A2: a ctx kept from one page ..." |
| A3 | Hostile cursor, object key, id, mark, parameter; a saved state changed by hand | No hostile text forms an address. Finding 1: a damaged state got round the limits | "A3: ..." (8 objects, 23 states, 2 more); kit `hostile-cursor`, `hostile-object`, `hostile-param`, `hostile-id`, `foreign-next` |
| A4 | Every `import_*` with 20,000 generated inputs | Holds: a GET to the fixed host and a known path, or a refusal | "A4: whatever goes into an import_* operation ..." |
| A5 | The token in pages, notices, labels, codes, errors, logs, call records, audit rows | Holds for every form the gate cleans. Finding 11 and `Known limits:` for the others | "A5: ..." (2), "A5, a known limit: ..." (4); kit `secrets` |
| A6 | Endless cursors, two in turn, `waitMs` for ever, `too_large` at every size, an offset that stands still | Finding 2: a vendor could make a read wait for years. The rest ends | "A6: ..." (7); kit `never-ending`, `repeated-cursor` |
| A7 | Slow refresh, a hang in the second call, slow `onPage` | Finding 3: a question that is not a page started after a slow refresh. Pages hold | "A7: ..." (4); `run.test.ts` "V4: a slow token endpoint ..." |
| A8 | Deep nesting, wrong types in every place, no id, 10,000 columns, long cells, `__proto__`, floods | Findings 4 and 6 to 10. No wrong type throws or gets through | "A8: ..." (9); kit `deep-nesting`, `too-many-rows`, `row-without-id` |
| A9 | Rows added or deleted between pages of every offset list, normal to archived list, lines across pages, equal ids | Holds: `cursor_expired`, or the row comes twice; never missing | "A9: ..." (6); kit `row-deleted` |
| A10 | The feature or `connectors.core` off in the middle of a read | Holds at the next slice, before any request. A running slice still ends (15 s at most) | "A10: ..."; kit `switched-off` |
| A11 | Every case and breaker of the kit | Each fails for the reason it names. For `columns-of-today` and `vendor-text-in-notice` the catcher is the runner's `bad_answer`, which is right. Gaps: `row-deleted` never adds a row (now tried in A9); `http-403` and `http-404` try only the first page | "kit breakers" in `kit.test.ts` |
| A12 | V1 to V11 in the code | All met; V4 only after finding 3 | table below |
| A13 | S07's numbers | Honest. S07 was built as S07a; `Runner changes: none` is true, its diff has no file under `src`. See the note below | `long.slow.test.ts` run again on the repaired code: 4 passed |

A13, second run on the repaired code: 25,000 rows, missing 0, repeated 0, 250 pages, 100 stops; longest slice 9,695 ms in real time and 17,393 ms by the injected clock; memory growth 34 MB and 76 MB. What those numbers do not show: a page of the real size (500 rows; it reads 100), pages near 4 MB, a token refresh, the runner's own work on the injected clock, and cells other than the id and one long text. The slow answers are the test's own.

## V lines

| Line | Where it is, and the test that proves it |
| --- | --- |
| V1 | `ctx.call` in `run.ts` keeps the status. `run.test.ts` "V1: a failure keeps its status ..."; `pipedrive.test.ts` "a used cursor the vendor refuses with 400 is cursor_expired ..." |
| V2 | `answer.ts` and `run.ts`. `answer.test.ts`; `run.test.ts` "V2: ..." (3); kit `deep-nesting`, `empty-body`; "A8: a value of the wrong type in any place ..." |
| V3 | `cells.ts` and `run.ts`. `cells.test.ts` "V3: ..."; `run.test.ts` "V3: ..." (2); kit `bad-text` |
| V4 | `readSlice`, and now `askSource`. `run.test.ts` "V4: ..." (5); "A7: after a token refresh of ..." |
| V5 | `run.ts`. `run.test.ts` "V5: ..."; "A1: a connection removed between two slices ..." |
| V6 | `account` in `sources/pipedrive.ts`. `pipedrive.test.ts` "says whose account it reads ... (V6)"; kit `account` |
| V7 | `SOURCE_LIMITS`, `run.ts`. `run.test.ts` "V7: ..."; "A3: a saved state with a cursor of 65,537 characters ..." |
| V8 | Notices in `run.ts` and `sources/pipedrive.ts`. `run.test.ts` "V8: ..."; the tests marked V8 in `pipedrive.test.ts`; kit `notices` |
| V9 | `askByStart`. `pipedrive.test.ts` "lists read by offset (V9)"; kit `three-pages`, `row-deleted`; "A9: ..." |
| V10 | `KEYS` and `KEYS_WITH_OAUTH` in `registry.test.ts` (not changed): "the built-in connectors have no oauth ...", "a connector with oauth is usable only ...", "hostOf and policyFor ..." |
| V11 | `run.ts`, `cells.ts`, `define.ts`. `run.test.ts` "V11: ..." (3); `cells.test.ts` "V11: ..."; `define.test.ts` "V11: refuses a connector ..."; both describes "rate headers (V11)" |

## Findings

| No. | How serious | What | Repaired in | Test |
| --- | --- | --- | --- | --- |
| 1 | medium | A damaged saved state undid the limits (rows as text or below 0) or waited for years. Now `cursor_expired` and nothing asked | `run.ts` `isState` | "A3: a saved state with ..." (23) |
| 2 | medium | A vendor that asks for a day after every page, or refuses for hours between pages, kept a read alive for years. Now `quota_spent` after a week of such waits | `run.ts` `WAITS_MS`, `define.ts` `waitedMs` | "A6: a vendor that asks to wait a day ...", "A6: a vendor that refuses for hours ..." |
| 3 | medium | `askSource` did not count a slow token refresh (V4) | `run.ts` | "A7: after a token refresh of 11000 ms ..." |
| 4 | medium | A 4 MB answer of very many empty rows became cells before it was refused: 100,000 rows with 500 columns took 411 MB and 3.7 s | `sources/pipedrive.ts` `notTooMany` | "A8: an answer with more rows than a page may hold ..." |
| 5 | low | An operation that is not `import_*` went through when an unregistered source listed it | `run.ts` `openSource` | "A2: only import_* operations go through ..." |
| 6 | low | More than 100 deals in a page made a cursor the source itself refused later | `sources/pipedrive.ts` | "A8: more deals than were asked for ..." |
| 7 | medium | Ids as numbers JSON cannot hold exactly became one id, so two rows would merge | `sources/pipedrive.ts` `idOf` | "A8: an id JSON cannot hold exactly ..." |
| 8 | medium | An id over the size of a PostgreSQL index entry could never be saved | `run.ts` `ID_CHARS` (500) | "A8: an id over 500 characters ..." |
| 9 | medium | All options were gone through for each chosen value: minutes of work from one answer | `cells.ts` | "A8: the options of a field are gone through once ..." |
| 10 | medium | A cell of many choices grew to 500 million characters | `cells.ts` | "A8: a cell of many choices ends soon ..." |
| 11 | medium, **open** | A token the vendor sends back in JSON `\u` escapes reaches a page: the gate cleans the bytes, before the JSON is read | not repaired, see below | "A5, a known limit: sent back as JSON escapes ..." shows it |

**Finding 11, for the chain session.** Only the vendor can do it, and it has the token already, so it is not high; the page then holds a token the customer's staff could read. I tried `cleanSecrets` in the connector. It closes the escapes, but the gate's `redactSecrets` costs about 20 microseconds for each text, and two tests of hostile values then ran into their limit of 5 s, so I took it out. The extra case `escaped-secret` with its two breakers went with it; it was never in a finished state of the kit. Proposal: in `secretsOf` of `call.ts` clean the read output of every opened secret, for every connector, with a search built once per call instead of once per text.

### How the failures were seen

I put the four files of `src/intake/sources` back to the last commit, ran `harden`, `kit` and `pipedrive.test.ts`, and copied the repairs back (compared afterwards: identical). 33 tests failed: 23 states, 2 waits, 1 refresh, 1 operation, 6 for findings 4 and 6 to 10. Examples: "Error: a row was looked at", "expected 1999500 to be less than or equal to 4000", "expected 500009999 to be less than 400000". Finding 11 was seen in an earlier run as a failing `escaped-secret`.

The extra cases `too-many-rows` and `row-without-id` passed on the old code for both sources. They are there for the next vendors, and their breakers show that they catch a wrong source.

One expectation of my own changed while I worked: a connection swapped in the middle of a slice was first expected to be `connection_off`; the code answers `signed_out`. Nothing is sent either way, so I kept the code and corrected the new test.

Known limits:

- A token sent back in base64, in two halves, with U+0000 inside (our own cleaning then joins it) or in `\u` escapes reaches a page. For the threat model (S10).
- Features are read once for each slice, so switching one off acts at the next slice.
- An `onPage` that always throws answers `again` each time; Q40.338 (TIMPVW) bounds it.
- `fields`, `users`, `pipelines` and `files` are asked page by page by the caller, so TIMPVW must bound their pages and repeated cursors.
- An empty 204 in the middle of a list is its end, as V2 says.
- A deal or lead that goes back from the archive after its normal list was read is missed until the next read of changes. A row deleted and another added before the cursor of an offset list cannot be told from no change.
- Values (not ids) that are very large numbers lose their last digits.
- About 200 pipelines or more with long names do not fit into the cursor and give `bad_answer`. This is an estimate, not a test.
- The name of the test "A1: another tenant cannot open the connection, nor with the state of the first" says more than it tries: opening is refused, so no state is ever handed over.

## Changes

- Kit changes: the fault `flood`; two extra cases, which `sourceCases` and `runCase` now also run; two breakers; in `kit.test.ts` the body of the breaker test is a function used for both lists, with the same assertions. No case, breaker or assertion was removed or loosened.
- Runner changes: findings 1, 2, 3, 5 and 8. `ReadState` has a new optional member `waitedMs`; TIMPVW must save it with the rest.
- Reuse (rule 14): no search made; everything is specific to this runner.
- UI deferred (rule 16): none.

Deviations: finding 11 is left open with a proposal, as above. `autobuild/state.json` was already changed when I started and is not mine.

Skipped: none. No live call to Pipedrive was made; everything is proven against the fake.
