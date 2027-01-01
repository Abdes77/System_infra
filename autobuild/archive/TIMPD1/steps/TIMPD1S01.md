# TIMPD1S01 · Fixtures and the cases of keys, rows and fields first

## Outcome

All shared types exist, the made-up address books, and the rules of design D3, D5, D7 and 4.2 as data and test cases, before any of the
functions is written (TIMPD1S01b adds the cases of the gate and the comparison). TIMPD1S02 to S04 build against them and may not change them. The cases are written from the design
and the contract, by hand: never from an implementation.

KPI ids: the design's KIMP30 and KIMP31 are **KIMP50** and **KIMP51** in this track. Use the new ids everywhere.

## Read

- autobuild/steps/TIMPD1-CONTRACT.md, all (the contract; C3 is the content of `types.ts`)
- autobuild/SPEC.md, above all "Corrections of the design review": there the design's own text is out of date
- docs/design/part-40-changes.md: D2 to D8, D12 ("Before the first page", "A value that was not taken"), 4.2; D13 and 5.4 only as far as the types need them
- docs/design/part-40.md: 13.1 and 13.2 (for the reuse table)
- packages/server/src/inbox/leads-resolve.ts lines 70 to 95; docs/contracts/records.md 2.1 and 2.2 (stored forms)
- packages/ledger/test/helpers/random.ts (the seeded generator to follow)

## Owns

- packages/server/src/intake/decide/types.ts (new; the one file that holds the types S02, S03 and S04 share)
- packages/server/test/intake/decide/fixtures/*.ts, cases/ and suites/ for keys, candidates and fields, fixtures.test.ts, pure.test.ts (new)
- docs/DECISIONS.md: the heading `## Final build, track TIMPD1` at the end of the file and `- TIMPD1S01:` lines under it

## Do not change

- everything else (contract C1, "Ground"). None of the function files of C2 is made here, not even as a stub; nor the cases and
  suites of gate and compare (S01b).

## Interfaces

**How the cases fail first.** The spec wants the new cases to run and fail. A failing test in the tree would make every
full `pnpm verify` of S02 and S03 red, and skipping it is forbidden. So a case is registered by a function that takes the
implementation as an argument, in files vitest does not collect by themselves (their names do not end in `.test.ts`):

- `suites/keys.ts` `keysSuite({ matchKey, isMatchType, keyHash })`, `suites/candidates.ts`
  `candidatesSuite({ matchRows, matchKey, keyHash })`, `suites/fields.ts` `fieldsSuite({ fieldHash, decideField, decideRecord })`, and in S01b
  `gateSuite` and `compareSuite`. The argument
  types are declared in the suite file from C4's signatures.
- The plan's check runs them with functions that throw "not built yet": every test must fail. So the implementation is
  called only inside `it`, never while tests are registered, and no test in a suite may pass without it.
- S02 to S04 add the short `*.test.ts` that calls each suite with the real functions. Nothing is ever skipped, and the tree stays green.

`describe` titles, letter by letter (the plan counts passing tests under them); the numbers are the least per title:

| Suite | Titles |
| --- | --- |
| keys | `Q40.605 matchKey` (40: every row of C4's table, a web address with a query (`null`) and with an empty one, values with nothing, wrong JavaScript types, every other field type), `Q40.605 isMatchType` (17: every `FieldTypeKey`), `Q40.605 keyHash` (4: length, project bound, equal and unequal keys, against a SHA-256 made in the test) |
| candidates | `Q40.606 matchRows` (18), `Q40.606 order changes nothing` (2: rows and holders shuffled with seeds), `Q40.607 near pairs find nothing` (5: one per match type), `KIMP50 certain pairs` (2: all found, none wrong) |
| fields | `Q40.608 fieldHash` (8: bound to project and to field, the empty value has its own, `'null'` is not `null`, money with members in both orders is one, a list in another order is another, 16 lower-case hexadecimal characters, one value against a SHA-256 made in the test), `Q40.609 D5 line 1` to `Q40.609 D5 line 9` (the combinations of C5, 120 together), `Q40.609 decideRecord` (6) |

- `matchRows` cases: nothing; one by the first field; first key empty or without holder, one by the second; two holders; the same
  holder twice in the list; a key with one taken and one free holder (`several_records` with the free one alone), with one taken and two
  free (the two free ones), with two taken (next field; `none` when there is no other); the first field all taken with a single free holder in
  the second (`one`, by the second); a later field with a taken and a free holder, the free one being the first field's; a later field that names the same, another, and the same with another; two and three rows with one key; two rows that reach one record
  by different fields; records R with the keys r and p and S with the key s, rows (r, p) and (s, p): the first is `several_rows` for R, the second
  `several_records`; two rows with one key of which one is `several_records` (contract C7.3); rows that share a key nobody has
  (all `none`); no rows; keys shorter than holders.
- `fixtures/people.ts`: address books made for this track with English, Dutch, French and Arabic names (at least 40 people per
  language, some businesses), and `book(seed, size)`: records here and rows there, with the truth known from how they were made, never
  from a function under test. For 5,000 rows against 5,000 records: addresses in other spellings (case, white space), numbers written
  with spaces, brackets and `00`, numbers without a country code (never a certain pair by number), shared addresses such as `info@` on
  several rows, people only on one side, records that are taken. A pair is *certain* when a row and a record share a key, the record
  is free, no key of the row names another record, taken or free, and no other row has a key of that record. *Wrong* is a `one` whose record is, by
  construction, not the person of that row. A shared address stands on at least two rows or two records: with one of each no rule can tell (contract C7.5).
- Nobody real: addresses only under `example.com`, `example.org`, `example.net` and `*.example`; numbers only from ranges kept for
  fiction: `+1 <area> 555 0100` to `0199`, `+44 20 7946 0000` to `0999`, `+33 6 39 98 00 00` to `99 99`.
  Use those that `normalizePhoneKey` reads as valid. People of any language may have any of them.
- `fixtures/near-pairs.ts`: 500 pairs that are nearly equal and must not match, 100 per match type: one letter more, less or other, `é`
  for `e`, hyphen for space, a dot or `+tag` in an address, another domain, one digit off, a number without its country code, another path
  or subdomain, numbers next to each other. Both keys are made and different, or nothing was tested; only in two groups is a key `null`, and they say
  so: "without its country code" (one side) and "only the query differs" (`profile.php?id=1` and `?id=2`, both sides).
- `fixtures/random.ts`: `mulberry32` as in packages/ledger/test/helpers/random.ts (public domain), with a shuffle.
- `fixtures.test.ts` (collected, green now): `Q40.613 fixtures` (sizes, four languages, only the domains and ranges above, none of the
  four words of contract C1, every near pair has two different values) and `Q40.609 the table is complete` (the combinations in
  `cases/fields.ts` are exactly those of C5, none twice).
- `pure.test.ts` (collected, green now): `Q40.614 pure` reads every file of `src/intake/decide/` and fails on an import contract C2 does
  not allow (from `node:crypto` only the named imports `hash` and `createHash`; no default, namespace or dynamic import) and, in code (comments left out), on `Date`,
  `performance`, `process`, `fetch`, `setTimeout`, `setInterval`, `globalThis`, `newId` and every random source: `Math.random`, the global `crypto`, `webcrypto`, `randomUUID`,
  `randomBytes`, `randomInt`, `randomFillSync`, `getRandomValues`. A planted text for each proves that it is caught, and one shows that the two named imports pass. It holds for files added later.

**The reuse table** (builder rule 14; no registry search is needed). In the report under `Reuse:`, checked against the code:

| Piece | Used | Not written |
| --- | --- | --- |
| Keys of e-mail and phone | `normalizeEmailKey`, `normalizePhoneKey` (`inbox/leads-resolve.ts`, on `libphonenumber-js`, MIT, installed; design 13.1, 13.2) | a second normalizer |
| Stored value, field types, money | types of `@erp/records/model` | own types |
| Equality | `sameValue` of `@erp/settings-registry` (contract C7.1) | an equality; that of `@erp/records` is not exported |
| One text per value | `canonicalJson` of `@erp/workflow/canonical` | a serializer |
| Hashes | `hash`, `createHash` of `node:crypto` | a hash; `hashValue` of `@erp/settings-registry` is not bound to project and field and takes 3.6 µs a value, against 0.7 |
| Web address | `URL` of the platform | a parser |
| Matching by likeness | nothing: not wanted (Q40.607) | |
| Seeded numbers in tests | mulberry32, as the ledger's tests have it | a package |
| Reading formats, mapping, likeness of headers (13.2) | not needed in this track | |

**docs/DECISIONS.md**: one `- TIMPD1S01: C7.<n>` line for each of the 12 points of contract C7 (what and why, one or two sentences),
naming TIMPD2, TIMPD or the chain session where the point is for them.

## How to work

Slow commands finish sooner **without dropping any test or check**: independent parts (typecheck, lint, check, this track's tests) run at
the same time in one call, as far as 4 CPUs and 15 GB bear it; this step needs no full `pnpm verify`; a script that checks or
measures finishes in about a minute unless a reliable answer needs longer; the speed test (Q40.614) never runs beside other heavy work.
Contract C1, "Time", has the commands. Stop only processes you started.

## Done when

- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- the plan's check "the cases fail": the three suites run against functions that throw; at least 220 tests, all fail, none passes; the report has under `Failing cases:` the count per title
- `pnpm test packages/server/test/intake/decide` passes (fixtures.test.ts and pure.test.ts), also without a database (the plan's check with `.tmp/timpd1/plain.config.mjs`)
- the plan's type check of the test folder passes (`pnpm typecheck` does not read `packages/server/test`; the plan's check does, for this folder)
- no function file exists yet; nothing outside "Owns" changed
- docs/DECISIONS.md has the section with a line for each of C7.1 to C7.12
- the report has `Reuse:` with the table

This step needs no full `pnpm verify`: it adds types and tests only, and its gate runs every phase of verify that can see them.

## Out of scope

- The cases of gate and comparison (S01b), the functions (S02, S03, S04), the model of KIMP51 (S03), the speed test (S04).
