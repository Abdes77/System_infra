One problem found and repaired, one missing test added.

Verify: tests of the changed parts, typecheck, lint, check exit 0

## Problems

1. **Medium (permissions, and a set-up that gets stuck). Repaired.** An item mapped to a field with options keeps the ids of these options in the row. When the person's right to that
   field was lost and they proposed again, the item became `create`, but `reviseSetup` gave the new field the option ids of the hidden or read-only one: it no longer knew that they are taken.
   - `problems`, judged by the whole published configuration, then said `stale`. For a deleted field it did not, so the answer told whether the hidden field still exists.
   - The ids were kept by every further proposal, so by the rules of `setupOps` the item could never have been applied.

   `withoutLostOptions` in `intake/setup.ts` takes these ids out of the items before they are matched again, the same for a hidden, a read-only and a deleted field. Minted ids of options
   that were to be added to such a field are new then too. `intake-setup/**` is untouched. Test: "again: options of a field the person may no longer write are no options of a new
   field"; it failed with `stale` before the repair.
2. **Low (test). Added.** `may.look` had no test for the feature `builder.theme`, as the builder said. Test: "without builder: the look needs the feature `builder.theme` as well"; it
   fails without the check (tried, put back).

One line is added to `docs/DECISIONS.md`, in the section of the track.

## Checked

- **Hidden things** by items, notes, keys, `problems`, `more` and `passedOver`: matching gets only what `seenOf` gives, and the whole configuration reaches only `setupOps`. I compared by reading,
  code by code, what `setupOps` says for the seen and for the whole configuration; the case above is the only difference found that a person can reach.
- **`get` after a right was lost** shows labels and ids the person saw when they proposed, as `intake.plan.get` does. Left so; it tells nothing new.
- **Refusals**: with both `version`/`run_active`/`project_closed` checks out, and with `no_plan` out, the test "propose: refused without a plan ..." fails (tried, put back). It stops at its first
  failed line, so `run_active` and `project_closed` were not seen to fail by themselves.
- **Writes**: project row locked before the set-up row, revision compared under the lock, audit and event without labels, `made`, `plan_before` and both versions left alone.
- **Shared files**: single lines only. The change in `setup-wishes.ts` (the look counts as one of the 500) is right: the table refuses 501 items.
- No file was copied, no dependency added, no frozen contract file changed, no protected path changed.

## Noted, not changed

- Low: the second check of plan version and run, inside the transaction, has no test of its own: taking out only that one would go unnoticed. It is there and reads right.
- For TIMPCS04a: a chosen `map` of a record type the person no longer sees stays, with the problem `unknown_type`, until they choose again; a deleted type does the same.

## Run

- The five files of "Done when" with `setup-propose`, `setup-wishes` and `isolation/intake-setup`: `Test Files 8 passed (8)`, `Tests 397 passed (397)`. `setup-propose` again at the end: 25 passed.
- `timpc-checks.mjs mounted propose` and `cases 57 58`: ok. `pnpm contract:record`: `nothing to record`.
- `timpc-checks.mjs static`, last: typecheck, lint and check exit 0. No whole `pnpm verify`, as the brief says; GitHub's run was not looked at.

Changed after the whole run:
- packages/server/src/intake/setup.ts
- packages/server/test/intake/setup-propose.test.ts
