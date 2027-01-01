# TIMPKS01 · Package skeleton, the chosen packages, the types and the table shape

## Outcome

`packages/intake` (`@erp/intake`) exists as an empty but complete package: listed everywhere a package is
listed, browser-safe by a test, with every npm package the track needs chosen and in the catalog, every
type of the design declared once, and `assertTable`. Later steps add one file each and never touch the
set-up again. (Q40.1, Q40.2)

## Read

- autobuild/SPEC.md: "Where the track starts", Q40.1, Q40.2
- docs/design/part-40.md: 13.1, 13.2 (the two tables), 14.1, 14.3 (the types; copy them exactly)
- packages/country-packs/package.json, packages/knowledge/tsconfig.json, packages/money/test/imports.test.ts
- tools/checks/layout.mjs, tools/checks/pins.mjs (`allowedMajor`), pnpm-workspace.yaml (catalog),
  .dependency-cruiser.cjs (lines 1 to 95 and the `@erp/script-sdk` loop with its `packages/stock` line)
- docs/DECISIONS.md: the last 10 lines (where the new section goes)

## Owns

- packages/intake/package.json, tsconfig.json, src/index.ts, src/types.ts, src/table.ts,
  test/imports.test.ts, test/table.test.ts
- added lines only in: tools/checks/layout.mjs, tools/checks/pins.mjs, .dependency-cruiser.cjs,
  pnpm-workspace.yaml; pnpm-lock.yaml through `pnpm install`; docs/DECISIONS.md (new section at the end)

## Do not change

- Any other package, app, tool or root file; vitest.config.ts (its `browser` project already takes
  `packages/intake`). Do not create `packages/intake-files`: another track builds it on another branch.

## Interfaces

**The package.** `package.json` like country-packs: `"sideEffects": false`, one export `"."` →
`./src/index.ts`, dependencies `@erp/money` (`workspace:*`) and, all `catalog:`, `zod`,
`libphonenumber-js`, `date-fns`, `@noble/hashes` and the packages chosen below. `tsconfig.json` like
packages/knowledge (`"include": ["src", "test"]`, `"types": ["node"]`), so fixtures and tests are typed.
In `.dependency-cruiser.cjs`: the folder in `folders` (alphabetical), `'packages/intake': [T('money')]` with
a comment, and `continue` for it in the script-sdk loop beside `packages/stock` (it imports `@erp/money` and
nothing else of the workspace). No other package gets it in its `allowed` list: TIMPS adds `server`.

**Choosing packages (builder rule 14).** Do one short search (installed packages, then the npm registry) and
write a table `Used:` in your report: each need of the track, the code of this repository or the package it
uses, version, licence, why. The planner's findings of 21 December 2026, to confirm with `npm view`:

| Need | Use |
| --- | --- |
| minor units, ISO codes, zone names, half away from zero | `@erp/money`: `currencyDigits`, `isCurrency`, `isTimeZone`, `roundHalfAway` |
| phones | `libphonenumber-js` (in the catalog); same calls as `normalizePhoneKey` of packages/server/src/inbox/leads-resolve.ts |
| dates by pattern | `date-fns` 4.4.0: it is already in the catalog (the spec says not yet) |
| parsing without the process's zone | `@date-fns/utc` 2.1.1 (MIT): `parse(…, { in: utc })` takes 7 µs; `@date-fns/tz` as context takes 117 µs |
| offset of a zone | `@date-fns/tz` 1.5.0 (MIT): only `tzOffset(zone, date)`. Its own parsing picks the second of two repeated times in Stockholm and the first in New York, so it never decides that |
| likeness of two strings | `leven` 4.1.0 (MIT, ESM, no Node module, maintained, has `maxDistance`); `fastest-levenshtein` 1.0.16 (MIT) had its last release in 2022 |
| SHA-256 | `@noble/hashes` (in the catalog) |
| the plan's format | `zod` (in the catalog) |
| seeded generators in tests | the `mulberry32` of packages/tax/test/calc-generate.ts (workspace code) |
| headers' meaning, column kinds, the plan, applying it | nothing found; this track writes it |

Take another allowed package only if one of these fails; say why. Exact versions in the catalog, each new
name with its major in `allowedMajor` of `pins.mjs` with a one-line comment (use, step, licence). pnpm has no
release-age setting here; take no version published in the last 14 days.

**Types.** `src/table.ts`: `Cell`, `SourceTable`, `SourceBundle` word for word as design 14.1, and
`assertTable(table: SourceTable): void`, which throws a `TypeError` naming the first broken rule, checked in
this order: a column name that is empty or only white space (its index); a repeated column name, compared
exactly (its index); a row whose length is not `columns.length` (row index, both lengths); a cell that is
neither text nor `null` (row and column index). The message names the table and indexes, never a cell's text.

`src/types.ts`: every type of design 14.3 word for word (`TargetType`, `TargetField`, `ColumnProfile`,
`ColumnMatch`, `IntakePlan`, `PlanObject`, `PlanField`, `OptionRef`, `Transform`, `AppliedRow`, `IntakeValue`,
`RowIssue`) and, for what the design writes in prose:

```ts
export type ColumnKind = ColumnProfile['kind'];
export type Dictionary = Readonly<Record<string, readonly string[]>>;     // concept -> headers
export type PlanIssueCode = /* the 19 codes of design 14.3, the two warnings included */;
export interface PlanIssue { path: string; code: PlanIssueCode; level: 'error' | 'warning' }
export interface ProposeHints { defaultCountry?: string; defaultCurrency?: string; zone?: string; allowNewFields?: boolean }
export type OpenItem = { kind: 'type_unknown'; table: string }
  | { kind: 'column_unmatched' | 'date_order' | 'reference_unresolved'; table: string; column: string };
```

`src/index.ts` exports all of these types and `assertTable`, by name.

**Browser-safe by test.** `test/imports.test.ts` (first line `// @vitest-environment node`), adapted from
packages/money: every file under `src` imports only relative paths inside `src`, `../dictionaries/<x>.json`,
or the exact list of packages above; no `node:` module, no bare Node name; `process`, `Buffer`, `require`
and `__dirname` appear in no file of `src` (comments left out). It proves its own refusals as that file does.

**Decisions to write** (new section `## Final build, track TIMPK` at the very end of the file):
- `- TIMPKS01:` the package table in one line per chosen package (what, version, licence, why not the other).
- `- TIMPKS01: two date-fns companions instead of design 14.3's one time-zone package: @date-fns/utc parses (15 times faster than @date-fns/tz as a context), @date-fns/tz gives only the offset of a zone.`
- `- TIMPKS01: @erp/intake also uses isTimeZone and roundHalfAway of @erp/money, beside the two names of design 14.3 (nothing is written twice).`
- `- TIMPKS (plan): the steps' gates run the step's own checks, typecheck, lint and check, and require the builder's report line "Verify: exit 0" of a full pnpm verify (autobuild/CHAIN_C.md, difference 8); no agent runs on fable, so fable is not in the plan's models.`

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- **Order of proof.** First this step's own checks, repaired until they pass. Print them (do not open the long
  autobuild/plan.json, never edit it); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPKS01').checks)console.log(c.cmd||c)"`
  Then the full verify, last and once. After its `exit 0` repeat nothing it contains.
- **Full verify.** `pnpm verify` takes 20 to 25 minutes here and the gate does not run it for this step. In the
  background: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpk-verify.log 2>&1 &` and wait with
  calls under ten minutes, repeated until the last line is there:
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpk-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when that line is `exit 0`, write `Verify: exit 0` on a line of its own in your report, and
  `Verify time: <seconds> s`. A failing test of this package: repair the code. A failing test elsewhere: run its file alone; if it passes, start the full verify
  again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised
  limit or timeout, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPKS01.md`; other files there belong to other tracks.
- Test titles named here are the text of the `it`, not of its `describe`; the counts are minimums.
- Decisions go at the very end of `docs/DECISIONS.md` under `## Final build, track TIMPK`, one line each, starting
  `- TIMPKS01:`. A choice you make that no brief settles gets such a line too.
- Reviewer: after a change outside `docs/` run this step's checks and the full verify again (this step touches files
  every package uses), and write `Verify: exit 0` in your report.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `node tools/verify.mjs --only check` exits 0 (it holds the layout, pins, imports and licence checks), and
  `pnpm install --frozen-lockfile` too
- `pnpm test packages/intake/` passes: `imports.test.ts`, and `table.test.ts` with one test per broken rule and a good table
- `pnpm exec esbuild packages/intake/src/index.ts --bundle --platform=browser --format=esm --outfile=.tmp/intake.js` exits 0
- the report has the `Used:` table, a `Rule 14:` line (what was searched) and a line `For the chain session:` saying that
  `tools/checks/pins.mjs` got added lines although difference 2 of autobuild/CHAIN_D.md does not name it, and that
  track TIMPR probably adds lines there too

## Out of scope

- Every function but `assertTable`; the documents of Q40.11 (TIMPKS11).
