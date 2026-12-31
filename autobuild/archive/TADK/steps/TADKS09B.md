# TADKS09B · Fixed cases of the guard and the watchdog

## Outcome

At least 70 cases of the guard and 40 of the watchdog stand before their code, so that TADKS12 and
TADKS13 are judged by answers their builders did not choose.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 225 to 372, 374 to 461 (Q41.116 to Q41.122), 465 to 498 (Q41.123)
- docs/design/part-41.md lines 1939 to 2042
- packages/ads/test/reference/spend.ts, test/run/spend.ts, src/change.ts, src/capabilities.ts

## Owns

- packages/ads/test/reference/spend.ts only to correct it (TADK-common.md)
- packages/ads/test/fixtures/guard/*.json, test/fixtures/watch/*.json, test/run/guard.ts,
  test/guard-cases.test.ts; docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/ads/src/**, test/fixtures/spend, test/fixtures/item, any other package or tool

## Interfaces

- Keep `days` and `spend` as short as each case allows.
- Among the cases: at Google an end day moved nearer and one moved later, each refused and, one unit of
  limit more, allowed (E8: 34,000), and one on the 1st (E10: 33,000); a budget change after a moved end
  day in one list and in flight; the same change at Microsoft, not raising when nearer; a safety
  `set_end_day` at Google that costs more (`not_lowering`); a small cut at Meta that costs more than the
  week before it; a second change of one item after an end day in flight at Google (state B).
- The same form as TADKS09: `{ name, why, tags, input, expected }`. `guard`: `input` is the full
  `GuardInput`, `expected` the full list of `GuardVerdict`, `worstCase` figures included. `watch`: `input`
  is `Omit<GuardInput, 'changes' | 'approved'>`, `expected` the list of `WatchVerdict`. Change keys are
  real ones, made with `changeKey`. A scratch script may write the JSON; it is not committed.
- Coverage is what the gate counts (`KINDS.guard`, `KINDS.watch` and `checkCases` in
  autobuild/steps/tadk-checks.mjs; read them): every reason; each pair of neighbouring reasons of
  rule 6 in one verdict; each mode with each basis; a stop with each action; the tags; and the three
  worked cases of Q41.123. Each rule of Q41.117 and each row of Q41.120 has a case.
- `test/run/guard.ts`: runners that take `guardChanges` or `watchSpend` as an argument.
- `test/guard-cases.test.ts` now checks what can be checked without the guard: the cases are well
  formed, and the cost figures inside `expected` agree with `test/reference/spend.ts` where one change
  or none is counted.

**Settled by the plan** (write each as a decision line; all are the literal text of Q41.118):

- `funds` is given for a managed account whenever the need is unknown, so together with
  `unknown_budget` for broken data or with `no_end_day` for an item without an end day.
- An amount that cannot be computed gives none of the four cap reasons; the amounts that can be
  computed still give theirs.

## Done when

- `node autobuild/steps/tadk-checks.mjs cases guard` and `... cases watch` pass, and `... kept spend` and
  `... kept item` show the earlier cases unchanged
- `pnpm test packages/ads/test/guard-cases.test.ts` passes
- the report has the line `Plan changes needed: ` (which later brief no longer fits, or `none`)
- among the cases: a limit met exactly and passed by 1 for each of the four caps and the funds; case E4
  refused and, one unit of limit more, allowed; two raises of which only the first fits; a cut that
  makes no room for a later raise; a pause with broken data; a refund that puts the present state over
  the funds
- the report has the line `Unclear: ` with each sentence of the spec that allowed two readings and the
  stricter one taken, or `none`
- `node autobuild/steps/tadk-checks.mjs exports TADKS09B`, `pnpm test packages/ads/`, typecheck, lint and
  check pass; the report lines of TADK-common.md

## Out of scope

- `src/guard.ts`, `src/watch.ts` (TADKS12, TADKS13).

**Fable owed**: independent review of the guard's and the watchdog's cases. The reviewer decides at
least 20 guard cases and 10 watch cases from the spec's text before looking at `expected`.
