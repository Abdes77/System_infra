# TIMPAS03B · Settling a table's type

## Outcome

When the model says what a table holds, the rules map that table as if they had known, and only then the model's fields fill what is still open. More than a third of the tables of an unknown file go this way.
One pure function in one file; TIMPAS04 calls it. (Q40.63)

## Read

- autobuild/SPEC.md Q40.63; packages/server/src/intake/ai-map-answer.ts whole; `askableColumns` in ai-map-request.ts (lines 164 to 295)
- packages/intake/src/propose.ts lines 192 to 220 (a type given by the caller), 597 to 640 (new keys), 735 to 810 (`open`, `proposePlan`); src/plan.ts `LIMITS`

## Owns

- packages/server/src/intake/ai-map-types.ts, packages/server/test/intake/ai-map-types.test.ts (new); in ai-map-answer.ts only its codes in `DropCode` and the export of the helper for a new field's key; docs/DECISIONS.md

## Do not change

- `packages/intake/**` (finished, track TIMPK's), `packages/server/src/adapters/model.ts`, `packages/server/src/ai/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure or screen.
- **Never open** `packages/intake/test/fixtures/held-out/` or `fixtures/fresh/`, nor print a cell, header, id or miss of them: figures only.
- `mergeProposal`, ai-map-request.ts and existing tests.

## Interfaces

`proposePlan` has `types?: Readonly<Record<string, string>>` (table name → `typeKey` of a target): the table named there is not ranked, all else goes on as if the rules had found that type. An unknown key gives no object and `open` has `{ kind: 'type_unknown', table, given }`; you never pass one.

```ts
export function settleTypes(
  plan: IntakePlan, open: readonly OpenItem[], answer: MapAnswer, targets: readonly TargetType[], tables: readonly MapTable[],
  options: { asked: readonly AskedTable[]; dictionary: Dictionary; hints?: ProposeHints },
): { plan: IntakePlan; open: OpenItem[]; taken: Taken[]; dropped: Dropped[] };   // `taken` with column null; the fields are mergeProposal's, on this result
```

1. **What may be taken.** A type only for a table that was asked with `typeOpen` and has no object; exactly one of `typeKey` (in `targets`) and `newType` (only with `hints.allowNewFields`). Codes: `unknown_type` (the same for nonsense and for a type the caller hid),
   `type_unclear` (both or neither), `new_type_not_allowed`, `type_settled` (the table has one). A table listed twice: the first stands. The key is always the target's own string, never the answer's.
2. **The rules run again for these tables only**: one `proposePlan({ tables, targets, dictionary, hints, types })` with only the tables just settled; the others' plan stands. `types` is made with `Object.fromEntries` (a table may be called `__proto__`). No type settled: `proposePlan` is not called.
   What the rules match, `sourceId` included, is settled from here on; their new fields are not (`askableColumns` says so), and what they leave open, date questions and columns whose sign or year is not proven included, is asked by `open`.
3. **Into the plan.** The new objects go in at their tables' place in the file, one after the other, each onto a copy that must pass `planSchema` (read only `success`: its error's `path` holds a cell) and bring no new error in `planIssues`; else that type alone is dropped (`too_large` for 50 objects or the byte limit). Places move here, so compare **how often each code occurs**, not the paths.
   A new field whose key an object of the same type has already with another type or label gets the next free `_2`. `open` loses `type_unknown` and gains what the rules left open, in the order of the tables. A reference to a table that is not in this run is `reference_unresolved`.
4. **`newType`.** A target made by us, its label the table's name (cut to 200), its key from it as a new field's key, unlike every key in `targets` and in the plan, without fields, goes through the same call, so the rules make every column a new field; then the object's target becomes `{ newType }`. No text of the model gets in.

No transform, choice map, id or currency rule is written here (rule 14). No input is changed; other tables' objects stay the same to the byte.

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPAS03B').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes 17 to 25 minutes and the gate does not run it:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpas03b-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpas03b-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Not again when that log ends with `exit 0` already and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPAS03B.md`. Decisions go at the very end of docs/DECISIONS.md, under `## Final build, track TIMPA`, one line each, starting `- TIMPAS03B:`.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `ai-map-types.test.ts` passes with at least 20 tests titled `type:`, and every earlier test
- they hold, without asserting any share or limit of TIMPK's rules: for each of the 40 open fixture tables (`FIXTURES` without `HELD_OUT`) with an expected type, taken out of the plan by hand, the result is what `proposePlan` gives with `types`; a type the rules would not have found; each code; good beside bad; `sourceId` set, and unset with one repeat in the last row;
  `Email` mapped by the rules although the answer says otherwise; a key taken by another object of the type; `__proto__` as a table; 50 objects; a new type; a reference to a table outside the run; the others' objects unchanged; no call of `proposePlan` without a settled type
- the report has `Codes:` and `Time:` (12 tables of 500 columns with 1,000 rows, once; a trial took 0.1 to 0.5 s after the profiles were read)

## Out of scope

- The call, its time and `stillToAsk` (TIMPAS04). Ranking types, a better type for a table that has one.
