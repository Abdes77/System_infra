# Review of TIMPRS02a

One small gap found and fixed. No wrong expectation found.

## Problems found

1. Low: `packages/intake-files/test/fixtures.test.ts`, `faults()`. Its comment claims the bounds of A8, but it checked cells only. A8 also cuts column and table names, so an expected name longer than `maxCellChars`, or cut inside a surrogate pair, would have passed unnoticed (TIMPRS02b adds workbooks and archives to the same check).
   Fixed: names are checked like cells. Proven by putting the uncut header `abcdef` into the expectation of csv `long-cells` for one run: the test failed with `custo: a name is too long or cut inside a character`; the case file was put back.

## Expected results, derived again

- All 110 cases were read by eye, input against `TIMPR-DETAILS.md` and design 14.1 and 14.2. Inputs and expectations were open together, so this pass was not blind.
- For that reason a throwaway reader for CSV, vCard and JSON was then written outside the repository, without any package, and put to every case through `runCase`. It agreed with 110 of 110 on its first run. Its author had already seen the expectations, so it shows that they follow from the details and do not contradict each other; it is not a blind second opinion.
- Differences between derivation and expectation: none.
- Settled by a detail that wins over another: csv `row-of-separators` is a wholly empty row (A1 would drop it), but C3 refuses any row over `maxColumns`; the case follows C3, as the brief asks.

## Also checked

- Runner: exact on every member, order of notices inside a code, rows with holes, extra members, thrown values of any kind, form of an error's `detail`. No false pass found.
- `status.ts`: the JSON line, `--count`, an unknown group exits 1. The path for written cases has no case before TIMPRS02b and was only read.
- Every case the brief lists for the three groups is there. Fixtures are byte-identical to the script's output and stored in git with their row ends unchanged; there is no `.gitattributes` and no `core.autocrlf`.
- `chardet` answers `windows-1252`, `ISO-8859-1` and `ISO-8859-1` for the three Windows-1252 inputs; C1 decodes all three as Windows-1252.
- `docs/DECISIONS.md`: the noticeable lines for these groups and the four accepted deviations are there.
- Scope: nothing outside `packages/intake-files/test`, `docs/DECISIONS.md` and the build files. Nothing copied, no package added, no skip or retry.

## Commands run after the fix

- `node autobuild/steps/timpr-checks.mjs red csv vcard json`: 110 cases, exit 0; `tests 2`: 57 tests pass, exit 0; `surface` and `shared`: ok, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full `pnpm verify`: not run, as the brief's gate says; the fix touches one test file of the package.

Frozen contract files changed: none.
