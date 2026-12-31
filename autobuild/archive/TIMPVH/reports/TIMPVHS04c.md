STATUS: DONE

Nothing a tenant types stands in one pass with the platform's value any more: not in the gate's map, not in our own cleaning, not in the step count of a token answer.

Verify: exit 0
2,686 s; 2,659 test files (34 skipped); 114,255 tests passed, 0 failed, 63 skipped (none of the skipped is this step's)

One full run, last and alone; its JSON is `.tmp/timpvh-verify-TIMPVHS04c.json`. No file under `packages` changed after it began.

## Failed before:

Run before any repair, in a temporary copy of `account.test.ts` (not kept), through `callConnector` with a typed `token` beside `platformSecrets`: `Tests 3 failed | 54 skipped (57)`.

- (a) redirect, tokens `/A` to `/Z`: `expected [ Array(1) ] to deeply equal []`; received `"token /P: record /of{{secret:token}}lanted/App+Key-04b.Zz9/items/"`
- (b) no redirect, `/P` against `/Q`: `"error": "no route /of[secret]/items"` against `"no route /of/[secret]/items"`, `"response_bytes": 38` against `39`
- (c) client id `P`, `\u002B` for `+`: expected `"unknown key [secret]"`, received `"unknown key [secret]lanted/App+Key-04b.Zz9"`

## Done when

- **The three failures, and equal answers now.** Above. The definition of (a) and (b) is now refused (V03). `V01: a client id or secret that overlaps the value changes no answer and no record` runs 18 guesses (9 right, 9 wrong) as client id and again as client secret. Each covers the value sent or only repeated, with and without the redirect, in the four forms, in detail, output, `body.read`, `raw` and call row. All equal one expected result, with no 6 characters of the value. (c) is among the guesses.
- **F2 to F5 repaired, each with its test.**
  - F2: `K13: scopes and tokens made to keep the search busy ...` (four shapes, each under 200 ms, no scopes) and `K13: the steps a client secret takes are not counted ...`.
  - F3: in `K13: a secret is found character by character`.
  - F4: `V02: a value in a form that cannot be cleaned ...`.
  - F5: `V01: every form of the value ...`, `V01: a value that begins or holds another ...`, `V01: 5 MB ...` (all six bodies together took about 0.7 s).
  - Rule 5: `K13: a client secret joined to the platform's value tells nothing`.
- **Mutants of the review, reachable ones killed.** The tab in `NAMING`, the last `passSpaces()`, only one `%25`. Not reachable: the second `platformOf`, and the order of own and platform values. I ran 21 mutants of the source against the platform-value tests: 20 were killed. The survivor (`\u0025` before a percent form) got a test entry, `percent in JSON`; I did not rerun that mutant.
- **All H, O, K, V and B cases pass** in the full run, 0 failed. `account.test.ts` has 63 tests (54 before). `git status` shows no other test file changed.
- **Type check of the test file:** `pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json` exits 0.
- **Nothing under `packages/egress`:** `git diff --stat -- packages/egress` is empty. No migration, no contract, no screen.
- **`- TIMPVHS04c:` lines:** five, at the end of the TIMPVH section of `docs/DECISIONS.md`.
- **Three phases:** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` each exit 0.

Steps of an honest answer: at most 23,916 in the shapes of the design check's `steps.mjs`, which I ran again. It counts at the same place on a copy of the old function.

## V tests that changed

`fixed()` has `secrets: []` and operations without a bearer. A new `typed()` is the old `fixed()` without platform values.

| Test | Before | Now |
|---|---|---|
| V01 echo, redirect, lists; V02 missing value; V05 cursor, deep input | `fixed()` with a typed token | same assertions, `fixed()` without a token |
| V01 derived value of the same name | `fixed()`; names at the gate `appKey, more, token` | `titan()`; `appKey, more, oauthAccessToken`; other assertions the same |
| V02 one of two values is enough | second value beside a typed token | the same assertions without the token |
| V03 refused | | typed names added; the earlier refusals keep their words |
| V03 accepted | `titan({ oauth: platform })`, `titan({ oauth: undefined })` with typed names | both with `secrets: []`, and `titan()` itself; the typed ones are now among the refused |
| V04, V05 (`NAMING`) | 11 texts | 12, with the tab |
| V05 own secret with a placeholder | typed token beside a platform value, goes out as text | same assertions for an access token the vendor gives and for a typed token on a connector without platform values; as client secret, read out of the `Basic` header |
| V06 | typed token, no platform values | the same, through `typed()` |
| K13 | | texts added; `cleanScopes` takes a definition and the sent refresh token |

Deviations:
- Rule 4 has one addition. The `%`, `&`, `#` and `;` of a percent or entity form are also found as JSON escapes (`\u0026#x2B;`, which a .NET writer makes of `&#x2B;`). Without it the raw body hides the form from the first pass, a typed `P` cuts it, and the value shows after the JSON is read: (c) again.
- An honest answer's step count is not asserted in a test; the figure above is from the script.

Known limits:
- Not found in an answer: base64, named entities other than the five, an entity without `;` or written twice, JSON three deep, JSON escapes for the digits of a percent form or an entity, a UTF-16 body.
- In the scopes and the error of a token answer the value is found plain and percent-encoded, in its own case only.
- The time of a call is not equal for every body.
- An access token whose text the customer chose is in the gate's map with the value: such a vendor gets no `platformSecrets`.
- A vendor with a typed token and a value of ours needs the gate changed first.

All five are in the comment at `ConnectorDef.platformSecrets`.

Rule 14: no search made; this is the platform's own secret isolation.

Skipped: none (no live check; no vendor is in this step).

`autobuild/state.json` was modified before this step began and is not mine.
