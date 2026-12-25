# TIMPPS08a · KIMP1a: the run and the command

This step waits for nothing. It comes before the fixtures and profiles of the other systems, so that each of them is measured the moment it is written.

## Outcome

One function sends a fixture export the whole way a customer's file will go (read, recognised, planned, applied), a test holds every export to the figures of KIMP1a as soon as its profile exists, and one command prints or writes them. (Q40.45)

## Read

- `autobuild/SPEC.md` Q40.45 and "KPIs of this track"; `autobuild/steps/TIMPP-DETAILS.md` A to C, E to G (G is the contract of the runner)
- `tools/seed/crm-exports-score.ts` (`TableRun`, `ExportRun`, `score`, `TARGETS`); `packages/intake/src/index.ts`, `src/profile-plan.ts`; `packages/intake-files/src/index.ts`, `src/result.ts`; `tools/seed/template-intake.ts` (`readIntake`, `targetsOf`: without a folder `profiles/` there are no profiles)
- `templates/crm/intake/fixtures/types.ts`, `index.ts`; the headers of the tables in `make/hubspot.ts`
- `tools/kpi/lib.mjs` (`writeReading`, `gateExit`, `isMain`), `tools/kpi/kdep1.mjs` with `tools/kpi/test/kdep1.test.ts` (the shape of a small writer); `logRow(root, row)` of `tools/kpi/k3.mjs`, a row being `| <YYYY-MM-DD> | <step> | <KPI> | <reading> | <target met or missed; detail> |`

## Owns

- tools/seed/crm-exports-run.ts, tools/seed/crm-exports-run.test.ts, tools/kpi/crm-exports.ts, tools/kpi/test/crm-exports.test.ts (new)
- packages/intake/src/profile-plan.ts with an added case in test/profile-plan.test.ts: only to repair a fault this run shows, named under `Repaired:`; docs/DECISIONS.md (added lines)

## Do not change

- The fixtures and their expected values, `crm-exports.test.ts`, the scorer and its tests, `template-intake.ts` (TIMPP-DETAILS A "A wrong fixture or test"); every other file of `packages/`. A fault of a reader, of `proposePlan` or of `applyPlan`: `## Fault for the chain session`.
- autobuild/kpi.json and docs/KPI_LOG.md: TIMPPS10 writes the reading.

## Interfaces

- `runExport` as TIMPP-DETAILS G. It is wiring only; the measure is `score`. The dictionary is `en` and `sv`, the workspace that of TIMPP-DETAILS E, new fields allowed. `mapped` is read from the plan's fields: the **real headers**, `currency` for the column a money field names, `sourceId`, and for
  an override the column of `by` too. A row that throws is `{ exception }` and does not stop the run. A file that is not read for another reason than G names is an exception with the reader's code.
- `crm-exports-run.test.ts`: the titles of G over `EXPORTS`, and `wiring: …` (at least 6) with a small profile written in the test, for two or three tables of `hubspot-en` (some groups, a link by id, a choice, a new field, one table left out): the values and `mapped` of its columns are right by `score`; the left-out table gives no
  rows; the rows of an unread file come from the generator's tables and the file is named in `unread` (a made-up export whose file is a `.vcf` or `.zip` the reader answers `unknown_format` for, told by a reader handed in as `read`, so that the test still holds when TIMPRS05 and S06 are merged); a CSV that cannot be read is an exception; an exception in one row is counted
  as one lost row; the profile that names the wrong system shows in `wrong`.
- `tools/kpi/crm-exports.ts`: `--print` (a line per system with the three figures; under it `limits` with the rows per key and `missing required` with the rows per field; each wrong column with its first wrong row; a line `unread:` and a line `no profile:` with the exports; last line `READINGS ` and one JSON object that holds the figures per system and both
  lists; writes nothing), `--step <id>` (writes `KIMP1a` with `value: { recognised, wrong, rows, columns }`, target, `pass`, `detail` per system with its limits and refused rows, and one `docs/KPI_LOG.md` row), `--gate` (exit 1 below target for any system, **and while any export is unread or has no profile**; `pass` is false then too). Unknown flag: exit 2.

**Report:** `KIMP1a:` with the output of `--print` as it is now (no profile yet), `Repaired:` and `Fixture findings:` (or "none").

## Done when

- typecheck, lint and check pass (`node tools/verify.mjs --only …`); no full verify in this step (`pnpm verify` runs in TIMPPS05 and must then exit 0)
- `crm-exports-run.test.ts` passes with `1a read: hubspot-en` and 6 `wiring:`; the tests of the scorer, of the fixtures and of `packages/intake/test/profile*` pass unchanged but for an added case
- `tools/kpi/test/crm-exports.test.ts` passes: `print: …`, `write: …` (into a temporary root), `gate: …` (each of the four figures missed once, an unread file, a missing profile), `flags: …`
- `pnpm exec tsx tools/kpi/crm-exports.ts --print` exits 0 and with `--gate` exits 1, since no profile exists yet

## Out of scope

- The real profiles (TIMPPS05 to 07b); all systems at target (TIMPPS08b); loading into a database (KIMP1b is TIMPS's).
