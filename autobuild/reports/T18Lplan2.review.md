# Review: plan change for T18LS10 and T18LS20, the split of roles.test.ts, the merge of the shared verify

By reading, with git and node one-liners. No test, typecheck, lint or check was run.

**Verdict.** T18LS10 may go on: its opening is a real contradiction in the plan, repaired as narrowly as possible. The opening for T18LS20 is acceptable in aim but opens more than it says: **new files under `apps` are no longer protected**. Correct that before T18LS20 is issued. The split of the tests and the merge are in order. Nothing was changed by this review.

## 1. The plan (8af474ed08)

**T18LS10, `.env.example`: justified.**
- The brief orders `KL_RUN` in the load tests, after the model of `KB1_RUN`; `t18l-checks.mjs kl` sets exactly that name. `tools/checks/env-example.mjs` reads the test files too and refuses a `process.env` name that `.env.example` does not set. The builders' rule 8 says to keep that file current. So the brief, the check and the protected list could not hold together.
- Ways without the protected file: read the variable in a form the check's pattern misses (evades a check), borrow `KB1_RUN` (another KPI's switch, against the brief), or change the check. All are worse. The guard was not moved to hide a fault: the file defines no test of this step, and `env-example` still judges it.
- Only that one path left the list. The text in f0948f04c5 is one comment and an empty `KL_RUN=`, in the form of its neighbours; it changes no other variable.

**T18LS20, `upgrade-choices.test.ts`: reasonable, but not a contradiction of the same kind.**
- `OPEN_POINTS.md` line 16 holds the missing assertion for `option:a.b/label/en`, left open because `apps` was protected, and the brief of T18LS20 has open points repaired. But the brief also allows "T18LS21" or "not a fault, because", so the step could close without this file. It is a convenience to close a small test gap (the code reads dotted ids correctly, by reading). No refused change stands behind it.
- The brief does not name the file. The builder learns of it only through `OPEN_POINTS.md`. The review of T18LS20 should see that cases there are only added.

**Medium, open: more is opened than stated.** `apps` was one path and covered files that do not exist yet. The list of 42 paths covers only what exists today. Tried with the guard's own `git diff-tree` on a scratch index: `apps/new/x.ts`, `apps/admin/vitest.config.ts` and `apps/admin/test/new.test.ts` are not seen; a new file in `apps/admin/src` is. Files that a later merge of `main` adds in those places are open as well. The sentence in `docs/DECISIONS.md`, "every other path of `apps` stays protected", is therefore not true for new files.
- Repair: the guard takes git patterns (`missingPaths` in `ab.mjs` provides for them). Add to the list of T18LS20: `apps/[!a]*`, `apps/a[!d]*`, `apps/admin/[!t]*`, `apps/admin/test/[!u]*`, `apps/admin/test/u[!p]*`. With the first, third and fourth the three files above were seen, and `upgrade-choices.test.ts` stayed open. Then correct the sentence, or say there what remains. The other way: put `apps` back and list the point as left.

**Nothing else opened.** Compared by program: 26 steps before and after; only `protect` of these two steps differs; all other fields of the plan are equal. Of the files that exist now exactly the two named are newly open, none newly closed. The commit touches only `plan.json` and one new line of `docs/DECISIONS.md`. `validate`: valid, no error.

## 2. `roles.test.ts` in the waiting patch

In order. Compared line by line without indentation: only the case heads, loops and the way `who` is found differ.
- Every assertion, message, input and expected code is the same. No timeout, retry or skip was added.
- `admin`/`finance` and `sales`/`viewer` are the same members as in `holders()` and `others()`; all five types run for both roles (10 cases, and 2 for `post` on entries).
- The cases do not depend on each other: each makes its own records, and the shared ones come from `beforeAll`.
- One precise remark: `storeOf` is now called once per case, so more often than before (12 times instead of 2). Nothing is called less.
- The limit of 5 s is unchanged, but it now holds per role or per role and type, so the same work has more time in all. That is what a split does, and it is not a raised limit.

The patch does not hold the `.env.example` text; it has to be added from f0948f04c5, or `pnpm check` refuses `KL_RUN`.

## 3. The merge

The merge is 5a9da2cd53 (parents e3f328e21b and 7e6d70da78); e3f328e21b is its first parent, not itself a merge.
- `docs/DECISIONS.md` was the only conflict. Against either parent the result removes no line; no conflict mark is left. The seven lines of T18LS12b and the two of the shared verify are all there.
- Against git's own merge the result differs only by the three conflict marks.
- `autobuild/steps/t18l-checks.mjs` is the same blob in 7e6d70da78 and HEAD (46f3d2eb43).

## After the review (orchestrator)

The change of T18LS20's list was taken back whole instead of being mended: its list protects `apps` as before, and the test case is handed on (see docs/DECISIONS.md). T18LS10's one file stays as reviewed.
