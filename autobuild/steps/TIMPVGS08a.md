# TIMPVGS08a · The cleaning in connectors/call.ts: text by text when the mark is cut

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants all of packages/server/test/connectors and intake/sources/run.test.ts passed, a passing test in the describes `output cleaned at once` and `a cut mark`
of call.test.ts, its type check, and the three phases: `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`.
Type check of the test file: `mkdir -p .tmp && printf '%s' '{"extends":"../tsconfig.base.json","compilerOptions":{"types":["node"]},"files":["../packages/server/test/connectors/call.test.ts"]}' > .tmp/google-ts-TIMPVGS08a.json && pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS08a.json`
**No full `pnpm verify` in this step**: the run of TIMPVGS09 covers it. Stop what you started.

**Reviewer.** You did not see the work and you are asked to break it. RUN: the function before this step, the one of 06cb95d67 (`git show 06cb95d67:packages/server/src/connectors/call.ts`) and the new one, cut out side by side, on generated answers
with secrets that hold private-use characters (alone, at the start, at the end, inside, several, the whole range U+E000 to U+F8FF) and without: the new one gives the text-by-text result each time and never throws the old error. Plant each fault named
below and see red. Read what changes at `body.read` and `errorDetail`. Look for a case where the count fits and a text still moved. Throwaway files are deleted after. After a change of yours: the gate's tests and the three phases again.

## Outcome

A good call is not refused because a named value holds a private-use character. What is cleaned stays the same.

## Read

- autobuild/reports/TIMPVGS07.md and TIMPVGS07.review.md (the change of call.ts); autobuild/FINDINGS.md TIMPVG-F1 to F3
- packages/server/src/connectors/call.ts: `cleanData`, `errorDetail`, `callConnector`; packages/server/test/connectors/call.test.ts; packages/egress/src/replace.ts

## Owns

- `cleanData` in packages/server/src/connectors/call.ts, nothing else of that file; packages/server/test/connectors/call.test.ts
- `- TIMPVGS08a:` lines in docs/DECISIONS.md; the entries TIMPVG-F2 and F3 in autobuild/FINDINGS.md

## Interfaces

**From the reading of call.ts on a stronger model (verdict: safe to land; three low findings).** A named value that is, starts with or ends with a private-use character (only a tenant's own `http` password can be one) can match into the mark. The mark
is then cut and `cleanData` throws `the cleaned texts do not fit`, where main answered: 0.119 % of the calls for a value of one such character, 4 of 6,000 real calls. The call is recorded with status 200 and the retry calls the tenant's server again.
The two lines of the split and the length check become exactly:

```ts
const joined = clean(texts.join(mark)).split(mark);
// A named value that holds private-use characters can reach into the mark: then text by text.
const cleaned = joined.length === Math.max(1, texts.length) ? joined : texts.map(clean);
```

**Tests**, in a describe `a cut mark` of call.test.ts:
- a named value of one private-use character, and one that ends with one: at least 5,000 calls each through `callConnector`; none rejects, every output equals the cleaning text by text. Give them a time limit of their own that fits; keep the database out of the way of other tests.
- a connector of the test only whose `cleanSecrets` names every private-use character (U+E000 to U+F8FF), so the mark is always cut: `{ one: 'text', two: 'texts' }` comes back unchanged, `{}` as `{}`, and a real secret beside them is still cleaned. Red when `joined` is always taken.
- the mark differs between two calls and is drawn after the texts are known (spy on the random source, or compare two runs). Red when the mark is a fixed string.

**DECISIONS** names: the repair and why; that `body.read` and `errorDetail` in the same rare case now answer cleaned data instead of `response_unreadable` and of no detail, a repair there too; that the lines of TIMPVGS07 about the throw no longer hold.
Correct those lines. The RangeError of an answer nested without end stays as it is.
**FINDINGS**: TIMPVG-F2 is marked repaired by this step; F3 says that only the RangeError and the throws main already had are left as its causes.
`cleanCall` does not use `cleanData`; if a text of ours says so, correct it.

## Done when

- the tests above pass, and the report quotes the figures of the calls and the two planted faults, each red
- all of packages/server/test/connectors and run.test.ts pass; the three phases pass; no full run (gate note)

## Out of scope

A catch inside `callConnector` (TIMPVG-F1), every caller, every other function of call.ts.
