STATUS: DONE

# TADFS04a: Requests, JSON, errors, account

Four modules in `packages/ads-wire-meta/src/`: `request.ts`, `json.ts`, `errors.ts`, `account-of.ts`, each with its test
file; `test/broken.ts` (seeded broken answers, `brokenAnswers(seed, count, samples)`) and `test/fixture-files.ts` (reads the
fixtures of one kind). No operation is built, so `open.json` and `src/registry.ts` are unchanged. The conformance runner was
not touched.

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s04a` -> `tadf-checks cases s04a: ok` (every tag has a passed test; 783 tests of
  the package pass)
- The full verify ran once, after the last change of code: `Test Files 1412 passed | 26 skipped`, `Tests 51524 passed | 46
  skipped`, `verify: ok in 1451.0 s`, `TADF-EXIT 0`. The line:

Verify: exit 0

- The lines `Rule 14:`, `Copied files:`, `Fixture corrections:` and `Shared ground changed:` are below.
- Also run: `tadf-checks.mjs drift TADFS04a`, `scope TADFS04a` and `package` -> `ok`; the new test files through `tsc`
  (the package's own typecheck covers `src` only) -> no error.

Beyond the tags, the tests also prove this against the fixtures:
- all `build` fixtures, taken apart and written again by `getRequest` and `postRequest`, come out character for character;
- all `error` fixtures that hold an error of Meta and expect a `WireError` come out of `readAnswer` whole.

Rule 14: searched the installed packages (`json5`, `jsonparse`, `json-parse-even-better-errors`: none keeps long numbers) and
npm for JSON with long whole numbers: `lossless-json` 4.3.4, `json-with-bigint` 3.5.14, `json-bigint` 1.0.0, all MIT. None
used: the only dependency allowed is `@noble/hashes`, and Node 22 does it itself (the source text in the reviver of
`JSON.parse`, and `JSON.rawJSON` for a number without quotes). Percent-encoding and addresses are the engine's
`encodeURIComponent` and `URL`. The table of Meta's codes is specific to this wire.

Copied files: none. The small random generator in `test/broken.ts` is the well-known mulberry32, written out by hand.

Fixture corrections: none

Shared ground changed: none (the four modules are this step's own)

Deviations: none from the brief. Choices where the documents are silent (all but the last two are in `docs/DECISIONS.md`):
- No readable code: `http_<status>`; with 5xx `transient`, else `unknown`. A status outside 200 to 299 is never a success.
- A code in no row is `invalid` only with a status 4xx. With status 500 a listed code keeps its class; an unlisted one is
  `unknown`.
- `field` is the first field Meta blames, nested names joined with a dot.
- Credentials in a message are recognised by shape and become `[secret]`; every unbroken word of 50 or more characters does
  too. A short token without its name beside it, that looks like an ordinary word, cannot be recognised.
- `accountOf` throws when the body is no JSON. In a query it reads JSON too, but not under `q`, `name`, `after`, `before`.
- `access_token` and `appsecret_proof` throw as members of a query or body. Inside a person's text they stay.
- The header's wait goes before the fixed waits, also when it is shorter, as Q41.709 says ("else").
- Control characters are removed, not replaced by a space, as the contract says.

For the build steps:
- A path starts with a slash and has no version: `getRequest('/me/adaccounts', ...)`, `${actPath(id)}/ads`,
  `/${digits(id)}/leads`. A query takes text, whole numbers, and lists or objects (sent as JSON); null and undefined
  are left out.
- `repeatKey` that is present but undefined throws, so a create cannot lose its key without notice.
- Inside `read`: `member(json, 'id')` throws `id is missing`, which gives the message the fixtures want;
  `new AnswerError('list_truncated', '...')` gives an own code and text.

Skipped: none
