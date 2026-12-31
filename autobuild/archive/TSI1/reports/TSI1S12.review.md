# TSI1S12: review

**The gate is not repaired: `node tools/kpi/automations-server.mjs --gate` still exits 1 in most calls.** The measurement is right and the product misses the
target of KSI5-pick (p95 <= 10 ms). The repair is in product code, which this step may not change, and the brief forbids helping a missed target by a smaller
measurement. I changed no code. The orchestrator has to plan the repair below, before TSI1S13; another review of this step cannot make it pass.

The failure message says that an earlier review changed the working tree. I found no such change (only `autobuild/state.json` differed from 66ec6931c) and no earlier
review report. The gate failed on the step as it was built.

## Problems found

1. **MUST, product, not repaired: KSI5-pick stands on its limit and mostly misses it.** p95 of the unchanged code, every reading I took, in order, nothing else running:
   9.48, 11.36, 10.12, 10.72, 11.00, 10.90, 8.60, 10.33 ms (the last one in a whole call). 6 of 8 miss; the two calls of the gate before had 11.22 and 11.64. The build report has 9 misses in 13.
   A call that passes is luck, so I did not run it again until it did.
   - Cause: `read` in `packages/automations/src/choose.ts` runs `checkContent` over the whole content in every pick. That takes 0.41 to 0.43 ms of the only thread for the contents of this
     measurement, so about 3.4 ms when eight runs wait for each other. The hash of the base in `with-version.ts` takes 0.03 ms and does not matter.
2. **Minor, build report: "there or in `memory.ts` of S06" is wrong.** `choose` calls `checkContent` whatever `memory.ts` keeps, so `memory.ts` alone cannot repair it (measured below). The file is the builder's and I left it.
3. **Minor, build report: `STATUS: DONE` rests on three calls in a row that passed.** The report says openly that the next one may fail, and it did.

## Plan changes needed:

**A repair step before TSI1S13, which owns `packages/automations/src/choose.ts` (or `content.ts`)**; TSI1-common.md closes that package to this track, so a brief has to open it.
I tried three forms in a copy of the repository outside the working tree (deleted since). p95 in ms; the first three rows were measured in turns, the last one directly after them:

| Form | p95, warm | p95, cold contents |
| --- | --- | --- |
| as built | 10.72, 11.00, 10.90, 8.60 | 9.88, 9.47, 9.79, 9.17 |
| `memory.ts` alone keeps the checked content | 11.09, 10.76, 9.94, 9.94 | 19.22, 19.39, 17.76, 15.83 |
| A: `checkContent` knows the frozen contents it made itself, and `memory.ts` keeps those | 5.52, 5.22, 5.20, 5.58 | 13.44, 13.05, 11.53, 12.69 |
| B: `read` of `choose.ts` remembers its verdict per content object and definition | 5.66, 5.78, 4.46 | 12.60, 8.99, 9.29 |

With A and with B `packages/automations` and `packages/server/test/automations` pass (31 files, 1,129 tests each).

B is one file and leaves cold picks about as they are:

```ts
const judged = new WeakMap<object, { def: AutomationDef; content: Content | null }>();
// in read(), in place of the call of checkContent:
const known = judged.get(version.content);
if (known?.def === def) return known.content;
const checked = checkContent(def, version.content);
const content = checked.ok ? checked.content : null;
judged.set(version.content, { def, content });
return content;
```

B trusts that nobody changes a content object after it was judged. A run gets the frozen copy and never that object, and `memory.ts` does not change it, but the kernel cannot
enforce this. A has no such assumption and costs more on a cold pick, which has no target. The repair needs a test that a content is checked once, and that another definition or another object is checked again.

The function `automation_state` in `plpgsql` (the build report's second finding) I did not measure; it is not needed for the target.

Until then KSI5-pick would be recorded as missed in TSI1S13 in most calls, and the track would be "not finished" by that step's own rule.

## What I checked

- **Pick:** `platformApi()` with the product's pool of four over TCP to localhost, timed from before `withVersion` to the call of `run`; each pick is checked for its version and text; the counts come from the tables.
  I found nothing in the script that adds to the time.
- **The size of the contents (1.5 to 8 KB) decides the verdict** and the brief does not name it. The build report gives 6.2 to 7.3 ms with 1.3 KB everywhere. The parts may hold up to 8,000 characters each and a longer text is planned, so the choice is fair.
  I did not make it smaller to pass, and changed neither the target nor the number at once.
- **KSI11 cannot pass by luck:** the same process must have run under the old state less than a second before, the change must alter what the run gets, and the order is proved by the database's clock; other rounds do not count.
- **KSI3-units:** 125 kills at each of the four points, each accepted only with SIGKILL, the point reached and not passed, and the act stored or not as the point says. The comparison uses none of the product's statements, and 10 totals were wrong before the job.
- **Short measurements** fail the gate and are not recorded; hosted addresses are refused before anything is dropped. Tests cover both.
- No secret, no copied file, no product file changed by the step, no stub found. The planted faults of the build report I did not repeat.

## Commands, on the unchanged tree

| Command | Result |
| --- | --- |
| `node tools/kpi/automations-server.mjs --gate` | **exit 1**: KSI5-pick 10.33 ms, not met; KSI11 0 of 1,007 differ, met; KSI3-units 500 of 500, met; set-up 5.9 s, measuring 7.8, 15.8 and 65.8 s |
| `... --only KSI5 --part pick --gate`, three times | 9.48 (met), 11.36 and 10.12 (not met) |
| `node autobuild/steps/tsi1-checks.mjs tests tools/kpi/test/automations-server.test.ts` | exit 0, 19 tests |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| left behind | no database `erp_automations_kpi`, no child process; `git status` showed only `autobuild/state.json` |

The full `pnpm verify` was not run: the brief and TSI1-common.md forbid it in this step, also to reviewers. Frozen contract files changed: none.
