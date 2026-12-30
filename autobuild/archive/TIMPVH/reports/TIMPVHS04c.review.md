# Review of TIMPVHS04c

Four problems found, all fixed. None lets a tenant read the value through what it types today; three let a part of the value stand in an answer or a record, one is a hole beside rule 1.

1. **A shorter platform value cut a longer one (medium).** The gate cleans first and in one pass. With `Planted/` and `Planted/App+Key-04b.Zz9` in its map, an echo with `\u002B` came back as `[secret]App\u002BKey-04b.Zz9`, and our first pass could no longer find the rest. The step proved this case on `platformCleaner` alone, not behind the gate. Shown with the gate's own `redactSecrets`.
   Fix: `platformValues` is not complete when one value holds another (case ignored), so the call is `oauth_not_configured`. `packages/egress` stays as it is. This is stricter than rule 4 of the brief, which expects such a pair to work. Test: `V02: two values of which one holds the other ...`.
2. **A `#` in a value (medium).** The gate also looks for the part of a value before a `#`. For `Plan#ted/App+Key` the record of a redirect held `/of/{{secret:appKey}}%23ted%2fApp%2bKey/x`. Shown through `callConnector`.
   Fix: a value with `#` is refused like the other forms of rule 2. Test: `abcd#efgh` in the V02 form test.
3. **The last character of a value could stay (low).** A value that ends in `u`, `%` or `&` left `0075`, `25` or `amp;` behind `[secret]`, because the character itself was tried before its longer forms.
   Fix: the character itself is tried last. Test: `V01: a form that begins with its own character ...`.
4. **An old box (medium, not reachable today: no registered connector has `platformSecrets`).** Rule 1 refuses the definition, but a box sealed before a connector got platform values may still hold a typed secret, and that went into the gate's map beside the value.
   Fix: in `secretsOf` a connector with platform values hands on nothing of the box but the access token; anything else is only cleaned, in the second pass. Test: `V01: a typed secret a box still holds ...`.

Each fix was taken out again once and its test failed.

Also changed: the comment at `platformSecrets` and the limits line in `docs/DECISIONS.md` name one more form that is not found, a backslash written as `\u005c`. Two `- TIMPVHS04c (review):` lines added there.

## Left as it is

- A value that begins with `%` and then repeats one short piece to its end (`%252%2%2%2...`, 200 characters) takes about 10 s for a hostile 5 MB answer, before and after my change. No vendor's key looks like that and nobody but the vendor chooses it; ordinary values took under 0.2 s.
- V8 makes slower searches once a process has made many: the 5 MB bodies then took up to 0.9 s, not 0.14 s. The new test for problem 3 therefore stands after the test of the time.
- A value with a dot segment (`x/../y`) is still allowed; the gate may cut it as in problem 2. Read in the code, not run.

## Checked without a finding

- The two passes in answer, headers, record, detail, `read`, `body.read` and `raw`; `response_bytes` and the size limit of a detail do not depend on a typed text.
- Client id, client secret, `clean`, refresh token and derived secrets against the gate's map; an error of the gate.
- Scopes and errors: the platform's values first, the separate step counts, the cap of 4,096 characters of scope text, which keeps the count of a platform value far from its line.
- The changed V tests against the table of the builder's report: no assertion became weaker. No other test file, nothing under `packages/egress`, no frozen contract file changed. No file was copied, so `THIRD_PARTY.md` needs no row.

## Run

- `account.test.ts`: 66 passed. With all of `test/connectors`, `test/advertising`, the connectors, account-hosts and oauth isolation tests and `server-admin/test/connector-types`: 48 files, 2,187 tests passed.
- The type check of the test file, and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- No full `pnpm verify`, as the brief says for the reviewer. The builder's full run is older than these changes; the acceptance step's run covers them.
