# TADBS04 · Request frame, errors, account check, money, zones and languages

## Outcome

The shared base of all operations: requests that carry the right credentials by name only, one
reader for Microsoft's errors and for "done", the check of which account a finished request acts on,
exact money, time zones and languages. A mistake here would be in every operation.

## Read

- autobuild/SPEC.md: Q41.804 to Q41.807
- docs/research/advertising-wire-microsoft.md: "Common", "Error codes", "Time zones", "Languages", "Open points",
  "Corrections to the spec"
- packages/ads-wire-microsoft/src/wire.ts and src/constants.ts; the contract's rules: `sed -n '/^.src.index.ts. exports/,/^### 14.3/p' docs/design/part-41.md`
- packages/ads-wire-microsoft/test/fixtures.ts, test/fixtures/{errors,changes,accountOf}
- packages/egress/src/types.ts (what the gate accepts)

## Owns

- packages/ads-wire-microsoft/src/{request,errors,account-of,money,time-zones,languages}.ts,
  src/vendor/{words,time-zones,languages}.json, and one test file for each of the six
- a correction of a fixture, with its row

## Do not change

- `packages/ads-wire-microsoft/src/wire.ts`, `test/wire.test.ts`, `test/imports.test.ts`: the
  contract and the proof that the package stays pure
- the shared lists (`tools/checks/**`, `.dependency-cruiser.cjs`, `pnpm-workspace.yaml`,
  `pnpm-lock.yaml`): TADBS02 added this track's lines, and nothing else may change there
- the root configuration, `tools/verify.mjs`, `tools/accept`, `autobuild/checks`, `autobuild/specs`,
  `docs/design`, `docs/plan`, `docs/contracts`, `docs/REQUIREMENTS.md`: they judge or rule this track

## Interfaces

Names later steps rely on:

- `request.ts`: `campaignRequest(ctx, method, path, body, maxResponseBytes?)`, `reportingRequest` (the same),
  `customerRequest(ctx, method, path, body, maxResponseBytes?)`, `downloadRequest(url, maxResponseBytes)`,
  `refuse(code, field, message): never`, `idText(value, field)` (1 to 19 digits, else refused, so no id can
  break out of a header or an address), `readJson(response)` (undefined when unreadable), `idFrom(value): string |
  null` (an id in an answer: 1 to 19 digits as text, or a safe whole number above 0; anything else null),
  `flags(values): string` (joined with `, `), `boolFrom(value): boolean | null` (`true`, `false` and these words in any case).
  Days: `dayObject('2027-01-31', field)` gives `{ Day, Month, Year }` (a day that does not exist: refused, `bad_day`),
  `dayFrom(value): string | null` the way back.
- `errors.ts`: `ERROR_CLASSES` (data), `faultOf(response): WireError | null` (null for a readable 2xx
  without a fault), `partialErrors(list, count): (WireError | null)[]` by `Index`, `nestedErrors(list, count)`
  (the same for `NestedPartialErrors`), `unreadable(field): WireError` (code `unreadable`, class and outcome `unknown`),
  `changeResult(response, member: 'PartialErrors' | 'NestedPartialErrors', count): { ok: true; errors:
  (WireError | null)[] } | { ok: false; error: WireError }`.
- `account-of.ts`: `accountOf(request)`. `money.ts`: `toVendor(minor, digits, field): number`,
  `fromVendor(value, digits): number | null` (a number or a decimal text without separators).
  `time-zones.ts`: `toVendorZone(iana, use: 'campaign' | 'account' | 'report')` (unknown: refused, `unknown_time_zone`),
  `fromVendorZone(name): string | null`. `languages.ts`: `toVendorLanguages(tags, field): string[]`.

Settled (do it so):

- **When a change is done.** `PUT` and `DELETE` answer only with a list of errors. `changeResult` gives `ok: true`
  for a 2xx whose body is a JSON object that **has** the member, and it is a list or `null`; `errors` then has
  `count` places, `null` where nothing was refused. A fault gives `ok: false` with it. Everything else is
  `ok: false` with `unreadable`: an empty body, HTML, a cut one, **`{}` without the member, whatever its headers**, and a list
  with an entry that is neither an object nor `null`. A pause wrongly believed costs money, one wrongly doubted costs
  a read. No page and not Microsoft's client settle this shape: it is unconfirmed, and one function holds it.
- **The place of an error.** By `Index`, never by the place in the list; `null` entries are skipped. No `Index`, or one outside
  `count`: the error stands on every entry. A nested entry: its own `Code` above 0 or its `ErrorCode` is the error; else the first
  of its `BatchErrors`; else class `unknown`.
- **Faults.** The bare object, or the same inside `ApplicationFault`. The first **known** code decides, in the order `Errors`, `OperationErrors`,
  `BatchErrors`, `EditorialErrors`; without a known one the first entry. A 2xx body is a fault too when it has an object `ApplicationFault`, a filled `Errors` or
  `OperationErrors`, or a `Type` that ends in `Fault` or `FaultDetail`: no answer of ours has these. The fault kinds without a list (`AdCenter…Fault`): as the
  research document's table says. An error `Code` 0 in a fault or a partial error is `transient`.
- **Two meanings of a number.** `ErrorCode` goes before `Code`. 207 is `rate` only with `ConcurrentRequestOverLimit`; 205, 207 and 209
  without a name are address lines, `invalid`; 1410 is `invalid` with `CampaignServiceDuplicateMetroAreaLocationTarget`, else `conflict`.
  5613 is `permission`, 5612 `transient`. All other rows, limits of numbers of objects (`invalid`) included: the research document's tables as they stand.
- **Languages.** The contract gives BCP 47, Microsoft wants names. Tags are compared without regard to case. The most exact tag wins, then its
  language (`es-US`, `es`: `Spanish`; `zh-Hant`: `TraditionalChinese`). Unknown, or not offered for search campaigns: refused, `unknown_language`.
  An empty list: `['All']`. No duplicates.
- **Time zones.** `time-zones.json` holds for each row the three spellings, the IANA name it is read as and the names also sent for it,
  copied from the research document. Reading accepts any of the three spellings; `AlmatyNovosibirsk` and `Greenland` give null. Old
  names accepted in a request, each like its present name: `US/Eastern`, `US/Central`, `US/Mountain`, `US/Pacific`, `US/Alaska`,
  `US/Hawaii`, `US/Arizona`, `US/Michigan`, `US/East-Indiana`, `America/Indianapolis`, `America/Louisville`, `Asia/Calcutta`,
  `Asia/Rangoon`, `Europe/Kiev`. All others, `America/Adak`, `America/Winnipeg`, `America/Edmonton` and `America/Vancouver` among them: refused.
- **Downloads.** `downloadRequest` sets no header, always `secrets: []`, and refuses every address that is not
  https on a host below `blob.core.windows.net`, default port, no user part (`unexpected_host`), or that
  holds `{{` in any form, also URL-encoded: the gate would fill our token in. The link itself gives
  access, so no message, `cause` or error quotes it.
- **Status or code.** Design 14.2 says "first the HTTP status, then the code" and gives all 5xx to
  `transient`; it also asks for corrections. So: 401, 403 and 429 decide the class alone (`code` and `message` still from the
  body where it can be read, else `http_<status>`). Otherwise a readable
  listed code decides, also under a 5xx: Microsoft's own client expects a fault body under 400, 401, 403 and 500.
  Code 0 and an unlisted code under a 5xx are `transient`, an unlisted code under another status is `invalid`. Without a
  readable error: 408 and 5xx `transient`, any other status of 400 and above `unknown`, code `http_<status>`.
- **`retryAfterMs`**: for class `rate` the header `retry-after` when it is whole seconds from 1 to 3,600, else 60,000. For all other classes null.
- **`field`**: `FieldPath`, else `Location`, else null. The message of an `EditorialError` ends with `: ` and its `DisapprovedText`.
- `outcome` is `unknown` for `transient` and `unknown`, else `not_applied`; TADBS07 and TADBS08 have one exception.
- **`accountOf`** reads the header names without regard to case, and every `AccountId` and `AccountIds`
  at any depth of the JSON body (a number like its text); `ParentCustomerId` counts only for `clientcenter.` and only when no
  account is named. Two different values throw; so does an unreadable JSON body.
- **Size.** A body over 262,144 bytes is refused (`too_large`). No operation sets `maxRequestBytes`: the largest picture Microsoft
  surely takes fits (76,800 bytes, 102,400 in base64). `secrets` is worked out from
  the finished address and headers, so it cannot differ from them.
- **Headers** are exactly `Authorization`, `DeveloperToken`, `Content-Type: application/json` and, for `campaign.` and `reporting.`,
  `CustomerId` and `CustomerAccountId`. `Api-Revision` and `Accept` are not sent.
- **Money** in: a whole, safe, non-negative number of minor units, else refused. The decimal text is
  built from digits and must survive `Number()` unchanged, else refused. Out: from the shortest text of
  the number, half up at the currency's digits, null for an exponent, a sign or no number.
- **Message** for a `WireError`: token-like text (`Bearer …`, long base64 with dots) cut out first, then
  control characters, then 1,000 characters.

## Rules

- **Fixtures are the specification**, written from Microsoft's pages by another agent. Make the code
  meet them. If a fixture contradicts the page it names, the contract or this brief, correct that
  fixture and add a row to `test/fixtures/CORRECTIONS.md`:
  `| `<operation>/<file>.json` | TADBS04 | <page address, or "contract", or "repository rule"> | <what it says> |`.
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
- A choice you had to make gets one line: `printf '%s\n' '- TADBS04: …' >> docs/DECISIONS.md` (TADBS01a
  made the heading; look with `tail -n 5`; the file has 2 MB, never open it or print a search of it).

**Reviewer:** you did not see this work being made. Run the package's tests, the three
`verify.mjs --only` phases and the checks below; the full `pnpm verify` belongs to the builder and
to TADBS14 (after a repair in `src` say so in your report). Leave the report line `Verify: exit 0` as it is. Look hardest at: a secret or an id in a wrong place, an id that
changes the address, a second account that `accountOf` misses, an amount off by a factor.

## Done when

- `{}` with and without `trackingid` is `unreadable`; every code of the research document's error tables has the class given there
- all cases of `test/fixtures/{errors,changes,accountOf}` pass, unchanged or with their row
- money is tested for 0, 2 and 3 digits both ways for every amount from 0 to 100,000 and at
  `Number.MAX_SAFE_INTEGER`; every zone maps back to itself or to its named main zone, in each of the three spellings; all US zones but
  `America/Adak` and every language Microsoft names for search campaigns exist
- `node autobuild/checks/tadb-checks.mjs tests …` (the six files), `changed`, `wire` and `scope` pass; the report has `Rule 14:`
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

- Operations (TADBS05 on). `WIRE_NOTES` (TADBS12).
