STATUS: DONE

# TAB3S09d: what staff confirmed is always compared, and a fact of the wrong type refuses

Verify: exit 0 in 3204 s

The run that counts is the second one. The first was cut off by a restart of the container and left no record. After the restart the tree was compared with what I had left (gates.ts equal to the kept copy, both repairs in, no planted fault, no debug line) and the whole verify was run anew.

Red first: both holes were real.
- **Amounts.** On the unchanged code case a (the kind's amounts read another value, draft and `rev` the same) and case b (another draft with the same `rev`) both failed with "it was not refused": the test started. 15 of the new cases of start-gate.test.ts were red in all: a, b, eight sorts of other amounts, and five of amounts that cannot be read.
- **The race was green in that first run, because it measured the wrong thing**: it looked at the last amount the kind had said, which could be the one said when staff were shown it. It now forgets that amount before the start, and begins the save and the change at fixed points of the start. With the repair taken out it fails.
- **Type of a fact.** The new property failed (a number for a list limit under `is`, without a value: `{ ok: true }`), and so did 8 of the 10 named cases: 6 answered `ok: true`, 2 answered `never` in place of `fact_missing`. The other 2 (`false` and `0` are facts) hold what already worked.

## Done when

1. **The cases of 1 and one for each line of 2; refusals leave draft, events and audit as they were.** `pnpm test packages/server-admin/test/experiments/start-gate.test.ts`: 73 passed. The new ones are in `the amounts that staff sent as confirmed`:

   | Line of the brief | Case |
   | --- | --- |
   | a, b, other amounts: `changed_since` with codes, `rev`, amounts as now | `changed by themselves …`, `of another draft with the same rev …`, `are not those of the draft: …` (8) |
   | complete, same amounts: starts | `are those of now: codes that have a value by now stop nothing and are not waived` |
   | a code nobody confirmed | `are those of now, and a code is missing that nobody confirmed` (a new currency; a list emptied again) |
   | nothing sent, nothing missing | `were not sent, and no value is missing: it starts` |
   | AI, kind, watch | `are no word of anybody but staff` |

   Each refusal goes through `changesNothing`, which compares the test's row, its events and its audit rows before and after.

   The race runs 100 rounds, 50 in each order. The save and the change begin before the start, or when the kind is asked what is in use, the facts or the amounts, or just after it said them. In three runs `ok` came 36 to 46 times, `limits_missing` 31 to 41, `changed_since` 22 or 23. Each started test had been compared with the amounts sent; each refusal wrote nothing.
2. **The repair taken out by hand.** With `if (codes.length === 0) return passed;` back in gates.ts, 16 of the 73 fail, cases a, b and the race among them. The file was put back (`cmp` equal).
3. **The second hole and its proof.**
   - `pnpm test packages/experiment-rules packages/experiments tools/kpi/test/experiment-rules.test.ts`: 27 files, 774 tests passed.
   - `node tools/kpi/experiment-rules.mjs --only KTB6 --gate`: exit 0, 0 of 100,000 broken, 15.4 s.
   - `node tools/kpi/experiment-rules.mjs --plant all --gate`: exit 0, 27 of 27 found. The new fault `fact-of-another-type` is found by rule 1 in history 135.
4. **The folders and the stories.** `pnpm test packages/server/test/experiments packages/server-admin/test/experiments`: 58 files, 1,794 tests passed. `told platform list,start,arm,touch,apply,watch …/platform-guard.test.ts`: 46 stories passed.
5. **Phases and verify.** typecheck, lint and check exit 0. Full verify: exit 0, 2,430 files passed and 34 skipped, 99,117 tests passed and 63 skipped. This step added no skip.

## What changed

- packages/server/src/experiments/gates.ts: `startGate` compares the amounts a staff member sent before it says `passed`. `toConfirm` throws when a kind does not say whole amounts and a currency for a version.
- packages/experiment-rules/src/limits.ts: `isAbout`, asked in one place of `refusalBy`, holds a staff limit's fact to the type of the limit.
- tools/kpi/experiment-rules/judge.mjs: the judge's own table `ABOUT`, from the sentence of design 5.5. faults.mjs: the fault. histories.json: its shortest history, one event.
- The comment on `confirm` in store.ts, the number of planted faults in docs/ARCHITECTURE.md (26 to 27), three lines in docs/DECISIONS.md. The KTB6 run added its reading to autobuild/kpi.json and docs/KPI_LOG.md; the tool names it `TAB7S06b` by itself.

## The other ways (point 3 of How)

- `withConfirmation` only turns one refusal into a fuller one. It starts nothing.
- `forecastAhead` asks `startQuestion` alone and starts nothing; what it worked out is dropped when the start is refused. It does not look at amounts, and need not.
- A start at once with a save: the gate holds the row of the list while it reads the amounts. The race covers it.
- A tenant's home: `startTenantTest` builds `{ codes: [], rev }` itself, and `defineTestKind` refuses a tenant's kind that confirms. The case `cannot be sent for a test of a tenant` shows both.
- What the gate cannot hold: amounts that a kind reads from elsewhere and that change **after** the start read them. The gate compares at the moment of the start.

## Facts and types

- **Limits fixed in code** are unchanged. A fact the `op` cannot take is `fact_missing`; one it can take but of another type than the fixed value is refused with the limit's own kind (`never` or `most`; existing case: the text "1" against 1). Nothing passes that should not.
- **Pairs of type and `op` that cannot go together** (a number under `in`, a switch under `below`, a list under `is`) are let through by `defineTestKind`. They now take no fact at all, so such a kind is always refused.
- **`heldTo`** does not look at facts. **`useRefusal`** gives the code of the limit, as for a missing fact.
- **A changed effect in `reportTouch` and the recheck**: a fact of the wrong type against a `never` limit that has a value was a touch and dropped the version. It is `fact_missing` now: the act is still refused and counted, but the version is not dropped.
- **A save of the list** treats a wrong fact of the version in use like a missing one: it is refused as `in_use_breaks`, now also when the limit of that fact has no value.

Deviations:
- **Other amounts while a code is still missing stay `limits_missing`, not `changed_since`** as the first line of point 2 reads. Three existing cases of guard-attacks.test.ts (`TAB3 attack 2`) hold `limits_missing` there, and existing cases may not change. Nothing starts either way, and `detail` is the same.
- **Added, not in the brief**: a kind that leaves out a version's amounts, or says no whole number or no currency, is an error. Before, that version was left out of what staff saw, and the test could start.
- One existing case is changed because it stated the old answer: `names exactly the keys for which a challenger is refused as limit_missing` (limits.test.ts) gave the number 1 to limits of every type. Named in docs/DECISIONS.md.
- priced-kinds.ts is not changed: the kind whose amounts change by themselves is a `gateKind` in the test that reads its price from a row.

Settled details:
- `waived_by` and `waived_rev` stay null when amounts were compared and no code was missing. Who started the test is in its event `started`.
- While a code is missing, the codes sent must still be exactly the missing ones. A code that has a value by now stops nothing only once the list is complete.
- What the AI, a kind or the watch sends as `confirm` is not looked at: with a complete list it starts, as before.
- A limit with a list takes one text or a list of texts, and none under `is`. The judge's table does not make that exception for `is`; none of its limits is such a pair, so KTB 6 does not cover it, the property does.
- No transaction and no lock was added, so the table of the lock order stays.

Rule 14: nothing generic, so nothing was searched. The comparison uses `canonicalJson` of `@erp/workflow`, which was there.

Skipped: none.

For later steps:
- TAB3S10a, `experiments.start`: `limits_missing` always has `detail` `{ codes, rev, amounts }`. `changed_since` has the same three as they are now, and **`codes` may be empty**: the list is complete and only the amounts differ. Sending that `detail` back as `confirm` starts the test.
- TAB3S10a: `changed_since` has **no** `detail` when something else than version `a` is in use, so the contract must allow it to be missing.
- TAB3S10a: other amounts than now are `limits_missing` while a code is missing and `changed_since` when none is. A screen should show the amounts anew for both.
- TAB3S10a: `amounts` left out is not compared when the list is complete, so it has to stay required in the contract, as the brief says. A kind that cannot say its amounts throws a plain error, not an `ExperimentError`.
- TAB4, which changes kinds.ts: `defineTestKind` could refuse a pair of type and `op` that takes no fact.
