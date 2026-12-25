# TIMPVHS04c, design check before the build

Read in the frozen copy `scratchpad/s05-tree`. No suite, database or server was run. Every run is a pure node script in `scratchpad/s04c-check/`. The gate is its own code (`gate-cut.ts`, cut by line from `request.ts`; all 11 functions compared, equal to the frozen tree). `holds` is the committed one (`holds-src.ts`, compared, equal to `flow.ts`) with the brief's count added. The first pass is the sketch's expression, copied unchanged (`finder.mjs`). `callConnector` itself was not run: its two passes and `cleanTokenAnswer` are models of the brief's rules.

## Verdict

The main idea holds: with nothing typed in the gate's map and the value cleaned first, by character, a typed text no longer cuts or widens it (5,975 typed texts, 9 forms, two values: no difference, nothing left standing). **Six things in the brief do not hold as written.** Two give the value away under a condition on the vendor (1, 2), one leaves most of a value standing (3), one form is missed (4), one claim about time is true for the test key only (5), one test cannot pass as worded (6).

## Findings, worst first

### 1. Rule 6: one step count for the platform's value and for typed values is a new oracle (introduced by this repair)

- **How.** "Together for one answer" puts the steps of the platform pass (rule 5, first) and of the client secret in one count of 1,000,000. The steps of the platform pass grow by one for every place where the scope text continues the value. A tenant with a client of its own (`client: 'connection'`, the case rule 1 allows) sets a client secret of `~` × 413 and a scope of `~` × 2,600, a pad, and its guess repeated. The secret brings the count to just under the line; a right next character pushes it over. It sees one bit a sign-in: scopes stored, or none.
- **Run.** `node budget-oracle.mjs`: `read: "Planted/App+Key-04b." | the value begins: Planted/App+Key-04b. | sign-ins: 7008` (20 of 23 characters; then the repeats get too few). A second value: 16 of 20 in 5,640. `node budget-oracle.mjs 'Planted/App+Key-04b.Zz9' apart` (two counts): `read: ""`.
- **Needs.** A vendor that accepts a client secret its customer chose (about 410 characters) and returns a scope name the customer gave its client (up to 4,096 characters, no limit in `checkTokens` or the table). Each try needs a new token answer.
- **Also.** "No scopes" must mean all of them. If `holds` only answers "repeats" from the moment the count is used up, the scopes before that moment stay, and their number reads the count out.
- **Change rule 6 to:** "`holds` counts its steps in `reach`. **The platform's values (rule 5, first) have a count of their own; the steps of all other values are counted apart. A typed value never adds to the count of a platform value.** Above 1,000,000 in either count the whole answer counts as repeating a value: **every scope goes, also those already looked at**, or `oauth_vendor_error`."
- **Add to the tests of rule 6:** "A scope of `~` × 2,600, a pad and the value's first character repeated, with a client secret `~` × n + `x` chosen so that the other values end one step under the line: the same scopes as with another character in its place."

### 2. Rule 1: the access token still shares the gate's map with the value, and `tokenOk` takes any text

- **How.** After rule 1 the map is `{ ...derived, ...own, ...platform }` (`call.ts:550`) with `own` = the access token. `tokenOk` (`flow.ts:401`) takes any text without control characters, `/P` too. An access token that is `/` and a guess is the review's F1 unchanged, and no pass of ours comes before the gate.
- **Run.** `node gate-token.mjs` (the gate, then the first pass by character):
  ```
  /P   answer   "no route /of[secret]/items"   bytes 38
       redirect record "/of{{secret:oauthAccessToken}}lanted-App+Key-04b.Zz9/items/"
  /Q   answer   "no route /of/[secret]/items"  bytes 39
       redirect record "/of/{{secret:appKey}}/items/"
  ```
- **Needs.** A vendor whose token answer holds a text its customer chose (a token the customer names, or a token address the customer's account answers). A long token the vendor made is not enough: the whole token must stand beside the value in an answer.
- **Not repairable in this step** (a least length does not help: the token can be the answer's own words before the value, then the guess). It must be said, not assumed.
- **Change in rule 1** "The map of the gate then holds platform values, the vendor's access token and what `deriveSecrets` makes of it." **to:** "... **The access token is taken to be the vendor's own text. A vendor that lets its customer choose the text of an access token is the same case as a typed token: it gets no `platformSecrets` until the gate has the pass of its own.** The comment at `platformSecrets` says both."
- **Add to `Known limits:`** "an access token whose text the customer chose (it is in the gate's map with the value)". **Add to `## Review`:** "through the access token and a derived secret too".

### 3. Rule 4: with two platform values, one that begins another leaves the rest of the longer one standing

- **How.** "One regular expression made of our own value": the sketch joins the values in the order of the map, and an alternation takes the first that fits, not the longest. Today's cleaning (merge) leaves nothing in the plain form.
- **Run.** `node first-pass.mjs`, part A, `appId` = the first 8 characters of `appKey`:
  ```
  first pass:  key [secret]App+Key-04b.Zz9 id [secret]     | today (merge): key [secret] id [secret]
  longest first: key [secret] id [secret]; with \u002B: key [secret]
  ```
- **Add to rule 4:** "**All platform values are in the one expression, the longest first**, so a value that begins or holds another is found whole."
- **Add to the tests of rule 4:** "a second platform value that is the first 8 characters of the first: plain and with `\u002B`, nothing of the longer one stays."

### 4. Rule 4: a `+` of the value comes back as a space, and is not found

- **How.** The gate writes the value into a query as it is (`?app_key=Planted/App+Key-04b.Zz9`). A server that reads the query as a form (PHP, Java, .NET, Python all do) gets a space for the `+`, and names that in its error. Neither the gate's forms nor rule 4 know it. The test's own key has a `+`, as every base64 key may.
- **Run.** `node plus-space.mjs`: `pass one  {"error":"unknown app key Planted/App Key-04b.Zz9"}`; with a space allowed for `+`: `{"error":"unknown app key [secret]"}`.
- **Add to rule 4, in the list of what a character is:** "**for `+` also a space, and `%20` with up to three `25`**".
- **Add to the tests of rule 4:** "the value read from a query as a form (a space for `+`)".

### 5. Rules 2 and 4: "at most 0.3 s" is true for the test key only; values rule 2 allows hold the thread for seconds to minutes

- **Run.** `node timing2.mjs` (the first pass alone, each run stopped after 20 s):
  ```
  the test key, 5 MB of its beginning                 72 ms
  begins with four backslashes, 1 MB of \             18,954 ms
  begins with six backslashes, 1 MB of \              over 20,000 ms
  0 × 31 + a, 5 MB of 0                               688 ms
  a × 199 + b, 1 MB of a                              over 20,000 ms (49,604 ms: the last line of s04c-try/cut.mjs, not carried into the brief)
  ```
  The body is what the tenant keeps in its vendor account (5 MB with `body`, 1 MB without). The cause: up to five backslashes fit each `\` of the value, and every start is followed as far as the value's own beginning repeats.
- **With** no backslash and the first 4 characters not standing again: slowest body found 444 ms for 5 MB (`node timing4.mjs`). A rule on a stretch of 8 is not enough: 4,893 ms (`node timing3.mjs`).
- **Change rule 2 to:** "a value that is not 8 to 200 printable ASCII characters without a space **or a backslash, or whose first 4 characters stand a second time in it (case ignored),** is not `complete`".
- **Change the time test of rule 4 to:** "5 MB of the value's beginning, **of `\\\\u` and of `%75` against a value `uuuBuuCuuD...`**, each under 1 s". Rule 2's tests get `\` and `0` × 31 + `a`.

### 6. Rule 6's test: "the five shapes ... no scopes" cannot pass

- **Run.** `node steps.mjs`: the review's shapes 1 to 4 take 12.6, 25.2, 25.2 and 8.1 million steps, so with the count they give no scopes, in 16 to 40 ms. Shape 5 is the present test (2,048 scopes `a`, values of 8,000): 0 steps, all 2,048 scopes stay. The words in brackets describe shapes 1 and 2 only.
- **Change to:** "the **four hostile** shapes of `cost-src.mjs` in the review (`a` × 4,096 against 3 and 6 values of 2,047; `+a` × 2,048 against `a ` × 1,023; `%25` × 1,365 against `%` × 682) under 200 ms, no scopes; the three shapes that are there keep theirs".

## Asked, and held

- **Settings, input, `c.clean`, the client id and secret** (question 1). By trace: none is in the gate's map (`call.ts:545-550`; `splitSecrets` keeps the client's two), and all are in the second pass only. `node equal.mjs`: every stretch of 1 to 5 characters of the answer and every beginning and end of the value as the typed text, 9 forms (plain, `\u002B`, all `\u00xx`, `\/`, percent, small hex, twice encoded, entities, mixed), first pass, second pass, JSON read, both passes again, for two values of one shape: `runs 5975 | the two values seen differently 0 | six characters of a value stand 0`.
- **The value again in the second pass** (rule 3, "everything `cleanWith` cleans today" still holds it through `sentSecrets`): harmless, `first-pass.mjs` part C, 1 answer for 6 guesses with and without it. No sentence needed.
- **Times of the first pass for a right and a wrong guess** (`node timing.mjs`): up to 23 ms apart on 5 MB (character 2: 39.7 against 16.7 ms). The gate's replacer today is as far apart (48 against 12 ms). Not new, not zero. The time of the cleaning is in no `ms` field (`res.ms` is the gate's). One sentence for `Known limits:`: "the time of a call is not equal for every body".
- **The failing tests fail today.** (c): `first-pass.mjs` part D, client id `P` gives `[secret]lanted/App+Key-04b.Zz9`, `Q` gives `[secret]`. Rule 5: `node rule5-today.mjs`, `read P` gives `[]`, `read Q` gives `["read","write"]`. (a) and (b): the review's run, and `gate-token.mjs` shows the same lines of the gate. They prove the repair for a swapped order, one pass and a list of forms (each changes an answer where the vendor only repeats the value). Where the request itself sends the value the gate has cleaned it first, so only the "repeated by the vendor" half can fail.
- **Honest answers and the count**: at most 23,916 steps in the shapes tried (100 scope URLs, 6 values); the brief's 200,000 is safe.
- **Forms not found, beyond the two named limits** (`first-pass.mjs` part B): an entity without `;`, JSON three deep (7 backslashes), a UTF-16 body. Rare; they belong in `Known limits:` beside base64.

## Not done

No test, type check or lint. The oracle of finding 1 and the gate run of finding 2 use models of `cleanTokenAnswer` and of `callConnector`, not the functions themselves (they need the database).
