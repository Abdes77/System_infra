STATUS: DONE

# TAS8S08br: `decide`, `permitCovers`, `covers`, KAS2

Verify: exit 0 in 1966.8 s

## Done when

- `pnpm test packages/server/test/assistant tools/kpi/test/assistant.test.ts` passes:
  `Test Files 12 passed (12)`, `Tests 369 passed (369)`.
- `KAS_STEP=TAS8S08br pnpm kpi:assistant --gate`: exit 0.
  `KAS2_RESULT {"cases":12000,"wrong":0}`; `KAS2: 0 of 12000 generated decisions differ; target met`;
  `KTAS8F: findActions p95 1.58 ms over 50 queries; target met`. `autobuild/kpi.json` holds `KAS2` with
  `value 0, pass true`; the rows are in `docs/KPI_LOG.md`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
  (38.6 s, 7.1 s, 124.8 s).
- One full `pnpm verify` after all of that, log `.tmp/verify-TAS8S08br.log`: `verify: ok in 1966.8 s`,
  exit 0. That is 33 minutes, longer than the 20 to 27 the brief expects. No code changed after it.

## What was built

- `packages/server/src/assistant/decide.ts`: `decide`, `permitCovers`, `savesKey`, the two limits and
  `membersOf`, which `covers` uses to read an input. It imports types only.
- `covers` on `records.create` and `records.update`; exports in `assistant/index.ts`.
- `KAS2` in `tools/kpi/assistant.mjs`. Fewer than 10,000 cases is no reading, so never a pass.
- `packages/server/test/assistant/decide.test.ts`, 65 tests: KAS2, inputs outside the types, values
  equal by `==` only, two equal entries, prototype, getter and `NaN` cases, `covers` with inputs the
  contract's own schemas accept. Eight guards were taken out of `decide.ts` one at a time. Six trials
  failed a test at once; the guards against `__proto__` and hidden members did not, so tests were
  added, and both trials then failed one.

Code and table agree in all 12,000 cases; the frozen files are unchanged.

## Choices (also in `docs/DECISIONS.md`)

- `permitCovers` itself never covers a create that names a record, a field named twice, or an entry or
  change with an unknown member.
- Anything with a getter, a hidden or symbol member, another prototype or an own `__proto__` cannot be
  compared. A malformed entry covers nothing; other entries of the same permit still count.
- Not in DECISIONS: a change without any field is covered by an unused entry that also has none ("exactly
  the same fields"). TAS8S08cr decides whether a message can give such an entry.

Deviations:

- `packages/server/test/assistant/rules.test.ts` is outside "Owns" and was changed. It allowed files in
  `rules/` to import at run time only from their own folder, but the brief has `rules/records.ts` ask
  `permitCovers` of `../decide.ts`. The test now allows that one import in that one file, and also
  proves that `decide.ts` has a single, type-only import.
- `tools/kpi/test/assistant.test.ts`: the older tests feed one printed line, so they now measure
  `KTAS8F` alone; with two KPIs in the table that line is no longer a whole run. Their expectations are
  the same, and new tests cover KAS2 and both KPIs together.

Reuse (rules 14 and 15): the types `Permit`, `CoversOf`, `ActionClass` of `rules/types.ts`,
`countDailyKey` (named for the caller, not called here), the generated cases, the KPI command. No search
for outside code: the rule is specific to this platform.

Skipped: none.

UI deferred: none.
