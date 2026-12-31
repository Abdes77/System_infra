# TIMPVGS10c · A cleaning never cleans its own placeholder; the tests of what is cleaned are whole

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants all of packages/server/test/connectors, packages/server/test/intake/sources and packages/egress/test passed, the type check of call.test.ts, and the three phases:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`. The typecheck leaves test files out: check yours with a `tsc` command like the one in autobuild/steps/TIMPVGS09.md.

**No full `pnpm verify` in this step**: the run of TIMPVGS10, which comes next, covers it (order 159). Stop what you started. Plant every fault in a copy or put the file back byte for byte, and say so.

**Reviewer.** You did not see the work and you are asked to break it: a secret that comes out, an output that differs from main's cleaning where main's was right, a text that grows without a bound. This is code that takes secrets out of answers of every connector. The generator and the experiment files named under Read can be
used again; write your own cases too: secrets made of parts of the placeholder (`e`, `]`, `[`, `secret`, `[secret]`, `][`, `t]x`, `x[s`), secrets that overlap a placeholder in the text, placeholders the vendor writes itself, several of these at once. No secret may be left standing beside a placeholder.

## Outcome

What an operation read is cleaned once more without the placeholder being taken apart and without the text growing by it. The file that owns the cleaning holds a test for every kind of secret and every place.

## Read

- `git show d2c0a59bc4d0336ac3640496e00f6b93e6100dca:autobuild/handoff/reviews/timpvg-fable-s10a.md` whole: MUST-1, S1, S2, S4, N1 to N5 and the table of faults are this step. Its scripts are under `autobuild/handoff/reviews/timpvg-s10a/` of that commit
- packages/server/src/connectors/call.ts: the head, `cleanFormsOf` to `cleanData`, `sentSecrets`, `cleanResponse`, `errorDetail`, the part of `callConnector` that reads an answer; packages/egress/src/replace.ts (what 'merge' does with occurrences that overlap); `redactSecrets` in request.ts
- packages/server/test/connectors/call.test.ts; docs/THREAT_MODEL.md, "Known limits" of "Data from a connected platform (track TIMPV1)"

## Owns

- packages/server/src/connectors/call.ts: `cleanOf`, the lines of `callConnector` that make a cleaning, the comments; another chain's file, changed by the chain session's order: nothing else in it
- packages/server/test/connectors/call.test.ts; docs/THREAT_MODEL.md, those known limits only; `- TIMPVGS10c:` lines in docs/DECISIONS.md; autobuild/FINDINGS.md: the entry TIMPV1-F2 and lines of your own

## Do not change

packages/egress/src, the other connectors, the sources, docs/ARCHITECTURE.md (TIMPVGS11 adds `replacer` there).

## Interfaces

- **The placeholder (MUST-1).** The search `cleanOf` builds finds the gate's own `[secret]` again and cleans it once more. With the bearer token `e` and an answer of 1 MB the output is 22,000,000 characters and begins `[s[secret]cr[secret]t]`; with the token `secret` it is `a [[secret]] b`. A tenant picks its own token and
  its own server for `http`. The repair that was tried: `'[secret]'` joins the keys of the search and is replaced by itself. Build it or a better one. Measured with it: 8,000,000 characters in 0.55 s, before S10a the same 8,000,000.
  Tests, through `callConnector`, for the tokens `e`, `secret`, `t` and `]`: the output is what one cleaning gives, and its length is at most that of the input with each character of it replaced once. Write it for the output, for `body.read` and for the error detail; if the same line mends the growth the last two always had, say so.
- **One search (S4).** With `body.read` the same search is built twice in one call: one const. The test that counts the searches follows.
- **The holes in the tests.** Each red on its own fault, all in call.test.ts: a secret carried in the URL is cleaned from what was read (S2, with `calltest_hook`; today green in all 68 files with `req.url` taken out of `sentSecrets`); the refresh token; the caller's `clean` values; the call record; `body.read` without the
  secrets the request carried.
- **THREAT_MODEL, limits 1 and 2** say what is true, as examples and not as a closed list: also hexadecimal, HTML entities, percent-encoded twice, and JSON text with `\u` escapes that stands inside a text; the number (only one written with an exponent stays; written plainly the gate cleans the digits in the bytes, the
  answer is no JSON any more: say what the caller gets); the caller's `clean` values are cleaned too. As limits that existed before: a secret the caller itself writes into a path stays percent-encoded in `connector_calls.path`; two names that both become `[secret]` are one afterwards; an answer nested 20,000 deep throws (TIMPVG-F1). Build
  nothing for these three. Try each sentence before you write it.
- **Words.** The head comment of call.ts says what is cleaned from what now (N5). TIMPV1-F2 in FINDINGS says what is closed (escapes) and what is open.

## Done when

- the figures of MUST-1 before and after, for 1 MB and for a whole answer of 5 MiB, with and without `body.read`: seconds of CPU and characters, in the report
- old cleaning (06cb95d67) and new give the same on at least 60,000 generated answers whose secrets share no character with the placeholder; where secrets do, each difference is one the brief wants, with examples
- every fault of the reading's table that was green in the four files is red in call.test.ts; the 3 s limit stays

## Out of scope

A catch in `callConnector` (TIMPVG-F1), another placeholder, other forms of a secret.
