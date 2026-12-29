# TIMPCS01 · The wishes from a plan and a platform

## Outcome

One pure function turns an import's plan, and what a connected platform says of itself, into the `Wishes` that `intake-setup` takes; a second tells
which set-up item belongs to which place of the plan. The template's hints can reach the server at run time.
(The spec's report "what exists" is `autobuild/steps/DIFFERENCES.md`; this id took a part of TIMPCS04.)

## Read

- autobuild/SPEC.md (Q40.517, Q40.574); autobuild/steps/DIFFERENCES.md (D4, D7, D21 to D24, D31, D36)
- docs/design/part-40-settings.md P6 to P9, P25, 5.1; docs/ARCHITECTURE.md, "Set-up proposals of an import (track TIMPCB)"
- packages/server/src/intake-setup/{index,types,names,template}.ts; packages/server/src/intake/plan.ts (`needsOf`), stage.ts (`cleanText`, `cut`,
  `addSourceInfo`), sources/define.ts (`SourceField`, `SourcePipeline`), targets.ts; packages/intake/src/{types,plan}.ts (`FILLS`, `LIMITS`)
- packages/server/test/intake-setup/{support,gen}.ts; apps/client/server/index.ts

## Owns

- packages/server/src/intake/setup-wishes.ts (pure: no database, no clock), packages/server/src/intake/template-setup.ts (new)
- packages/server/test/intake/{setup-wishes,template-setup}.test.ts (new)
- apps/client/server/index.ts: the import and the registration; packages/server/package.json: one line in `exports`

## Do not change

- `packages/server/src/procedures/builder.ts` and `publishing.ts`, `packages/config/**`, `packages/permissions/**`, `packages/records/**`,
  `packages/intake/**`, `packages/server/src/intake-setup/**` (a defect there: report it, do not repair it), `docs/contracts/**`,
  every `test/contract/**`, every screen. No row in `autobuild/UI_DEFERRED.md`.
- Files of tracks TIMPS and TIMPS2, built now on other branches: `intake/{load,rows,undo}.ts`, `contract/intake/{load,undo}.ts`,
  `intake/settle.ts`, the jobs of a load and an undo.

## Interfaces

```ts
export interface SourceInfoPage { kind: 'fields' | 'pipelines'; object: string; items: readonly unknown[] }
export function wishesOf(input: { plan: IntakePlan; info: readonly SourceInfoPage[]; targets: readonly LiveObject[]; // what the person sees and may import into
  language: string; before?: Wishes; // the stored wishes of the last proposal
}): { wishes: Wishes; more: number; passedOver: number };
/** Per place of the plan the key of its set-up item (`wishKeys`): what TIMPCS06 settles by. */
export function placesOf(plan: IntakePlan, wishes: Wishes, targets: readonly LiveObject[]): PlanPlaces;
// template-setup.ts
export function setTemplateSetup(byTemplate: Readonly<Record<string, unknown>>): void; // template id -> parsed setup.json
export function templateHintsOf(pins: readonly Pin[]): TemplateHints;                  // of all pinned templates; none: { types: {} }
```

- **From the plan.** One wish for each thing `needsOf` counts, by the same identity: a new type, a new field of a type, a new option of a field
  by `labelKey`. Two tables that name the same new field give one wish. A test compares the counts with `needsOf` over generated plans. New options of
  a **new** field are that field's `options`; of an existing field an entry in `Wishes.options` with `key` `<typeId>:<fieldId>`. The key of a plan's
  option is its `labelKey`. A plan knows no plural: `pluralLabel` is the label. No text of a cell comes in but the option labels the plan names itself.
- **A reference** takes its target from the plan: the table it names, as existing or new type; none: `target` stays out.
- **From the platform** (D22 to D24), only for tables the plan takes, joined by table and `SourceField.column` = the plan's `from.column`. A choice
  field gets the options no row held, joined with the plan's by `labelKey`; the plan's type stays. The label of the source replaces the plan's only
  where the plan's label is still the column's name. Pipelines: the field `SourcePipeline.field` gets `role: 'pipeline'` with the pipelines as options; the
  stage column (D24) gets `role: 'stage'`, its options in the order pipeline, then `order`, with `outcome` when it is not null. A pipeline field or
  stage column the plan does not take is no wish. **Tags** (D31): a multiple-choice column of the plan whose name or `SourceField.key` is `tag` or `tags` by
  `labelKey` gets `role: 'tags'`; every other one is matched by its name.
- **From `before`** (D36): `look` is copied. When `info` is empty (source info goes after 30 days), a wish of the plan with an equal key takes label, role, options, order and
  outcomes from there. A wish the plan no longer has is never taken from there.
- **Every item of source info is JSON of another track**: checked by a strict-enough zod shape one by one; a wrong one is passed over and counted, and
  never throws. The runner's own shapes in `sources/run.ts` may be reused if they are exported; do not export more of that file.
- **Hostile text** (case 58): labels go through `cleanText`, white space is folded, at most 200 characters by `cut`; a label that is empty then: a wish of
  the plan takes its key, one of the platform is passed over. Text of a formula stays text.
- **Limits** (D7): order types, plan fields, plan options, platform-only ones; stop at 500 wishes or 1,048,576 bytes of JSON, whichever comes first, never
  half a wish and never a field without its new type; `more` counts the rest.
- **Hints.** `setTemplateSetup` runs each entry through `parseTemplateHints`; a broken one is left out with one log line of a code, and the server starts
  all the same. `apps/client/server/index.ts` gives it `templates/crm/intake/setup.json` under the id in `templates/crm/template.json`, by JSON imports
  (`with { type: 'json' }`, as `ai/builder-help.ts` does), so the bundle of `tools/build/functions.mjs` holds them. No word of the CRM enters
  `packages/*/src` (`no-crm-code`). A type key that two templates name: the first pin wins.

## Working on this machine

- It has 4 processors and 15 GB. Split slow commands that do not depend on each other and share no database, port or output file, and run
  them side by side in one call. `node autobuild/steps/timpc-checks.mjs static` does so for typecheck, lint and check (about 90 to 180 s). Two vitest runs may not
  (one test database). Every check still runs as often as planned. A script you write to measure or check ends within about a minute.
- `pg_ctlcluster 16 main start` first. Format: `pnpm exec biome check --write <paths>`.
- A test file that changes something process-wide (environment, a registry, module mocks) undoes it at its end, as `whole-path.test.ts` does.
  Never touch `tools/test/count-baseline.json`; name a renamed test in the report under `For the chain session:`.
- **The whole `pnpm verify` comes last and you do not wait for it**: it takes 2,300 to 4,300 s here. First everything of "Done when". Then count the tenants of `erp_test` (`platform.tenants`), run
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, `vacuum analyze` the database, count again; both counts go into the report.
  Then write the report, with `Log: /tmp/TIMPCS01-verify.log` and, alone on a line, `Verify: runs`. Then start the run, with nothing heavy beside it, and end:
  `setsid nohup node autobuild/steps/timpc-checks.mjs whole TIMPCS01 > /dev/null 2>&1 &`. This is your leave for one command after the report (RULES rule 13). Change no file after it.
  The track session waits, writes `Verify: exit 0` when the log says so, and runs the gate. Never write that line yourself.
- **After a red run** you are a fresh builder and get the failing part of the log. A failure this step caused is yours to repair. A time limit outside the
  step: run that file alone and say so in the report. Then end as above, with a new whole run.
- **Reviewer:** never a whole `pnpm verify`. Changed code: the tests of "Done when", then `static`, and in the review the line
  `Verify: tests of the changed parts, typecheck, lint, check exit 0` and a list `Changed after the whole run:` with the path of every file you changed or added (the next
  step's run covers them). Changed only `docs/`: `Verify: documents only, check exit 0`. Changed nothing: neither.
  For each refusal ask: would its test still pass without the check it names? Take it out once, see the test fail, put it back.
- The report has `Rule 14:` (what was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).

## Done when

- `pnpm test packages/server/test/intake/setup-wishes.test.ts packages/server/test/intake/template-setup.test.ts` passes, with tests named
  `plan:` (counts as `needsOf` over at least 50 generated plans; equal input, equal result; no cell of an example), `platform:` (joined field is one
  item; two pipelines with 12 stages; `null` outcome; a table and a pipeline field the plan leaves out; every wrong shape counted), `tags:` (by the platform's key under another label; another
  multiple-choice column gets no role), `before:` (look kept; pages swept; a wish that is gone), `hostile:` (control characters, 10,000
  characters, `=1+1`, `__proto__`), `limits:` (10,000 new fields give 500 wishes and the right `more`), `places:` (each new thing of a plan has its item)
  and `hints:` (registered; unknown template; broken entry; one named `hints: bundled`: `buildFunctions({ app: 'client', functionsOnly: true, outDir })` of `tools/build/functions.mjs` into a temporary folder, about 2 s,
  has `templates/crm/intake/setup.json` in its `metafile` with bytes in the output; the folder is removed)
- the result of `wishesOf` goes through `proposeSetup` and `setupOps` on the CRM template without a problem (a test)
- `grep -q 'setTemplateSetup(' apps/client/server/index.ts`: without that call production has no hints and no other test sees it
- `node autobuild/steps/timpc-checks.mjs static` exits 0, run once, before the whole verify; the whole verify is started last and the report says `Verify: runs`

## Out of scope

- Reading the plan or source info from the database, the 500 items' choices, any procedure (TIMPCS04); reading a platform (TIMPVW).
