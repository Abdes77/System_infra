# TAS8S08br: review

One small gap in the tests, repaired. No fault found in the product code; none of it was changed.

## Found and changed

1. **Low, missing test.** `docs/DECISIONS.md` says that an entry or a change with a member the types do
   not know is never covered. For a member beside `fieldId` and `value` inside `values`
   (`{ fieldId, value, mode: 'append' }`) `decide.ts` does this, but no test noticed when that guard was
   taken out. Added to `packages/server/test/assistant/decide.test.ts`: "never covers a value with a
   member more, in the entry, in the change or in both". It fails without the guard and passes with it.

## Checked

- `decide` read against the brief and design D4, D6 and 4.1, not against the table. 2,000,000 random
  inputs, many outside the types (unknown class or mode, boxed values, negative, fractional or `NaN`
  `savesInTurn`): `run` was never given outside the rules.
- `permitCovers` against a comparison written separately (deep equality of the fields as a map):
  1,000,000 random permits and changes, 240,381 of them covered, no difference. Among them were equal
  entries, used entries, values equal by `==` only, ids and texts with quotes in them, and lone surrogates.
- `covers` against the input schemas of `records.create` and `records.update`: `id`, `commandId`,
  `expectedVersion`, unknown members.
- Sixteen changes to `decide.ts` and `rules/records.ts`, one at a time, each run against `decide.test.ts`:
  fifteen were caught, the sixteenth is the gap above. Both files were restored after each.
- The change to `rules.test.ts`, outside "Owns": needed, because the brief has `rules/records.ts` ask
  `permitCovers`. It allows that one import in that one file and holds `decide.ts` to a type-only import.
- `KAS2` in `tools/kpi/assistant.mjs`: too few cases, or a line that is not complete, is no reading. The older
  KPI tests keep their expectations.
- The specification files `decide-cases.ts`, `decide-expected.ts` and `decide-table.test.ts` are not in the
  diff. No frozen contract file changed. No file was copied, so `THIRD_PARTY.md` needs no row.

## Commands

- `pnpm test packages/server/test/assistant tools/kpi/test/assistant.test.ts`: 12 files, 370 tests passed.
- `KAS_STEP=TAS8S08br pnpm kpi:assistant --gate`: exit 0; KAS2 0 of 12000 differ; KTAS8F p95 1.575 ms. This
  run updated `autobuild/kpi.json` and added two rows to `docs/KPI_LOG.md`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- No full `pnpm verify`: the brief asks the reviewer for one only when product code changed.

## Note on the order of reading

The brief asks the reviewer to open the builder's report only after forming findings. My first command
printed it together with the brief, so I had seen it before I read the code. The checks above were run
anew and do not rest on it, but this review was not blind to the report.
