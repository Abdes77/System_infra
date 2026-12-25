# TADBS03a · Fixtures: format, loader, errors, accounts, structure, manager

## Outcome

The format of all fixtures and the loader that runs code against them exist, and the expected requests
and answers of eight operations, the error reader and the account check are written down from
Microsoft's pages before any code exists, by you, who will not write the code (Q41.823).

## Read

- docs/research/advertising-wire-microsoft.md: "Common", "Error codes", "Time zones", "Market language of a country", "Open points", "Corrections to the spec" (they go before the
  spec), and the headings of the eight operations
- autobuild/SPEC.md: Q41.804 to Q41.806, Q41.808 to Q41.811, Q41.822, Q41.823
- packages/ads-wire-microsoft/src/wire.ts, src/note.ts; the contract's rules: `sed -n '/^.src.index.ts. exports/,/^### 14.3/p' docs/design/part-41.md`
- the "Settled" lists of autobuild/steps/TADBS04.md and TADBS05.md (your fixtures follow them)

## Owns

- packages/ads-wire-microsoft/test/fixtures/**, test/fixtures.ts, test/fixtures.test.ts

## Do not change

- `packages/ads-wire-microsoft/src/wire.ts`, `test/wire.test.ts`, `test/imports.test.ts`: the
  contract and the proof that the package stays pure
- the shared lists (`tools/checks/**`, `.dependency-cruiser.cjs`, `pnpm-workspace.yaml`,
  `pnpm-lock.yaml`): TADBS02 added this track's lines, and nothing else may change there
- the root configuration, `tools/verify.mjs`, `tools/accept`, `autobuild/checks`, `autobuild/specs`,
  `docs/design`, `docs/plan`, `docs/contracts`, `docs/REQUIREMENTS.md`: they judge or rule this track
- packages/ads-wire-microsoft/src/**: no code in this step

## Interfaces

- **Format.** One JSON file per case in `test/fixtures/<operation>/`, named `build*.json`, `answer*.json`,
`error*.json` or `throws*.json`. Every file: `operation`, `page` (address on learn.microsoft.com), `read`
  (date), `confirmed`, optional `note`, optional `ctx` (only the members that differ from `BASE_CONTEXT` in
  `fixtures.ts`), `input`.
  - `build`: `request` { `method`, `url`, `headers` (exact), `json` (the body as a value) or `body: null`,
    `secrets`, `maxRequestBytes` and `maxResponseBytes` where set }, and `account`: what `accountOf` gives.
  - `answer` and `error`: `response` { `status`, `headers` (lower-case names), one of `json`, `text`,
    `base64` }, and `result`: the whole `WireAnswer`, `ok: true` in `answer`, `ok: false` in `error`. Two
    exceptions: `findTargets` never succeeds, so its `answer` holds the `not_supported` error; an operation
    that answers per item (`createKeywords`, `addNegativeKeywords`, `sendResults`) may show item errors
    in an `answer` file.
  - A text of our own is not fixed: where a `WireError` is this package's invention (`not_supported`,
    `too_old`, unreadable answers …), the fixture leaves `message` out, and the loader asks only for 1 to
    1,000 characters. A message from Microsoft is compared exactly.
  - `throws`: `code` and `field` of the `WireError` in the `TypeError`'s `cause`.
  - Bytes in an input are written `{ "$base64": "…" }`.
- **`test/fixtures.ts`** (Node, for tests that begin `// @vitest-environment node`) exports `BASE_CONTEXT`,
  `loadFixtures(operation)`, the pure compare functions `requestProblems`, `answerProblems` and
  `refusalProblems` (each a list of texts, empty when all is well), and `runFixtures(name, operation:
  WireOperation<never, unknown>, accountOf?)`, which registers one test per file: `build` gives exactly the
  request (body as JSON value, headers and `secrets` exactly) and, with `accountOf`, the `account`; `parse`
  gives exactly `result`; `throws` throws a `TypeError` whose `cause` has `code` and `field`. It fails when a
  folder has no file, or a file no known kind.
- **The loader is proved**, because it judges all later steps: `fixtures.test.ts` runs the compare functions
  with a made-up operation and shows that each of these is found: a wrong header, an extra header, a
  wrong body value, a wrong secret, a wrong account, a wrong result, a wrong vendor message, an empty own
  message, a missing throw, a wrong `cause.code`; and that a right one gives no problem.
- **`test/fixtures/errors/cases.json`**: `{ name, page, read, confirmed, response, error }[]` for `faultOf` of TADBS04:
  every class of Q41.805, numeric and symbolic code, 117 with 60,000 ms, code
  0, a 500 with a known and with an unknown code, a 400 with an unlisted code, the bare fault and the one inside `ApplicationFault`,
  207 with the name `ConcurrentRequestOverLimit` (`rate`) and without a name (`invalid`), 5612, 5613, 1410 with and without its
  name, a fault without a list (`AdCenterAuthenticationFault`), a 401 and a 403 with a body of another code, an
  unreadable 404 and 503, an editorial error with
  `DisapprovedText` and `FieldPath`, a message over 1,000 characters and one that
  quotes a token (an invented one).
- **`test/fixtures/changes/cases.json`**: `{ name, member, count, response, result }[]` for the function `changeResult` of
  TADBS04 (its interface stands in that brief): `[]`, `null`, a list of only `null`, an error by its `Index`, one without an index, a nested
  entry with only `BatchErrors`; and as `ok: false`, `unreadable`: `{}` with and without `trackingid`, an empty body, HTML, a cut
  body, a list with a text in it.
- **`test/fixtures/accountOf/cases.json`**: `{ name, request, account }` or `{ name, request, throws: true }`
  for Q41.806, two disagreeing ids in every pair of places among them.
- **`test/fixtures/CORRECTIONS.md`**: the head of the table `| File | Step | Page | What it says |` and one
  sentence on its use (a fixture, or `fixtures.ts`, changed after its step gets a row).
- `fixtures.test.ts` also checks every fixture file: it parses, has the members its kind needs, a page and a
  date, and no address outside example domains. TADBS03b and TADBS09 add files, not code.

Cases that must be there beyond one per kind: campaigns of all types; the fourteen additional fields in one text; a list that is `null`,
missing, or holds a `null` (unreadable); a shared budget; a lifetime budget
(`lifetimeMinor` set, `dailyMinor` null); an unreadable budget; each status and review word of Q41.809 and an
invented one; ads of a type we never make; an ad group's `Expired` and its end day; a marker found by name,
by landing address, in other case (not found); an unknown time zone, an account zone in the account's
spelling, an `AccountMode` other than `Expert`; the first and the second page of
`listAccounts`; for `getObject` a `null` with 1100 (null), with 516 (an error) and without any error (null); `createAccount` with `billingId` set (`throws`), with a street of
over 35 characters, with a name of 91 (`throws`), with a country outside the table (`throws`), and without a readable id; `findAccounts` with
and without a marker and its second page.

## Rules

- A shape the research document marks `Confirmed: no` gets `confirmed: false` here, with the open part in `note`. `page` is always the page of
  learn.microsoft.com; where Microsoft's client settled the shape (`msads 13.0.31`), `note` says so.
- Work out every expected value by hand from the page and the spec, never by running product code.
- Format with `pnpm exec biome check --write packages/ads-wire-microsoft/test`.
- **No call to an advertising platform**, no account, no app, no real credential, no sandbox token.
  Microsoft's documentation may be read, one page at a time and only its REST part:
  `curl -s "https://learn.microsoft.com/en-us/advertising/<path>?view=bingads-13&accept=text/markdown" -o <scratch>/<name>.md`,
  then `sed -n '/zone pivot="rest"/,/zone-end/p'` or `grep -n`. The scratch folder is `.tmp/ms/`. Test values are invented: ids like `9000000101`, addresses under
  `example.com`, telephone numbers from the 555-0100 to 555-0199 range.
- **Existing code first** (builder rule 14): an installed package, then npm, then GitHub; licences
  MIT, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL only; a copied file gets its row in
  `THIRD_PARTY.md`; nothing from n8n or a project of `docs/SPEC.md` section 4; no vendor SDK. The
  report says under `Rule 14:` what was used.
- **No screen, no migration, no procedure, no feature key, no Fable, no commit.** Files outside
  "Owns" are other tracks' ground.
- A choice you had to make gets one line: `printf '%s\n' '- TADBS03a: …' >> docs/DECISIONS.md` (TADBS01a
  made the heading; look with `tail -n 5`; the file has 2 MB, never open it or print a search of it).

**Reviewer:** you did not see this work being made. Run the package's tests, the three
`verify.mjs --only` phases and the checks below; the full `pnpm verify` belongs to the builder and
to TADBS14 (after a repair in `src` say so in your report). Leave the report line `Verify: exit 0` as it is. Compare at least one fixture per operation with its page, and try to
get a wrong request or answer past `runFixtures`.

## Done when

- `node autobuild/checks/tadb-checks.mjs fixtures <the eight operations>` passes (the gate names them)
- `pnpm test packages/ads-wire-microsoft` passes, with at least one proof per kind of wrong result named above
- the report has `Rule 14:`, and lists under `Unconfirmed:` every fixture with `confirmed: false`
- the report has the line `Verify: exit 0` ("Full verify" below)

The orchestrator then runs the commands of this list again, with `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check` and `node autobuild/checks/tadb-checks.mjs scope`.

## Full verify

Once, after everything above passes (`CLAUDE.md`): `pg_ctlcluster 16 main start`, then in the background
`(pnpm verify > .tmp/v.log 2>&1; echo "exit $?" >> .tmp/v.log) & echo $!`. Wait only with `timeout 590 tail
--pid=<pid> -f /dev/null`, repeated until it ends (about 20 minutes; set no limit of your own), then
`tail -n 5 .tmp/v.log`; search the log with `grep`, never print it whole. Only a run that exited 0 gives the
report line `Verify: exit 0`, on its own, and `Verify time: <n> s`; name every earlier red run too.
If only tests outside this package fail, repair nothing: run those files alone, then verify again.
Known: `packages/server/test/limits/import-start.test.ts` can fail 9 of 9 with 404 NOT_FOUND on a fresh
test database (a fault of `main`, pull request 103); run verify again on the same database. After
three red runs of that kind report `STATUS: BLOCKED` with the names.

## Out of scope

- The other operations (TADBS03b, TADBS09); any code under `src`.
