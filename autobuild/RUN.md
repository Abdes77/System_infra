# Track TPO1: rules for the track session

What the briefs do not say, because it is yours to decide and not a builder's. It adds to `autobuild/ORCHESTRATOR.md` and `autobuild/CHAIN_C.md`.

## When a check runs out of time

The timeouts of `kpi:k1` and `kpi:k2` (1,800 s), `pnpm verify` (7,200 s; a full run took 3,339 to 3,773 s here) and the browser suite (3,600 s) in `autobuild/plan.json` only stop a hang. No limit is raised, no test left out.

1. **A check ended by its timeout, with no failed case in its log**: rebuild the local test database and run the gate once more, with nothing else on the machine (`autobuild/CHAIN_C.md`, difference 5). Never `block` for time alone.
2. **A second timeout**: run that command yourself to its end. It has to exit 0 and to have covered everything: for K1 every table, procedure and job, for K2 every cell. Then close the step with a line in `docs/DECISIONS.md`
   that gives the seconds.
3. **A failed case is never closed this way**, however late it came.
4. **A reading over a suite's own limit** (`tools/accept/suites.json`: K1 240 s, K2 100 s, `test:e2e` 2,400 s, `verify` 1,000 s) is reported as over it, in `docs/KPI_LOG.md` and to the chain session, also when the check passed. It is not "the suite passes".

## Other points

- **After each merge of `main`** set `BEFORE` in `autobuild/steps/tpo1-e2e.mjs` to the number of browser tests `main` lists (`E2E_RESET_DONE=1 npx playwright test --list`), or tests could vanish unseen.
- **The browser suite** took 2,180 s of its 2,400 with 216 tests on `main` 1a94b9df1 (25 December); S15, S16 and S17 add at most 50, 30 and 40 s, and two containers differ by up to 200 s. Chain F makes it faster itself ("repairs 23": the org-unit files, the e-mail settings, the wait in `e2e/a11y/scan.ts`), so nobody is asked. Merge `main` with it before TPO1S20 when it is there, then read seconds and `BEFORE` anew. The caps of the three steps stay.
- One builder at a time: `ab.mjs` holds one step, and each full `pnpm verify` needs the machine to itself.
- **TPO1S19b changes nothing.** When it ends `STATUS: BLOCKED`, the wrong change goes back to an agent on Opus at high that repairs it with a test, and a reviewer on Opus at high who saw neither reads that diff before TPO1S20 starts. No second reading on Fable (orders 871, 874, 877).
- Fable review: TPO1S18 alone, once, over the whole branch, before the merge (orders 871, 874, 877; TPO1S01 and TPO1S03 were read on Fable before that). S01b, S06b, S07, S10, S11 and S14 are reviewed on Opus at high; what they were to look at on Fable stands in the questions Q1 to Q10 of TPO1S18. Above 70 % of the week's use TPO1S18 is reviewed on Opus at high too, with a line in `autobuild/FABLE_OWED.md`.
- **TPO1-F3** (the notice to more than 200 administrators) comes from `main`: chain F's "repairs 21", promised in its bundle 2 before our TPO1S18 (not in it yet at 9db7de41e). When it is missing at TPO1S08c, that step leaves out its cases marked (F3) and names them under `Open points:`. TPO1S18 adds them (its case 10, and its gate looks for them) and **ends `STATUS: BLOCKED` without the repair**, so do not start it before that `main` is merged.
- When a brief names a gap and stops (a missing seam, a wrong price, a finding of a measure), open the step that owns the file again; do not let the measuring step patch it.
- **The test database grows** with every full run (28 MB fresh, 498 MB after a day) and slows it. Between two steps, with no test running: `dropdb erp_test`, `pnpm db:setup`; the next test run fills it.
- **Changing the plan between two steps**: `ab.mjs pause` before the last gate of a step, the gate, the change, `validate`, `replan`, `resume`.
- A review that changed code and ran no full verify is covered by the full run of the next step's builder; its report has to name the review's change when that run is red there.
- `BEFORE` in `autobuild/steps/tpo1-e2e.mjs` is 216, the count for `main` 1a94b9df1.
- **When chain F's bundle 2 is merged**: `autobuild/handoff/TPO1/when-bundle-2-lands.md` says what changes, step by step. In the merge itself: the columns of `post_channels` and the new one of `integration_oauth` go into `TENANT_COLUMNS`, else `export-secrets.test.ts` is red. Decided: the dead sign-in at LinkedIn is told at the first look, for posting only, built after that merge and before TPO1S09c (in TPO1S09, or as a small step TPO1S09f when S09 is built by then), or KPO11 misses its 24 hours. TPO1S09c does not start before; only TPO1S18b waits for it.
- **`main` 1d977f9e2** (pull request 251) makes the local PostgreSQL a throw-away server: every test run and `pnpm db:setup` switch off `fsync`, `synchronous_commit` and `full_page_writes` by themselves. After a crash of the machine the server may have to be made anew (docs/HOWTO.md, "When every database test stands still"). No browser test came with it: `BEFORE` stays 216.
- **For the tracks after this one** (TPO1S11 and TPO1S12 say it under `Plan changes needed:`): TPO2, TPO6 and TPO7 register their kinds in `registerExpiryKinds()`, never in `registerPosts()`, and each call of `empty` is one slice; TPO15 fills the table of rows for a read and the prices of a user (10,000) and a delete (10,000), which `x.json` does not hold; TPO2 must keep a post that went out from going out again after a restore.
- **A step that adds or replaces a `security definer` function** runs `packages/server/test/isolation/definer-temp-types.test.ts` and `packages/db/test/security` before its full verify: tests are not type-checked, so a wrong type name in `packages/server/test/isolation-inputs/*.ts` shows nowhere else (TPO1S04b lost a full run to it). No later step of this plan adds one; it holds for a repair of 5800 to 5808 and for TPO2 on.
