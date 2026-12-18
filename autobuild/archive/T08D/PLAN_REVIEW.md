# Plan review of track T08D (chain B scope, 18 December 2026)

Scope: `autobuild/SPEC.md`, last section "Scope for chain B (18 December 2026): the parts without a
screen". The old screen steps T08DS01 to T08DS11 of the step outline are not planned; the new steps
are renumbered from T08DS01.

## Warnings of `node autobuild/ab.mjs validate`

- No step of kind `harden`: the track adds pure, browser-safe TypeScript modules only (no table,
  procedure, feature key, sign-in, permission or isolation change, no I/O). There is nothing to
  threat-model beyond what the reviews of T08DS01 and T08DS04 (opus, high) read; the server keeps
  checking every draft operation and publish as before.

## Choices

- Every build and review is on opus (owner's rule for this run: no fable, never max); high for the
  tree model, the starters and the builder model, medium for documents and acceptance.
- No independent review step: no change to tenant isolation, sign-in or permissions.
- No new acceptance suite in `tools/accept/suites.json`: the existing `workflow-format` suite and
  the KPI suites cover the scope; the acceptance step reads them and runs the K1 and K2 gates.
- Documents before acceptance, so the last step is `accept` and measures the final tree.
- Steps are numbered T08DS01 to T08DS06 for this run; the deferred screens keep the spec's old
  ids and are always written "old T08DS0x" (documents, DECISIONS, UI_DEFERRED).
- A `pnpm verify` over its 1,000 s limit while the track's own code is green pauses the track
  (`node autobuild/ab.mjs pause "verify over 1000 s on main, not own code"`); it is not retried as
  a step failure, and the limit is never raised.

## Round 1 (three critics: completeness and architecture, step design, model and cost)

1. Split the builder step into draft side and issue side; renumber documents and acceptance:
   applied (T08DS03 draft side, T08DS04 issue side, T08DS05 documents, T08DS06 acceptance;
   `depends_on` repointed; "old T08DS0x" for screens; the renumbering line above). Milestones
   became three so no milestone has four steps without an `integrate` step.
2. Refusal reader `workflowPublishRefusals(issues, objects)` plus `workflowValidationIssues(error)`
   (`error.code === 'VALIDATION'`); live workflows only; plain refusal without `message`; only the
   three codes' present messages parsed; `unreadable` rule; `too_many_active` → `tooManyActive`;
   `hidden` with `action?`; extra keys never unmatch; both trigger families; `store.ts` untouched:
   applied. `GrantKey` comes from `@erp/config`; `RuleAction` is not re-exported there, so it comes
   from `src/roles-editor/model.ts`, which already declares it. The server test
   `publish-refusal-reader.test.ts` is owned by T08DS04: applied (the import rules exclude package
   `test/` folders, and server tests already import other packages' sources by relative path).
3. Issue-place rule written out (trigger, `steps.<id>`, everything else incl. numeric index and
   '' → workflow): applied.
4. `takesRecord`; no record operand for a workflow without a type: applied. The action is built on
   `newAction('runWorkflow')` imported from `src/forms/ActionEditor.tsx` (protected, not edited).
5. Key rule `freeKey(fullKey(slug(name.en) || 'workflow', prefix), id, taken)` with the
   `KEY_PATTERN` guard, tests for an Arabic-only name and a name over 40 characters: applied.
6. Tree model: `WorkflowTreeLaneMember` from `StepOutcome`, lanes from `outcomesOf`, HOWTO line
   adjusted; `not_a_tree` through `treeIssues(input)` filtered to the tree codes (also refused when
   the input fails the shape, since shape issues hide the tree codes; name, template and formula
   issues accepted); new steps from other seeds' `genBody` bodies, gen.ts unchanged, every
   `stepTypes()` type asserted; inputs unchanged by `canonicalJson`; `removed` equals the preview
   count; one `it` per chain, bodies of about 40 steps; the 2 s check from a JSON run of the file
   alone; tests import only `src/editor/index.ts`; no `export *`; rule `workflow-browser-core`
   owned by T08DS01: applied. That tree.test.ts runs is checked through `.tmp/verify/vitest.json`
   (collected and passed) instead of a second vitest run.
7. Starter loop over `stepTypes()`; literal UTC instants for the DST and strictly-after cases
   (given in the brief, worked out by hand and cross-read against the current `nextRunAt`);
   T08DS02 at medium: applied.
8. Protect lists file by file (existing workflow tests, gen.ts, corpus; workflow `src/*.ts` and
   `src/steps` from T08DS02 on; builder test folders and the named builder sources): applied.
   `packages/server/src` and the two server tests T08DS04 reads are protected there too.
9. Verify cost: every build brief says the gate runs `pnpm verify` (12–21 minutes) and names the
   narrow commands to run; step checks that repeated verify (`pnpm test …`, `pnpm check:imports`)
   were dropped for one `node -e` over `.tmp/verify/vitest.json` per step (shape checked:
   `testResults[].name` absolute path, `status`, `assertionResults[]`): applied.
10. Documents step `skip_verify: true` with `pnpm check`; protects `package.json`,
    `pnpm-lock.yaml`, `.dependency-cruiser.cjs`, `vitest.config.ts`; added-lines check against
    `git log -1 --format=%H --grep='^T08DS04: '` (the gate commits as "<id>: <title>" and
    "<id>: review"): applied.
11. Acceptance: unshallow before `frozen:reviewed` (this clone is shallow); no repeated test run;
    `workflow-format` kept; K1/K2 as the gate check `pnpm accept:run --only kpi:k1,kpi:k2 --strict`,
    run once by the builder; KPI_LOG rows for K1, K2, K6, KT; freshness against the T08DS05 commit
    time; K6 compared with the previous reading, no turns on noise; scope guard widened to
    `packages/i18n/locales`, `ActionEditor.tsx`, `sections.ts`: applied.
12. The verify-timeout pause line: applied (above, under "Choices").
