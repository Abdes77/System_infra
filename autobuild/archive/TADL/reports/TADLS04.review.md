# TADLS04: review

No changes needed.

## Checked

- **Addresses and the credential** (`restli.ts`, `request.ts`, `ids.ts`): read line by line. Every value is encoded in full, a plain
  segment, query name, record member or field must be a name of ours, and `.`, `..` and empty segments throw. The placeholder stands
  in the `Authorization` header only; a body with `{{secret:` throws, compared with the pattern of the gate
  (`packages/egress/src/request.ts`). No exception message quotes its input. Limits as in the brief.
- **`accountOf`**: read, and probed with 11 requests of my own (host in capitals and with a dot at the end, a leading zero, an
  organization in the path, a list encoded twice, an empty list, a JSON member written twice, others). No request that the operations
  of the research document describe can name one account and be read as another. The four rarities under "Known limits" are the exceptions found.
- **Errors**: the table of Q41.1008 row by row, 408 (question 22), empty bodies, bodies that are not JSON, `field`, `retry-after`,
  `quota` until midnight, cutting of texts, `parsing` and `createdId`. A 429 with "APPLICATION_AND_MEMBER DAY limit" is `quota`.
- **`nextStart`, `readJson`, amounts, names, days**: against contract section 4 and Q41.1022. No floating arithmetic.
- **Tests**: each "Done when" item has a test that asserts it; the fixture walk takes new fixtures without a change. No test, fixture
  or harness file of an earlier step changed. I did not repeat the builder's 15 deliberate breaks.
- **Licences and frozen files**: `test/random.ts` is our own function from `packages/stock`; no row in `THIRD_PARTY.md` is needed. No
  frozen contract file changed; `src/wire.ts` is the contract byte for byte.

## Commands run

- `node autobuild/steps/tadl-checks.mjs tests restli.test.ts errors.test.ts account-of.test.ts amounts.test.ts names.test.ts`: 324 passed, `tadl tests ok`
- `scope`, `contract`, `verified TADLS04` and `report TADLS04 "Fable owed:" "Rule 14:" "Verify: exit 0"`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- The full `pnpm verify` was not run (contract, section 1). No code changed after the builder's full run.

## Known limits, not changed

None is reachable through `restRequest` with ids that went through `bareId` or `urn`, or shown on a LinkedIn page. Low, for the second look:

- `accountOf`: `/rest/adAccounts/urn:li:organization:5` counts as "no account" and does not throw, so with `?account=1` it gives `1`.
- `accountOf`: a JSON body that writes one member twice is read by its last value (`JSON.parse`). `JSON.stringify` never writes such a body.
- `accountOf`: `api.linkedin.com.` (dot at the end) and `/rest/AdAccounts/1` (another case) give null.
- `accountOf`: an account under another query name, such as `accounts[0]` or inside `search`, is not read; Q41.1009 names only three members.
- A 408 that names `BILLING_HOLD` is `billing` with `not_applied`, as the brief orders the rows, although after a timeout the change
  may have happened. The builder's report says so too.
- A control character between two words is removed without a blank, as the contract says; a 401 text broken inside "not authorized"
  would then be `auth`, not `permission`.
- `value('')` inside `list` gives `List(,a)`. Operations should refuse an empty text before they build a list.
- A name whose first visible character is itself longer than the room (over 190 bytes of combining signs) is cut to its marker alone.
