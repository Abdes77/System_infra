# TIMPVGS10a · What an operation read is cleaned of every secret, with one search for a call

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants all of packages/server/test/connectors, packages/server/test/intake/sources, and packages/egress/test passed, a passing test in the describes `output cleaned at once`,
`one search for a call` and `the time of a cleaning` of call.test.ts, its type check, and the three phases: `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`.
Type check of the test file: `mkdir -p .tmp && printf '%s' '{"extends":"../tsconfig.base.json","compilerOptions":{"types":["node"]},"files":["../packages/server/test/connectors/call.test.ts"]}' > .tmp/google-ts-TIMPVGS10a.json && pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS10a.json`

**No full `pnpm verify` in this step**: the run of TIMPVGS10, which comes after TIMPVGS10b, covers it (order 159). Stop what you started. The reading on a stronger model that ordered this stands whole in
`git show 80fe906a5eeaa3a738d83adb1d34895321089574:autobuild/handoff/reviews/timpvg-fable-s09.md` (its fault script beside it in `timpvg-s09/`): read it; MUST-1, MUST-2, S4 and N6 are this step, the rest is TIMPVGS10b.

**Reviewer.** You did not see the work and you are asked to break it. RUN, and give each point a line in your report:
(a) main's cleaning (`git show 06cb95d67:packages/server/src/connectors/call.ts`: `cleanJson` with `clean` for each text; and its `cleanData` where numbers are cleaned) against the new one, side by side, on at least 60,000 generated answers of your own making: keys,
nested lists and objects, numbers, true, false, null, very long texts, secrets with the special characters of a regular expression, with quotes, slashes, `é`, private-use characters, digits only, one inside another. Same result each time.
(b) planted faults, each red: the search built from another tenant's secrets; one text skipped; names (keys) not cleaned; the search kept and used after the secrets changed (a refreshed token, the next call); the search built anew for each text (the time test).
(c) read every place that makes a `Clean`: none is kept beyond one call. (d) the times and the memory, measured again. Throwaway files are deleted after. After a change of yours to a file under a `src` folder: the gate's tests, and the phases again.

(e) MUST-1 through the real gate: the access token echoed raw, percent-encoded and in JSON escapes (all letters, one letter, upper and lower case hex), as a name, a value and a number, for both Google sources and Pipedrive: none reaches an answer. The forms named as open do; say which.
(f) with the cleaning of the output taken out, google-harden.test.ts is red for EACH of the two sources by itself.

## Outcome

However a tenant chooses a secret and however large an answer is, cleaning it takes a time that grows with the answer only. Nothing is refused for it. No secret a request carried comes back in what an operation read, in any form `cleanFormsOf` knows, also when the answer held it in JSON escapes; and the tests prove it for each source.

## Read

- autobuild/FINDINGS.md TIMPVG-F1 to F3; autobuild/reports/TIMPVGS08a.md, TIMPVGS09.md and the `.review.md` of each: the parts about `cleanData`
- packages/server/src/connectors/call.ts from `cleanFormsOf` to `errorDetail`, and `callConnector`; packages/server/test/connectors/call.test.ts; packages/egress/src/replace.ts, request.ts (`redactSecrets`), index.ts, and packages/egress/test/replace.test.ts

## Owns

- packages/server/src/connectors/call.ts: `cleanOf`, `cleanData` and their comments; packages/server/test/connectors/call.test.ts
- packages/egress/src/index.ts: ONE added export, `replacer`, and nothing else in that package but a test in packages/egress/test/replace.test.ts
- in `callConnector` the one line that cleans what an operation read ("What the operation read is cleaned again"); the test `A5, a known limit` in packages/server/test/intake/sources/harden.test.ts (TIMPV1's file, by the chain session's order), nothing else there
- packages/server/test/intake/sources/google-harden.test.ts, describe `H9`; docs/THREAT_MODEL.md: known limits 1 and 2 of "Data from a connected platform (track TIMPV1)"
- `- TIMPVGS10a:` lines in docs/DECISIONS.md; TIMPVG-F1, F2 and F3 in autobuild/FINDINGS.md

## Interfaces

**Why.** `redactSecrets` builds its search (the automaton of `replacer`) for every text. That is all that makes a text dear, and why the time grows with the length of the secrets: 1.7 million empty texts take 118 to 130 s with three long secrets once `cleanData` goes text by text.
The marks that join the texts were made to get round it. Approved by the chain session on 24 December, on the conditions below.

**First, measure, before anything is changed for good:** a throwaway script, nothing beside it, 1.7 million empty texts and a page of 1,000 rows of 20 cells of 50 characters, with one secret of one character and with three secrets of about 200 characters together: today's code with
no cut mark, and a search built once and used text by text. If the second does not stay within a few seconds for each, stop: STATUS: BLOCKED with the figures, nothing changed.

**Then.**
- `cleanOf` builds `replacer(forms, () => '[secret]')` once and returns it; the constant text is the one `redactSecrets` writes. With no named value it stays the identity.
- `cleanData` cleans text by text: `cleanJson(data, clean, …)`, with `numbers` a number whose text the cleaning changes becomes null, else numbers stay. No mark, no draw, no throw of its own. The option `numbers` and its two callers stay.
- A search lives for one call of one tenant: never in a variable of the module, never in a cache.
- What text by text never caught and still does not: a secret split over two texts, or over a name and its value. Say it in the comment of `cleanData`.

**Tests** in call.test.ts. The describe `a cut mark` tests a way that is gone: take it out, but keep every rule in it that still means something (a value of private-use characters is cleaned, `{}` stays, a real secret beside one is cleaned) under `one search for a call`; list in the report each test
that went and what holds its rule now.
- `one search for a call`: one `replacer` used for many texts and by two calls that overlap gives what a fresh one gives each time; two connections with other secrets in overlapping calls each lose their own only; after a secret changed the next call cleans the new one.
- `the time of a cleaning`: 1.7 million empty texts with one secret of one character and with three long ones, through the exported way a call takes or `callConnector` itself; CPU time, the best of three, under a number of seconds you measured and wrote down with room; the planted fault "a search for each text" is red.
- memory: say what is held beside the answer, and that no second copy of all texts is.

**MUST-1.** The line cleans with `clean` (refresh token and named values) and not with the secrets the request carried, as `errorDetail` and `body.read` do. Google's access token, echoed in JSON `\u` escapes, comes out exact in an account label and in column labels.
It becomes `cleanData(answer, cleanWith(sentSecrets(req, secrets)))`. Numbers stay at this place. Then:
- turn A5 round: the row "JSON escapes of plain letters" now proves that the token is cleaned; that is a stronger test, not a weaker one, and DECISIONS says so. Its other rows stay as known limits.
- THREAT_MODEL: say what is true now. The sentence "the gate cleans the bytes, before the JSON is read" was incomplete: call.ts cleans once more after the parse. Named there as still open: the token with U+0000 inside, split over two texts, in base64, in lower-case percent hex, reversed.

**MUST-2.** H9 proves nothing for sheets: the `echo` fault replaces `"name":"[^"]*"`, which cuts a tab title at its escaped quote, the body is no JSON, every sheets question is `bad_answer`, and the one positive check is met by contacts alone. Repair: a pattern that respects escapes
(`"(?:[^"\\]|\\.)*"`), a check for EACH source that good answers came and hold `[secret]`, and the same once more with the token in JSON escapes. Show that taking the cleaning of the output out turns H9 red for each source.

**N6.** One test in call.test.ts: a secret named by the connector, echoed in an answer's `content-type` header, is cleaned in the `contentType` handed on. Red when `cleanResponse` leaves the headers alone.

**DECISIONS**: what replaced the marks and why; the export line; who approved it. The lines of TIMPVGS07, 08a and 09 about marks no longer hold: say so in the new line. **FINDINGS**: TIMPVG-F2 closed with the figures; F1 and F3 in step with the code.
MUST-1 and its tests go into the DECISIONS lines too.

## Done when

- the tests above pass, the figures are in the report, and the planted faults are red
- `git diff 06cb95d67 -- packages/egress/src` is one added export; no full run (gate note)

## Out of scope

Any other function of call.ts or of the package egress; a catch inside `callConnector`; every point of the reading not named here.
