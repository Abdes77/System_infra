# TAB3S03a · The rules this track needs and TAB7 does not have

## Outcome

`@erp/experiment-rules` answers five more questions that both homes and the staff side ask, so that no rule of the guard is written a second time in a server file: which mode is in force, whether a staff list is well formed, which two limits the engine puts on every kind, what a touch does to a test, and who may put a winner into use. The proof of the package (KTB 6 and its planted faults) runs again and still holds.

## Read

- autobuild/steps/TAB3-common.md
- packages/experiment-rules/src/{index,contract,constants,check,limits,guard,move}.ts; test/limits.test.ts, test/surface.test.ts, test/imports.test.ts, test/review-f.test.ts lines 1 to 60 (how a table and a property test look here)

## Owns

- packages/experiment-rules/src/policy.ts (new), added lines in contract.ts and index.ts; in limits.ts only an `export` of `isOfType` and what else `policy.ts` needs
- packages/experiment-rules/test/policy.test.ts (new); the added names in test/surface.test.ts (`VALUES`: the five functions and `ENGINE_LIMITS`; `TYPES`: `Mode`, `Origin`); one line in docs/DECISIONS.md; docs/KPI_LOG.md and autobuild/kpi.json by the command

## Do not change

- Every existing function and its cases: the arithmetic (`lead`, `verdict`, `rates`, `split`, `forecast`, `binomial`), `guard.ts`, `move.ts`, `test/cases/**`, `test/reference.ts`

## Interfaces

```ts
export type Mode = 'staff_first' | 'ai_applies';
export type Origin = 'ai' | 'kind' | 'staff' | 'watch';
/** The kind's own stored mode, else its family's, else the default; `staff_first` while the list is not complete, whatever is stored. */
export function modeInForce(input: { own: Mode | null; family: Mode | null; isAutomation: boolean; complete: boolean }): Mode;
/** What is wrong with values staff want to save: `unknown_code`, `wrong_type`, `below_min`, `above_max`. */
export function valueFaults(specs: readonly LimitSpec[], values: Readonly<Record<string, FactValue>>): { path: string; code: string }[];
/** The two limits the engine puts on every kind it watches itself, for a test of the AI. */
export const ENGINE_LIMITS: readonly LimitSpec[];
/** The values with 2,000 (20 %) and 3 where staff wrote none. For the check of a start or a stage only, never for `limitsComplete`. */
export function withEngineValues(limits: StaffLimits): StaffLimits;
/** What a refused act of version `key` does to an open test besides being counted. */
export function touchEffect(test: { state: 'running' | 'waits' | 'watching'; watchedBy: 'engine' | 'kind'; winner: Key | null; dropped: readonly Key[] }, key: Key, kind: 'never' | 'most' | 'fact_missing' | 'limit_missing'): 'count' | 'drop' | 'return';
/** May this origin put a version into use? Null: yes. */
export function applyRefusal(input: { by: Origin; mode: Mode; complete: boolean;
  /** Null: without a test. */ version: Key | null;
  /** The newest one the server holds; null: there is none. */ verdict: Verdict | null; measure: GoalRules['measure'] }): null | 'staff_only' | 'staff_first' | 'no_winner' | 'leads_differ';
```

- **`modeInForce`**: default `ai_applies` for the family `automation`, `staff_first` for every other. Anything that is not one of the two words counts as none stored.
- **`valueFaults`**: a key is `code`, or `<code>:<CUR>` (three capital letters) exactly for `per: 'currency'`; a fixed limit takes no value (`unknown_code`); the type is judged by the same function `checkFacts` uses; `min` and `max` for numbers. Own members only.
- **`ENGINE_LIMITS`**, both `most`, `op` `at_most`, staff numbers: `test_share_most` (act `test.stage`, fact `challengersShare`, whole parts of 10,000, `min` 1, `max` 5,000, suggested 2,000) and `tests_at_once_most` (act `test.start`, fact `openTests`, the new one counted, `min` 1, `max` 100, suggested 3). A stored value always wins over the default.
- **`touchEffect`**: `drop` only for a `never` limit, `watchedBy: 'engine'`, state `running` or `waits`, a challenger not dropped yet; `return` only for a `never` limit, `watchedBy: 'engine'`, state `watching`, `key` is the winner; `count` for everything else (version `a`, a version dropped already, `most`, a missing fact or value, a kind that watches itself). `waits` is not named in the spec, and TAB7 left it open for this track (its S08 report): the safe reading is taken, **as while `running`**: the version is dropped, its share goes to `a`, nothing of it can be applied any more, also not by staff; the test goes on waiting and staff can keep the old version. Write this as one line `- TAB3S03a: …` to docs/DECISIONS.md, "taken by default".
- **`applyRefusal`**: `staff` null. Else, in this order: without a version of a test `staff_only`; `mode` is not `ai_applies` or `complete` is not `true`: `staff_first`; the verdict lists the version in `drop`: `no_winner`; for `ai` and `watch`, and for `kind` when `measure` is `amount`: the verdict's `state` is not `winner` or its `winner` is another version, also when there is no verdict: `no_winner`; there is a verdict and its `leadsDiffer` is not `false`: `leads_differ`. So a `kind` with a `share` or `rate` goal may have no verdict of the engine (it watches itself), and nothing else may. Said as what must hold, so that a missing member refuses.

The package stays pure: no clock, no random number, no import but its own files, only erasable TypeScript, every export by name.

## Done when

- `pnpm test packages/experiment-rules` passes; `policy.test.ts` has the whole table of `touchEffect` (3 states × 2 × 4 versions × 4 kinds × dropped or not), of `applyRefusal` and of `modeInForce`, written out by hand and not computed by a copy of the function; each fault of `valueFaults` alone; members that are missing or of another type; `fast-check` properties with a fixed seed: whatever is stored, an incomplete list never gives `ai_applies`; only `staff` passes `applyRefusal` with `staff_first`; no key that `valueFaults` accepts is still named by `missingCodes`
- `KTB_STEP=TAB3S03a node tools/kpi/experiment-rules.mjs --only KTB6 --gate` exits 0 and `--plant all --gate` finds every fault (24 of 24 today); the report has both results in the line `Proof:`
- `git diff` shows no change of an existing function; `pnpm check:imports` and the three phases exit 0
- one full `pnpm verify` exits 0; the report has `Verify: exit 0 in <n> s`, `Proof:`, `Rule 14:`, `Settled details:`, `For later steps:`

## For the reviewer

Try each function with members that are missing, `NaN`, prototype names (`constructor`) and lists with holes. Is there an answer that lets something through because a member was forgotten? Is any rule of `limits.ts` written twice? TAB3S07 (the required review) reads this file too.

## Out of scope

- Reading or storing a mode or a list; the start's confirmation (TAB3S04); any server file.
