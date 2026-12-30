VERDICT B: may go on after one small MUST. No leak found, nothing the base cleaned is lost, no state shared between calls. The MUST is a cost and output regression for a secret made of letters of `[secret]`.

Review of TIMPVGS10a, 7348dc482..eef7fe02c, by running. Line numbers are those of head. "Base" is the base's call.ts put into my worktree in place of head's.

## MUST
**MUST-1. The new pass over what was read cleans the gate's own `[secret]` again.** `packages/server/src/connectors/call.ts:187` (the search) and `:652` (the new pass).
- Ran: the real `http` connector, bearer token `e`, a vendor answering 1 MB of `{"t":"eee…"}`, one declared text output, through `callConnector` and the real gate.
- Head: 1.00 s of CPU, output of 22,000,000 characters that starts `[s[secret]cr[secret]t]`. Base: 0.38 s, 8,000,000 characters, `[secret][secret]…`.
- Token `secret`: head gives `a [[secret]] b`, base gave `a [secret] b`. So a test token like `secret`, `e`, `t` or `]` now gives another output than before.
- With an operation that reads a whole 5 MiB answer of `e` (my own, with the `body` option): head 3.94 s and 110 M characters; 7.13 s when `body.read` is given too. Base: 1.08 s and 4.21 s. The process stood at 2.1 and 4.3 GB after those calls at head, 0.6 and 2.5 GB at base.
- This is not a leak, and the base had the same growth in `body.read` and the error detail. The step brought it to the output of every call. A tenant picks its own token and its own server for `http`.
- Smallest repair, tried: line 187 becomes `replacer([...named.flatMap(cleanFormsOf), '[secret]'], () => '[secret]')`, so a placeholder already there stays one. Result: token `e` gives 8,000,000 characters in 0.55 s, token `secret` gives `[secret]`; my table of forms is unchanged; call, google-harden, harden, body-option and leak tests pass (257). Add a test with tokens `e` and `secret`.

## SHOULD
**S1. `docs/THREAT_MODEL.md:1378-1382`, limit 1, says less than is true.** Ran each form through `callConnector` (vendor echoes the token in a value, inside a text and as a name). All forms it names come through exact, as it says: split over two texts, over a name and its value, base64, lower-case percent hex, every letter percent-encoded, reversed, U+0000 inside. Not named and also exact: hexadecimal, HTML entities (`&#116;`), percent-encoded twice, and JSON text with `\u` escapes that sits inside a text (JSON in JSON, as error messages often are). The list reads as closed. Repair: "for example", or name these four.
- The sentence about a number is true only for an exponent: `9.07351846205e11` comes out as the number 907351846205. Written plainly the gate cleans the digits in the bytes and the answer is no JSON any more (my operation threw `SyntaxError … "{"n":[secret]}"`). In the error detail and `body.read` the number is null.
- "of the secrets the request carried, the refresh token and the values the connector names" leaves out the caller's `clean` values. They are cleaned (run).

**S2. No test holds that a secret carried in the URL is cleaned from what was read.** Planted in `sentSecrets` (`call.ts:291`, `req.url` taken out): green in all 68 test files I ran. The code is right: my probe with a URL secret (as Slack's webhook tail) echoed in escapes gives `[secret]` at head and the exact value at base, and is red with that fault. Repair: one test with `calltest_hook` of call.test.ts.

**S3. `docs/ARCHITECTURE.md:4075-4077` lists the exports of `@erp/egress` without `replacer`.** The builder leaves it to TIMPVGS11, whose brief does not carry it (the track's own review says so). Put it in that brief.

**S4. `call.ts:652` and `:668` build the same search twice** in a call with `body.read`. One `const` for `cleanWith(sentSecrets(req, secrets))` halves it. Cost today: 0.03 s for three secrets of 4,096 non-ASCII characters, so small.

## NOTE
- N1. Planted fault (g), refresh token left out, is green in the four changed files. It is red in body-option, oauth-refresh, both google connector and source tests and kit, so the suite holds it.
- N2. `call.ts:227`: a secret sent in a header that the caller also writes into the path stays in the call record, percent-encoded (`/v1/get/tok%2Fpl…` in `connector_calls.path`). Base the same. Only a caller that knows the secret can do it.
- N3. Two names that both become `[secret]` are one name afterwards, the last wins. Base the same. An answer nested 20,000 deep throws `RangeError` out of `cleanData` at head and base alike (TIMPVG-F1, still open). `run.test.ts` "nested without end" relies on that throw: it is red with fault (a).
- N4. The limit of the time test is 3 s for 0.1 s measured. A search for each text costs 5 s here with the one-letter secret, so that row has little room; the count test and the row of three secrets (42 s) hold it.
- N5. The header comment `call.ts:8-11` does not say that what was read is now cleaned of the request's secrets. `autobuild/FINDINGS.md` TIMPV1-F2 still says escapes come through.

## The eight questions
1. **Same result as base: yes.** My generator, the real functions cut out of both files: 160,000 answers and 160,000 single texts (three seeds), 8,000 with a text over 5,000 characters, 40 over 1,000,000; and 24,000 more with private-use secrets, every such character named among them. 0 differences, by value and order of names. Something was cleaned in 44%. About 1,600 threw, the same error in both (cyclic answers, `RangeError`). Dates become `{}`, Buffers objects of numbers, in both. No secret left in any head output of 100,000 cases (checked for secrets that share no letter with `[secret]`).
2. **Nothing less is cleaned.** 5 kinds of secret (sent in a header, OAuth access token, refresh token, named, caller's `clean`) × 21 forms × 14 places, at base and head. The only cells that differ are the output cells of the two sent kinds: exact at base, `[secret]` at head. Call record: named, caller's and refresh token in the path give `/v1/get/[secret]`. The 1,070 audit and outbox rows of the two connections hold none of the five. `call.ts` writes no log. A thrown error quoted only the cleaned answer. `cleanOf`, `cleanData`, `cleanWith`, `sentSecrets` have no caller outside `call.ts`. `redactSecrets` is unchanged and still used by `adapters/egress.ts`. Only call.test.ts mocks `@erp/egress`.
3. **The step's own cleaning of what was read holds.** Raw, `encodeURIComponent`, `encodeURI`, `\u` lower and upper case, first character only, `\/`, JSON text inside a text: `[secret]` in values and names, for the header token and the OAuth token. No form that base cleaned is exact at head.
4. **One call only.** Built at `:492` (named, kept, caller's), `:631` or `:652` (plus sent), `:668` (again); all are locals of one `callConnector`. Neither `call.ts` nor `replace.ts` has a module variable, map or cache for it. 150 calls of two tenants at once, answers delayed unevenly, then all held until every call had asked: each lost its own three secrets only, the other's six stayed exact. That probe is red with a search kept in the module.
5. **Cost.** Through `callConnector`, real gate, writes on, best of three, CPU seconds:

| Answer | 1 secret, 1 char | 3 secrets, ~200 | 1 of 4,001 | 3 of ~4,000 | 30 non-ASCII |
|---|---|---|---|---|---|
| 1.7 million empty texts | 0.09 | 0.09 | 0.10 | 0.09 | 0.09 |
| the same, with `body.read` too | 0.18 | 0.17 | 0.17 | 0.18 | 0.19 |
| 4 MiB of `a` (near-matches) | 0.14 | 0.12 | 0.20 | 0.40 | 0.14 |
| 4 MiB of the secret less its last letter | 0.15 | 0.22 | 0.26 | 0.36 | 0.17 |

   No cost grows with texts × secrets × length. No loop or retry without a bound is left; the three draws are gone. Building 50 secrets of 4,096 `é` takes 0.34 s. Over a second: only MUST-1.
6. **Tests.** Nothing weakened. A5 turned round is stronger. H9: the base's H9 stayed green on the base with the output not cleaned at all (run), so it did not hold the output cleaning; the new one is red for sheets and for contacts, each a test of its own, with faults (a) and (b). The tests of `a cut mark` went with the marks; their results live on under `one search for a call`. The table is below.
7. **Rules.** `check:no-eval`, `check:imports`, `check:licences`, `check:db-access` exit 0. The record is written through `commitChange`. `package.json`, the lockfile and `THIRD_PARTY.md` are unchanged. `packages/egress/src` differs by the one export; all egress tests pass (373). Lint of the six changed files and `tsc` of egress and server exit 0.
8. **DECISIONS and THREAT_MODEL.** Every DECISIONS sentence I could run is true: 0.1 s for 1.7 million empty texts whatever the secrets, the one added export, the escapes exact before and cleaned now, numbers kept, A5, H9, the 3 s limit. Not checked: the approvals by the chain session, and that every sheets answer was refused under the old H9 fault. THREAT_MODEL: S1.

## Planted faults (one at a time in call.ts, restored after each)
"4" is the four changed test files; "wide" is 37 more files (connectors, intake sources, datasources, workflows).

| Fault | Red in the 4 | Red elsewhere |
|---|---|---|
| a output not cleaned | call 17, google-harden 2 (H9 sheets, H9 contacts), harden 2 | run 1 |
| b output without the sent secrets | call 3, google-harden 2, harden 2 | none |
| c error detail not cleaned | call 3 | none |
| d `body.read` not cleaned | call 1 | body-option 6, datasources 5 |
| e answer headers not cleaned | call 2 | none |
| f names not cleaned | call 7 | body-option 3 |
| g refresh token left out | **green** | body-option 1, oauth-refresh 1, google ×4, kit 3 |
| h named values left out | call 21 | body-option 1, datasources 2, workflows 2 |
| i first secret only | call 5, google-harden 2 | body-option 2, datasources 1, workflows 2 |
| j texts over 5,000 skipped | call 1 | none |
| k search kept in the module | call 18, google-harden 2, harden 2 | 18 in 10 files |
| k by connector | call 14, google-harden 1 | 13 in 9 files |
| k by connection id | call 2 | none |
| mine: caller's `clean` left out | **green** | wide green; calendly and google-calendar 6 |
| mine: call record not cleaned | **green** | wide green; calendly and google-calendar 4 |
| mine: body bytes not cleaned | call 2 | body-option 2 |
| mine: detail without sent | call 2 | none |
| mine: `body.read` without sent | **green** | body-option 5, datasources 4 |
| mine: numbers kept | call 1 | body-option 1 |
| mine: forms dropped | call 1 | body-option, rows, workflows 4 |
| mine: sent secrets of the URL left out | **green** | **green in all 68 files** (S2) |

## The builders' reports, read last
- The review's note on growth was "not run through a call" and gives about 1 s. Run through a call it is my MUST-1: 1.0 s at 1 MB, 3.9 to 7.1 s at 5 MiB, and another output than before.
- "Still open" in both reports is the threat model's list; the four forms of S1 are missing.
- Neither planted the refresh token, the named values, the first secret only, the error detail, `body.read` or the URL secret. S2 is the one hole that leaves. Their counts agree with mine where both ran the same fault (b: 7; over 5,000: 1; by connection: 2).

## What I ran, read, did not look at, could not verify
- Ran: everything above, in my own worktree of eef7fe02c with the local databases rebuilt from it; at clean head the four changed files green (237) and 37 wider files green (1,547); 27 schedule, isolation and inbox files (506 tests) only under three of my faults, three of them also at clean head (green).
- Read: `call.ts`, `replace.ts`, `redactSecrets`, the diffs of the four test files, the two doc changes, `run.ts`, `rows.ts`, `http.ts` where they meet the call.
- Did not run: `pnpm verify`, the browser suites, the whole `pnpm check`, any test outside those 68 files.
- Could not verify: the approvals named in DECISIONS; peak memory of a cleaning (the GB figures are the test process after the call, not a peak).
- Left behind: my scripts and results in `/tmp/claude-0/s/270679771557/scratchpad/rev-s10a/` (`gen/equiv.ts`, `rev-s10a.test.ts`, `faults.py`). Both worktrees removed, PostgreSQL stopped, nothing committed or pushed. The local databases hold the schema of eef7fe02c.
