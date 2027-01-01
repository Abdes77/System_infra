STATUS: DONE

Verify: github

## Done when

1. `node autobuild/steps/timpc-checks.mjs tests packages/server/test/intake/setup-settle.test.ts 25 'settle:>=7' 'fits:>=5' 'options:' 'settle look:>=4' 'repeat:' 'atomic:' 'checks:' 'audit:'`:
   `32 tests passed`, `timpc-checks tests ok`, exit 0.
2. Alone in a fresh database: the 117 rows of the plan `isolation` deleted from `platform.plan_features` in `erp_test`, the file run: `Tests 32 passed (32)`; the 117 rows put back and counted.
3. The named tests are there. The set-ups of `settle:`, `fits:` and `settle look:` that use a database go through the real `propose`, `save`, `ops`, `builder.draftApply`, `builder.publish` and `settle`. The generated test
   settles 60 set-ups of `gen.ts` without a database and wants no error of the plan at all, not only no `transform_not_for_type`; it was also run once over 1,500 set-ups, green.
4. `mounted propose save ops settle`: `mounted ok`, exit 0. `cases 53 54 55 56 57 58`: `cases ok`, exit 0. `grep -rn INTAKE_SETUP_CASES packages .env.example` (without `node_modules`): nothing.
5. The eight files of the brief, with `setup-propose`, `setup-save`, `setup-ops` and `setup-wishes` in the same run: `Test Files 12 passed (12)`, `Tests 552 passed (552)`.
6. `needsOf` is 0, 0, 0 when no item is left out: asserted in the `settle:` and `fits:` tests and for every generated set-up without a `leave`. The exception is under Deviations.
7. `node autobuild/steps/timpc-checks.mjs static`, once, last: typecheck, lint and check exit 0, `static ok`.

Checks taken out one at a time (15), the file run, put back. 13 made a named test fail: unreadable targets, `not_published`, the plan's issues, the repeat, two at once, the row's revision in the
transaction, `base_version`, the plan's version, the hidden target, the ids of options, the look, a key before a label, `plan_checks`. Without giving the later of two columns its own field the matching never ends, so that run was
stopped by its time limit: that shows less than a failed assertion, but a test for the behaviour exists (`settle: two columns ...`). One change made no test fail: cleaning the look again in `made`. It was superfluous, as `save`
stores it clean, so it was removed; all tests above ran after that.

## What was built

- `packages/server/src/intake/setup-settle.ts` (new, pure): `notPublished`, `settledPlan`, `madeBy`, `lacksAll`.
- `packages/server/src/intake/setup.ts`: `settleSetup`; `matchedFor` for `propose` and `save` (see Deviations). The handler, the contract with its comment, `savePlan`'s member `setup`, `fields` of `IntakeConflictError`.
- The export line of `readVersionDoc`, the assistant's rule, the isolation input, `BUILT`, the switch taken out, the row in `docs/ARCHITECTURE.md`, seven lines in `docs/DECISIONS.md`.

## Set-ups the server proposed that could be published and never settled

Found while building, by the reviewer's question. The first two are put right in the proposal, the third at settling; each has a test.
- Two columns of one table were given one field (columns `Tag` and `Tags`; or a new field with the name of a field another column fills): `duplicate_target`.
- A reference to a record type the person may write into but not read: `unknown_reference_object`.
- Something left out whose key in the plan is now the key of something published, or two new record types mapped to one: `duplicate_target`.

**Known and not solved:** an id is longer than a short label, so a plan of some 400 KB made mostly of new options can pass the limit of 524,288 bytes by settling. It is then `VALIDATION` `too_large` and nothing changes. The limit
is in `packages/intake`, which this step may not change.

Rule 14: nothing generic or standard is implemented, so no search was made. Used what is there: `placesOf`, `wantedByRole`, `fitsRole`, `setupOps`, `reviseSetup`, `planIssues`, `checkPlan`, `savePlan`, `readVersionDoc`,
`layersOf`, `effectiveConfig`. No dependency added, no file copied.

Deviations:
- `propose` and `save` changed too (`matchedFor`): the first two cases above cannot be put right at settling. Item keys, ids and the choices of a person stay; a person's own choice is refused as before.
- A left out place "stays as it was", but for its key in the third case above. Its label, type and column stay.
- A mapped field that lacks an option nobody lets it add (no `order`) keeps that `newOption`, so `needsOf` counts it although no item is `leave`; the load's `leaveOut` decides.
- The map for a column that was no choice in the plan also has the keys of the wished options, not only the labels: the rows of a pipeline column can hold ids.
- `FILLS` is not exported: whether a transform fits is asked of `planIssues` with a plan of one field.
- Refusals come in the order of `save`: `project_closed`, `project_removing`, `run_active`, `version`. A repeat is answered before them, for it writes nothing.
- The contract file is `packages/api-contract/src/contract/intake/setup.ts`; the brief names it as `contract/intake/setup.ts`.
- The generated test gives the wishes of `gen.ts` the form a plan has (a key once, option keys by label) and passes over `reference_cycle` and `too_large`, which the generated plans can have by themselves.
- `autobuild/state.json` was changed in the working tree before this step began; it was not touched.

Skipped: none. The whole `pnpm verify` is GitHub's run, as the brief says.
