STATUS: DONE

# TIMPS1S07: Targets, and checking and saving a plan

`targetsFor` (what a person may import into), `checkPlan` (what is wrong with a plan), `savePlan`,
the procedures `intake.plan.get` and `intake.plan.save`, attack case 3, the permission matrix of
part 40, and the small repair of `placeOf` (of several equally near tables the one with the name
itself goes before the oldest).

## Done when

1. `pnpm test packages/server/test/intake/plan.test.ts packages/permissions/test/matrix/part-40.test.ts`
   exit 0: `Test Files 2 passed (2)`, `Tests 156 passed (156)`.
   - Every issue code of 14.3 through `plan.save`: the error codes refused with nothing saved, the two
     warnings (`required_not_mapped`, `column_not_used`) in the answer of a save that went through.
   - The server's three: `invalid_shape`, `reference_type_mismatch`, `match_by_field_not_ready`.
   - Two saves at once (one kept, one `CONFLICT` `version`), 500 columns, a plan of exactly 524,288
     bytes saved and one of a byte more refused.
   - No text of a cell in the refusal, a log line, an audit entry or an event.
2. `node autobuild/steps/timps1-gate.mjs cases 1 3 16` exit 0: `timps1-gate cases: ok`.
   `pnpm kpi:k2 --gate` exit 0: `K2: 100% (19180 of 19180 matrix cases pass, 0 fail ...)`.
3. `pnpm test packages/server/test/isolation/procedures.test.ts packages/api-contract packages/server/test/billing-stage`
   exit 0: `Test Files 15 passed (15)`, `Tests 657 passed (657)`.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
   `node autobuild/steps/timps1-gate.mjs fences`: `ok`.
5. The whole run, after the last change of code:

Verify: exit 0 in 2052 s
Added to verify: 7.8 s

**The whole run was needed twice.** The first ended with exit 1 after 2199 s: 1 of 79,582 tests failed,
`packages/server/test/connectors/uses.test.ts`, U-16. It failed alone as well, so it was not load. The
cause was on the branch before this step: the merge of main 6c663980e brought TIMPDW's registry of
connection uses, and this track's table `intake_projects` has had a `connection_id` since migration 4000
but was not registered. It is repaired (see Deviations); the run above is the second. Both took longer
than the 1,150 to 1,370 s the brief names; I did not look into why.

## Deviations:

Files changed outside "Owns":
- `packages/server/src/connectors/uses.ts`: one line registers `intake_projects` as a use of a
  connection, as `docs/HOWTO.md` says to; `packages/server/test/connectors/uses.test.ts` got one new test
  of its count. No existing test was changed there.
- `packages/api-contract/src/index.ts`: exports the type `IntakePlanIssue`.
- `packages/server/src/intake-setup/index.ts` (TIMPC's folder): also exports `labelKey`, used here to
  count new options.
- `autobuild/kpi.json`: written by `pnpm kpi:k2`.

Choices beyond the brief, each with a line in `docs/DECISIONS.md`:
- `targetsFor` also takes the configuration: the schema holds no labels.
- Of a type the person may not read, only the fields they may write are targets: there the policy cannot
  tell a hidden field from a read-only one.
- `plan.get` also answers `tables` and `stillToAsk`.
- A plan over the byte limit is refused before `planSchema` reads it: with some 100,000 faults zod throws
  `RangeError` (found by trying it; a test holds it).
- `unknown_reference_object` of the package becomes `reference_type_mismatch` when the table is in the plan.

## Skipped:

None: the step has no live check.

## Rule 14

No search on npm or GitHub: the step is specific to this platform (rights, tenant data, our plan). Used
what is there: `planSchema`, `planIssues`, `loadOrder`, `proposePlan` of `@erp/intake`; the rights helpers of
the CSV import; `labelKey` of the intake setup. No dependency added, no file copied. No screen: `apps/**`
is closed to this step.

## For the chain session

- `savePlan` judges no plan; its caller must run `checkPlan` first. It refuses while a run is active, so a
  job that saves a proposal as part of its own run (S08) needs that run excepted.
- The plan is checked just before the transaction that saves it. Version, run and state are checked again
  inside it, the tables and rights are not; `plan.get` checks the plan anew each time, and a loader has to.
- A person who agrees with a guessed date order cannot say so yet: `date_order` stays open while the format
  stays the same. S08's `checked` could cover it.
- The matrix has no role that may update a type but not read it: `targetsFor` lists that type, but the
  store answers every update of it as not found.
- The CRM template has no concept bindings yet, so the `// TIMPP:` line in `targets.ts` stands and `Status`
  alone does not find the stage of a deal. The test of the small Name/Status/Amount table gives the field
  that concept itself.
- The registry of connection uses is new on main: another track's table with a `connection_id` will meet
  the same red test at its merge.
