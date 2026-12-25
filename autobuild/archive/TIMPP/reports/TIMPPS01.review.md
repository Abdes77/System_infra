# Review of TIMPPS01

## Found and repaired

1. **A mapping lost without a word (low).** The brief allows `__proto__` as a key only as an ordinary name or refused. In the `map` of a `choice` or `multiChoice` a profile with that key was accepted and came out without the entry, because the record in `planSchema` drops it. No prototype was changed. `profileSchema` now looks at these maps before `planSchema` does and refuses the key at `tables.N.object.fields.N.transform.map`. `planSchema` is unchanged.
   - `packages/intake/src/profile.ts`; one case more in `packages/intake/test/profile.test.ts` ("names of prototype members are names like any other, or refused"); one line at the end of `docs/DECISIONS.md`, which replaces the last sentence of the step's line on `__proto__`. The first of the three choices in the step's report is out of date in the same way.

## Found, not changed

2. **The table of existing code misses `papaparse` (low, for TIMPPS04a1).** The row "Bytes of a CSV" calls the quoting of cells new. `papaparse` is a dependency of `packages/intake-files`, and its `unparse` quotes cells. TIMPP-DETAILS E prescribes one small function, so the row follows the plan, but it does not give the reason rule 14 asks for. TIMPPS04a1 should use `unparse`, or say why it does not (the fixtures lie in `templates/`, which has no dependency on that package).
3. **For TIMPPS02b, as the step's report says:** a reference `by: 'sourceId'` to a table whose object has no `sourceId` passes the schema. B8 does not list it, and `planIssues` reports it as `unknown_column`.

## Checked

- B1 to B9 against the schema: every place that names a group, references (by id, by column, to a table left out), alternatives, overrides, sizes, unknown members at every depth, both or neither of `object` and `leaveOut`.
- The tests: each refusal is compared with its place; the limits are tested at the limit and one over; no test is skipped.
- The report's claims on `readSource`, `proposePlan`, `applyPlan`, `findOption`, the makers in `packages/intake-files/test/make` and the exports of `tools/kpi/lib.mjs` and `tools/seed/templates.mjs`, against the tree.
- No word of the CRM template, no copied file, no new dependency, no frozen contract file changed.

## Run after the change

- The step's checks from `autobuild/plan.json`: all exit 0 (1115 tests, every label counted; the browser build without a warning). The check that depends on this file was run as its three commands, next line.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- Not run: the full `pnpm verify`. TIMPP-DETAILS A forbids it to the reviewer; the `Verify: exit 0` in the step's report is from before this change, and the next full run covers it.
