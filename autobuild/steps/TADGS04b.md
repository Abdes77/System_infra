# TADGS04b · The request frame, reading answers, errors, `accountOf`

## Outcome

Every request of the package leaves through one function that sets address, headers and the placeholder of the credential,
and every answer comes in through one that turns errors into `WireError`. `accountOf` reads back which account a
finished request touches; the server refuses to send a request whose account is not the tenant's, so it must see every one.

## Read

- autobuild/SPEC.md: "Words", Q41.604, Q41.606 to Q41.608
- docs/design/part-41.md, section 14.2: "Errors" (table and last paragraph); docs/research/advertising-wire-google.md: section 6 (it wins over the spec), section 4, OP13, OP14
- packages/ads-wire-google/src/wire.ts lines 1 to 90 and the last interface; src/ids.ts, src/gaql.ts (signatures)
- packages/egress/src/types.ts; packages/ads-wire-google/test/fixtures.ts and test/fixtures/errors/

## Owns

- packages/ads-wire-google/src/: request.ts, read.ts, refuse.ts, operation.ts, errors.ts, account-of.ts
- packages/ads-wire-google/test/: request.test.ts, read.test.ts, operation.test.ts, errors.test.ts, account-of.test.ts

## Interfaces

- `request.ts`: constants `ADS_HOST`, `DATA_HOST`, `API_VERSION` `'v26'`, `DATA_VERSION` `'v1'`, `BODY_BYTES` 262,144, `IMAGE_BODY_BYTES`
  6,291,456, `BIG_ANSWER_BYTES` 8,388,608.
  - `adsPost(ctx, path, body, options?)`: address `https://googleads.googleapis.com/v26/customers/<account><path>`, `path` such as
    `/googleAds:search` or `:createCustomerClient`. `options`: `account` (default `ctx.accountId`), `login` (`undefined`: `ctx.managerId`; null: no
    header), `manager: true` (login is `ctx.managerId ?? ctx.accountId`), `maxRequestBytes`, `maxResponseBytes`.
  - `search(ctx, query, options? & { pageToken? })`, `mutate(ctx, operations, options? & { partialFailure? })`, `accessibleCustomers()` (the
    only GET, no login header, no body), `dataPost(ctx, path, body)` (Data Manager, no login header).
  - Headers exactly `Authorization: Bearer {{secret:oauthAccessToken}}`, `Content-Type: application/json` (not on the GET),
    `login-customer-id`; `secrets: ['oauthAccessToken']`. Accounts pass `digits`. The body is `JSON.stringify`; its size is measured
    in UTF-8 bytes, over the limit (`BODY_BYTES` or `maxRequestBytes`) a `TypeError`. An absent limit member is left out.
- `read.ts`: `type JsonObject = Record<string, unknown>`, `class Unreadable extends Error`, `parseJson(bytes): JsonObject | null` (UTF-8, null for
  anything else), and readers that throw `Unreadable` with the member's name: `objectAt`, `listAt` (absent: `[]`), `textAt`, `digitsAt`,
  `optObject`, `optText` (null), `numberAt(o, key)` (number or numeric text; absent: throws), `numberOr0(o, key)` (absent: 0; never for a cost), `flagAt` (absent: false).
  They read own members only.
- `refuse.ts`: `interface Refusal { code: string; field: string | null; message: string }`, `refusal(code, field, message)`,
  `refusalRequest(ctx, manager?: boolean)` (the read of Q41.606), `refusalError(r): WireError`.
- `operation.ts`: `operation<I, O>(parts)` as described under Q41.606: parts `effect`, `manager?`, `check?(ctx, input)`, `refuse?(ctx, input)`,
  `build(ctx, input)`, `read(ctx, input, json)`, `onError?(ctx, input, error, json)`. `parse` runs `check` and `refuse` again, then: status not
  2xx → `errorOf`, then `onError`; body not a JSON object → class `unknown`; anything thrown → class `unknown`. It never throws.
- `errors.ts`: the table of Q41.607 as data (`ERROR_CLASSES`: rows of group or `*`, code or `*`, class; the first that fits); `errorOf(response)`;
  `unknownError(message)`; `failuresOf(partialFailureError: unknown): { index: number | null; error: WireError }[]` (index of the first field path
  element `operations` or `mutateOperations`); `cleanText(text, max)`. **One error decides** class, code, message, field and `retryAfterMs`
  together: the first that is not `invalid`, else the first. 
  Outcome: `unknown` for `transient` and `unknown`, else `not_applied`. Tokens cut out: `Bearer …`, `ya29.…`, `1//…`, any `access_token=…`.
- `account-of.ts`: `accountOf(request: WireRequest): string | null`, after Q41.608. It reads only the finished request: the address
  with `new URL`, the exact host and version, then every text anywhere in the JSON body, members' names included, that as a whole has
  the form `customers/<number>/…` or `customers/<number>`; one other number throws. `login-customer-id` is not the account.
  Data Manager: every destination's `operatingAccount.accountId`, at least one, all equal. Not `https`, another host, a port, a body
  that is no JSON object (an `Uint8Array` body is decoded), an address without account: throws.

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
  `mkdir -p .tmp; s=$(date +%s); pnpm verify > .tmp/TADGS04b.log 2>&1; echo "exit $? in $(( $(date +%s) - s )) s" >> .tmp/TADGS04b.log`
  and wait in calls of under ten minutes, printing only the log's last line. 1,000 to 1,400 s is normal here; raise no
  limit. Write into the report, as a line of its own: `Verify: exit 0 in <seconds> s`.
- At most three full runs, each alone in the container (no second run, browser or server beside it). Another run is due when one failed, or when code
  changed after it. If a run fails only on a test outside this package that passes when run alone, add the finding to `autobuild/FINDINGS.md` (id
  `TADG-F<n>`, file, test, how many runs, that it passes alone) and to the report, change neither the test nor a limit, and run again. If the third run
  also fails that way, stop: report `STATUS: BLOCKED` with the tests' names and results. `Verify: exit 0` is written only after a run that ended so.

## From earlier reviews

- Read the choices listed in `autobuild/reports/TADGS03b.md` (form of `code`, `message`, `field`; the GET has no `Content-Type`): the fixtures hold them.

## Done when

- Every fixture of `test/fixtures/errors/` gives its answer through `errorOf`
- `operation` is tested with a made-up operation: check, refusal, error, `onError`, unreadable, throwing `read`
- `accountOf` throws when any one id in a body with ten is exchanged, and does not for a landing address that holds `customers/5/x`
- No built request holds a credential, only the placeholder; no text of an input is in any `TypeError`
- `pnpm verify` ran to its end and the report has the line `Verify: exit 0 in <seconds> s`

## Out of scope

Any operation (from TADGS05 on).

- **Fixtures and test tools.** `test/fixtures/**` was written from Google's pages by another agent and is the specification of
  the shapes; `test/fixtures.ts`, `test/fields.ts` and `test/fixtures.test.ts` compare with it. Change one only when Google's page,
  the spec or the contract proves it wrong, never to compare less: correct it, say so in a fixture's `note` with page and date,
  and list its full path from the repository root (`packages/ads-wire-google/test/…`) under `Fixture corrections:` in the report
  (the gate refuses an unnamed change). Your own extra cases go into the unit test, not into new fixtures.

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
Compare the code with the fixtures, section 6 of the research document and the spec; those were compared with Google's pages already.
Open a page only for a fixture with `confirmed: false`, a listed fixture correction, or a point named here.

You are independent: you did not see this work. Judge from the spec, the fixtures and the diff before
you read the builder's report. Say for each point in the review report what you checked and what you found:
- can a request leave without the placeholder, with a credential in the clear, or to another host;
- can a request touch an account that `accountOf` does not name (nested members, arrays, another spelling, encoded
  slashes, upper case, a user or port in the address);
- is an answer that certainly changed nothing ever `unknown`, and, worse, one that may have changed something `not_applied`;
- can a hostile answer make `parse` throw or run long (deep nesting, `__proto__`, huge texts), or put a token in a message.
