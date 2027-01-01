STATUS: DONE

Verify: github

## Done when

1. `pnpm test packages/server/test/intake/setup-save.test.ts`, run through `timpc-checks.mjs tests` with the names of the plan: `22 tests passed`, `timpc-checks tests ok`. The names are `save:`
   (each choice, each refusal, two at once of which one is `CONFLICT`, the lost right, country/currency/zone through `intake.projects.update`), `read-only:` (a field, a record type),
   `without builder:`, `look:` (a workspace with a theme, one without, files that are no logo, `null`, a full set-up, `too_many`) and `look: kept by a new proposal`.
2. `node autobuild/steps/timpc-checks.mjs mounted propose save`: `mounted ok`. `node autobuild/steps/timpc-checks.mjs cases 57 58`: `cases ok`.
3. The six files of the brief with `intake/setup-wishes`, `intake/no-values`, `assistant/rules` and `assistant/hidden-rules`: exit 0, `Test Files 10 passed (10)`, `Tests 442 passed (442)`.
4. The workspace is unchanged: "save: nothing of the workspace changes" compares `getPublished` and `getDraft` (an open draft, with its revision) before and after two saves.
5. `pnpm contract:record`: exit 0, records nothing; it prints its own `contract:record: nothing to record`, as in the steps before.
6. `node autobuild/steps/timpc-checks.mjs static`, once, last: typecheck, lint and check exit 0, `timpc-checks static ok`.

Checks taken out one at a time, a test seen to fail, and put back: `withoutLostOptions`, the revision (before and inside the transaction), `already_settled`, the changed plan, the kind
`logo`, the form of the file id, the second column (a wish; a field the plan fills), the fit of the type, a map that did not hold, `parent_left`, `order` without the builder, `stillChosen`,
the room of chosen items in a new proposal, the label of a new look, the look not staying in `chosen`.
Not proven alone: `refusePlanChange` at the start of `saveSetup`. Without it all tests still pass, because the same check inside the transaction refuses too. The one at the start only refuses
earlier, before a `VALIDATION`. Not tried this way: `unknown_item`, `required`, `too_many`, `repeated`; each has a test of its refusal.

## What was built

- `packages/server/src/intake/setup.ts`: `saveSetup`. `writeProposal` is now `writeSetup`, the one write of both procedures.
- `packages/server/src/intake/setup-wishes.ts`: `withLook`, and `fitted`, the cut to 500 things that `wishesOf` uses too.
- The contract, the handler, the assistant's rule, the isolation input, `BUILT`, the row in `docs/ARCHITECTURE.md`, five lines in `docs/DECISIONS.md`.

Rule 14: nothing generic or standard is implemented, so no search was made. Used what is there: `reviseSetup`, `setupOps`, `placesOf`, `wantedLook`, `cleanLabel`, `readFile`. No dependency
added, no file copied.

Deviations:
- `not_fitting` is judged by `setupOps` over what the person sees, not by calling `fitsField` directly. `setupOps` uses `fitsField` with the rules of the shared stage and tag fields; without those
  `save` would refuse what `propose` itself proposes. A field of the right type without room for the new options is not refused: the view then shows the problem `too_many_options` if options are to be added.
- `not_fitting` also when another column of the table already fills the field directly in the plan, which `checkPlan` would refuse at settling.
- `wantedLook` and `cleanLabel` are imported from `intake-setup/match.ts` and `names.ts`: `index.ts` does not export them, and the folder is frozen.
- `packages/server/src/intake/setup-wishes.ts` is not under "Owns" (the plan's path check allows it). Without the change, the next proposal would drop a chosen item in a full set-up with a look.
- Codes the brief does not name: `look` `required` when nothing is left of a look, and `BAD_REQUEST` (`repeated`) for a key named twice. `CONFLICT` can also be `project_closed` and
  `project_removing`, as in `propose`.

Skipped: none.

For the reviewer:
- A new look replaces the whole old one: a name without a logo drops the logo. The choice of the item stays, so a look that was left out stays left out until it is chosen again.
- Leaving out a record type without naming its fields is accepted; its fields then have the problem `parent_left` in the view.
- `autobuild/state.json` was changed before this step began; it was not touched here.
