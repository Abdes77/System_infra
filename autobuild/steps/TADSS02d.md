# TADSS02d · What a change does to spending: one answer, exported by the kernel

- Mark: needs TADK. It changes `packages/ads` alone, and there only the files under "Owns" (contract sections 3 and 16).
- Requirements: Q41.1151, and Q41.117 and Q41.120 of `autobuild/archive/TADK/SPEC.md`. Print the first: `node autobuild/steps/tads-checks.mjs req Q41.1151`

## Outcome

Whoever holds the guard's input can ask what a change does to spending and gets the very answer the guard acts on. There is one definition in the product.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it; section 13 is the specification of this step)
- packages/ads/src/guard.ts: `raises` with its comment, `Weighed`, `weigh`, `openLedger`, `judge` (its local value `isLowering`), `guardChanges`; src/change.ts; src/index.ts
- packages/ads/test/{exports,imports,raise,guard-cases}.test.ts, test/guard-inputs.ts, test/kad1/plant.ts

## Owns

- packages/ads/src/guard.ts, src/index.ts (`spendEffect`, type `SpendEffect`)
- packages/ads/test/spend-effect.test.ts (new); test/exports.test.ts: the two new names, nothing else (its head says so: "A step that adds a name adds it here")
- packages/ads/test/hostile.test.ts, additions alone: `spendEffect` asked with the hostile inputs of `guardChanges`, and its name in the list of given functions ("every function the package gives out is asked here"). No line is taken out or loosened

## Do not change

- Any other file of `packages/ads`, any other test of it, any rule of the guard. packages/server, docs/.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `export type SpendEffect = 'lowers' | 'raises' | 'neither'` and `export function spendEffect(input: GuardInput, change: Change): SpendEffect`. The planner tried this form on the kernel: `openLedger` and `weigh` build everything from
  the input, so a caller needs nothing but what `buildGuardInput` gives. `input.changes` and `input.approved` are not read.
- Inside, one function over `Weighed`: `isRaising`: `raises`; else a `set_status` to `paused` or `removed`, a `set_budget` or a `set_end_day`: `lowers`; else `neither`. **`judge` uses this same function in place of its own `isPause` and `isLowering`**; the order of the
  rules, every verdict and every reason stay as they are.
- The comment of the export says, for each action kind, what it answers, as the table in contract section 13; and that `neither` is not raising: a bid, a keyword, a create or the start of an item without cost is not dearer in itself; **whether a cap raises the kernel cannot tell** (the input holds no cap in force), its caller says it (contract section 13),
  and that the change is judged beside `inFlight` alone, not beside other changes of a list.
- Never throws, like the guard, and on broken data gives **the guard's own answer of today**: in an account that cannot be read a budget not above, or an end day not later than, the item's is `lowers`, any other `raises`; a pause is `lowers`. So `lowers` never
  means "the data are sound": say it in the comment (contract section 13).
- **A prepared patch** may be in the way of a second start: `autobuild/reports/TADSS02d.prepared.patch` (written and tried beside step 25a on 25 December 2026; 246,946 verdicts of the old and the new guard compared, all equal; 155 tests of the three files pass). Read it, keep what is right, prove everything anew; it is no proof. Delete the file when it is applied.
- `guardChanges` with the basis `safety` still answers `not_lowering` for `neither`: that is right, and no way to ask what raises.

## Done when

- **a table over every action kind of `ChangeAction`** (a new kind fails the type test), at all six platforms, with the item active, paused, without cost, not found, twice in the list, in flight, a first end day, a month started anew by a cut at Google
- over 20,000 inputs of the kernel's own generators: `lowers` exactly when `guardChanges` with the basis `safety` allows it, `raises` exactly when `weigh` says `isRaising`, and `neither` for all the rest
- **planted**: `judge` with its old local rule and a changed `raises`, `neither` answered as `raises`, `inFlight` left out: each makes a test fail
- `pnpm test packages/ads` passes with **no existing test changed** but the two names; **KAD1 is still green, and its planted faults are still found**: `node autobuild/steps/tads-checks.mjs proof KAD1`; `node tools/kpi/ads-kernel.mjs --plant all`
- **alone on `main`** (contract section 16): `node autobuild/steps/tads-checks.mjs only TADSS02d`; `Landing alone:` in the report
- `node autobuild/steps/tads-checks.mjs tests packages/ads/test/spend-effect.test.ts packages/ads/test/exports.test.ts` passes
- `node autobuild/steps/phases.mjs` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS02d` exit 0; last, **builder only**,
  `node autobuild/steps/tads-checks.mjs save TADSS02d` (contract section 1); the report has `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`, `Landing alone:`, `Decision line:`

## Out of scope

- Asking it in the claim (TADSS15c), giving it to a binding (TADSS07b, 16).

## Review

By an agent that did not see the work, on Fable at high effort. Compare `judge` before and after line by line; look for one input that gets another verdict. Then look for a caller who would read `neither` as safe
to send under a stop. A reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: the guard's own rule for what lowers (money). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS02d | second look at the guard's own rule for what lowers (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS02d'` |
```
