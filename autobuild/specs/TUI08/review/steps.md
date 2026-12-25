Findings on STEP DESIGN of TUI08. I only read; I ran no suites or servers. All gate commands in plan.json parse with `bash -n`. Paths are under /home/user/System_infra.

1. **MUST. S07's stage form cannot pass `overrides.spec.ts` as written, so the builder will be tempted to loosen an assertion.**
   - Where: autobuild/steps/TUI08S07.md:56 ("extend by N days" *fills the date* from `lockAt`) and :44 (only selectors and the reason may change).
   - Evidence: e2e/admin/overrides.spec.ts:161 asserts `lockAt - pastDueSince` is exactly `21 * DAY` in milliseconds. `overdueFor` writes a start with milliseconds. A date typed through a field like today's `datetime-local` (apps/admin/src/views/tenants/billing.tsx) drops seconds and milliseconds. Today `extend()` sends the exact ISO time.
   - Also :154 needs the exact text "Overdue, in the grace period", while S07:55 rewords the states from `billingState`.
   - Correction: say in S07 that the quick choice sends the exact instant (`lockAt` + N × 24 h) and the field only displays it. Say that the existing texts for past_due, read-only and shut stay. Say that no `expect` line of `overrides.spec.ts` may change except its locator. Also correct SPEC section 3 row 4, which says "`overrides.spec.ts` as it is".

2. **MUST. The browser runs that three briefs require are not in their gates.**
   - Where: TUI08S07.md:69 (`overrides.spec.ts`), S12.md:67 (`nonpayment.spec.ts`), S14.md:66 (`signup.spec.ts`). The `checks` of these steps in autobuild/plan.json (from lines 671, 1175, 1382) hold no `test:e2e`.
   - Evidence: S07 is the only step that edits an existing browser test, and its result rests on the builder's word until S10. S10 may not change other specs.
   - Correction: add the named `pnpm test:e2e <file>` as a check to S07, S12 and S14.

3. **MUST. The five states are not required by the screens' "Done when", yet S17 must show a test for each and may add none.**
   - Where: SPEC QU08.15 and KU4; TUI08S17.md:57 (ten screens by five states, each with its test) and :40 (nothing is repaired; tests are not changed).
   - Missing from "Done when":
     - S05, S07, S12, S13: loading, empty, error and no permission are not named.
     - S15: loading, error, and "without `customize`: not found and no call" are missing.
     - S06, S08, S09: loading is missing.
     - S14: nothing about states.
   - Correction: put one identical line in S05 to S09 and S12 to S15: "`<test file>` has one named case each for loading, empty, error with Try again, no permission, read-only, or the report says why it cannot occur".

4. **MUST. Keyboard use has no named test on four customer screens, and on the staff side it is asked for only in S10.**
   - Where: a search for "keyboard" finds it in "Done when" only in S03, S10:62 and S13:64. S11, S12, S14 and S15 lack it, and S16 has no counterpart to S10:62. QU08.16 says "Every action works from the keyboard".
   - Correction: add to each of S05 to S09, S11, S12, S14 and S15 "the main path and focus return work without a pointer (named case)". Add S10's keyboard line to S16.

5. **MUST. Open forms and dialogs are never required to be scanned for accessibility.**
   - Where: SPEC.md:200 (one scan is the page as it stands); TUI08S10.md:60 ("the four scans" per screen).
   - Evidence: every write on the six staff pages goes through `FormDrawer` or `ConfirmDialog`. The house practice scans open forms (e2e/a11y/admin.spec.ts: role form open, add form open). S16 names only the confirm step and two signup steps.
   - Correction: S10 names the state of each scan, with at least the policy drawer, the offer drawer and the stage form or extend dialog scanned open. Take the seconds from the 62 s, or drop the repeated language pass on the plain list.

6. **MUST. The 44 px rule at phone width is in the spec but in no brief and no test.**
   - Where: SPEC.md:120. A search for "44 px" in autobuild/steps finds nothing.
   - Evidence: the shared `Button` and `Input` are `h-9` (36 px) (packages/ui/src/components/ui/button.tsx:21, input.tsx:10), and S03 may not change the existing parts. S10's helper checks only sideways overflow.
   - Correction: S03 (`setting-field`), S04 (`page-parts`) and S11 (`parts`) state how controls reach 44 px below the `md` width. `scanEverywhere` also fails on a visible control in `main` or a dialog under 44 px high.

7. **MUST. A defect in the shared parts found in S10 or S16 has no owner and no gate.**
   - Where: TUI08S10.md:41 and S16.md:42 own only "the staff pages" or "the customer pages of this track".
   - Evidence: `SettingField` and `Meter` live in `packages/ui`. S10's gate runs only `apps/admin` component tests, and S16's only `apps/client`. A repair of `setting-field` in S16 can break the staff presets page unseen; S16 also protects `apps/admin`.
   - Correction: add `packages/ui/src/components/{meter.tsx,setting-field/**}` and their tests to "Owns" of both steps. Add `pnpm test --project browser packages/ui apps/admin apps/client` to both gates.

8. **MUST. Browser tests of files this track changes first run in S17, which may repair nothing.**
   - Evidence, tests in no step's gate before S17:
     - `e2e/a11y/admin.spec.ts` (tenant page tabs, changed in S07)
     - `e2e/extras/admin-audit-usage.spec.ts` (usage tab, changed in S08; its brief only asks to "name the selectors")
     - `e2e/admin/{tenants,tenants-list,upgrades,export-delete}.spec.ts` (these click the tabs S07 puts in the address)
     - `e2e/seats.spec.ts` (members page, changed in S11)
     - `e2e/navigation.spec.ts` (navigation page, changed in S11)
   - Consequence: a failure costs a 40-minute run, then `BLOCKED`, then a replan.
   - Correction: add the staff files as a second browser check in S10, and `seats.spec.ts` and `navigation.spec.ts` in S16. Give each check its own time limit.

9. **MUST if steps run side by side. No command takes the lock that makes it safe.**
   - Where: SPEC.md:228 requires `flock` for database and browser runs.
   - Evidence: `flock` appears in no command of plan.json. The verify command in every gate note (e.g. TUI08S01.md:13) has none, and the note says to use it only "when another worktree builds too", which a builder cannot know. `tools/e2e/reset.mjs` frees the ports by killing what listens and drops `erp_e2e`; the vitest databases are shared by name. ORCHESTRATOR.md:113 also forbids "two build agents at once".
   - Correction: write `flock /tmp/erp-test.lock` or `flock /tmp/erp-e2e.lock` into every database, verify, `kpi` and browser command of plan.json and the gate notes, always. Otherwise delete section 10 and the "Can be built beside" lines.

10. **SHOULD. The gates pass when the step's new test file does not exist.**
    - Where: S04 to S09 run `pnpm test --project browser apps/admin`, S11 to S15 `apps/client`, and S01 lists `plan-names.test.ts` among other paths.
    - Evidence: each filter still matches older files, so a missing `plans.test.tsx` or `billing-change.test.tsx` stays green.
    - Correction: one extra check per step that names only the new file, for example `pnpm test --project browser apps/admin/test/plans.test.tsx`.

11. **SHOULD. The browser-time check reads a number the builder typed.**
    - Where: the "Browser time added" checks of S10 and S16 in plan.json (at most 62 and 58).
    - Evidence: nothing compares the number with a run. S17 checks only the 2,400 s total, so KU1 (120 s) is never measured by a command.
    - Correction: have the check add up the durations of the new tests from the Playwright output of the gate's own run, and fail above the limit.

12. **SHOULD. S06 can end with raw limit keys on the screen and nobody repairs it.**
    - Where: TUI08S06.md:5 and :55 (use `limit-names.ts` when it is in the tree, "else show the key, and say so in the report").
    - Evidence: S06 does not depend on S05, which creates the file, and the two may be built side by side. No later brief asks for the switch. QU08.17 wants all text from the catalog.
    - Correction: make S06 depend on S05, or add "offers use `limitName`" to S10's "Done when".

13. **SHOULD. S16 does not say how to get its workspace, and its own rule conflicts with the usual way.**
    - Where: TUI08S16.md:52 and :53: features set by `setFeatureOverride` "before the first page load", and a workspace "with a subscription in the stand-in".
    - Evidence: existing tests get a subscription by paying on the signup page. `/signup/done` then goes into the new workspace by itself, and tenant state is kept 30 s from that first load (`RUNTIME_TTL_MS`, packages/server/src/middleware/runtime.ts:14). No helper in e2e/db.ts creates a subscription.
    - Correction: write the recipe into the brief, for example: start and pay the signup, hold the hand-off or read `signup.status` by `call`, set the overrides, then open the hand-off address. Say who the billing user is.

14. **SHOULD. S16's move into the shell registry is conditional server work without a check.**
    - Where: TUI08S16.md:42 (entries in `packages/server/src/procedures/{billing,limits,settings}.ts` "with their test").
    - Evidence: S16's gate runs no `packages/server` test. `registerShellEntries` is not on this branch or on `origin/main`, so the brief names an interface nobody can check today. The same step also carries four browser flows and the repairs.
    - Correction: make the move its own small step after S16, with a check on `packages/server/test/shell` and an isolation or permission case. Otherwise leave it to TUI01's closing and keep only the three report lines.

15. **SHOULD. S07 is several steps in one.**
    - Where: TUI08S07.md:42 to 69: tab in the address, limits table and names, plan change with a question, billing facts for six states, the stage form, extending a trial, and an existing browser test. It has nine "Done when" items over three views; PLANNING.md section 5 gives about eight items and one verb as the limit.
    - Evidence: S08 and S09 wait for all of it, although they need only the tab address and `plan.tsx`.
    - Correction: split into S07a (tab address, plan tab, limits table) and S07b (billing facts, stage form, extend, `overrides.spec.ts`). S08 and S09 depend on S07a, S10 on both.
