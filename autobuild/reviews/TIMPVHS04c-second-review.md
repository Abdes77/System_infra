# TIMPVHS04c, second independent review (isolation)

Read in the frozen copy `scratchpad/s04c-tree`. No suite, database, server, type check or verify was run. Every run is a pure node script in `scratchpad/s04c-second/`. The code under test is the committed one, cut by line and not rewritten: `reg-cut.ts` = `registry.ts` 188-270 (`cleanable`, `platformValues`, `characterForms`, `platformCleaner`); `flow-cut.ts` = `oauth/flow.ts` 213-216, 229-235, 297-299, 539-701 (`holds`, `scopesWithout`, `cleanTokenAnswer`; `oauthOf` is a stub that returns `def.oauth`); `split-cut.ts` = `registry.ts` 150-186. `callConnector` and the gate were not run (they need the database and sockets): what I say about them is from reading, and marked so.

## Verdict

**SOUND.** I found no path on which a text a tenant types reaches the gate's map or the first pass, none where one pass cuts what the other should find, and no answer, record, scope or step count that tells a right guess from a wrong one. Four low findings remain; none breaks the outcome for a value of the kind a vendor really gives (a random key of letters, digits and `+ / = - _ .`). F1 is a claim in the code and the brief that is not true as written.

## Findings, worst first

### F1. Low: "8 to 200 printable characters, first 4 not repeated" does not bound the time. Values the rule allows hold the thread 17 to 36 s for 5 MB

- **Where.** `packages/server/src/connectors/registry.ts:194-198` (`cleanable`), `:237-253` (`characterForms`), comment `:189-193` and `:234-235` ("the search stays quick on a hostile answer"); test `packages/server/test/connectors/account.test.ts:1408-1427`.
- **How.** The rule looks at the value's plain text. But a value may itself hold an encoded form of its own first character: `A%41%41%41...`. Its first 4 characters (`A%41`) stand once, so it is `cleanable`. In a body of `%41%41%41...` every third place is a start (`%41` is a form of `A`), and each start runs through the whole value before it fails at the end. The same with `%` + `%25...`, `&` + `&amp;...`, `+` + `%20...`.
- **Ran** `node t3.mjs` (real `platformCleaner`; 256 KiB measured, the time is linear in the size: 128 KiB takes half):
  ```
  A + %41 x65 + Z!Z!     cleanable true len 200   256 KiB    957 ms  => 5 MB about 19.1 s
  % + %25 x65 + Z!Z!     cleanable true len 200   256 KiB   1793 ms  => 5 MB about 35.9 s
  & + &amp; x39 + Z!Z    cleanable true len 199   256 KiB    885 ms  => 5 MB about 17.7 s
  + + %20 x66 + Z        cleanable true len 200   256 KiB    924 ms  => 5 MB about 18.5 s
  + + %2B x66 + Z        cleanable true len 200   256 KiB    851 ms  => 5 MB about 17.0 s
  ```
  `t2.mjs` on the full 5 MB: the first 18,807 ms, the second stopped after 20 s.
- **What the attacker needs.** The platform's own value must have that shape (a `%` or `&` in it, followed by the code of its first character, many times), and the tenant must know the shape. No vendor key looks like that. So this is not an attack on a real deployment; it is the guarantee that is wrong.
- **Honest keys, for scale** (`node t4.mjs`, `t5.mjs`, random base64 keys, 5 MB): 23 to 64 characters at most 197 ms; 100 to 200 characters 3 to 5 times slower per byte (cause not established; the jump is between 64 and 100). The slowest honest case found: a 200-character key against a body of four backslashes and its first character, **930 ms**: under the 1 s line with little room on this machine.
- **Smallest repair.** `cleanable` also refuses `%` and `&` in a value (one character class: `[\x21-\x24\x27-\x5B\x5D-\x7E]`). Reasoned, not run: without them no encoded form of a character can be matched by the value's own plain text, so deep starts need the plain beginning to repeat, which the rule already refuses. A lower upper bound (100) would also keep the honest worst case well under 1 s. Add `A%41%41...` (refused) to V02 and one such shape to the time test.

### F2. Low: `response_bytes` gives the length of the value when the vendor writes it in a form only the first pass knows

- **Where.** `packages/server/src/connectors/call.ts:702` (`responseBytes: received.body.byteLength`: the gate's answer, before the two passes).
- **How (reasoned from the code, arithmetic run).** The gate cleans plain, percent and JSON forms (`request.ts:115-127`). An echo as `\u002B`, small hex, entities and so on reaches us whole and is cleaned by the first pass. The tenant sees the cleaned body (with `[secret]`, 8 characters) and, in `connections.calls`, the size before cleaning. The difference is the length of the echoed form.
- **Ran** `node t7.mjs`: `response_bytes 52 | body shown 32 {"error":"unknown key [secret]"} | length of the echoed form = 28 (value 23 + 5 for the escape)`. With all characters as `\u00xx` it is exactly 6 × the length.
- **What it gives.** The length of the value (and how many of its characters the vendor escapes), not a character of it; the same for every guess, so it is no oracle. Needs a vendor that repeats the value in such a form.
- **Smallest repair.** With platform values, count the bytes after the first pass (`ours`) only; without them `received.body.byteLength` as today, so a connector without `platformSecrets` keeps its record.

### F3. Low (a rule missing in the comment): a typed text straight before the placeholder lets the vendor's decoding eat the start of the value, and the rest comes back uncleaned

- **Where.** Comment at `registry.ts:349-355` (the rules for `build`); nothing in `call.ts` checks it.
- **How.** The comment forbids joining two typed texts and decoding one, but not a typed text directly before `{{secret:<name>}}` in a URL. With an input `%` and a value that begins with two hex digits (every hex key; about one base64 key in eight), the request path is `/copy/%50f3a9...`; a vendor that decodes the path and names it answers `Pf3a9...`. Neither the gate nor the first pass finds a value whose first two characters are gone.
- **Ran** `node t9.mjs` (a model: the gate's raw replace and `new URL`, a vendor that decodes, the gate's four forms, then the real `platformCleaner`): `sent /copy/%50f3a9c1d2e4b6a7988f | answer after gate forms and first pass: {"error":"no route /copy/Pf3a9c1d2e4b6a7988f"}`: 18 of 20 characters stand.
- **What the attacker needs.** A connector whose `build` writes a setting or an input directly before a platform placeholder in the path or query, with no fixed character between. No connector has `platformSecrets` yet; the test operations do not do it. Not new in this step (true since 04b), but the comment's list reads as complete.
- **Smallest repair.** One sentence in the comment ("never a text of settings or input directly before or after a placeholder of a platform value"), and in `callConnector`, for a connector with `platformSecrets`, refuse a built URL that matches `%[0-9A-Fa-f]?\{\{secret:` as `invalid_input`.

### F4. Low: two platform values that overlap end to start are not "found whole"

- **Where.** `registry.ts:262-270`; comment `:258`.
- **How.** The expression takes the leftmost match, then the longest at that place. Longest-first settles "begins" and "holds". If one value ends as the other begins and a text holds them overlapped, the left one is replaced and the rest of the right one stands.
- **Ran** `node t1.mjs`, values `XYZ12345678` and `abcdXYZ1`: `abcdXYZ12345678` gives `[secret]2345678`.
- **What the attacker needs.** A text where the two stand overlapped. An honest vendor never writes that. A tenant would have to know one value completely and place its beginning directly before an echo of the other, in a form the gate does not clean first (the gate merges overlaps). Far-fetched; the comment should say "begins or holds", which it does, and not promise more.
- **Smallest repair.** None needed in code; or refuse at `platformValues` two values where an end of one is a beginning of the other.

## Tests: wrong versions they would not catch

Read, not run.

- **The detail of an error, cleaned after parsing by the second pass only** (`call.ts:705` with `cleanOf` in place of `cleanWith`). The only form that needs the first pass after parsing (`hidden`, `account.test.ts:1306`) is tried on a 200 answer (`output`, `data`), never on a 400. Add one 404 with `hidden` and assert `detail`.
- **A slower first pass for values with `%` or `&`** (F1): the time test uses the `u` shape and the test key only.
- **`\\{1,4}` as `\\{1,3}`**: no echo has four backslashes (`JSON in JSON` has three). Harmless, more than asked.
- **`response_bytes` after or before cleaning**: no test fixes which; the rows are only compared between guesses (F2).

Changed V tests against `scratchpad/s05-tree`: I compared V01 (derived value), V03, V05 (own secret with a placeholder) and V06 assertion by assertion. Each old assertion stands again: V01's `secretNames` now `['appKey', 'more', 'oauthAccessToken']`; V05's three `Bearer {{secret:appKey}}` requests and "the vendor saw no secret" for the vendor-given token and for the typed token on a connector without platform values, plus the client secret; V06 unchanged but for `typed()`. Nothing lost.

## What I tried that held

**1. Reading the value through what a tenant types.**

- *The gate's map* (read): `call.ts:551-556` is `{ ...derived, ...own, ...platform }`; `own` is what `splitSecrets` leaves, the client's two names go to `kept` (`node t7.mjs`). The gate looks only for values a request named (`request.ts:559`, `:645`), so even a value left in an old box under a name the definition no longer declares is not looked for. Settings, input, account host and `c.clean` are in no map.
- *The first pass* (read): `platformCleaner(Object.values(platform))` from the environment only (`call.ts:558`); `cleanWith` is always `others(ours(text))` (`:561`). Every cleaning goes through it: headers and body (`:238-245`), record host and path on all four record paths (`:615`, before the cut to 500 characters at `:408`), detail (`:705`), `read` output (`:725`), `body.read` (`:741`), `raw` (`:732`, the cleaned `res.body`). Gate errors return a code only; no message, no log.
- *Refresh and revoke* (read): token requests carry no platform value (`flow.ts:260-284`), `maxRedirects: 0`; both token answers pass `cleanTokenAnswer` (`callback.ts:350`, `refresh.ts:260`).
- *Scopes and errors* (`node t6.mjs`, real `cleanTokenAnswer`): `read P` and `read Q` both leave `["read","write"]`; the value twice percent-encoded goes; an error that is or holds the value becomes `oauth_vendor_error`. A value in other case stays (the stated limit).
- *Sizes*: `response_bytes` is the gate's, the same for every guess (but see F2).

**2. The expression** (`node t1.mjs`). Signs with a meaning in an expression (`a.b*c?d[e]f(g)h{1}|^$`, `$&$1`, `-]^[`, `{{secret:x}}`) are found as themselves and nothing else; `replace` starts at 0 on every call (two calls in a row both clean); values are ASCII, so no surrogate question; the body is searched as single bytes. Found: capitals, small hex, percent up to four times, `\u00xx`, entities, a space and `%20` for `+`. Not found, all within the stated limits or plainly other encodings: percent five times, JSON three deep, an entity without `;`, `&plus;`, `\x2b`, `%u002B`, `=2B`, a no-break space for `+`, a zero-width character or a line fold inside, base64, hex, UTF-16. One character less or another one: untouched. Honest answers: a match needs all 8 or more characters; the widest reading is a space for `+` and either case.

**3. The definition check** (read). `platformSecretsIssue` (`registry.ts:469-472`) refuses every declared name that is not `clientId`/`clientSecret` of `client: 'connection'`; with the platform's client or no OAuth, any name. `connectionClientIssue` forbids the platform's variables beside it. `deriveSecrets` gets only `own` (the access token), and its `clientId`/`clientSecret`/OAuth names are dropped again (`call.ts:555`). The registry is written only at `registry.ts:438`.

**4. The step budget** (`node t6.mjs`). Two `Sought`, two counts (`flow.ts:686-687`, `:699`). The four hostile shapes: no scopes, also not `keepme` before and `last` after them, 11 to 36 ms. Cheap scopes first and the costly one last: `[]`. The design check's oracle: for client secrets of `~` × 300 to 450, a right and a wrong first character (and 20 right characters against a wrong one) keep the same number of scopes at every length, the line being at 413/414 for both. The platform's own count stays at 4,094 to 15,588 of 1,000,000 for the test key whatever the scope holds, so a tenant cannot use it up. The loop over `%25` in `readByte` is not counted, but one chain is walked once a round and chains do not share places (reasoned).

**5. Accepted limits, measured.** Time for a right against a wrong guess (`node t8.mjs`, 5 MB of the guess with four backslashes before each character): character 1: 115 against 16 ms; character 2: 127/72; character 3: 151/88; from character 6 on 15 to 30 ms apart. That is more than the 23 ms the design check names for the first three characters, the same after. It stays inside "the time of a call is not equal for every body"; I do not count it as a finding, but the sentence in `Known limits:` could name the size (about 0.1 s on 5 MB).

## Not done

No test, type check or lint. `callConnector`, the store and the gate were read, not run; F2's and F3's runs are models and say so.
