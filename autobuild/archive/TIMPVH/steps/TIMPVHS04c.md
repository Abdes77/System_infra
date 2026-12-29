# TIMPVHS04c · Repairs: the platform's value beside what a tenant types

## Outcome

Nothing a tenant types changes how the platform's value is cleaned: not one character of it comes back in an answer, an error, a record or a scope, and no answer tells a right guess from a wrong one.
A hostile token answer no longer holds the thread. `packages/egress` stays as it is.

## Read

- autobuild/reviews/TIMPVHS04b-second-review.md (F1 to F5, the mutants); autobuild/reviews/TIMPVHS04c-design-check.md (why rules 1, 2, 4 and 6 read as they do); autobuild/reports/TIMPVHS04b.md, TIMPVHS05.md
- packages/server/src/connectors/registry.ts (`platformValues`, `platformSecretsIssue`, `clientSecretNames`, `namesGateValue`, the comment at `platformSecrets`)
- packages/server/src/connectors/call.ts (`cleanFormsOf`, `cleanOf`, `cleanData`, `secretsOf`, steps 5 and 7); oauth/flow.ts (`readByte`, `holds`, `cleanTokenAnswer`)
- packages/egress/src/request.ts (`nextHopUrl`, `scrubOf`, the cleaning of the answer), replace.ts: to understand, not to change
- packages/server/test/connectors/account.test.ts, from "the platform's values for the gate" to the end

## Background: where the value is given away

- The gate gets one map and cleans the answer, its errors and the record before call.ts sees them. The tenant's own secret `/P` overlaps the value `Planted...` after a slash. In a redirect the gate replaces `/P` and
  leaves the rest standing in the record. In an answer it replaces both as one stretch: `/of[secret]/items` for a right guess, `/of/[secret]/items` for a wrong one, and `response_bytes` differs too.
- **No pass of ours afterwards repairs that:** the difference is in what the gate hands back. Merging overlaps in the gate's redirect closes the record only; the width of the stretch still tells. Refusing a
  typed secret that overlaps the value tells the same by its refusal. So what a tenant types must not be in one map with the value.
- Our own cleaning has the same fault: `secretsOf` cleans `kept` (the client id and secret, typed), `cleanSecrets`, the caller's values and the platform's in **one** pass. Two passes over a list of forms are still not
  enough: a .NET vendor writes `+` as `\u002B`; the first pass misses `Planted/App\u002BKey`, the tenant's client id `P` cuts it, and after the JSON is read `[secret]lanted/App+Key-04b.Zz9` stands.
- **The platform's OAuth client secret is not reached.** It goes to the gate alone, as `oauthClientBasic`, in a map of its own (flow.ts at 91c18c6d15: `formPost`, 232 to 242; with `clientAuth: 'body'` and TikTok's exchange, 302, no
  secret at all), with `maxRedirects: 0` (217). Its answer is read by us and shown to nobody; with that client no value of the exchange is typed by a tenant. It is in no connection's box and no API call.
- **The client secret of `client: 'connection'`** is the tenant's own: harmless in itself. It is not in the map of an API call (`splitSecrets`, call.ts 545 to 550), and in a token request it stands alone. It meets the platform's
  value in two places: `kept` in the one pass of call.ts 552 to 554, and the values looked for in the joined scopes (flow.ts 592 to 619). Rules 3 and 5 separate both.
- Advertising sends `developerToken` or `clientId` beside the access token (`advertising/transport/secrets.ts`): nothing typed by a tenant. Not touched.

## Owns

- packages/server/src/connectors/registry.ts, call.ts; in oauth/flow.ts only `readByte`, `holds`, `cleanTokenAnswer` and their constants
- packages/server/test/connectors/account.test.ts; docs/DECISIONS.md: `- TIMPVHS04c: ...` (at the end of the TIMPVH section, not of the file); autobuild/reports/TIMPVHS04c.md

## Do not change

`packages/egress`, every other test, account-cases.ts, the rest of `oauth/`. A connector without `platformSecrets` keeps every byte of its answers and records. No case id goes, no assertion becomes weaker. If a repair seems to need the gate:
`STATUS: BLOCKED` with the evidence.

## Interfaces

**First the failing tests, before any repair.** The words of each failure go into the report under `Failed before:`. F1 runs through `callConnector` with a typed `token` beside `platformSecrets`, on today's code: (a) `in_path` with `maxRedirects: 1`,
the vendor answers 307 to the same path and a slash, then 404 naming it; token `/` and each first character; the call record. (b) The same without a redirect: the answers for a right and a wrong guess, and `response_bytes`.
(c) Client id `P`, an answer with `\u002B` for `+`.

1. **Definition.** `platformSecretsIssue` refuses, as its last check, a declared secret that is not one of `clientSecretNames(def)`: `stands beside the secret <name>, which a person types`. The map of the gate then holds platform values, the vendor's access token and
   what `deriveSecrets` makes of it. The comment at `platformSecrets` says why, and that a vendor that needs both a typed token and a value of ours needs a pass of its own in the gate first.
   **The access token is taken to be the vendor's own text. A vendor that lets its customer choose the text of an access token is the same case as a typed token: it gets no `platformSecrets` until the gate has that pass.** The comment says this too.
2. **The value.** `platformValues`: a value that is not 8 to 200 printable ASCII characters without a space or a backslash (after the trim), or whose first 4 characters stand a second time in it (case ignored; overlapping counts), is not `complete`: `oauth_not_configured`. Unless blank it stays among the values, so a token answer is still cleaned of it.
3. **Two passes.** The platform's values first, alone; then everything `cleanWith` cleans today, on the result. Every place that cleans uses both: answer, headers, record, detail, `read`, `body.read`, `raw`.
4. **The first pass finds the value character by character** (F5), with one regular expression made of our own value, in registry.ts or call.ts, in place of the list of forms and the small letters. Each character, in either case, is one of: itself with up to four
   backslashes before it; `%` with up to three `25` and its two hex digits; one to four backslashes and `u00xx`; `&#n;` or `&#xn;` with up to six zeros; for `& < > " '` also the XML name; for `+` also a space, and `%20` with up to three `25` (a query read as a form). **All platform values are in the one expression, the longest first**, so a value that begins or holds another is found whole. Every repetition has an upper bound. Everything of the value is escaped for the expression.
   With the values rule 2 allows, the slowest body found on a sketch took 0.45 s for 5 MB.
5. **Scopes** (`cleanTokenAnswer`). First every scope that repeats a platform value goes, and an `error` that repeats one; then the other values are looked for in the scopes that are left, joined anew. A client secret `read P` learns nothing about a scope that is the value.
6. **Step budget** (F2). `holds` counts its steps in `reach`. **The platform's values (rule 5, first) have a count of their own; the steps of all other values are counted apart. A typed value never adds to the count of a platform value**, else the end of the budget tells a right guess.
   Above 1,000,000 in either count the whole answer counts as repeating a value: every scope goes, also those already looked at, or `oauth_vendor_error`. Honest answers stay under 200,000.
7. **`%2B` for a space** (F3): in the loop of `readByte`, `if (code === byte || (byte === SPACE && code === PLUS)) end(pair + 2);`.

**Tests** (ordinary tests beside V03 to V06 and K13; titles start with the case id and a colon, as there):

- F1 after the repair: the definition of (a) is refused, also beside a client of the connection, and with the token under any name. The sequences run again with the typed text as `clientId`, then as `clientSecret`, of a connector with a client of its own: a right first character, the
  first nine, the last four, one in the middle, the whole value with a character before it, and wrong ones. With and without the redirect; the value used by the request or only repeated by the vendor; plain, `\u002B`, all `\u00xx`, percent in small hex. Answer, detail, `body.read`, `raw` and the call row (without
  id, time and duration) are **equal** for all guesses, and hold no 6 characters of the value. A client the vendor never made gets its token from a token
  address of the test's own, answered by the fixture's `other`.
- Rule 4: capitals, small hex, form, twice encoded, entities, a space for `+`; a second platform value that is the first 8 characters of the first, plain and with `\u002B`: nothing of the longer one stays; a value short of one character or with another one stays; 5 MB of the value's beginning, and of `\\u` and of `%75` against a value `uuuBuuCuuD...`, each under 1 s.
  Rule 2: V02 with `abc`, 7 characters, 201, an inner space, `é`, a `\`, `0` × 31 + `a`.
- Rule 5: scopes `read <value> write` with client secrets `read P` and `read Q`: the same scopes stay. Rule 6: the four hostile shapes of `cost-src.mjs` in the review (`a` × 4,096 against 3 and 6 values of 2,047; `+a` × 2,048 against `a ` × 1,023; `%25` × 1,365 against `%` × 682) under 200 ms, no scopes; the three shapes that are there keep theirs.
  A scope of `~` × 2,600, a pad and the value's first character repeated, with a client secret `~` × n + `x` chosen so that the other values end one step under the line: the same scopes as with another character in its place.
- Rule 7: `['read', 'ab%2Bc1234']` with `ab c1234` leaves nothing.
- Mutants of the review that lived: `'{\t{sec\tret:appKey}}'` in `NAMING`; `abc/ef7+` and `abc/ef7%20` with the 7-character secret; `%252541` for `A`. Not reachable, one line in the report: the second `platformOf`, the order of own and platform values.

**V tests that change shape, because rule 1 refuses `fixed()` as it is:** `fixed()` gets `secrets: []` and operations without a bearer; V01's derived value and V02's second value move to a shape rule 1 allows. V03 accepts `titan({ oauth: platform, secrets: [] })` and
`titan({ oauth: undefined, secrets: [] })` in place of those with typed names. V05's own secret with a placeholder in it is tested as the client secret (the vendor reads it out of the `Basic` header) and as an access token the vendor gives (it goes out as that text), and
with a typed token on a connector without platform values. V06 keeps its typed token. The report lists each changed test with what it asserted before and where that stands now.

## Gate note

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

- **One full `pnpm verify`, last and alone**, in the background (`pg_ctlcluster 16 main start` first). It took 47 minutes in S02 and S03: set the command's own time limit well above that, and wait for
  its end. Then `cp .tmp/verify/vitest.json .tmp/timpvh-verify-TIMPVHS04c.json`, and only after exit 0 the line `Verify: exit 0` (exactly, alone) in
  `autobuild/reports/TIMPVHS04c.md`, seconds and test counts on the next line. The gate compares times: a file under `packages` changed
  after the run began means a new run.
- If a test outside this track fails, run its file alone; if it passes, run the full verify once more and name both runs. If it fails again:
  `STATUS: BLOCKED` with the evidence. Never change or skip it.
- **Reviewer:** never a full run. With a change, the step's tests and the three `--only` phases; the full run of the acceptance step closes.
- Type check of the tests (`pnpm typecheck` reads only `src`), from the repository root:
  ```
  printf '%s' '{"extends":"../tsconfig.base.json","compilerOptions":{"types":["node"]},"files":["../packages/server/test/connectors/account.test.ts"]}' > .tmp/timpvh-ts.json
  pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json
  ```
- No `.skip`, `.only`, `.todo`, `.fails`. No red state is committed: the failing tests are run before the repair, not kept. Leave no process running that you started.

## Done when

- `Failed before:` has the three failures of F1 on the old code; the same sequences now give equal answers and records for every guess
- F2 to F5 are repaired as above, each with its test; the reachable mutants have one
- all H, O, K, V and B cases pass; every test outside account.test.ts is unchanged
- the report lists the changed V tests; the type check above exits 0
- nothing under `packages/egress` changed; no migration, no contract, no screen
- `- TIMPVHS04c:` lines: no typed secret beside a platform value and why; the two passes; the form of a value; the step budget; the limits
- `Known limits:` in the report and in the comment: base64 and named entities other than the five, an entity without `;`, JSON three deep and a UTF-16 body are not found; the time of a call is not equal for every body; an access token whose text the customer chose (it is in the gate's map with the value); a vendor with a typed token and a value of ours needs the gate changed first
- the three phases and one full verify

## Review

By an agent that did not see the work (isolation). It tries to read the value one character at a time: through the client id, the client secret, the access token and a derived secret, a caller's `clean`, the step budget, scopes, errors, sizes and times; and it tries to let one pass cut what the other should find.

## Out of scope

`packages/egress`; ServiceTitan itself; encodings such as base64; connectors without platform values.
