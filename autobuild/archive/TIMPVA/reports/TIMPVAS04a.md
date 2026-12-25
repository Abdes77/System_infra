STATUS: DONE

A1 to A4 are repaired in `packages/server/src/connectors/types/airtable.ts`. G2 to G6 are shown by a test each,
pinned and handed on. G1 and G7 are only named.
No full `pnpm verify` was run: TIMPVAS04 follows, and the run at its end covers this step's files too (order 159).

**Attempt 2** changed one title: the describe `connector: what an answer may hold` is now `connector answers: what one
may hold`, since the gate wants a space after the first word. No test and no source changed.

**Look at this first: G7 is not repaired on `claude/chain-f-repairs-7` any more.** The brief says it is. The repair
(f2e5a71601) was taken back there by 0e0f43d7e0, whose message says track TIMPVG holds the same lines. At abc7e97347
`cleanJson(answer, clean)` still stands in call.ts. So G7 stays open until TIMPVG is merged; its FINDINGS line says so.

**And at the merge of that branch the test of G3 turns red.** It already repairs G3 (a pause instead of a mark). The
comment over the test says what it must expect then.

## Looked at

The test file is `packages/server/test/intake/sources/airtable-signin-harden.test.ts` (50 tests).

| Row | What was tried | The test |
| --- | --- | --- |
| connector A1 | the token in escapes: all signs, in capitals, the first, the last, one after a backslash; in 11 places of the answers, and in a 429; both entries; each of the first 256 characters | `A1 ...` (4) |
| connector A2 | 12 wrong lists of rights, 2 right ones, none; both entries, also through `connections.test` | `A2 ...` (2) |
| connector A3 | 8 good statuses without an account, through `connections.test` | `A3 ...` (2) |
| connector A4 | 10 ids that are none, 3 that are, through both operations | `A4 ...` (2) |
| H10 | forged and used state; fewer and more rights; the right to write in the token; a client secret `a+b/c=` | `H10 sign-in` (5) |
| H11 | run out: twice, two at once, two at once with a slow Airtable, `invalid_grant`, client id or secret missing; ended at the vendor: taken away, refreshed between two calls | `H11 refresh` (8) |
| H13 | key off at start, finish and job; each needed key taken away between two slices; disabled and removed in a slice; another tenant's id, object, offset and cursor; two tenants in turn and side by side | `H13 switches and tenants` (17) |
| H15 | a real workflow step with 3 rows and with a full page; the procedures `create` and `test` without `intake.airtable`; data source and scheduled import | `H15 direct calls` (5, of them 3 `known gap:`) |

Every row of the brief ended as it expects. Two remarks:

- H13, tenant B with A's offset: on A's own object it is `not_allowed` (Airtable refuses the base first), on an object
  of B's it is `cursor_expired`.
- H11, two reads at once: the one that waits is `unavailable` after 5 s. Through `askSource` the first one can be
  `unavailable` too when its refresh took over 3 s, since the question no longer fits into a slice (V4, by design). The
  test therefore makes the first read with `callConnector`.

Held by other tests, so not repeated: another person's or tenant's state at the finish (`connectors/oauth.test.ts`,
`isolation/oauth.test.ts`); a lost lease and a new sign-in during a refresh (`connectors/oauth-refresh.test.ts`); which
set of keys opens which entry (`switches` in `airtable-connector.test.ts`); addresses, S256 and `Basic` (`sign-in` there).

## Known gaps

| Gap | Shown or not | The test |
| --- | --- | --- |
| G2 | shown: `timeout`, nothing marked, reads `signed_out`, the used token sent once more, then marked | `known gap: G2 a refresh whose answer is lost leaves a dead token that our row calls good` |
| G3 | shown: all three (403 HTML, 409 without a body, wrong client secret) mark for good, the grant alive | `known gap: G3 a refusal that says nothing of the grant ends the connection for good` |
| G4 | shown: 200, the new token is in the box, the next call `connector_off` with no request | `known gap: G4 with intake.airtable_token off a new token is still taken` |
| G5 | shown: `?oauth=ok` with fewer and with more; our row knows the rights | `known gap: G5 a sign-in with too few or too many rights ends as if all were well` |
| G6 | shown: 340 rows, the first person's cursor sent with the second one's token, the version the same | `known gap: G6 signed in again as another person, a read goes on from the place of the first` |

- Each name ends `(turn round when repaired)`; each has its line in `autobuild/FINDINGS.md`, as G1 and G7 have.
- That they turn red when the gap is closed is from reading the assertions, not from a run: the files to change for it
  are closed to this step.
- G6 is weaker than the others. If TIMPVW keeps the account in a table of its own, no test at this level can see it. So
  the last assertion looks for any caller of `readSlice` in `packages/server/src`. It turns red as soon as there is one,
  whether or not that caller keeps the account.

## A1: what it costs

`import_page` through `airtable`, CPU of `callConnector` in ms (process.cpuUsage, 9 calls a run, 2 runs before and after).

| Answer | Before: median / least | After: median / least |
| --- | --- | --- |
| 3.79 MB, 300,000 cells of 2 characters | 320 / 295, 294 / 288 | 349 / 300, 321 / 299 |
| 4.19 MB of backslashes | 96 / 49, 100 / 50 | 105 / 53, 100 / 55 |
| 4.19 MB of `\u00e5` | 98 / 47, 90 / 45 | 140 / 74, 62 / 53 |

Asked for were at most 50 ms more on the first two: at most 29 ms by the medians, 4 to 11 ms by the least. The medians
of one tree differ by up to 78 ms between two runs, so the least is the better figure. A first version with
`Buffer.indexOf` cost up to 50 ms more on the backslashes and up to 147 ms on escapes by the medians; one loop over the
bytes replaced it.

## Findings

| What | Severity | Repair | Test |
| --- | --- | --- | --- |
| A1 a token in escapes came out whole | medium | here: `spelledOut`, the answer is `bad_answer` | `A1` |
| A2 wrong rights passed the connection's test | medium | here: `testedOf` | `A2`, `H10` |
| A3 HTML, `{}` or a 204 passed the connection's test | medium | here: `readingTest`, `invalid_answer` | `A3` |
| A4 an account id of any length and signs | low | here: `^[!-~]{1,200}$` | `A4` |
| G1 a token refreshed during a call | medium | on `claude/chain-f-repairs-7` | none, by the brief |
| G2 the answer of a refresh is lost | medium | kind 1, for the orchestrator | `known gap: G2` |
| G3 any refusal is final | medium | kind 1; on `claude/chain-f-repairs-7` | `known gap: G3` |
| G4 a new token with the key off | low | kind 1, for the orchestrator | `known gap: G4` |
| G5 the finish does not compare the rights | medium | kind 1, for the orchestrator | `known gap: G5` |
| G6 another person, the same cursor | medium | TIMPVW | `known gap: G6` |
| G7 cleaning text by text | medium | track TIMPVG (see the top) | none, by the brief |
| N1 over 100 scopes: `storeTokens` throws, at a refresh the new pair is lost | low | cut at 100 on `claude/chain-f-repairs-7` | seen in a probe, not kept |
| N2 a token repeated in `scope` is kept in the clear in the OAuth row and the audit row | low | taken out on `claude/chain-f-repairs-7` | seen in a probe, not kept |

Open at high: 0

**Red first.** All ten tests of the describe `connector` and the two of H10 on rights failed against the connector as
it was.

**Faults planted in the connector, one at a time, all red**, the file compared with its copy afterwards: the look of A1
taken out; digits forgotten; the backslash rule dropped; hex in capitals; rights not looked at; more rights pass; fewer
pass; no throw; no upper length; a space in the id; the sign-in under the token's key; `rows` given; POST for GET.
"Hex in capitals" stayed green at first; the test of all signs now goes through both cases.

## For TIMPVH and TIMPVW

- TIMPVH: `sources: ['import']` on `import_*` turns red the three `known gap: H15` tests and the `known gap:` of
  airtable-connector.test.ts. It does not close that `connections.create` and `connections.test` take a pasted token
  without `intake.airtable`; that is to be decided there.
- TIMPVW: keep `account().id` with the state, ask it at the start of a slice, start anew when it is another (G6).
- TIMPVW: `refused` can mean that the server has lost its client id or secret (`oauth_not_configured`). No screen can
  explain that to a customer.
- TIMPVW: a key switched off acts only when `openSource` is called again with fresh features.
- TIMPVAS05: docs/HUMAN_TODO.md needs the first three limits below. docs/THREAT_MODEL.md says "a rotated one is always
  stored", which is too strong (G2), and its limit 2 (escapes) no longer holds for Airtable but for its second half.

Known limits:

- A pasted token that can write is not noticed: Airtable names the rights for a sign-in only.
- A client secret with signs other than letters, digits, `-`, `_`, `.` and `*` is sent form-encoded; Airtable's page joins
  it raw. Only the live check can tell which it takes.
- That Airtable never writes a letter or digit as an escape is not documented. If it does, that answer is `bad_answer`.
- A `/` written as `\/` is let through by the look of A1, since many servers write it so.
- A token sent back in pieces, in base64 or with U+0000 inside is still not found (docs/THREAT_MODEL.md, limits 1 and 2).
- The rights are looked at by the connection's test only. A read goes on with any rights the token has.

## Done when

Run again in attempt 2, after the title was changed, with the commands of the gate as the plan holds them:

- **The gate's test command** with its check of the describes (`vitest run packages/server/test/intake/sources
  packages/server/test/connectors`): exit 0; 37 files, 1,903 tests, 1,903 passed, 0 failed, skipped or todo.
- **Figures of the source** (`.tmp/intake-sources/airtable.json`): exit 0; rows 485, missing 0, repeated 0, pages 8,
  stops 16, requests 581, badRequests 0, badBuilds 0, planted 3, found 0.
- **The gate's `tsc` line**, **the line in DECISIONS.md** and **no file outside the track**: exit 0 each.
- **Typecheck and lint side by side**: exit 0. **`node tools/verify.mjs --only check`**: exit 0.
- **The text checks on this report and on FINDINGS.md**: exit 0, run on the draft of this very text before it was put
  in place.

## Deviations

Deviations:

- airtable-connector.test.ts: the brief names one expectation that A3 changes. A second test held the same for
  `current_user` ("says whose account it is, and nothing else of the person"), and gave it the made-up right `a:b`. Both
  now expect `invalid_answer` for an odd answer, and the person has the two right scopes.
- The look of A1 runs right after the parse, inside `readAnswer`, not before it. Nothing is handed on in between, and the
  text is then known to be JSON.
- A2 holds for the entry `airtable` too, should Airtable ever name the rights of a pasted token.
- The fake is unchanged.
- N1 and N2 are not in the brief. They come from the reader's notes and were confirmed in a throwaway probe.

Existing code (rule 14): nothing searched; the step is tests and small checks of this product's own. No dependency added.

Skipped: none. The live check of Airtable is TIMPVAS05.
