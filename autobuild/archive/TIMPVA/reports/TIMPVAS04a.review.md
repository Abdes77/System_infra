# TIMPVAS04a: review

Independent review: I saw neither the build nor this step before. One problem found, low, in a test; repaired.
The connector's four repairs (A1 to A4) are right, and no fault I planted stayed green.

No full `pnpm verify` was run, as the brief says (TIMPVAS04 follows, and the run at its end covers these files, order
159). Run instead: the gate's own commands, listed under "What I ran".

## Problems found

| # | Severity | What | What I changed |
| --- | --- | --- | --- |
| 1 | low (an honest test) | `H11 refresh > run out and refused with invalid_grant ...` never looked at which refusal the vendor gave. Today every refusal is final (G3), so the test would have passed for any of them, and after the repair of G3 it would no longer say that it is `invalid_grant` that stays final. | One assertion in `packages/server/test/intake/sources/airtable-signin-harden.test.ts`: the row's `refreshFailedCode` is `oauth_invalid_grant`. Seen red with a fault planted in `vendorErrorCode` (flow.ts, restored), where before only the two `known gap:` tests of G2 and G3 turned red; seen green with a repair of G3 simulated in refresh.ts (restored). |

No source file changed. No frozen contract file changed. No path the builder was not allowed to change was changed.
Nothing was copied from elsewhere (rule 7): the step is tests and small checks of this product's own.

## Not a problem, but to know

- **For TIMPVAS05, the live check.** A2 looks at `scopes` whenever `whoami` names them, for both entries. Two things are
  only read from Airtable's page, not seen: that a sign-in's list is exactly the two asked for, and that a pasted token
  gets no list. If Airtable lists anything else for a sign-in, every test of a connection fails with `invalid_answer`
  while the reads work. If it names the rights of a pasted token too, a token with any other right fails the test (the
  known limit "a pasted token that can write is not noticed" then no longer holds, which is the better end). So the live
  check should press `connections.test` on a real sign-in and on a real pasted token, not only read.
- **G7** is, as the builder writes, no longer repaired on `claude/chain-f-repairs-7`: f2e5a71601 was taken back there by
  0e0f43d7e0, and `cleanJson(answer, clean)` stands in call.ts at its head. Checked with `git show`. The brief is out of
  date in this point; the line in FINDINGS says what is true.
- **G1 and G3** are repaired on that branch (checked in its call.ts and refresh.ts). Its merge turns the `known gap: G3`
  test red, as the builder says; no ordinary test of this step turns red by either (see the simulated repairs below).
- **G2 is a little wider than its line says**: the same end comes from any way a refresh reaches Airtable and its answer
  is not stored: a 429 or 5xx after the pair was changed, a broken socket, an answer that is too large, or a throw in
  `storeTokens` (N1). The proposed repair covers all of them; no new finding.
- **G6's last assertion** turns red as soon as any file of `packages/server/src` other than run.ts calls `readSlice(`,
  whoever writes it. That is meant, and the comment over the test and the DECISIONS line tell TIMPVW what to do; the
  builder of TIMPVW must be allowed to change this test file.
- `H10 ... rights than asked` asserts only `ok: false`, on purpose (how the finish ends is G5's). Today it does prove A2:
  with A2 taken out both turn red.

## Rows where the builder wrote down today's behaviour

Each is really today's, and nothing is worse than the row says:

- **H13, a key taken away between two slices**: the `OpenSource` keeps the features it was opened with and hands them to
  `callConnector`, so it reads on; only a new `openSource` with fresh features refuses. With the check of `openSource`
  taken out the tests turn red.
- **H15**: a real step of a real workflow, started by a member without any right, reads rows through the keeper's
  sign-in; the full page fails the run after the call was made; `connections.create` and `connections.test` take a
  pasted token with `intake.airtable` off in the database (not only in a list handed to a function).
- **G2 to G5**: for each I simulated the proposed repair in the shared file and ran both Airtable test files: exactly the
  one `known gap:` test turned red and all 135 others stayed green. So each test turns round when its gap is closed, and
  no ordinary test rests on a gap. The builder had this from reading only; it is now from a run.

## What I ran

All source files were restored after each fault, compared byte by byte with a copy, and `git status` shows only the one
test file (and `autobuild/state.json`, which is the orchestrator's).

**The repairs taken out, one at a time** (both Airtable test files, 136 tests): A1 out 4 red, A2 out 4 red (2 of A2, 2 of
H10), A3 out 14 red, A4 out 2 red.

**14 faults of my own in the connector, all red**: an escaped backslash no longer skipped; `~` missing from the signs;
more rights pass; fewer pass; `import_account` made strict; the third digit of an escape not looked at (`\u0141` taken
for `A`); the look stopped at the first other escape; only the first MiB looked at; the lists of rows not looked at; a
space in an account id; `data.records:write` asked for at the sign-in; `scopes` that is no list passes; any two rights
pass; the id's pattern without its end.

**11 faults in the shared code, all red** (the new file, 50 tests): a refused grant asked again; the refresh without
the key; a disabled connection called; the start without the key; no wait for the holder of the lease; `openSource`
without the keys; a data source may use any operation; the finish without the key; the old box sent after a refresh;
the client secret sent raw; the state spent by a refused finish.

**4 repairs simulated** (G2: a lost answer marks the row; G3: only `invalid_grant` is final; G4: the update asks for the
connector's key; G5: the finish compares the rights): see above.

**The look of A1 compared** with a reader of JSON strings written apart, on 400,000 made-up JSON texts (plain escapes,
both cases of hex, `\/`, escaped backslashes before and after, pairs of surrogates): the same answer for every one,
133,441 refused and 266,559 let through.

**The cost of A1, the look alone** (CPU, least and median of 15): 3.2 MiB of short cells 12.0 / 12.9 ms; 4 MiB of
backslashes 7.7 / 8.5 ms; 4 MiB of `\u00e5` 10.8 / 11.5 ms. Under the 50 ms asked for; it agrees with the builder's
figures through `callConnector`.

**The gate's commands, after my change:**

- `node tools/db/ensure.mjs`: ok.
- `vitest run packages/server/test/intake/sources packages/server/test/connectors` with the gate's check of the
  describes: exit 0; 37 files, 1,903 tests, 1,903 passed, 0 failed, skipped or todo; 50 in the new file.
- the figures of the source (`.tmp/intake-sources/airtable.json`): exit 0; rows 485, missing 0, repeated 0, pages 8, stops
  16, requests 581, badRequests 0, badBuilds 0, planted 3, found 0.
- the gate's checks of the report's rows and lines, of G1 to G7 against FINDINGS and the tests, and of the DECISIONS
  line (5 lines `- TIMPVAS04a:`): exit 0 each.
- the gate's `tsc` line over the five test files: exit 0.
- no file outside the track: none.
- `node tools/verify.mjs --only typecheck` and `--only lint` side by side: exit 0 both (49.5 s, 30.1 s).
- `node tools/verify.mjs --only check`: exit 0 (42 checks).

No server was left running.

## What I read

- The brief; the builder's report; the whole diff f520248cbe..3930650ace.
- `packages/server/src/connectors/types/airtable.ts`, whole, from the declaration of `airtable_signin` on: its hosts,
  its scopes, its test, its operations.
- From there to every caller: `connectors/oauth/flow.ts` (`formPost`, `formEncode`, `tokenOk`, `readTokenAnswer`),
  `oauth/callback.ts` (the finisher and `finishOAuthFlow`), `oauth/refresh.ts` (steps 1 to 9, `waitForHolder`),
  `oauth/store.ts` (`checkTokens`, `storeTokens`), `oauth/start.ts` (the key), `connectors/call.ts` whole,
  `connectors/store.ts` `updateConnection`, `jobs/connections-oauth-refresh.ts` `dueConnections`,
  `procedures/connections.ts` (`create`, `update`, `test`, `oauth`), `intake/sources/run.ts` (the codes, `openSource`,
  `freshToken`, `callVendor`), `intake/sources/answer.ts`, `packages/egress/src/request.ts` (the forms the gate cleans).
- Every caller of an operation's `read` (only `callConnector`) and every use of `invalid_answer` in `packages/server/src`.
- `packages/server/test/intake/sources/airtable-signin-harden.test.ts`, whole; the changes of
  `airtable-connector.test.ts`; the fake's `whoami`; the head of `test/connectors/oauth-fake.ts`; `vitest.config.ts`
  (the new file runs isolated: it changes module state).
- `autobuild/wip/TIMPVA/readings/s04a-reading.md`: every suspicion there is either shown by a test, held by a named
  test, or handed on by name in the report.
- docs/THREAT_MODEL.md, its lines on connectors and OAuth; autobuild/SPEC.md Q40.266 and Q40.271; the step's entry in
  `autobuild/plan.json`; the lines the step added to docs/DECISIONS.md and autobuild/FINDINGS.md, with the file lines
  they name; `claude/chain-f-repairs-7` for G1, G3 and G7.

## What I checked in the code, and found right

- **A1**: every byte is looked at once; what stands behind a backslash is never taken for the next one, so an escaped
  backslash before `u0041` is plain text; hex in both cases; only `\u00XX` can spell a sign of the first 256, so
  `\u0141` and `\u2041` pass; a byte that is no hex digit gives an index outside the table or a text that is no JSON
  anyway. The look runs on the same bytes the parser reads, after the parse, for the lists of rows and the account
  alike, in both entries. An answer of status 400 or more is read by `readError`, which hands on one of our own codes
  only. Known and written down: a token with `/`, written partly as `\/`.
- **A2**: the rights as a set, exactly the two; `null`, a text, an object, a list with another member all fail; without
  `scopes` nothing is said. `import_account` does not look at them, so a read is not stopped.
- **A3**: `current_user` alone throws a `ConnectorInputError`; `callConnector` catches exactly that class and answers
  `invalid_answer` without a status; `connections.test` then says failed. The same way two other connectors already go.
- **A4**: `^[!-~]{1,200}$`, with both ends.
- The changes of `airtable-connector.test.ts` weaken nothing: the two tests that held `bad_answer` for `current_user` now
  hold the failed call for it and `bad_answer` for the four others, and the person's made-up right `a:b` became the two
  right ones because A2 would refuse it.
