# TADNS10 review

Three inaccuracies in the new documents, all repaired. Only lines this step had added were edited; no
code and no line of another track changed.

1. **Medium, `docs/HOWTO.md` step 3.** It asked for a change of `test/reference.ts` only "if the formula
   changed". The reference holds its own copy of the defaults, so a changed default needs it too.
   Tried: with one default changed for each of the six functions that have some, the package had 146
   failing tests, among them "the reference agrees with ..." for all six and the `DEFAULTS` table in
   `basics-run.ts`. `src/defaults.ts` was then put back unchanged. The step now names the copies and says
   that fixed cases resting on the old default get a new expected value with its calculation.
2. **Low, `docs/ARCHITECTURE.md` 6i, function table.** `compareRates` compares the size of the difference
   with `sameWithin`, not the signed difference. `splitBudget`: the floor is never more than an even part,
   and does not apply when there is nothing to learn from; the text on a result of 0 was unclear.
3. **Low, `docs/ARCHITECTURE.md` 6i, rules.** Added: figures of a `Totals` may go up to
   `Number.MAX_SAFE_INTEGER` (the text gave 10^12 for every figure); `src` may use that constant; the
   refusals are made by `test/source.test.ts`; the 10,000 cases are per function.

Checked and right:

- The function table, rules and file list of section 6i against every file of `packages/ads-signals/src`
  and the spec (Q41.203, Q41.207 to Q41.211 read in full); the dependency line and the import note
  against `.dependency-cruiser.cjs`.
- The figures in `docs/BUILD_REPORT.md` against the TADNS09 report and proof, `docs/KPI_LOG.md`,
  `docs/acceptance/suites.json` and `autobuild/kpi.json`. "Not worse than at the start" is rightly not
  claimed for K6.
- The points for TADP and TADX in `docs/DECISIONS.md`: all are there, from TADNS05, TADNS06 or TADNS10.
- No frozen contract file changed; no file was copied, so `THIRD_PARTY.md` needs no row.

Commands after the edits:

- `node autobuild/steps/tadn-checks.mjs docs`: exit 0.
- `node tools/verify.mjs --only check`: exit 0, 84.2 s.
- `pnpm test packages/ads-signals`: 25 files, 3563 tests passed.
- `git diff --numstat c2eb1800 -- docs`: 0 removed lines in all four documents.
- The full `pnpm verify` was not run: the brief says it is not needed for a step of documents only.
