# Review of TADFS04a

Four problems found and repaired, none of them reachable by an operation that exists today (no operation is built yet).

1. **Medium, `src/request.ts`.** `getRequest('/me/accounts', { fields: 'id,access_token' })` was written without complaint:
   Meta would have answered with the Page's own token. Q41.707: no request asks for `access_token`. A `fields` that holds
   `access_token` or `appsecret_proof` (text, list, inside brackets) now throws.
2. **Low, `src/request.ts`.** A member `access_token` inside an object of the query (`filtering`) was not refused, only in a
   body. Now both use the same check. A person's search words stay allowed.
3. **Medium, `src/account-of.ts`.** `fields` written as a JSON list (`getRequest` writes every list that way) hid
   `client_pages`, so the read of a business gave null instead of the business id. Text and list are now read alike.
4. **Low, `src/errors.ts`.** A secret of 32 hexadecimal characters joined to other text (`client_secret%3D<secret>`) stayed in
   the message. Such a run is now hidden anywhere in a word.

Each has a test that covers it, in `test/request.test.ts`, `test/account-of.test.ts` and `test/errors.test.ts`.

Known and left as it is:
- A short token or secret (under 32 characters) in a message, without `EAA` and without its plain name and `=` or `:`
  beside it, cannot be told from a word, for example `Bearer abcdefg12345`. The builder's report says so too.
- `accountOf` ignores a value under `account_id` that is not wholly an id (`act_1 x`): settled in the common file, 2.6.
- JSON held as text inside a body is not searched for an account or a credential: it cannot be told from a person's text, and
  the fixtures send objects.

Checked without a finding:
- the class table against the research's "Error codes", its order, outcomes, fixed waits and minutes;
- placeholders: own cases in query, body, path, id and repeat key; the gate puts values only into address and headers;
- `readAnswer` on missing members, deep JSON and messages of 900,000 characters; long numbers in both directions;
- the tests against each tag; no fixture, frozen contract file or `src/wire.ts` was changed by the step.

Commands, all after the last change of code:
- `pnpm test packages/ads-wire-meta`: 786 passed
- `tadf-checks.mjs` `cases s04a`, `drift TADFS04a`, `scope TADFS04a`, `package`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok
- The full `pnpm verify` was not run: the common file excludes it for a reviewer who changed nothing outside the package.

Copied files: none

Fixture corrections: none

Shared ground changed: `src/request.ts` (1, 2), `src/account-of.ts` (3), `src/errors.ts` (4), with the faults and tests above
