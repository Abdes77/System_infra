STATUS: BLOCKED

One gate check of this step cannot pass, whatever the code does (`packages/intake/test/surface.test.ts: changed by more than our added names`). Everything else is finished: the code, its tests and a full verify.

## Blocker: the surface check and the surface test contradict each other

- TIMPP-DETAILS and the step's first check require `profileSchema` to be exported, so the surface test must list it in `FUNCTIONS`.
- That test also asserts, for every entry of the list, `typeof value` to be `'object'` for `planSchema` and `'function'` for everything else. `profileSchema` is a zod object, so with the name added and nothing else the test fails: `surface: the values are exactly those of the design ... expected 'object' to be 'function'`.
- The repair is one condition, `name === 'planSchema' || name === 'profileSchema'`. The plan's check removes only our names, white space, quotes and `, ; |` before it compares, so the `name ===` that remains makes it exit 1.
- Fix for the chain session (the check is not mine to change): in the check's function `n`, first remove that condition, i.e. add `.replace(/\|\|\s*name\s*===\s*'profileSchema'/g,'')` before the other two `replace` calls. I ran that normalisation against the old and the new file: they compare equal (`true`).

## Done when

1. `pnpm verify` exits 0: holds, on the third full run (see Verify notes).

Verify: exit 0
Verify time: 1739 s

   `verify: pnpm check ok`, `Test Files 1626 passed | 26 skipped`, `Tests 65471 passed | 48 skipped`, `verify: ok in 1739.2 s` (the skips are not in our files; the step's test check counts that).

2. `profile-plan.test.ts` has the titles asked for: the step's test check (`vitest run packages/intake/` with the label count `plan:#26 applied: valid:#2 nothing lost:`) printed `2148 tests, every label counted`, exit 0. The file has 32 `plan:`, 1 `applied:`, 2 `valid:`, 1 `nothing lost:`. The check ran before the last rewrite of one `plan:` test (no title changed); that file was run again after it (36 passed) and the full verify covers it.
3. The package builds for the browser: the `esbuild --platform=browser` check, exit 0.
4. The other checks: exports present, exit 0; M15 word check, exit 0; both files present, exit 0; surface check, exit 1 (the blocker above).

The diff of `surface.test.ts` (our names, plus the one condition):

```diff
@@ -12,9 +12,12 @@ const FUNCTIONS = [
   'loadDictionary',
   'loadOrder',
   'matchHeaders',
+  'matchProfile',
   'normalizeHeader',
+  'planFromProfile',
   'planIssues',
   'planSchema',
+  'profileSchema',
   'proposePlan',
   'rankTypes',
   'signatureHash',
@@ -35,6 +38,9 @@ const TYPES = [
   'PlanIssue',
   'PlanIssueCode',
   'PlanObject',
+  'Profile',
+  'ProfileMatch',
+  'ProfileTable',
   'ProposeHints',
   'RowIssue',
   'SourceBundle',
@@ -88,7 +94,9 @@ it('surface: the values are exactly those of the design', async () => {
   expect(Object.keys(surface).sort()).toEqual(FUNCTIONS);
   for (const name of FUNCTIONS) {
     const value = surface[name as keyof typeof surface];
-    expect(typeof value).toBe(name === 'planSchema' ? 'object' : 'function');
+    expect(typeof value).toBe(
+      name === 'planSchema' || name === 'profileSchema' ? 'object' : 'function',
+    );
   }
 });
 
```

## What was done

The unfinished `profile-plan.ts` and its tests were read against the brief and the finished `@erp/intake`, and kept. Changed:

- The merge of 23 December asks that the plan share no object with the profile or an earlier answer, and it did (constants, `to`, transforms). The plan is now returned as a copy made through JSON; one new `plan:` test proves it; one line in `docs/DECISIONS.md`.
- The test of a circle of two references used a field the target type does not have, so it passed for the wrong reason, and its field name was a word M15 forbids. It now adds a real reference field, and also shows that the field is taken when there is no circle.
- The surface test got our three values and three types.

Rule 14: no search. The step is our own plan format over our own package.

Verify notes: runs 1 and 2 each had one failure elsewhere, the same one: `packages/intake-files/test/xlsx.test.ts`, "stays within 200 MB for short codes of formats far apart", `Test timed out in 5000ms` while the whole suite runs. Alone it passes (file: 186 passed; that test: 3002 ms). Run 3 passed with nothing changed.

## Fault for the chain session

- Input: the full `pnpm verify` on this machine. Answer: the memory test named above took more than its 5 s limit in two of three runs. Expected: it passes under load (it needs about 3 s alone, so the margin is small). Not touched: it is TIMPR's test.
- A property of the plan format, not a fault to repair here: with an override, a row whose own cell is empty and whose deciding cells match no word (for example `no | no`) shows `unknown_option`, because a blank cannot be said for a non-blank joined text.

Deviations:

- `surface.test.ts`: one condition changed besides the added names (above).

UI deferred: nothing, the step has no screen.

Skipped: none.
