STATUS: DONE

# TIMPKS05 · Headers, types and signatures

KIMP2b interim: all tables right 58.8 %, wrong 3.8 % (14 columns), type 62.2 %; held-out right 54 %, wrong 3.7 % (5 columns), type 57.1 % (`matchHeaders` on the best type of `rankTypes` under O1)
Time: `rankTypes` for 500 columns against 50 targets of 200 fields with 5 labels: 2.5 s (random names of two words); less usual names: 4.0 s when every name is one word of 10 letters, 5.9 s (over the aim of 5 s) when every name is one word of 40 letters
Verify: exit 0
Verify time: 1540 s

## The wrong fields (over 2 %)

- Cause: every wrong field comes from rule H3's `reference` line. `Company`, `Företag`, `Kontaktperson` and the like match a
  `reference` field, as H3 and the targets' concepts say, while the fixtures expect no field without a second table to look it up in.
- With the matches to `reference` fields left out, as O7 leaves them open for a table that stands alone, the same script gives
  wrong 0 % for all tables and 0 % for the held-out ones; right (58.8 / 54) and type (62.2 / 57.1) stay the same.
- No code was corrected for it: `matchHeaders` has to report the match, because O7 of TIMPKS09 starts from it.

For TIMPKS09:
- O7 has to drop the unresolved references: that alone takes the wrong fields from 3.8 % to 0 %.
- The type is the main gap (62.2 % / 57.1 %, limit 80 %), and right fields are just under their limit of 60 %, because a table
  without a type counts all its fields as missed. Under H9 columns without a field lower the score, so wide tables stay under
  O1's 0.5 although the right type is clearly first: en-06 0.37 against 0.28, mx-05 0.47 against 0.28, mx-09 0.49 against 0.09,
  en-08 0.40 against 0.26, en-14 0.45 against 0.27.
- For comparison, the first of `rankTypes` without any threshold or margin, references left out: type 75.4 % / 76.1 %, right
  79.1 % / 78.1 %, but wrong 9.5 % / 8.8 %. So dropping the threshold alone does not meet the limits either.
- sv-08 is a tie (person and organisation 0.5 each); mx-03 and mx-08 have mostly placeholder headers.
- Headers seen without a match in the tables that are not held out include `Salesperson`, `Supplier`, `Closed`, `PROB`, `Revenue`,
  `Country code`. `Country code` was left out on purpose in TIMPKS04.
- Internal in `src/headers.ts`: `kindFits(profile, fieldType)`, `conceptsOf(header, dictionary)`,
  `resolveHeaders(profiles, target, dictionary)` (one entry per profile; its `match` is what `matchHeaders` gives) and
  `isContested(resolution)`, which takes one of those entries.
- `conceptsOf` keeps its index only for a frozen dictionary, as `loadDictionary` gives; any other one is read anew at each call.

## Done when

1. **`pnpm verify` exits 0**: run in full in the background after the last change to code, tests and `docs/DECISIONS.md`. End of
   `.tmp/timpk-verify.log`: `verify: pnpm test ok in 1540.1 s`, `verify: ok in 1540.3 s`, `exit 0`.
2. **`headers.test.ts` passes**: the step's label check prints `93 tests passed, every label counted` (H1 to H10 at least twice, H5,
   H6, H7 at least 6 times, 50 or more in all). H3 has one test for each of the 17 field types. Ties: key against label (H5, H8),
   concept (H5, H8), similar (H6, H8), across columns (H8).
3. **`signature.test.ts` passes**: `7 tests passed, every label counted`: known SHA-256 values (`abc`, the empty text, `ö`), the
   order of columns, a changed header.
4. **The report's lines**: `KIMP2b interim:`, `For TIMPKS09:` and `Time:` are above.

The other checks exit 0: typecheck, lint, check, `pnpm test packages/intake/` (11 files, 607 tests), the browser bundle with
esbuild, the file list. The two checks that read this report could not be run before it was written.

## Choices the brief left open (all in `docs/DECISIONS.md`)

- H6: likeness is measured against all fields. When the most similar one cannot take the column, the column stays open. A header
  equally like two fields ends the search, so its kind is not asked.
- H7: a field that another column's header means is not given by kind.
- H9: scores are rounded to 12 decimals, so that the order of adding never breaks a tie.
- H6 cost: beside the brief's shortcuts, a count of letters rules out pairs that cannot be within the limit before `leven` runs. It
  changes no answer; without it the first timing above was 6.2 s.

Existing code (rule 14): the installed `leven` 4.1.0 and `@noble/hashes` 2.4.0 are used; no search beyond the installed packages and
no new dependency. The matching rules are this package's own.

Deviations: H1 applies NFKD before lower case (the brief names them the other way round), because NFKD turns signs such as `℡` into
capitals. `isContested` takes an entry of `resolveHeaders`, since the brief left its parameters open. Otherwise none.

Skipped: none
