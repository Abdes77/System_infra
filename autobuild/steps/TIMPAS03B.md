# TIMPAS03B · Settling a table's type

Needs from TIMPK: the input `types?: Readonly<Record<string, string>>` of `proposePlan` (table name → `typeKey` of a target), step TIMPKS09E. A table named there is not ranked; all else goes on as if the rules had found that type.
A key that is no target throws nothing and is no issue: the table gets no object and `open` gets `{ kind: 'type_unknown', table, given }`.

**First command:** `grep -qE '\btypes\?:' packages/intake/src/propose.ts`. If it fails, look at `git fetch origin claude/final-build-timpk && git show FETCH_HEAD:packages/intake/src/propose.ts`: if the input is there, the merge was
forgotten: `STATUS: BLOCKED`. If it is there neither, **the fallback**: one small function in ai-map-types.ts behind the same shape as that call, built only from what `@erp/intake` exports, marked `// TIMPKS09E replaces this`;
the same tests pass before and after, no other line knows of it, and nothing else of TIMPK's rules is copied. TIMPAS08 replaces it.

## Outcome

When the model says what a table holds, the rules map that table as if they had known, and only then the model's fields fill what is still open. A third to a half of the tables of an unknown file go this way. (Q40.63, Q40.64)

## Read

- autobuild/SPEC.md Q40.63, Q40.64; packages/server/src/intake/ai-map-answer.ts, ai-map.ts, ai-map-open.ts, `askableColumns` in ai-map-request.ts
- packages/intake/src/propose.ts (O2 to O10, `newKey`, the input `types`), src/plan.ts (`LIMITS`, `planIssues`)

## Owns

- packages/server/src/intake/ai-map-types.ts, packages/server/test/intake/ai-map-types.test.ts (new); in ai-map.ts the call between `readMapAnswer` and `mergeProposal`, the reserve and the header; its codes in `DropCode` (ai-map-answer.ts);
  added tests in ai-map.test.ts; docs/DECISIONS.md

## Do not change

- `packages/intake/**` (track TIMPK's), `packages/server/src/adapters/model.ts`,
  `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure or screen.
- **Do not open packages/intake/test/fixtures/held-out/** or **fixtures/fresh/**, nor print a cell, header, id or miss of them.
- `packages/server/src/ai/**`; `mergeProposal` and existing tests (a test that pinned an open type because this step was missing is named under `Deviations`).

## Interfaces

```ts
export function settleTypes(
  plan: IntakePlan, open: readonly OpenItem[], answer: MapAnswer, targets: readonly TargetType[], tables: readonly MapTable[],
  options: { asked: readonly AskedTable[]; dictionary: Dictionary; hints?: ProposeHints },
): { plan: IntakePlan; open: OpenItem[]; taken: Taken[]; dropped: Dropped[] };   // `taken` with column null; the fields are mergeProposal's, on this result
```

1. **What may be taken.** A type only for a table that this request asked with `typeOpen` and that has no object; exactly one of `typeKey` (in `targets`) and `newType` (only with `hints.allowNewFields`). Codes, among them: `unknown_type` (the same for nonsense and for a
   type the caller hid), `type_unclear` (both or neither), `new_type_not_allowed`, `type_settled` (the table has one). A table listed twice: the first stands. The key is always the target's own string, never the answer's.
2. **The rules run again for these tables only**: one `proposePlan({ tables, targets, dictionary, hints, types })` with only the tables just settled, never the others: `goOn` has their plan, and it stands. `types` is made with `Object.fromEntries` (a table may be called `__proto__`).
   What the rules match, `sourceId` included, is settled from here on; what they made a new field of is not (`askableColumns` says so), so the model's fields of the same answer fill it, and the date questions they list are open.
3. **Into the plan.** The new objects go in at their tables' place in the file, one after the other, each onto a copy that must pass `planSchema` and bring no new error in `planIssues`; else that type alone is dropped (`too_large` for 50 objects or the byte limit).
   A new field whose key an object of the same type has already with another type or label gets the next free `_2`. `open` loses `type_unknown` and gains what the rules left open, in the order of the tables. A reference to a table not in this run is
   `reference_unresolved`; the model's answer to it is `mergeProposal`'s.
4. **`newType`.** A target made by us, its label the table's name (cut to 200), its key from it as a new field's key, unlike every key in `targets` and in the plan, without fields, goes through the same call, so the rules make every column a new field; then the object's target becomes `{ newType }`. Nothing is
   left to ask: the table leaves `stillToAsk`. No text of the model gets in.
5. **Time.** The rules took 0.4 to 3.8 s for 500 columns and 1,000 rows, after the turn and inside the same 20 s. When the request asks for a type, the turn gets `RULES_RESERVE_MS` (3,000) less, and `MIN_TURN_MS` counts after it. Measure 500 columns by 1,000 rows and 30 columns by 50,000 rows; over the reserve: raise the constant.
   Tables without an answered type cost nothing: no call of `proposePlan`.
6. `source` is `rules+ai` once a type was taken. `mergeProposal` gets this function's plan and `open`; `taken` and `dropped` of both are joined, types first.

## Rule 14

`proposePlan` with `types` does the mapping: no transform, choice map, id or currency rule is written here. The helper for a new field's key is ai-map-answer.ts's; export it there.

## Working on this machine

- Run `pg_ctlcluster 16 main start` and then `pnpm db:setup` before any test or verify.
- **Speed.** Run independent narrow checks at the same time in one shell call (`a & b & wait`, each with its own log and exit
  code), as long as they do not share a database or port: typecheck, lint and one test file without a database go together.
  A new measuring script takes about a minute at most. This never means leaving out a check.
- Print this step's checks (never edit autobuild/plan.json); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPAS03B').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass. It takes 20 to 25 minutes and the gate does not run it for this step:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpas03b-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpas03b-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile.
  Keep the log: the gate reads its last line. Only when that is `exit 0`, write `Verify: exit 0` on a line of its own in the report. A failing test of this
  track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under
  `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPAS03B.md`. Decisions go at the very end of docs/DECISIONS.md under
  `## Final build, track TIMPA` (add the heading if it is missing), one line each, starting `- TIMPAS03B:`.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks. The next
  builder's full verify covers what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `ai-map-types.test.ts` passes with at least 18 tests titled `type:`; `ai-map.test.ts` with at least 6 more, titled `settles:`; every earlier test passes
- `type:` **no share and no limit of TIMPK's rules is asserted; everything holds with either pair.** For each open fixture table with an expected type, taken out of the plan by hand: the result is what `proposePlan` gives with `types`; a type the rules would not have found; each code; good beside bad;
  `sourceId` set, and unset with one repeat in the last row; `Email` mapped by the rules although the answer says otherwise; a key taken by another object of the type; `__proto__` as a table; 50 objects; a new type; the other tables' objects unchanged to the byte
- `settles:` type and fields in one answer; a wide table whose other columns are asked in the next call with `{ plan, stillToAsk }`; a new type leaves the list; a failed turn leaves the type open; `proposePlan` is called for the settled tables only (counted), never without one; the turn's time limit is less by the reserve
- the report has `Input of TIMPK:` (used, or fallback), `Codes:`, `Time:` and `For TIMPS1:`

## Out of scope

- Ranking types, a limit of the rules, a better type for a table that has one.
