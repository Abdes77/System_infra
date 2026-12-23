STATUS: DONE

Attempt 2. The code and its tests are those of the first build (`autobuild/reports/TIMPPS02b.first-build.md`). This attempt added one line to `docs/DECISIONS.md` (the reason for the condition in `surface.test.ts`), read the code against the brief, and ran the step's checks. Nothing under `packages/` was changed.

## Done when

1. `pnpm verify` exits 0: this is the first build's run, not a new one. The brief lets it stand while `packages/` is unchanged.

Verify: exit 0
Verify time: 1739 s

   - `.tmp/timpp-verify.log` ends with `Test Files 1626 passed | 26 skipped`, `Tests 65471 passed | 48 skipped`, `verify: ok in 1739.2 s`, `exit 0`.
   - `git diff --quiet HEAD -- packages` finds no change. `surface.test.ts` has a file time (16:24:01) after the end of that run (16:22:55); its diff is the same as the one the first build's report shows, and it passed again today.
   - That was the third full run. Runs 1 and 2 each ended with exit 1 on one test (see Verify notes).
   - The new line in `docs/DECISIONS.md` came after the run. `node tools/checks/frozen.mjs`, which reads that file, printed `frozen ok: 53 frozen files match the manifest`.

2. `profile-plan.test.ts` passes with the titles asked for: check 2 of the step (`vitest run packages/intake/` with the label count `plan:#26 applied: valid:#2 nothing lost:`) printed `Tests 2148 passed (2148)` and `2148 tests, every label counted`, exit 0. The file has 36 passed tests: 32 `plan:`, 1 `applied:`, 2 `valid:`, 1 `nothing lost:`.

3. The package builds for the browser: check 3 (`esbuild --platform=browser`), exit 0.

4. The other checks of the step: exports (1), words of M15 (4), surface test (5), both files present (6), all exit 0. Check 7 exits 0 without running anything, since it acts only once there is a review. Check 8 looks for the verify line in this report, so it was not run: the report is the last action.

The diff of `surface.test.ts` (our names, and the one condition the brief allows):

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

Verify notes: runs 1 and 2 of the first build each failed on `packages/intake-files/test/xlsx.test.ts`, "stays within 200 MB for short codes of formats far apart" (`Test timed out in 5000ms`). The first build ran the file alone and it passed (186 tests); run 3 passed with nothing changed. The brief names this as known and TIMPR's.

## For the reviewer

- This step's own change: `git diff c1c5c97ca <the second commit named to you> -- packages/intake docs/DECISIONS.md`.
- A property of the plan format, not repaired here: with an override, a row whose own cell is empty and whose deciding cells match no word (for example `no | no`) shows `unknown_option`.

Rule 14: no search; the step is our own plan format over our own package.

Deviations: none beyond the lines in `docs/DECISIONS.md`. The condition in `surface.test.ts` is the one the brief decides.

UI deferred: nothing, the step has no screen.

Skipped: none.
