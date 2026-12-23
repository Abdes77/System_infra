# TAB3S05 · Touches in both homes, and old tests under a new list

## Outcome

One function reports that a limit refused an act, in the platform's home and in a tenant's, and for a `never` limit the version is dropped or its return wanted in the call that reports it. The ticks check every open test again when the staff's list has a newer revision, and only then write the new revision on it.

## Read

- autobuild/steps/TAB3-common.md
- packages/db/migrations/platform/4323_experiment_touch.sql and its wrapper; packages/experiment-rules/src/{policy,limits}.ts
- packages/server/src/experiments/{moves,row,tenant-store,index-row,open,policy,tenant-tick,errors}.ts and `steps/`; packages/server-admin/src/experiments/{store,tick,policy}.ts and `steps/`
- packages/server/src/schedule/book.ts lines 100 to 230 (`commitChange` with `validate` and `apply`)

## Owns

- packages/server/src/experiments/touch.ts and steps/recheck.ts; packages/server-admin/src/experiments/steps/recheck.ts (new); in moves.ts `dropMove`, `returnWantedMove`, `recheckedMove`; `recheck` in the two guard homes of packages/server-admin/test/experiments; one line in each list of tick steps; index lines
- packages/server/test/experiments/{touch,recheck}.test.ts, packages/server-admin/test/experiments/recheck.test.ts (new)

## Interfaces

```ts
export interface Touch { kind: string; test: OpenTest | null; key: VersionKey; answer: Extract<LimitAnswer, { ok: false }> }
export function reportTouch(where: { scope: 'platform' } | { scope: 'tenant'; db: TenantDb }, touch: Touch, now: Date): Promise<'counted' | 'dropped' | 'return_wanted'>;
```

- **Platform**: `experiment_touch` with `never` = the answer's kind is `never`. **Tenant**: when `touchEffect` says `drop` or `return`, first one `commitChange` with the system actor in the tenant (test row locked first, `touchEffect` asked again on the row as it is, the move of moves.ts, event, audit row, outbox entry, then the index row), then the count through `experiment_touch` with the tenant's id. The platform learns the count and nothing else. A test that moved on in between is only counted.
- After a report the process forgets its cached open tests (platform: `openTests`; tenant: that tenant's), so that it gives `a` itself at once.
- `dropMove` makes the same marks and stage as the SQL of 4323 (a test compares both on 200 generated tests); stages numbered on, shares to `a`.
- A `reportTouch` that fails throws to its caller; TAB3S06a refuses the act all the same.
- **`recheck`**, a step in both ticks, after closing and before the watch of design 7.6 (TAB1's comment in the list says where): each open test watched by the engine whose `limits_rev` differs from the kind's, read once per kind in this tick. Every version not dropped is checked with the act `use` and its facts, `a` and a watched winner with `'skip'`, a challenger with the test's waived codes. **Broken** is a refusal of kind `never` or `most`: a challenger is dropped with that code, a watched winner gets `return_wanted`; a missing fact or value drops nothing, because every act of it is refused anyway; a broken `a` is only counted as a touch, after the transaction ended (for a platform kind staff could not have saved such a list, TAB3S03c). Then the new revision is written, in the same transaction as the last drop. A test that moved meanwhile is left for the next tick; until then `chooseVersion` pauses it. One kind whose `facts` throws holds up only its own tests.
- The platform's step uses the budget as the other steps do; the tenant's ends after one query when no test has an old revision.

## Done when

- `needs TAB3S05` passes; `pnpm test packages/server/test/experiments packages/server-admin/test/experiments` passes, all stories among them
- `touch.test.ts`: every effect in both homes; two reports at once in a tenant (one drop, two counts); the platform out of reach after the tenant's commit (the drop stands, the count is missing, the caller hears an error); a kill between the two; the next `openTests` and `openTenantTests` of this process shows the mark; a touch without an open test in both homes; no name, subject or content in an event, audit row or touch
- `recheck.test.ts` (both): a list that breaks `b` and not `c`; one that breaks nothing; one saved again while the tick checks; a winner being watched; a waived code that got a value the version breaks; a kind that is not registered any more; 1,000 open tests of which 3 are old (count the statements); two ticks at once
- `pnpm test:split packages/server/test/experiments` passes; `pnpm test packages/server/test/isolation/jobs.test.ts` passes
- the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- Asking which version acts (TAB3S06a, S06b), returning a version (TAB3S09a). No review follows: TAB3S07 reviews it.
