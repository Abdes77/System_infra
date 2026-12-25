# TADGS05 · Accounts and targets

## Outcome

The first whole operations: which advertising accounts a sign-in reaches, one account, and the search for places and
interests. They prove the frame of TADGS04b, and the next steps copy their form.

## Read

- autobuild/SPEC.md: "Words", Q41.606, Q41.610, Q41.612; docs/research/advertising-wire-google.md: section 6 (it wins over the spec), the same three operations
- packages/ads-wire-google/src/wire.ts: `WireAccount`, `Page`, `Paged`, `findTargets`; src/operation.ts, src/request.ts
- packages/ads-wire-google/test/fixtures/{listAccounts,getAccount,findTargets}/

## Owns

- packages/ads-wire-google/src/accounts.ts, src/targets.ts; packages/ads-wire-google/test/accounts.test.ts, test/targets.test.ts

## Helpers that exist (from TADGS04a and TADGS04b): use them, write no second copy

- `src/operation.ts`: `operation<I, O>({ effect, manager?, check?, refuse?, build, read, onError? })` makes the
  `WireOperation`: `check` throws `TypeError`; `refuse` answers `Refusal { code, field, message } | null` and
  then `build` gives the harmless read of Q41.606 and `parse` the refusal (`invalid`, `not_applied`); `read`
  gets the JSON of a 2xx answer; `onError(ctx, input, error, json)` may replace an error (null: keep it);
  whatever `read` throws becomes class `unknown`, so `parse` never throws.
- `src/request.ts`: `search(ctx, query, { pageToken, maxResponseBytes, account, login, manager })`,
  `mutate(ctx, operations, { partialFailure })` (`googleAds:mutate`), `adsPost(ctx, path, body, options)`,
  `accessibleCustomers()`, `dataPost(ctx, path, body)`; `BIG_ANSWER_BYTES` 8,388,608, `IMAGE_BODY_BYTES`.
- `src/ids.ts`: `campaignId`, `readCampaignId` (`{ campaign, budget, letter }`), `letterOf`, `adGroupId`,
  `assetGroupId`, `readGroupId`, `adId`, `assetGroupAdId`, `readAdId`, `keywordId`, `readKeywordId`, `digits`,
  `resource(ctx, collection, id)`, `lastId(resourceName)`, `checkMarker`, `checkNamed(name, marker)`.
- A JSON file is imported `with { type: 'json' }`. `src/refuse.ts`: `refusal(code, field, message)`.
- `src/read.ts`: `objectAt`, `optObject`, `listAt`, `textAt`, `optText`, `digitsAt`, `numberAt` (absent: throws),
  `numberOr0`, `flagAt`.
- `src/errors.ts`: `errorOf`, `unknownError(message)`, `failuresOf(partialFailureError)` → `{ index, error }[]`.
- `src/gaql.ts`: `select({ fields, from, where, orderBy, limit })`, `quoted`, `contains`, `dayText`.
- `src/money.ts`: `toMicros`, `toMinor`, `toUnits`, `unitsToMinor`. `src/time.ts`: `checkDay`, `dayStart`,
  `dayEnd`, `daysBetween`, `localText`, `utcOf`. `src/cursor.ts`: `writeCursor(stage, token)`, `readCursor(text, stages)`.
- `test/fixtures.ts`: `fixturesOf(operation)`, `expectRequest(request, fixture)`, `responseOf(fixture)`;
  `test/fields.ts`: `unknownNames(request)`. A test that reads files starts with `// @vitest-environment node`.

## Interfaces

- Each operation is a constant with the contract's type: `export const listAccounts: WireOperations['listAccounts'] = operation({ … })`.
  Later steps do the same.
- `accounts.ts`: `getAccount`, `listAccounts`, and for TADGS14 `accountOfClient(row: JsonObject, managerId: string): WireAccount`.
  - `usable` only for status `ENABLED` and `manager` false; `payable` null; `cap` null; `name` is the descriptive name, or the
    account id when Google gives none; `getAccount.managerId` is `ctx.managerId`. No row: class `unknown`.
  - `listAccounts`, one request per call. Cursor null: `accessibleCustomers()`, answer: no item, `nextCursor` stage `account` with the
    ids (null when there are none). Stage `account`, token = the ids left: `FROM customer` on the first id, with that id as
    account **and** login; a client is the item (`managerId` null); a manager goes to stage `clients`. Stage `clients`, token
    `<manager>:<last id or 0>:<ids left>`: `FROM customer_client WHERE customer_client.manager = FALSE` on the manager, pages of 500 by id;
    a full page stays, else the next id. After the last id `nextCursor` is null.
  - In both later stages an error of class `permission` or `notFound` gives no item and goes on (`onError`); others are given.
  - Every id from a token passes `digits`. An account reached twice is listed twice; that is the caller's (say so in the report
    for `WIRE_NOTES`).
- `targets.ts`: `findTargets`. `place`: `geo_target_constant` with `name` containing the query, status `ENABLED`, `country_code` when given (two
  capital letters), `LIMIT 25`, id = the number, label = the canonical name. `interest`: `user_interest`, label = the name. Another facet:
  refusal `not_supported`. The query trimmed is 1 to 80 characters, else `TypeError`.
- For every operation: each `build*` fixture through `expectRequest`, each `answer*` and `error*` fixture
  through `parse` with `toEqual`; `unknownNames` is empty for every built request.
- **Fixtures and test tools.** `test/fixtures/**` was written from Google's pages by another agent and is the specification of
  the shapes; `test/fixtures.ts`, `test/fields.ts` and `test/fixtures.test.ts` compare with it. Change one only when Google's page,
  the spec or the contract proves it wrong, never to compare less: correct it, say so in a fixture's `note` with page and date,
  and list its full path from the repository root (`packages/ads-wire-google/test/…`) under `Fixture corrections:` in the report
  (the gate refuses an unnamed change). Your own extra cases go into the unit test, not into new fixtures.

## Rules of this track

- No call to an advertising platform, no account, no key. Allowed is reading documentation:
  `developers.google.com`, `support.google.com`, Google's proto files on GitHub and the two public definition documents
  `https://googleads.googleapis.com/$discovery/rest?version=v26` and
  `https://datamanager.googleapis.com/$discovery/rest?version=v1` (curl; keep downloads in `.tmp/tadg/`).
- Every value in code, tests and fixtures is invented: accounts `1234567890` and `9876543210`, addresses
  at `example.com`, phones `+1 …555-01xx`. Never quote a value of an input in an error message.
- `src/wire.ts` is a fixed copy (`autobuild/CHAIN_E.md` difference 9). A mistake in the contract is no
  reason to change it: report `STATUS: BLOCKED` with the member and what is wrong.
- Change only what "Owns" names. Not `packages/ads`, another `packages/ads-*`, `packages/egress`,
  `packages/server`, `autobuild/**` (but your report), `docs/design/**`.
- The words deal, contact, company, companies (any case, as whole words) fail `pnpm check` in `src/**/*.ts`;
  such a vendor word stands in `src/vendor/words.json` and is read from there.
- Existing code first (builder rule 14). For anything generic (hash, phone number, time zone, base64) use the two
  dependencies or the language itself. For a request shape Google's page leaves open, look once at `google-ads-api` (MIT) or
  `@google-ads/datamanager` (Apache-2.0) for names; copy nothing, nothing from n8n, add no dependency. Say in the report
  what you looked at and used.
- A choice you had to make gets one line at the end of `docs/DECISIONS.md` under
  `## Final build, track TADG` (add the heading at the end if it is missing): `- <step id>: …`.

## How to prove it

- First: `pg_ctlcluster 16 main start` (safe to repeat). `node_modules` and the databases are there; if not:
  `pnpm install --frozen-lockfile`, `pnpm db:setup`.
- While you work run only `pnpm test packages/ads-wire-google` and `pnpm exec biome check --write packages/ads-wire-google`.
- Known failure on a fresh or rebuilt test database: `packages/server/test/limits/import-start.test.ts`. Run it alone before
  verify; if it fails, run `pnpm test tools/seed/platform.test.ts` once, then verify. Never touch those files.
- Last, when no file will change any more, run the full verify in the background:
  `mkdir -p .tmp; s=$(date +%s); pnpm verify > .tmp/TADGS05.log 2>&1; echo "exit $? in $(( $(date +%s) - s )) s" >> .tmp/TADGS05.log`
  and wait in calls of under ten minutes, printing only the log's last line. 1,000 to 1,400 s is normal here; raise no
  limit. Write into the report, as a line of its own: `Verify: exit 0 in <seconds> s`.
- At most three full runs, each alone in the container (no second run, browser or server beside it). Another run is due when one failed, or when code
  changed after it. If a run fails only on a test outside this package that passes when run alone, add the finding to `autobuild/FINDINGS.md` (id
  `TADG-F<n>`, file, test, how many runs, that it passes alone) and to the report, change neither the test nor a limit, and run again. If the third run
  also fails that way, stop: report `STATUS: BLOCKED` with the tests' names and results. `Verify: exit 0` is written only after a run that ended so.

## From earlier reviews

- `read` and `onError` of an operation return a `WireAnswer`, not the bare value (`packages/ads-wire-google/src/operation.ts` as TADGS04b built it wins over this brief).
- `findTargets` for `interest` follows correction C6 of section 6 of `docs/research/advertising-wire-google.md` (it wins over this brief): it asks for 100, keeps those usable on Demand Gen and gives at most 25. The fixtures are written so.
- Left to your unit tests by TADGS03b (see "Choices the code must follow" in `autobuild/reports/TADGS03b.md`): more than 25 interests, several clients of one manager, answers the wire cannot read.
- `contains('')` is `'%%'` and finds everything: `findTargets` with an empty or blank search text answers an empty list through the harmless read, never a query for all.

## Done when

- The three folders of fixtures pass; a whole walk through two managers and two clients ends and names each client once per manager
- `accountOf` gives null for the first turn and the asked account for the others; `findTargets` names `ctx.accountId`
- Foreign, cut and changed cursors throw a `TypeError`
- `pnpm verify` ran to its end and the report has the line `Verify: exit 0 in <seconds> s`

## Out of scope

Structure of an account (TADGS06); our manager's accounts (TADGS14).

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
Compare the code with the fixtures, section 6 of the research document and the spec; those were compared with Google's pages already.
Open a page only for a fixture with `confirmed: false`, a listed fixture correction, or a point named here.
Compare the code with fixtures and spec. Look for a turn that repeats for ever, an account that is lost when one
fails, a closed account shown as usable, and a login header that belongs to another customer.
