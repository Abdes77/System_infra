STATUS: DONE

Verify: github

## Done when

1. `pnpm test packages/server/test/intake/setup-propose.test.ts`: exit 0, 23 tests passed, named `propose:`, `get:`, `without builder:`, `read-only:` (a field of the
   wished name, a record type, the template's stage field), `again:` (ids, labels and choices after a changed plan; a choice that no longer holds; two at once), `platform:`
   (source info by `addSourceInfo`, then the same after its rows were deleted; the look) and `limits:` (543 things: 500 items, `more` 43; the look as one of the 500).
2. `node autobuild/steps/timpc-checks.mjs mounted propose`: `timpc-checks mounted ok`, exit 0. `node autobuild/steps/timpc-checks.mjs cases 57 58`: `timpc-checks cases ok`, exit 0.
3. The five files of the brief (`isolation/intake`, `isolation/procedures-valid`, `assistant/parity`, `billing-stage/matrix`, `api-contract/test/contract`) in one `pnpm test`
   with `setup-propose`, `setup-wishes`, `no-values` and `isolation/intake-setup`: exit 0, `Test Files 9 passed (9)`, `Tests 404 passed (404)`.
4. The workspace is unchanged: the test "propose: nothing of the workspace changes, nor by a get" compares `getPublished` and `getDraft` (an open draft, with its revision)
   before, after `propose` and after `get`.
5. `pnpm contract:record`: exit 0, records nothing; it prints its own `contract:record: nothing to record`, as in TIMPCS02.
6. `node autobuild/steps/timpc-checks.mjs static`: `pnpm typecheck: exit 0`, `pnpm lint: exit 0`, `pnpm check: exit 0`, `timpc-checks static ok`. It ran twice: the first run
   failed at `no-eval`, which took the words "import (docs/..." in a comment of `intake/setup.ts` for a dynamic import. The comment is reworded, the check is untouched.
   After that comment only `setup-propose`, `assistant/hidden-rules` and `assistant/rules` ran again (54 passed), not the files of point 3.

Refusals tried by taking the check out, seeing a test fail and putting it back: the comparison of the revision, `writable`, the hidden part of `problems`, `already_settled`,
`chosen`, the stored wishes as `before`, `first` for an empty type, `touch`, the feature `builder`, and each grant of `may`. The grants had no test at first; one was added.
Not tried in this way: `no_plan`, `version`, `run_active`, `project_closed` and the feature `builder.theme` in `may.look`. The first four have a test of their refusal; for
`builder.theme` alone there is no test.

## What was built

- `packages/server/src/intake/setup.ts`: `proposeForPlan` and `getSetup`, with `seenOf` (what the person sees and may write). Contract and handlers in the two new
  `intake/setup.ts`; the lines in the shared files; the row in `docs/ARCHITECTURE.md`; six lines in `docs/DECISIONS.md`.

Rule 14: nothing generic or standard is implemented, so no search was made. Used what is there: `wishesOf`, `reviseSetup`, `setupOps`, `targetsFor`, `publishedConfig`, `localeOf`.
No dependency added, no file copied.

Deviations:
- `problems`: the brief gives `setupOps` the whole published configuration. An item on something the person does not see or may not write (any more) is judged by what they see
  instead, so it has the code of an unknown id. The whole configuration alone would tell whether a hidden field still exists and of what type it is.
- `packages/server/src/intake/setup-wishes.ts` (TIMPCS01, not under "Owns"): a stored look counts as one of the 500. 500 wishes and a look were 501 items, which the table refuses.
- The labels are stored under English and the language of the person who proposes: a workspace has no language setting.
- The brief's `store.query` is `store.list` in the code.
- `CONFLICT` can also be `project_closed` and `project_removing`, as in `plan.save` (`refusePlanChange`).

Skipped: none.

For the reviewer:
- `get` answers the stored items as they were proposed. When a right is lost later, labels and ids the person saw then are still in them, as in `intake.plan.get`; only `problems` is judged anew.
- An item of kind `options` that adds options has the choice `create` and the field's id as `objectId`, not `map` (`intake-setup/match.ts`).

For the chain session:
- TIMPCS04a: a `save` that adds a look to a set-up of 500 items makes 501, which the check of the table refuses. The step has to handle that.
- TIMPCS05: `problems` here is worked out without `room`, so a workspace near its limit `config.objects` hears of it only at `ops`.
- `autobuild/state.json` was changed before this step began; it was not touched here.
