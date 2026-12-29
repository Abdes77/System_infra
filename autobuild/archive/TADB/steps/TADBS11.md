# TADBS11 · Goals, results, hashing, and maxResults measured

## Outcome

The server can make a conversion goal and send won and qualified customers back to Microsoft. No
e-mail address or telephone number leaves in plain form, nothing goes without consent, and each
result gets its own answer.

## Read

- autobuild/SPEC.md: Q41.819 to Q41.821, "Decisions taken by default"
- docs/research/advertising-wire-microsoft.md: the headings of these three operations, "Open points", "Corrections to the spec"
- packages/ads-wire-microsoft/src/wire.ts; the contract's rules: `sed -n '/^.src.index.ts. exports/,/^### 14.3/p' docs/design/part-41.md`
- packages/ads-wire-microsoft/src/{request,errors,money,time-zones,languages,note}.ts (use them; write no second one)
- packages/ads-wire-microsoft/test/fixtures.ts and the folders of these operations in test/fixtures
- Microsoft's page of an operation only where these leave a gap

## Owns

- packages/ads-wire-microsoft/src/results.ts, src/hash.ts, test/results.test.ts, test/hash.test.ts
- a correction of a fixture of these operations, with its row

## Do not change

- `packages/ads-wire-microsoft/src/wire.ts`, `test/wire.test.ts`, `test/imports.test.ts`: the
  contract and the proof that the package stays pure
- the shared lists (`tools/checks/**`, `.dependency-cruiser.cjs`, `pnpm-workspace.yaml`,
  `pnpm-lock.yaml`): TADBS02 added this track's lines, and nothing else may change there
- the root configuration, `tools/verify.mjs`, `tools/accept`, `autobuild/checks`, `autobuild/specs`,
  `docs/design`, `docs/plan`, `docs/contracts`, `docs/REQUIREMENTS.md`: they judge or rule this track

## Interfaces

- `results.ts`: `listConversions`, `createConversion`, `sendResults`. `hash.ts`: `hashedEmail(text):
  string | null`, `hashedPhone(text): string | null` (SHA-256 of `@noble/hashes`, `libphonenumber-js`).
- `RESULT_NOTES: Record<string, WireNote>` in the same file as the operations (type from
  `src/note.ts`): `page`, `read`, `confirmed` and `note`, which says what is not sent, what is refused and what a
  caller must know. TADBS12b joins them.

Settled (do it so):

- **`maxResults` is measured, not 1,000** (`autobuild/CHAIN_E.md` difference 11, over design 14.2 and Q41.803's
  first number). `results.ts` exports `MAX_RESULTS`: the largest multiple of 50 of full entries whose
  request fits 262,144 bytes. Full means every optional field filled at the longest value this wire
  accepts: a goal name of 100 characters that take 3 bytes each, both hashes, the longest click id, the
  longest amount. So the wire has limits: `conversionId` over 100 characters is refused (`too_long`), a click
  id is 1 to 64 letters, digits, `-` or `_` (Microsoft's has 32), and any other counts as absent. The test
  is named `maxResults is measured: the longest entries fit, 50 more do not` and checks both halves with the
  finished request. The note gives the number, that name, and how many plain-ASCII entries would fit.
- More than `MAX_RESULTS` entries are refused (`too_many`). Since every accepted entry fits, nothing is
  answered "send again"; the size check of `campaignRequest` stays as the net below.
- **`build` and `parse` share one pure function** `plan(ctx, input)` that decides which entries go. The note
  says that a caller passes the same `ctx` (its `now`) to both, else errors land on the wrong entry.
- Only `msclkid` is a click id here: a `gclid` alone gives `no_match_key`.
- `id` of a goal is its **name**, for `createConversion` and `listConversions`, because results name it so. **A name must be unique in the whole customer**, not only in the
  account: with several accounts under one customer the second gets 5317 (`conflict`). The note says so; the caller chooses names that differ. A name over 100 characters or empty is refused.
- `createConversion` sends the fields of the document's table, all of them, `IsEnhancedConversionsEnabled: true` among them: without it a result with only a hash counts nothing.
  `listConversions` gives only goals with the `Type` `OfflineConversion` (or `OfflineConversionGoal`) and the `Status` `Active`; a `null` entry is passed over; a partial error or a list that is missing is an error.
- Refused per entry, never by throwing, in this order: `no_consent`, `not_supported` (`lost`), `bad_time`, `too_old`, `in_future`, `bad_value` (negative, or no safe whole number),
  `currency_mismatch`, `no_match_key`. All are class `invalid`, outcome `not_applied`. Exactly 90 days old is sent. An e-mail or phone that cannot be read
  counts as absent. `at` is good when it is an instant that exists, written `YYYY-MM-DDTHH:MM:SS` with up to three decimals and `Z`; it is sent letter for letter. Anything else is `bad_time`.
- **E-mail:** white space at both ends off; exactly one `@` with text on both sides and no white space inside, else null; before the `@` everything from the first `+` off, then all dots; nothing left: null;
  lower case; SHA-256 as 64 lower-case hex characters. For **every** domain, dots after the `@` stay. **Phone:** `parsePhoneNumberFromString` without a default country, valid, else null; the hash is that of the E.164 text
  **with its plus sign**. The rules stand in Microsoft's guide on another interface, so they are unconfirmed here; a wrong one misses a match or, where a provider tells `a.b@` and `ab@` apart, can meet another person's; no error says so (note). The known pairs of
  the document ("sendResults", "Open: e-mail normalisation") are test cases.
- If nothing is left, the request holds an empty list, and the answer is only the refusals, whatever
  Microsoft answers (it refuses an empty list with 5600: that is never an error of the call).
- The answer is always `ok: true` with one entry for each input. A fault, or a body that `changeResult(response, 'PartialErrors', <number sent>)` calls unreadable, `{}` among them, stands on every **sent** entry. The
  note says that a caller must look there for class `auth` and `rate`, and that 5615 (the goal is younger than two hours) is `invalid` but works later.
- `valueMinor` null: no value and no currency are sent, and Microsoft then counts the goal's own value
  (note). The value uses `ctx.currencyDigits` when the
  result's currency is `ctx.currency`; for another currency, or none, the digits are unknown, so that entry is
  `invalid`, `currency_mismatch`. (Never guess: a factor of 100 would mislead the bidding.)
- A partial error without a usable index stands on every **sent** entry. An error text that repeats
  a plain value or its hash has it cut out: `parse` knows the input.
- `key` has no field at Microsoft; `at` is sent as given, and the note says
  that a repeat is ignored by click id and time only (Microsoft's page); for entries with only a hash a
  repeat after a lost answer may count twice: unconfirmed, so a caller does not repeat those after outcome `unknown`.
- The note also says that without auto-tagging (`MSCLKIDAutoTaggingEnabled`) no `msclkid` ever arrives; it is on for a new account and goes on when a goal is made;
  TADB2 reads and sets that property for older ones.

## Rules

- **Fixtures are the specification**, written from Microsoft's pages by another agent. Make the code
  meet them. If a fixture contradicts the page it names, the contract or this brief, correct that
  fixture and add a row to `test/fixtures/CORRECTIONS.md`:
  `| `<operation>/<file>.json` | TADBS11 | <page address, or "contract", or "repository rule"> | <what it says> |`.
  The gate refuses a changed fixture without its row, and the reviewer opens the page of every row.
  Never bend a fixture to the code. New fixtures need no row.
- **A fault in an earlier file of `src`** is repaired there, with a test in that file's test, and named
  under "Deviations". Never work around it and never write a second copy.
- **Pure code.** Under `src`: no clock, no random value, no `fetch`, no Node built-in, no `@erp`
  import, no `Buffer` or `process`; time comes from `ctx.now`. JSON is imported
  `with { type: 'json' }`. A word the `no-crm-code` check refuses (Microsoft's "Company",
  "Contact") stands in `src/vendor/words.json`; the check is never changed.
- **The contract.** `src/wire.ts` is `autobuild/specs/part-41/wire.ts.txt` byte for byte and is
  never edited. Where the spec and design 14.1/14.2 disagree, the design wins; what this brief
  settles stands. If the contract itself cannot be met, report `STATUS: BLOCKED` and say why.
- **A refusal** (an input Microsoft or this contract does not allow) is
  `refuse(code, field, message)` of `src/request.ts`: a `TypeError` whose `cause` is a `WireError`
  (class `invalid`, outcome `not_applied`). An input that is allowed but only partly sent is never
  refused; it is named in the operation's note. `parse` never throws.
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
- A choice you had to make gets one line: `printf '%s\n' '- TADBS11: …' >> docs/DECISIONS.md` (TADBS01a
  made the heading; look with `tail -n 5`; the file has 2 MB, never open it or print a search of it).

**Reviewer:** you did not see this work being made. Run the package's tests, the three
`verify.mjs --only` phases and the checks below; the full `pnpm verify` belongs to the builder and
to TADBS14b (after a repair in `src` say so in your report). Leave the report line `Verify: exit 0` as it is. Look hardest at: a plain value in a request, an error or a thrown message; an error on the wrong entry.

## Done when

- `runFixtures` passes for every operation of this step, with `accountOf`
- a test searches every built request, error and `TypeError` text of generated inputs for the plain
  values as given, trimmed, lower-case, URL-encoded and in base64: found 0 times
- the test of `maxResults` stands under its exact name and passes
- `node autobuild/checks/tadb-checks.mjs tests …` (this step's files), `fixtures …`, `changed`, `wire` and `scope` pass;
  the report has `Rule 14:`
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

- Upload of results in files; website tags; any consent rule beyond the field `consent`.
