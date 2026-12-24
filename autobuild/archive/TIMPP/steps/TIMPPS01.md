# TIMPPS01 · What exists; the profile format

## Outcome

A profile, the data file that says how the tables of one system's export become records, has a checked format in `@erp/intake`. The report says for each thing this track needs which existing code it uses, so that no later step writes it again. (Q40.40)

## Read

- `autobuild/SPEC.md`: "Where the track starts", Q40.40; `autobuild/steps/TIMPP-DETAILS.md` A and B (B is the contract)
- `docs/design/part-40.md` 14.3 (the plan) and M15
- `packages/intake/src/index.ts`, `types.ts`, `plan.ts` (`planSchema`, `LIMITS`), `headers.ts` (`normalizeHeader`); `packages/intake/test/imports.test.ts`, `test/plan-samples.ts`
- `packages/intake-files/src/index.ts`; `packages/intake-files/test/make/bytes.ts`, `make/archive.ts` (exports only)
- `tools/seed/templates.mjs`, `tools/seed/crm-seed.test.ts` (how `templates/crm` is loaded and tested)

## Owns

- packages/intake/src/profile.ts, packages/intake/test/profile.test.ts, packages/intake/test/profile-samples.ts (new)
- packages/intake/src/index.ts (one export line for the schema, one for its types); packages/intake/test/surface.test.ts only as TIMPP-DETAILS A allows, if it is there
- docs/DECISIONS.md (the heading `## Final build, track TIMPP` at the very end, and lines under it)

## Do not change

- Every other file of `packages/intake` and `packages/intake-files`; `tools/**`, `templates/**`.

## Interfaces

- `profileSchema` (zod) and the types `Profile`, `ProfileTable`, as Q40.40 with B1 to B9. An unknown member is refused at every depth, and a table with both `object` and `leaveOut`, or with neither. `notes` maps a language code (`^[a-z]{2}$`) to a text of at most 2,000 characters.
- `object` is checked **by `planSchema`**, not by a second description of a plan object: its inner schemas are not exported, but `planSchema.shape.objects.element` is reachable in the installed zod (tried while planning), and parsing `{ version: 1, objects: [object] }` works too. Several fields with one `to` pass `planSchema`; that they are
  alternatives is our rule (B6). Name what you took.
- `test/profile-samples.ts`: made-up profiles and tables for this step, TIMPPS02a and TIMPPS02b, in neutral words (`person`, `organisation`, `sale`): two profiles with three tables and one left-out table each, references, a joined column, a currency column, a choice with two overrides, alternatives for one field, a new field, a group without a field.
- Every name is looked up in a `Map` or `Set`; `__proto__` and `constructor` as alias, id or key are ordinary names or refused, never a change of a prototype.
- **Rule 14:** nothing generic is written here: the checker is zod, already installed. In the report a table `need | existing code or package | step that uses it` for the whole track: plan format and its checks, header form, type and field matching, reading files, making CSV and zip bytes, loading a template, its types as `TargetType`, test
  runner, KPI writing (`tools/kpi/lib.mjs`). "New" only where nothing fits, with the reason.

**Decisions to write:** B1, B3, B4, B5 (left-out tables: why), B6, B7 (override: why the plan format needs it), B9, each one line; where the tests of template data run (`tools/seed`, because the test runner does not collect `templates/**`).

## Done when

- `pnpm verify` exits 0 (run by you as TIMPP-DETAILS A says; the report has `Verify: exit 0`)
- `profile.test.ts` passes: 16 titles `schema: …` (good samples; each refusal of B8 on its own; both or neither of `object` and `leaveOut`; a reference to a left-out table; an override on a field that is no choice; alternatives accepted; unknown members at three depths), 5 titles `limit: …` (each size at its limit passes, one more is refused)
- the package still builds for the browser, and `imports.test.ts` passes unchanged
- the report has the table above and a line `Readers today:` saying what `readSource` reads now

## Out of scope

- `matchProfile` (TIMPPS02a), `planFromProfile` (TIMPPS02b), any profile of a real system.
