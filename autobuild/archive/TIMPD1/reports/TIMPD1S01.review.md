# Review of TIMPD1S01

Three gaps in the cases found and closed. Nothing wrong was found in `types.ts`, the fixtures, `pure.test.ts` or the lines in `docs/DECISIONS.md`.

S02 to S04 may not change the cases, so what the cases let pass matters most here. I wrote a throw-away implementation from contract C4 and C5 (under `.tmp`, deleted) and ran the suites against it and against 29 variants of it, each changed in one place.

## Found and changed

1. **Medium: line 2 of D5 was not held against line 4** (`cases/fields.ts`, `fixtures.test.ts`). No case had source, here and base all equal, which is the most common state of a linked field. An implementation that judges line 4 before line 2 passed all 300 cases and would answer `keep` where the table says `same`; TIMPD2 would then have unchanged fields among the kept ones. Added 16 cases (filled and empty, each `wins`, required or not). `Q40.609 the table is complete` now expects 156 combinations, not 140. C5 asks "base known" for line 2 without saying which base; this splits it in two and removes nothing.
2. **Medium: `several_records` with a single id, on two rows, was not tested** (`cases/candidates.ts`). An implementation that asks "one id, and shared by rows?" before "is a field unclear?" passed all cases and would answer `several_rows` for a key held by a taken and a free record. Contract C4 turns only a row with `one` into `several_rows`. Added one case with three rows.
3. **Low: `www.` inside a host** (`cases/keys.ts`). An implementation that removes the first `www.` wherever it stands passed all cases; `awww.example` would get the key of `aexample`. Added one case.

After the changes the reference passes every case and the three variants above fail. Of the other 26, 25 fail. The last one, a web address given to `URL` without `trim()`, passes because `URL` removes that white space itself, so it is no fault.

The counts in `autobuild/reports/TIMPD1S01.md` are those before this review. Now: 318 cases (was 300); `Q40.605 matchKey` 82, `Q40.606 matchRows` 33, `Q40.609 D5 line 2` 48, D5 together 156. The other titles are unchanged.

## Checked, no change needed

- `types.ts` against C3, member by member; it holds types only.
- The expected answers of the keys, candidates and fields cases against C4, C5 and the brief's list; the fixtures against C7.5.
- The books: 160 further ones (seeds 1 to 40, sizes 1, 7, 40 and 700) with the reference: no certain pair missed, no wrong `one`.
- `pure.test.ts` with 17 further texts (optional chaining, casts, a computed template name, renamed and default imports, `export * as`): 16 are caught, and the one that passes is a re-export of `hash`, an allowed name.
- No function file exists, nothing outside "Owns" changed, and no code was copied from elsewhere except mulberry32, which the brief names (public domain, already in the ledger's tests).

## Commands

All eight checks of the plan for this step exit 0 after the last change: "318 cases, all fail as they must"; "65 tests passed without a database"; the type check of the test folder; `pnpm test packages/server/test/intake/decide` 65 passed; `pnpm lint`, `pnpm typecheck` and `pnpm check` exit 0.

No full `pnpm verify` was run: the brief says this step needs none, and its gate runs the phases that can see these files.

Frozen contract files changed: none.
