# Review of TIMPCS06 · Settle

Verify: tests of the changed parts, typecheck, lint, check exit 0

Changed after the whole run:
- packages/server/src/intake/setup.ts
- packages/server/test/intake/setup-settle.test.ts
- docs/ARCHITECTURE.md
- docs/DECISIONS.md

## Found and repaired

1. **Medium: a reference proposed as a text stayed one, and could then block the customer.** `matchedFor` stored the wishes without the target of a reference to a record type the person may not read.
   When the person then had that record type made anew, the field was still published as a text. The next proposal took the target from the plan again, wanted a reference with the id of the published
   text, and `ops` answered `not_ready` (`id_taken`) from then on, unless the column was left out. Now the wishes are stored as they are; the note `became_text` of the item, which `ops` and `settle` already read, says it is a text.
   Test: `settle: such a reference is one again once the person has its record type made, also after another proposal`.
2. **Medium: published, and then neither to be published again nor settled.** When the type of a column was changed in the plan between publishing and settling, the next proposal kept the id of the field
   that was published with the old type: `id_taken` in every later proposal. The way out was to leave the column out. Now such an item gets a fresh id (`withFreshIds`), which it keeps; the published field stays as it is.
   Test: `settle: a field published for a column that is of another type since is made anew, not stuck`.

With the builder's `setup.ts` both tests fail; without the call of `withFreshIds` alone the second fails.

## Left as it is

- **For TIMPCS06a, low:** when the person proposes again after publishing and before settling, the options the round added to fields that existed already are not in `made`, for the row does not say which ids were new
  (the builder's line in `docs/DECISIONS.md`). Taking back by `revert` alone then leaves these options in the configuration.
- **Low:** a plan of some 400 KB made mostly of new options can pass the size limit by settling (the builder's report). It is refused as `too_large` and nothing changes; the limit is in `packages/intake`, frozen here.

## Checked

- The brief's question, by a throwaway test, not kept: random plans over a small pool of names (new and existing record types, one that may not be read, references, merged types, shared names), through the real `propose`, `ops`,
  `draftApply`, `publish`, sometimes `propose` again, and `settle`. 150 without choices of a person: all settled. 700 with random choices, after the repairs: 695 settled; the other 5 stopped at `ops` with `parent_left`, since the test
  itself had chosen a field whose record type it left out, which the view tells as a problem. The first run with choices, before the repairs, found number 1; number 2 came from reading the code.
- Read: `notPublished` against `setupOps`, `settledPlan`, `fitting`, `withFreeKeys`, `madeBy`, `lacksAll`, the order of refusals, the repeat and two at once, the lock order, `savePlan` with `setup` (open questions and the order of
  day and month stay), what is told of hidden targets, the audit entry, and the shared files (single additions only).
- `setup-settle.test.ts` with the counts of the brief: 34 passed. `mounted propose save ops settle` and `cases 53 54 55 56 57 58`: exit 0. `INTAKE_SETUP_CASES`: found nowhere.
- The eight files of the brief with the five `setup-*` files and `isolation/intake-setup.test.ts`: 14 files, 611 tests passed. `static`: typecheck, lint and check exit 0.
- Not repeated: the builder's 15 removals of single checks, and the run without the rows of the plan `isolation` (the new tests use the same workspace, which grants `intake.core` itself).
- No frozen contract file changed, no file copied, no dependency added.
- `autobuild/state.json` was changed in the working tree before this review began; it was not touched.
