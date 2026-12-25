# TAB2S07a · The platform's tick: due units, verdicts, and the alert

Needs in the tree: tracks TAB1 (as far as the chain session named a commit) and TAB7, both merged at the commits the chain session named. Prove it first: `node autobuild/steps/tab2-checks.mjs tree TAB1S08 TAB7`. Names quoted from TAB1 come from its briefs, written before some of its steps were built; they are to be checked against the code first; the code wins.

## Outcome

Every 30 seconds the staff worker measures the due units of the platform's tests and, at most every five minutes per test, keeps a new verdict. So a test's figures and verdict are up to date within five minutes, and staff are warned when results are missing.

## Read

- autobuild/steps/TAB2-common.md; autobuild/steps/TAB2-figures.md, F8, F14, F15
- packages/server-admin/src/experiments/{tick,close,measure,report}.ts and steps/upkeep.ts (`PlatformTickStep`, `PLATFORM_TICK_STEPS`, a pass with a cursor); packages/server-admin/src/fleet/cursors.ts (`updateCursor`)
- docs/HOWTO.md: "Add an alert rule"; one rule in packages/server-admin/src/fleet/alert-rules.ts and `FLEET_RULES`
- packages/server-admin/test/experiments/tick.test.ts (TAB1's), test/fleet/alert-rules.test.ts lines 320 to 420

## Owns

- packages/server-admin/src/experiments/figures.ts, packages/server-admin/test/experiments/figures.test.ts (new)
- added lines: two entries in `PLATFORM_TICK_STEPS` at the place its comment names for TAB2 (due units, then verdicts, before the old units); the rule in `FLEET_RULES`, its texts in packages/server-admin/src/fleet/locales/en.json; existing tests that list steps or rules (added names only)

## Interfaces

```ts
export const dueUnitsStep: PlatformTickStep;      // name 'due-units'
export const verdictsStep: PlatformTickStep;      // name 'verdicts'
export const figuresMissingRule: AlertRule;       // code 'experiment_figures_missing', warning, subjectKind 'platform', every 3600 s
```

- **Due units**: `dueTests` gives the measurable tests, the one that waits longest first; each gets one slice (`measurePlatformSlice`) before any gets a second, until nothing is due or the budget is short. A slice starts only with at least 2 seconds left above the tick's margin (`FLEET_STOP_MARGIN_MS`) and gets `limitMs` = that rest, at most 10 seconds: the cron route gives the whole tick 12 seconds only. A test whose slice failed is left out (`except`) for the rest of this tick and reported by its kind and a code; the others go on.
  An open test whose goal key cannot be measured stays at the head of `dueTests` and its slice answers `asked: 0` without throwing: a test whose slice asked for nothing goes into `except` for the rest of the tick, as one that failed does.
- **Verdicts**: a pass starts at most every 5 minutes. The cursor holds `{ start, after, done, seen }`; `seen` has for each open test the values of F15 (newest `updated_at` of its totals, whole days, `complete`, the dropped versions, `rev`), and loses tests that are no longer open. Read these five for all tests of `openForVerdict` with one statement; `keepVerdict` runs only for a test where one of them changed, and once for one that ended. A pass that runs out of budget goes on at the next tick.
- Both steps only read the clock from their context. A killed step leaves nothing half done: the slices and `keepVerdict` are transactions, the cursor moves after them.
- **Alert** for a test open now whose reading has more than 2 % missing (F14): key `experiment_figures_missing:<test id>`, params `test` (uuid), `count` and `percent`. It resolves by itself. No name or subject in it. The alerts about a verdict belong to TAB3.
- Tests of `watchedBy: 'kind'` are summed and judged in the same way; nothing in this step looks at the mode or the limits.

## Done when

- `node autobuild/steps/tab2-checks.mjs named 'a verdict within five minutes|every test gets a slice before one gets two|a kind that fails does not stop the others|nothing changed, nothing worked out|a drop brings a new verdict at the next pass|the rest at the next tick|missing results raise the alert|tests without measure do not block the others|an ended test is closed once' packages/server-admin/test/experiments/figures.test.ts` passes; more: two ticks at once; the end of `min_days` without a new total gives the verdict; an ended test leaves `seen`; the alert opens at 2.1 %, not at 2 %, and resolves
- `pnpm test packages/server-admin/test/experiments packages/server-admin/test/fleet` passes
- the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:` (where TAB3 finds the verdict of a tick), `Screen:` if any

## Out of scope

- The tenant's job (TAB2S07b); what a verdict leads to. No review follows this step: the review of TAB2S07b covers it.
