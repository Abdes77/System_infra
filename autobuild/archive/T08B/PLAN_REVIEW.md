# Plan review of track T08B

## Round 1

Three critics (completeness and architecture, step design, model and cost). Every finding was
applied; the step ids changed because T08BS01 was split (old S02–S08 are now S03–S09).

- A. Applied: `plan.models` is `["haiku", "sonnet", "opus"]`; no retry or review can reach Fable.
- B. Applied: `workflow-format` has `timeout` 60 (T08BS08 checks `timeout === 60`); runtime checks
  `timeout 25` on the simulate (T08BS05) and schedule (T08BS06) tests and `timeout 40` on the
  whole package (T08BS07); the 1,000 trees run as ten tests of 100 seeds, the schedule sweep as
  one test per zone × `every`, each about 2 s at most.
- C. Applied: T08BS08 has a check that `tools/accept/suites.json` minus the new entry deep-equals
  `HEAD`; the brief says to report BLOCKED naming the cap if the totals break it and never to
  change another entry; `timeout_s` 4800; the brief says the gate re-runs the acceptance command
  and T08BS09 copies the numbers from the files as the gate left them.
- D. Applied: T08BS09 depends only on T08BS07 (listed after acceptance), writes the steps' status
  as it is and `not run` for missing suite rows; `skip_verify` dropped; review is opus at medium
  (chosen over review null) plus a `git diff --numstat` check (no deletion in HOWTO, README,
  BUILD_REPORT, DECISIONS; at most 3 in ARCHITECTURE); the HOWTO recipe names the `Step` union in
  `src/types.ts`, the branch members limited to `nextStep`'s outcomes (`src/next.ts`,
  `src/tree.ts`, `src/simulate.ts`), samples in `test/schema.test.ts` and `test/gen.ts`; the grep
  list includes `src/types.ts`.
- E. Applied: old S01 split into T08BS01 (wiring, types, limits, shapes, every step's zod schema;
  `schema.test.ts`; opus high, review opus high) and T08BS02 (registry and the eight definitions;
  `registry.test.ts`, protected from T08BS03 on; opus high, review opus high).
- F. Applied: `StepTypeDef<S extends { type: string; id: string } = Step>`, unexported
  `WorkflowRef` and `StepCtx`; `Step` is hand-written in `src/types.ts` and each step schema is
  typed `z.ZodType<Extract<Step, { type }>>`; DECISIONS line required in T08BS01.
- G. Applied: one issue per unknown key at `<path>.<key>`; a bad step type at `steps.<id>.type`;
  schedule refinements at `trigger.hour`/`weekday`/`monthDay`; the recipients total at the
  `Recipients` object's path (T08BS01 and T08BS03).
- H. Applied: T08BS03's brief lists the rules of T08BS04 that its valid test bodies must already obey.
- I. Applied: T08BS05 depends on T08BS03 and T08BS04, lists every constraint the generator must
  meet, and reads `src/scope.ts` and `src/template.ts`.
- J. Applied: T08BS04 pins `from`/`to` for every template issue, gives the `{word}` regex, says
  `{{record}}` gives `author_text_formula` only, and fixes the checker call order (formulas in the
  table's member order, then placeholders by template, languages ascending, left to right).
- K. Applied: T08BS02–T08BS07 protect `vitest.config.ts`, `tools/contract-pending.json`,
  `biome.json`, `.dependency-cruiser.cjs`, `tools/checks`, `tsconfig.base.json` and the earlier
  steps' tests; the no-new-dependency check is on T08BS02–T08BS07.
- L. Applied: `canonicalJson` rules (null in arrays, `TypeError` for top-level `undefined`,
  functions, `bigint`, `NaN`/`Infinity` (chosen: throw), `toJSON` objects, cycles; `-0` → `0`),
  each tested; `every: 'hour'` fires at every instant whose local minute matches (the repeated
  hour twice, the skipped hour not at all), exempt from "no wall time twice", with fixed hourly
  cases for both transitions in both zones (checked with Node's ICU); `month` swept on days 28
  (Stockholm), 14 and 7 (New York); DECISIONS lines.
- M. Applied: callConnector declares `status` (number) first; an output named `status` is
  `name_taken` at `steps.<id>.outputs.<i>.name`; tested in T08BS02 and T08BS03; DECISIONS line.
- N. Applied: a var reference needs a `kind: 'record'` entry with `from`; "the trigger record type
  of a body" is defined once (`triggerTypeOf` in `src/trigger.ts`, T08BS02); `unknown_name` at
  `steps.<id>.target` / `steps.<id>.record`; tests; DECISIONS line.
- O. Applied: a formula is 0 to 4,000 characters.
- P. Applied: `timeZone` must match `^[A-Za-z_]+(/[A-Za-z0-9_+-]+){0,2}$`, at most 64 characters,
  and be accepted by `Intl`; offsets and unknown zones refused in tests; DECISIONS line.
- Q. Applied: the union is fixed by `src/steps/index.ts`, the registry is sealed after it and a
  later `defineStepType` throws (tested); the brief forbids the `registry.register({` form and
  protects `packages/config/src/features.ts`.
- R. Applied: reserved `saveAs` names are `invalid_name`, a repeat of another step's `saveAs` is
  `name_taken`.
- S. Applied: the Done-when of T08BS02, T08BS03, T08BS04, T08BS05 and T08BS06 lists the decisions
  to record; T08BS07's code list names `unknown_name` and the `{word}` case of `invalid_template`.
- T. Applied: `trigger.fields` ≤ 100, `values` keys ≤ 200, `callConnector.input` keys ≤ 50,
  languages per text ≤ 20, `outputs[].pointer` a JSON pointer ≤ 200 characters; refused case each.
- U. Applied: `layout.mjs` uses T07B's header and computed success line exactly and inserts
  `'workflow'` after `'config'`; in `.dependency-cruiser.cjs` the folder goes after
  `packages/ui`, the `allowed` entry after `packages/blocks-staff`, `T('workflow')` last in each
  list, and the first comment line is left to T07B. The one-line `packages/server` list still
  conflicts with T07B's rewrite of it; the merge keeps both additions.
- V. Applied: T08BS03 review opus high; T08BS05 builds on sonnet high with an opus high review;
  T08BS07 review opus high, with a note telling the reviewer to check refused files against the
  briefs and the design and to read every `src/` change (allowed only as listed Deviations).
- W. Applied: T08BS05–T08BS09 repeat the export rule where they touch the entry and each brief
  has an "Interfaces" section naming the stable signatures of 4.2a.

## Validate warnings

- No step of kind `harden`: the package is pure, with no tenant data, sign-in, permissions or
  secrets; nothing in it has a security surface to harden.
- The last step is kind `docs`, not `accept`: `autobuild/CHAIN.md` (track session, step 3) puts
  the refresh of the documents after the acceptance run.

## Open point for the chain session

- The time limits of `tools/accept/suites.json` are near their cap: 15,980 s with extras on
  `main` today against 16,200 s (`MAX_EXTRAS_TOTAL_SECONDS` in `tools/accept/run.mjs`, also
  asserted by `tools/accept/test/accept.test.ts`). This track adds 60 s and T01C adds 150 s:
  16,190 s, 10 s below the cap. The next track that adds a suite will break
  `node tools/accept/run.mjs --check --extras` and the test; the cap is shared tooling a track
  may not raise, so the chain session should decide (raise the cap or shorten limits) before then.
