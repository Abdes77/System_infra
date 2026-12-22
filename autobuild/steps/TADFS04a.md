# TADFS04a · Requests, JSON, errors, account

## Outcome

How a request is written, how an answer or error is read, and how the account is read back from a finished
request. Every operation stands on it; credentials pass through it.

## Read

- autobuild/steps/TADF-common.md (all of it)
- `node autobuild/steps/tadf-checks.mjs show 707 708 709 711 "Error codes"`
- packages/ads-wire-meta/src/{wire,constants,tables}.ts; one build and one error fixture of createCampaign
- `sed -n 20,40p` and `sed -n 280,345p packages/egress/src/request.ts` (limits, placeholders)
- `grep -n -A 6 "Requests that name only an object" docs/design/part-41.md`

## Owns

- src/{request,json,errors,account-of}.ts and their tests; test/broken.ts (a seeded maker of broken answers that later steps use)
- test/conformance.test.ts, test/conformance/{run,context}.ts: only to repair a mistake in the runner; the report says which

## Do not change

- `src/wire.ts`, `autobuild/steps/tadf-checks.mjs`, every other package

## Interfaces

Names are fixed, further helpers are free:

- `request.ts`: `getRequest(path, query, options?)`, `postRequest(path, query, body, options?)`; `digits(id)` returns an
  id of digits or throws `TypeError`; `actPath(accountId)`.
- `json.ts`: `readJson(bytes): unknown`; whole numbers beyond `Number.MAX_SAFE_INTEGER` come back as text with every
  digit. Node gives a reviver the source text as third parameter (`context.source`), but TypeScript's library here
  types `JSON.parse` with a two-parameter reviver: declare the signature once in `json.ts`
  (`JSON.parse as (text: string, reviver: (key: string, value: unknown, context: { source?: string }) => unknown) => unknown`).
- `errors.ts`: `readAnswer(response, read)` returns `WireAnswer<T>`: Meta's error first, else `read(json)`; whatever
  `read` throws becomes class `unknown`. Never throws. `refused(code, message)`: class `invalid`, `not_applied`.
  `needSuccess(json)` for point 4 of the common file's section 2.
- `account-of.ts`: `accountOf(request): string | null`, by point 6 there.

## Rules

Builder rule 14: this step holds generic code. One short search (installed packages, then npm) before you
write it; the only dependency allowed stays `@noble/hashes`; `Rule 14:` says what was searched and used.

## Tags

- `request-secrets:` both placeholders stand plainly, `secrets` names exactly them, no body or address holds `access_token`
- `request-encoding:` text with `&`, `#`, `/`, `{{secret:x}}`, line breaks and non-Latin letters stays inside its query part; an id that is not digits throws
- `account-of:` for the `build` fixtures of all 31 operations the answer of Q41.708 comes out; two ids throw; an id in query, nested JSON or percent-encoding is found
- `account-free-text:` `act_2024` and `contact_2024` in a name, text, link, cursor or search query change nothing
- `errors-order:` every row of the table in the settled order, 17, 80004 and 190 with `is_transient` true included, with outcome
- `errors-5xx:` status 500 with any code keeps the class and has outcome `unknown`
- `errors-retry:` minutes of the header to milliseconds, the greatest wins; the three fixed waits; a broken header gives null
- `errors-broken:` 5,000 broken answers never throw; `message` has at most 1,000 characters, no control character and no token
- `json-long-id:` a bare 17-digit number keeps every digit; decimals and short numbers stay numbers

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s04a` passes
- the report has an accepted `Verify:` line and the lines `Rule 14:`, `Copied files:`, `Fixture corrections:`, `Shared ground changed:`

## Out of scope

- Money and time (TADFS04b); any operation.

## For the reviewer

- Credentials: can any input place, remove or double a placeholder, or put a secret in a body, an error or an unlisted header? Write your own cases.
- `accountOf`: can an input make it name another account than the one Meta acts on, miss one, or throw on harmless text?
