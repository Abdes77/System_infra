# TIMPS1S07 · Review

One problem found and repaired. I found no way to learn of a hidden field or type. No frozen contract file changed in the step or in this
review, no file was copied and no dependency was added.

## Found and repaired

**SHOULD, `packages/server/src/intake/store.ts` (`ownPlan`, `savePlan`): a question about a removed file's table stayed open for good.**
`files.remove` leaves the table in the project as `stale`, and the sweep keeps it too. The open questions were held against every table of
the project, whatever its state. A plan that names a `stale` table is refused (`unknown_source`), so nobody could settle such a question:
`open` never became empty, and `plan_to_ask` was therefore never emptied by a save.

Now only `ready` tables count. `plan.get` leaves the question out while the table is not `ready`, and shows it again when it is. A plan
saved meanwhile drops it: that plan cannot hold the table, and `tables` shows a table without a type in any case.

Test: "asks nothing about a table whose file was removed, and asks again when it is back" in `packages/server/test/intake/plan.test.ts`. It
failed before the change. `docs/DECISIONS.md` has a line. In `TIMPS1S07.md` I refreshed the lines `Verify:` and `Added to verify:`.

## Seen, not changed

- `savePlan` judges no plan. Its only caller today, `intake.plan.save`, runs `checkPlan` first; S08 and TIMPC must do so too.
- A new field or type with the key of a hidden one is accepted, as with a made-up key, so nothing is learned here. The step that creates
  it (TIMPC) meets the collision and must not tell the person what is there.
- The refusal names every error, as the brief asks: a hostile plan within the byte limit gets tens of thousands of lines back.
- `referenceTo` is left out for a type the person can read but not import into. Case 3 of the brief asks for this.

## Tried: a condition taken out, the tests run, the condition put back

29 trials, each against `plan.test.ts`, `part-40.test.ts`, `isolation/intake.test.ts` and `stage.test.ts` (259 tests). At least one test
failed in every trial. Afterwards the diff was byte for byte the one from before.

- `targetsFor` (9): hidden fields shown; read-only ones shown for a type that cannot be read; locked, computed, numbered fields writable;
  every type a target; only `create` counts; `referenceTo` of a type that cannot be read, and of any type.
- `checkPlan`, `needsOf` (7): no byte limit first; a map entry named by its text; no check of NUL and half surrogates; no
  `reference_type_mismatch`; no cycle from `loadOrder`; matching by a field allowed; options counted without `labelKey`.
- `intake.plan.save` (4): errors ignored; warnings refuse too; allowed from a preview; no check of the state before the plan is judged.
- `ownPlan`, `savePlan` (8): somebody else's project answered; no check inside the transaction; no run check; no version check; a closed
  project takes a plan; the preview stays; `plan_to_ask` never emptied; tables that are not `ready` counted.
- `placeOf` (1): the table's own name does not win.

`referenceTo` of a type that cannot be read is held by one pure test only, not by attack case 3, whose hidden types are not targets either.

## Followed to the callers, by reading

- `plan.get`, `plan.save`: called by tests only; no screen and no job yet.
- `targetsFor`, `checkPlan`, `ownPlan`, `savePlan`, `needsOf`: outside tests, only `packages/server/src/procedures/intake/plan.ts`.
- `refusePlanChange`: that file and `savePlan`. `stillOpen`: `ownPlan` and `savePlan`.
- `labelKey`: `needsOf`, and in `intake-setup` the files `match`, `fields`, `ops` and `stages`; the step only exports it.
- `plan_to_ask` is also written by an update of the project's row in `store.ts` and by `server-admin/src/restore/intake.ts`; both set `[]`.

## Only read, not tried

- The access a request brings (`accessFor`), the code of `planSchema`, `planIssues` and `proposePlan`, and `replacedBy` beside `beginObject`.
- That audit entry and event of a save hold ids and numbers only; the step's own test searches them for a cell's text.
- The new line in `connectors/uses.ts` with its test: it follows `docs/HOWTO.md`, and `connectionUses` answers kinds and numbers only.
- `THIRD_PARTY.md` needs no row. `import type` is used for `@erp/intake` in `packages/api-contract`.

## Run, after the change of code

- `plan.test.ts` and `part-40.test.ts`: 157 of 157. `isolation/procedures.test.ts`, `packages/api-contract`, `billing-stage`: 657 of 657.
- `timps1-gate.mjs cases 1 3 16`: ok. `pnpm kpi:k2 --gate`: exit 0, 19,180 of 19,180.
- `--only typecheck`, `--only lint`, `--only check`: exit 0 each. `timps1-gate.mjs fences`: ok.
- All of these but the last ran before the container was restarted; the code has not changed since, and I did not repeat them. `fences` ran again.

Verify: exit 0 in 2052 s

That is the whole run after the restart, with nothing beside it: 79,533 of 79,584 tests passed, 0 failed, 51 not run (skipped or pending). The
copy `.tmp/timps1-verify-TIMPS1S07.json` is of this run, and the gate's `verify` says ok. The run begun before the restart had in fact ended
as well: exit 0 in 2096 s, on the same code.

Added to verify: 7.8 s. I added this up from the copy for the step's two new test files, in the way the gate does. The gate's own `added`
prints 0.0 s, because the step is already committed and it looks for uncommitted new files.
