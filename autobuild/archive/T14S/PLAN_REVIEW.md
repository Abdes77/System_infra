# Plan review of track T14S

Round 1: three read-only critics (model and cost, completeness, step design). Each finding below is
one line: applied, or not applied with the reason. `node autobuild/ab.mjs validate`: valid, 0 errors.

## Model, effort and cost

- C1 (MUST) `models` without fable: applied, `["haiku","sonnet","opus"]` as T14C and T16V, so no retry or third reviewer can reach fable.
- C2 lower `max_attempts`: not applied; `autobuild/CHAIN.md` step 3 fixes 4.
- C3 T14SS09 without full verify: applied; its gate is the `docs` check, `findings.mjs --report` and `verify.mjs --only check` (T16VS08 precedent), the brief says so.
- C4 T14SS09 review null: applied (the `docs` check pins every required file, day, reading and word).
- C5 T14SS01 build opus high, review opus medium: applied.
- C6 T14SS02 review opus medium: applied.
- C7 T14SS06 tests and sources only, review null: applied; it reports wrong values under `Wrong values:` for T14SS07, its data files but the two `pack.json` are protected, and a gate check requires `shipped.node.test.ts` (node) and the `Sweden pack as a whole` block.
- C8 T14SS07 review opus high: applied.
- C9 T14SS05 lower: not applied; sonnet high stays.
- C10 exact wait command for the full verify: applied with D8/D9: every gate note gives the detached start, a poll of at most 9 minutes per call, a per-step log `.tmp/<step>-verify.log` ending `exit 0 in <n> s`, at most three full runs; the gate runs `t14s-checks.mjs verified <step>`, which compares the log's last line with the report's `Verify:` line.
- C11 drop the duplicate `se.test.ts` run from T14SS02 to T14SS06: applied; T14SS02 and T14SS04 instead run the vitest-JSON `titles` check.

## Completeness

- A1 (MUST) domestic reverse-charge sales unsupported: applied; no new code, the domestic `AE` mention case is dropped (T14SS05), a `- T14SS04:` line, and a `For the chain session:` line in T14SS04 and T14SS08 that part 15 must refuse `AE` for a buyer in `SE`.
- A2 (MUST) OSS output VAT and OSS sales accounts: applied in T14SS03 and the `chart` check (exactly one of each, "OSS" in the English name); T14SS08 tells the chain session that T18L (L4) books every `OSS_*` code there.
- A3 + D2 (MUST) rate classes: applied; a rate both reduced and parking goes once into reduced/reduced2, parking only alone (LU 14 %), a third reduced rate is left out with a `- T14SS01:` line; the `eu` check refuses two classes of one state at the same rate on 2026-12-08.
- A4 + D7 T14SS01 tests stable for later steps: applied (no `PACKS` ids, `listPacks`, `packFor('SE')`, version, checkedOn, sources or reduced values in eu/layer-codes tests; the `se` point moved to T14SS02); T14SS06 keeps the starter value where a source disagrees and reports it.
- A5 food VAT cut: applied; test and `tax` check that `S12`/`S6` have no row from 2026-04-01 to 2028-01-01, a `For the chain session:` item in T14SS08, a `docs/HUMAN_TODO.md` item in T14SS09 checked by `docs`.
- A6 mention conditions take the category: applied (`any` of reason and `AE`/`K`/`G`; `eu-oss` by reason only), recorded as a widening of P6 by a `- T14SS01:` line; chosen `AE`, `K` and `G` cases added to T14SS05 and the `invoice` check.
- A7 + D3 T14SS07 timing without assertion: applied (measured, written under `Probed:`).
- A8 boxes in SKV 4700 form order: applied in T14SS04 and the `return` check.
- A9 `docs` check: applied; the se `checkedOn` day in the chart, return and pack.json items and a required `packs/se/tax.json` item.
- A10 XI consumer goods: applied in T14SS07 cross-check 4, recorded with the S6/reduced2 gap and passed on by T14SS08.
- A11 limited companies: applied; `- T14SS03:` and `- T14SS05:` lines and a `docs/HUMAN_TODO.md` item (`INK2`, checked by `docs`).
- A12 fixed test titles: applied; `rate <code> <day>` twice per rate row and `OSS <CC> <rateClass>` once per foreign entry from T14SS02, checked by `titles` and counted by `kc2`.
- A13 domestic purchase base in no box, OSS exclusion load-bearing: applied (`return` probe; T14SS04, T14SS08 and the BUILD_REPORT "Not verified" of T14SS09, which the `docs` check requires to name T18V and OSS).

## Step design

- D1 (MUST) case names of at most 40 characters: applied; the `return` check enforces it and T14SS04's gate runs the vitest-JSON `titles return` check.
- D4 T14SS07 runs `cross.test.ts` by name: applied.
- D5 protect lists match the "do not change" lines: applied (`packs/eu` from T14SS02, `se/tax.json` from T14SS03, `chart.json` from T14SS04, `reports.json` and `src/registry.ts` in T14SS05 and T14SS06; T14SS06 keeps only the two `pack.json` open for sources).
- D6 return cases in T14SS07: applied by protection (a wrong case is reported under `Review items:`), the simpler of the two options.
- D10 K6 readings in the build report: applied; T14SS09 reads `autobuild/kpi.json` and the `| T14SS08 | K6 |` row, and `docs` requires its navigation and shell values in the section.
- D11 line references: applied (ChartSection 1084 to 1089, ReportDef/BoxDef/FigureSelector 1090 to 1100, TaxSection 1065 to 1079, InvoiceSection 1101 to 1113; `src/registry.ts` in T14SS04's Read).
- D12 `autobuild/SPEC.md` outline aligned with the plan: applied (models, reviews, the skeleton moved to T14SS02, T14SS05 after T14SS02, the acceptance command).
- D13 T14SS06 without review: applied with C7.
- D14 `schema` subcommand: applied (ajv 2020 on the raw eu, and the raw and resolved se once it exists), in the gates of T14SS01 to T14SS07.
- D15 T14SS08 BLOCKED wording: applied as T15JS07 (BLOCKED only for a cause in files the step may not change, or after three full verify runs; a retry whose commands now pass is DONE with the earlier failure under `For the chain session:`).

## Validate warning

- "the last step should be kind accept": answered; the documents step comes after the acceptance step by `autobuild/CHAIN.md` step 3 ("the acceptance run, then the refresh of the documents"), as in T14C, T15J and T16V.

## Fable

- The track owes no Fable work: no step or review runs on fable (`models` lists no fable), and no step changes tenant isolation, sign-in, permissions or a frozen contract file, so no independent review is owed either.
