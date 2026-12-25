# TIP1S04 · Patterns and check digits by name

## Outcome

A pack can say what an identification number looks like, and no pattern can make a server slow or reach `RegExp`. (Q48.105)

## Read

- packages/industry-packs/src/lists.ts (`PACK_LIMITS.pattern`, `CHECK_NAMES`), src/index.ts (made by TIP1S01)
- autobuild/SPEC.md: Q48.105 and the point "Patterns" of the appendix

**What every step of this track must know.** `packages/industry-packs` (`@erp/industry-packs`) holds industry packs: data that gives a company its industry's words, classes and fields.
Nothing uses it yet. It is **pure**: no Node built-in, no input or output, no clock, no randomness; it may import `zod` and nothing else (not even another package of the workspace). Its
source loads in plain `node` (type stripping): no `enum`, no `namespace`, no parameter properties, no decorators; relative imports name the `.ts` file; JSON is imported with `with { type:
'json' }`; no `export *` in an `index.ts`. **Neutral words**: an industry's word (car, boat, tyre, workshop, dealer, bil, båt …) only in `packages/industry-packs/packs/` and
`packages/industry-packs/fixtures/`; in `src/` and in names of files, keys and types never. The check `no-crm-code` also refuses `deal`, `contact`, `company`, `companies` in `src/` as
identifier or in a string. **Two greps of the gate** over `packages/industry-packs/src`, comments included: none of `RegExp(`, `new RegExp`, `eval(`, `new Function`, `from 'node:`, `from
'@erp/` may stand anywhere in it (a regular expression is a literal of our own code). Every lookup by a key that a pack or a text brings goes through `Object.hasOwn` or a `Map`:
`constructor`, `toString` and `__proto__` are unknown keys like any other. No unit test asserts a time on the clock; where work must stay linear, count it or compare n with 4n with a wide
margin. No text, name or list is copied from a product. Money is in minor units with a currency. No tax rate is typed or guessed.

## Owns

- packages/industry-packs/src/pattern.ts, test/pattern.test.ts, test/pattern-random.test.ts; one export line in src/index.ts; DECISIONS lines

## Do not change

- The types and lists of TIP1S01, except by adding; any file outside the package.

## Interfaces

```ts
parsePattern(pattern: unknown): CompiledPattern | null          // null: longer than 100 characters or not of the grammar
matchesPattern(pattern: CompiledPattern, value: string): boolean
isCheckName(name: unknown): name is CheckName                    // iso3779, iso10087
```

- **The grammar** (written as a comment at the head of the file): optional `^` at the start and optional `$` at the end, both without a meaning of their own, because **a pattern always
  describes the whole value**; between them 1 or more items; an item is a literal or a class, then optionally `{n}` or `{n,m}`. A literal is **one upper-case letter of any script**
  (`/^\p{Lu}$/u`: `A`, but also `Å`, `Ä`, `Ö`, `Ü`) or a digit `0` to `9` (values are normalised: upper case, letters and digits only, so nothing else could match). Pattern and value are
  read by code points (`for … of`), never by 16-bit units; the 100 characters are `length`. A class is `[…]` with literals and ranges; a range has both ends in `A` to `Z` or both in `0` to
  `9` (`[Å-Ö]` is refused: the order of such letters is no alphabet), and its start is not after its end; not empty, no `^`, no `]` or `\` in it. `n` and `m` are whole numbers from 0 to 64,
  `n ≤ m`, `m ≥ 1`, without leading zeros. Everything else is refused: lower case (`å` too), groups, `|`, `*`, `+`, `?`, `.`, `\`, `{n,}`, spaces, any other sign. The least length of a value
  may not pass 64 (`normaliseIdentifier` of TIP9 cuts there).
- **The matcher is our own and linear in the length of the value**: it never backtracks. Keep the set of positions in the pattern reached so far and advance it by one character of the value
  (`{n,m}` as counters or spread out; the spread-out pattern has at most 100 × 64 places and a value longer than the longest possible one is refused at once). Say in a comment what the work
  per character is bounded by.
- **Never a regular expression made of text of a pack**, neither here nor in a helper, nor `String.match` and its like with such a text; CLAUDE.md: filters are data, never code.
  `CompiledPattern` is frozen plain data and holds no function.
- `matchesPattern` takes an already normalised value and normalises nothing.
- A check digit has a name only. The arithmetic is `@erp/units`' (track TIP9): build none.

**Tests.** `pattern.test.ts`: accepted and refused patterns, each its own case, among them `^[A-HJ-NPR-Z0-9]{17}$`, `[A-Z]{3}[0-9]{2}[A-Z0-9]`, **`^[A-ZÅÄÖ0-9]{2,7}$` (accepted)**, `å`,
`[Å-Ö]`, `(a+)+`, `A|B`, `A*`, `A{2,1}`, `[Z-A]`, `[]`, `[^A]`, `\d`, `A{,3}`, `A{65}`, 101 characters, a number, null; matches with values shorter, longer and one character wrong; `ÅSA12`
fits the pattern with `ÅÄÖ`, `åsa12` and `ÜSA12` do not; a capital letter beyond 16 bits (U+10400) is one character; adjoining items that overlap (`[A-Z]{1,3}A{1,2}`).
`pattern-random.test.ts`: **10,000 random patterns** of the grammar (fast-check, fixed seed, one run; literals `Å`, `Ä`, `Ö`, `Ü` among them), each with a value that fits, one that almost
fits and one that is far too long: the answer is that of a **second, naive matcher in the test**, which keeps the set of positions of the spread-out pattern as plain numbers. **`RegExp` is
no judge here**: on patterns of several variable items it goes back for tens of seconds; it may only confirm (with the flag `u`) patterns with at most two variable items on values of at most
20 characters. Bound the sizes (at most 8 items, counts mostly small, values mostly under 80 characters) so that the file takes about 2 s; the whole range up to 100 characters and `{0,64}`
stands in a dozen fixed cases. Bounded work: count the steps of the matcher (a counter only the test passes in) for values of n and 4n characters on the worst patterns you can write, and
compare the counts, never a time; the time of the file goes into the report as `Pattern time:`. Random texts of any characters as pattern: `parsePattern` answers and never throws. A case `no
regexp:` reads `src/**` as text (`// @vitest-environment node`): neither `new RegExp` nor `RegExp(` stands anywhere, comments included, the same rule as the gate's (`RegExp(text)` without
`new` makes one too).

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- Print this step's own checks and repair until they pass; those that read your report or the log come last: `node -e "for(const c of
  require('./autobuild/plan.json').steps.find(s=>s.id==='TIP1S04').checks)console.log(c.cmd||c)"`
- **Full verify, last.** It takes 20 to 60 minutes in this container and the gate does not run it for this step; it reads your report line and the last line of this step's own log. In the
  background: `mkdir -p .tmp && rm -f .tmp/tip1s04-verify.log && nohup sh -c 'pnpm verify; echo "TIP1S04 verify exit $?"' > .tmp/tip1s04-verify.log 2>&1 &`, then wait with calls under ten
  minutes, repeated until the last line is there: `timeout 540 sh -c 'until tail -n 1 .tmp/tip1s04-verify.log | grep -q "^TIP1S04 verify exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when it is `TIP1S04 verify exit 0`, write `Verify: exit 0` on a line of its own in the report, and `Verify time: <seconds> s`. Never write that log by hand.
- **When it fails.** A failing test of this track: repair the code, then run it again. A failing test elsewhere: run its file alone. If it passes alone, **one second full run at most, never
  until green**; if it fails alone, or the second run fails too, report `STATUS: BLOCKED`. **One cause is known**: `packages/db/test/id/id.test.ts` sets the clock to the year 2103; a red
  only in a test that compares ids or their times, green alone, comes from it: record it with this cause and run once more (that is the second run). In every case the test's name, its error
  and both results stand under `For the chain session:` in the report as a finding with an id `TIP1-F04-1`, `-2` … (a test that fails now and then is a finding for the keeper). Never a skip,
  a retry, a raised limit or timeout, a loosened test or check.
- Under `autobuild/` write only `autobuild/reports/TIP1S04.md`. A line `Rule 14:` in it says what was searched and used (or "nothing generic, no search").
- Decisions go into `docs/DECISIONS.md` under `## Final build, track TIP1` at the end of that section, one line each, starting `- TIP1S04:`; also every choice no brief settles.
- Test titles named here are the text of the `it`, not of its `describe`; counts are minimums. `await fc.assert(...)` (the lint refuses it without `await`).
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks.

## Done when

- both test files pass, nothing skipped, titles starting `pattern ok:` (7), `pattern refused:` (20), `match:` (12), `random pattern:` (4), `no regexp:` (1)
- `src/index.ts` exports the three functions and `CompiledPattern`; the browser bundle builds
- the report has the line `Pattern time:`
- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)

## Out of scope

- Normalising a value, the arithmetic of check digits (TIP9); the issue code `pattern` in a pack (TIP1S05).
