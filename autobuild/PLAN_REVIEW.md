# Plan review, track TADV

Written by the planning agent on 22 December 2026, before TADS is in `main`. 18 steps: 8 free, 10 after TADS.
`node autobuild/ab.mjs validate`: no errors, no warnings.

## How the run waits

- The free steps come first and end in TADVS00 (kind `integrate`), so its gate stops the loop with `milestone_closed`. The track
  session then runs `node autobuild/ab.mjs pause "waits for TADS in main"` and does not run `next` before TADS is in
  `origin/main`.
- When TADS is merged: merge `origin/main` into the branch (`pnpm install`, `pnpm db:migrate`, `pnpm contract:record`), `resume`,
  `next`. TADVS01B checks the names. It is of kind `integrate` too, so the loop stops again and the session corrects the briefs
  its report names (`Plan changes needed:`), then runs `replan`. Its builder may not edit briefs.
- `C needs` in the gate of each later step fails while TADS is missing, so none can be closed early by mistake.

## The review on Fable (TADVS07)

`ab.mjs validate` refuses `review.model: "fable"` unless `fable` is in `plan.models`, and with `fable` in `plan.models` the retry
ladder takes it: attempt 3 of an opus step goes one tier up, attempt 4 and a retry after BLOCKED go to the top tier. So
`plan.models` leaves it out and `review.model` of TADVS07 is `opus`. **When `ab.mjs` prints the review of TADVS07, the track
session starts that agent with the model `fable`, effort `high`** (each of its up to three tries); this is the one place where the
printed model is changed, by the owner's rule of 22 December 2026. The title and the brief say it again. The check
`tadv-checks.mjs reviewer TADVS07` fails after the review unless its report has the line `Reviewed on: fable, high`, or
`Reviewed on: opus, high` together with the line in `autobuild/FABLE_OWED.md` (usage of the week above 70 %).

The right is decided in TADVS07 only. `mayReadReport` was not split into a free part: it is about forty lines, its meaning hangs
on the context T09A may bring, nothing would call it before the report exists, and a second part would need a second review on
Fable. What is free of it, the table of answers worked out by hand, is in TADVS01A.

## Models

Opus high for steps across packages, on the database, on concurrency and for every review; sonnet medium for the meters (one
package, tests named and frozen), the documents and the acceptance. TADVS04 is opus where the spec says sonnet: it goes across two
packages and changes a frozen clause.

## Differences from the spec

1. **Input names.** The spec offers `accountId`, `changeId`, `chargeId`, `receiptId`, `typeId`, `recordId` as `input.<name>`. The
   formula language reads lower-case names only: `input.accountId` does not parse. So `WorkflowEventDef.inputs` holds
   `{ name, member }`: `account_id` ← `accountId`.
2. **A frozen clause changes.** The spec expects none; clause 4.2 of `docs/contracts/configuration.md` names the kinds of
   `run_as_required`. TADVS04 changes the words, records them and has them reviewed.
3. **The planted fault `commit_after_start` makes no missing or double run**, because the unique trigger key catches the second
   start. KAD20 therefore also counts runs that the audit row of their event does not name.
4. **No catalog text for the builder's list.** That list holds facts, no text, and no screen draws it.
5. **`ReportRow.platform` is TADS's** (its step TADSS25b); `report.ts` is not edited here.
6. **The switch commands** follow the tool TADS builds (`ads:switch -- events-off --staff … --reason …`), not `--events-off`. The
   table is migration 4117 there, not 4115.
7. **The isolation entry of the new procedure** is in TADVS06, not TADVS07: K1 and `pnpm verify` fail for a procedure without one.
8. **The sentence in design part 9 (2.9)** is handed to the chain session: `autobuild/RULES.md` forbids every step to edit
   `docs/design/**`.
9. **Acceptance** proves `pnpm verify` by the builder's recorded full run, not by `accept:run --only verify`, which is stopped at
   1,000 s here.
10. **Steps split** to make real work free: 01 (cases, names), 02 (4190 and 4191, 4192), 05 (starting, the switch and real
    payloads), 09 (KAD20; KAD21 events; KAD21 report and meters; attacks), 10 (documents, acceptance), and TADVS00 added. The
    expected meters are in TADVS01B, because they are written in the words of TADS's tables.

## The feature key of the free half

`advertising.workflows` is this track's own key (design 8.3) and needs no key of TADH: a run asks for `workflows.core` and this
key (Q41.2005). TADH adds its seven keys at the end of the same list, so a merge conflict there is joined by keeping both. It is
on for nobody. `advertising.public` comes with the report, after TADS.

## Open

- KAD21 needs 100,000 events; TADVS09B runs an hour of load in 20 minutes when the machine carries it, else in 60. Not tried.
- If the free half shall go into `main` before TADS, TADVS00 leaves the branch in a state for it; the plan does not count on it.
