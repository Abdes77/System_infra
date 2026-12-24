To apply once S05's gate is done (never while an agent is issued):
1. Order 330 into autobuild/steps/TUI01S09.md (a rule for reviewers of every FORM) and handoff part-b-notes.md:
   (1) opened and saved untouched: what is sent; exactly what the server would do itself for a record made without the form?
   (2) edit: an untouched save changes nothing (no field written, no default over a stored value, no empty over a limit)
   (3) server: a procedure taking limits, switches, options never reads a missing or empty member as "no limit"
2. Verdict of TUI01-merge1-repairs.review.md: copy into autobuild/reports, repair.
3. Main is f7bb759b8 (documents only since ad16bedf9).
4. MUST of the repairs' review (Back, Back shows a left page): repaired in worktree review-b as a local commit; cherry-pick after S05's gate, run its tests, second look by the same reviewer, push.
5. FINDINGS.md:322: add that staff's override stays after a purchase: a customer told "Not in your plan" can buy a public plan and still not get the module (read, not run).
6. At the merge of main before S08 (order 363): run packages/server/test/assistant/screens.test.ts. SCREEN_REFS (packages/server/src/assistant/screen-refs.ts) must name every setting of figure, chart, list, board, calendar, detail, text, tabs. If this track added one (check: git diff f1fd90d20 HEAD -- 'packages/blocks/src/blocks/*/definition.ts'), add its entry with a permission review; for createLabel, showDelete, tabs[].feature take chain D's commit. Main is 2377b2b6f.
7. Chain session 14:26 (finding of TUI06, order 88 makes it ours): the style builds of apps/client and apps/admin may not read packages/builder (only @source: packages/ui/src/styles.css:11). Small step of its own in part A, before S07 (which looks at pictures):
   (1) prove by a build: classes used in builder, blocks, runtime, blocks-staff, every rendering package, that are missing from the built CSS of client and admin
   (2) if true: sources named in one place for every rendering package + a check/test that fails when one is not read
   (3) screenshots before/after of the builder's data and roles sections at 1280 and 768 px; first load against its limit; anything worse is repaired or reported
   If the classes ARE there: one line to @parent, change nothing.
   READ (not built): the @source line is not what counts. apps/client/tailwind.ts and apps/admin/tailwind.ts are own plugins with a list `sourceDirs`: client = ui, blocks, runtime, client; admin = ui, blocks, blocks-staff, admin. packages/builder is in neither, so the finding is likely right for the builder; blocks and runtime are read by the client. Check which rendering packages each app imports (admin: runtime? builder?).
8. Chain session 15:36: FIRST STEP AFTER PART A IS READY (not before, not mixed into S05-S09); write into handoff/TUI01/part-b-notes.md. Two users, one browser: tab 1 (user A) keeps A's screen until me.get is read again: 28.7-30.0 s by the poll; 0.25-0.5 s on focus without the change feed; WITH the feed 15 s (roles differ) or 298.5-299.7 s (same role). Between the runtime's and the shell's reading a list showed A's row to B for 15-60 ms (once 260 ms), same role, own-rows-only; the server answered correctly.
   Shell's part (ours): read me.get on window focus also with the feed on; tabs of the origin tell each other of sign-in and sign-out (BroadcastChannel or storage event, only "session changed"); tab 1 remounts for B or shows the signed-out state at once.
   Runtime's cache: the keeper's. Sign-in behaviour: independent review on Fable; extend e2e/two-users.spec.ts (branch claude/keeper-repairs-2-c, 7 cases), assert the same-role window. Tell @parent when it is planned.
9. Rule of the keeper (18:00 UTC) for a red full verify: red ONLY in files the step does not touch and each green alone: record in autobuild/reports/TUI01-chance-reds.md, run ONCE more; second red too: write to @parent before a third. "merge main" may come between two steps when the keeper's repairs 1 and 2 are in main.
10. settings-on-s05.patch (scratchpad; commits 4864eeef2, 13c802b23 in review-b): apply with git am after S05's review gate. TUI01S05b.md (scratchpad): new step, depends on S05, S07 depends on it.
10b. order 407: K6 --gate red only in e2e/perf/warm-start.spec.ts is main's (T21C); record p95 and shell size, go on.
11. TUI17 changes packages/runtime/src/nav/prefetch.ts startPage() (optional read-ahead a block's definition declares) and the block definition's type. Before S06 to S09 touch either: tell @parent first. At merges keep TUI17's lines.
12. Order 412 (replaces 10b's reading): warm-start red only when the browser reports offline (network namespace without a route): run device and K6 specs in the container's normal network; there they are green on main.
