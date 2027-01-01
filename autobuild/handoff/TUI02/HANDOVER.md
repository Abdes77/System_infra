# Hand-over of track TUI02, second part

## Now (chain E, 1 January 2027, 05:45 UTC; wins over everything below)

- Branch `claude/final-build-tui02-b-e`, from c4d9233538 (main a2562ec47d, run 53086794187 green). Chain F's session keeps `claude/final-build-tui02-f` for landing the first part.
- Without the gates of `ab.mjs` (chain session, 05:10 UTC): each step's checks run by hand, then an independent review; one whole run on GitHub for S11a with S12c, for S16 with S17, for S18 with S19. Each report names its run. `state.json` is not kept here.
- **S11a: done**, reviewed and repaired (f118a0f7a); its whole run comes with S12c.
- **S12c: built**, in the tree as wip; its suites run, then its review.
- **S16: not begun**, waits for a commit that holds S13d. Ahead of it: `S16-ahead.patch` beside this file (on 205459ab1; the change of `rollback.md`, and L2 of S13c: taking a tag off a field names the calculated fields that open with it; tests green), not reviewed. Owed there too: L1 of S13c, and the `Review items:` of S11a's review.
- S17: review on Fable at high when the week's usage is under 70 % (the chain session sends the figure), else Opus and a line in `autobuild/FABLE_OWED.md`.

# As chain F left it

## Now (chain F, 31 December 2026, 22:25 UTC; wins over everything below)

- Branch `claude/final-build-tui02-f`, draft pull request 340 (takes the place of 318). Main 2efc83bb8f (bundle 20) is merged in. S01 to S10, S13a and S13b are closed: 16 of 24. GitHub's run 53040221377 is green on a4935ab8c1.
- **The plan is cut in two** (`plan.json`, notes FABLE and LANDING; `PLAN_REVIEW.md`). First part: S01 to S10, S13a to S13d; it lands alone, from this branch. Second part: S11a, S12c, S16 to S19, in a second pull request.
- **S13c is issued.** It is built ahead (`reports/TUI02S13c.md` comes with it) and being reviewed on Fable. Main 76bcacd23a (bundle 21, the company portal: roles for customers in the role editor) conflicts with this branch; it is merged once, together with bundle 22 (about 02:00 UTC), after S13d. The portal part is being resolved ahead in a side worktree. Until then GitHub starts no run here: S13c and S13d prove their verify with `tui02-checks.mjs run-verify`.
- **Built ahead, not reviewed:** S11a as `S11a.patch` beside this file (on top of S13a as built, 990729b4eb).
- `pause` before S13d's last gate, then as the note LANDING says.
- For the second pull request: `expectedVersion` of `builder.rollback` (`rollback.md` beside this file; the brief of S16 points to it), and L1 and L2 of S13c's report.
- If the first part is not in main by Monday 4 January 12:00 UTC, the chain session wants the commit of S10's repair of `access.explain` to land it alone.
- Whole runs: on GitHub, but cancelled and run here when jobs wait over 20 minutes for a machine. A cancelled run leaves `verify` and `e2e` red. A pull request in conflict with main starts no run, and says nothing.

# As chain A left it, 30 December 2026, 17:40 UTC

**STOPPED by order 1206 (chain A stops until 5 January) and released to the chains that build on.** Branch `claude/final-build-tui02-e-a`, draft pull request 318 (not a request to land). The session that stopped pushes nothing more. Plan, briefs and design file are up to date with main 44b7b2e62c, which is merged in.

## State

- **Closed, 12 of 25:** S01, S02a, S02b, S03, S04aa, S04b, S05, S06, S07a, S07b, S08a, S08b.
- **Whole run green:** GitHub run 52748507493 on 81db1c8f51 (all 15 jobs); it proves S07b, S08a and S08b. Since then main 44b7b2e62c was merged (b82783f367): checks, 21,240 tests and 22 browser tests green, no whole run yet. Its independent review found the code sound (`autobuild/reports/TUI02merge44b7b2e62.review.md`); the documents it wanted corrected are corrected in the last commit.
- **S09 is issued (phase build) and its work is in the tree as "wip, not reviewed".**
  - In: the whole step as reviewed early (approved with repairs) in a worktree of 81db1c8f51.
  - New and read by nobody: `packages/builder/src/condition/{ConditionEditor.tsx,ConditionLines.tsx,model.ts,values.tsx}`, `packages/builder/test/condition/redraw.test.tsx` (condition lines redraw only when something of theirs changed; the aim is the 100-lines test below) and one assertion in `packages/server/test/billing/plan-keys.test.ts`. `tsc` of the builder, biome and `frozen.mjs --reviewed` are green; no test was run by the session on it.
  - The builder measured both proposed savings of browser time: no gain, both dropped.
- **S10 is built and reviewed, not applied:** `S10.patch` beside this file (made on 982a4d0f1d). It holds the step, two repairs of its security review and that review (`autobuild/reports/TUI02S10.review.md` inside). `autobuild/kpi.json`, `docs/DECISIONS.md` and `docs/KPI_LOG.md` need joining by hand. The reviewer changed access code: the official review of the step must read `settled` and its use with fresh eyes. `pnpm kpi:k1 --gate` is owed after those repairs.
- S11 to S19 are not begun.

## To continue

1. New container: `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`.
2. `node autobuild/ab.mjs takeover --lean`, `node autobuild/ab.mjs resume`, `node autobuild/ab.mjs watchdog <id of your check-in>`, `node autobuild/ab.mjs next`: it issues or repeats TUI02S09. Its commit trailer in `plan.json` names the session that stopped: correct it.
3. Tell the builder that the work is in the tree. Owed for S09: the five specs twice in a row with pictures (access-scopes, access-rules, a11y/access, org-units, a11y/org-units), `tui02-checks.mjs budget` (140 s; 146 and 135 s were read here, the machine was slower than in the morning), members, builder-roles, builder-flow, a11y/role-apps, vitest on packages/builder, i18n, runtime and the members tests, typecheck, lint, check, `bundle:report` with `shell 2`. In the report: the current numbers, the early review's repairs under "Seams repaired" (a refused publish keeps its reason; version history; members dialog; invitation form; `putBack` in `e2e/unit-field.ts`; the deal registered for removal; the filter by North), "Plan changes needed: applied in 05971ebea0", and line 1.
   One line for `docs/DECISIONS.md` if it is missing: "a refused publish holds no waiting change back; only its words stay until the next save asked for after it".
4. Then the gate, a review, one whole run on GitHub (`Verify: GitHub`, section 8 of `TUI02-DESIGN.md`; `node autobuild/steps/tui02-checks.mjs github TUI02S09` asks for it), the gate again. Then S10 from its patch.

## Traps

- **Merge main, and change the plan or a brief, only between two steps** until the repaired `ab.mjs` is in main: `pause` before the last gate of a step, gate, then merge and correct, `validate`, `replan`, `resume`, `next`. Changed during a step, the gate puts the old files back and one attempt is lost.
- **A gate needs the machine alone.** Browser runs of two worktrees use the same database `erp_e2e`, and one deletes it under the other.
- Any vitest run with the repository's configuration touches the shared test database in its global setup, also for a test without a database. Nothing else runs beside a whole local run.
- With the draft pull request open every push starts a whole run, unless the pull request conflicts with main: a push of `autobuild/` or documents carries `[skip ci]` in its last commit.
- In a running vitest log a red case shows as `×`; ` FAIL ` comes only at the end.
- Run every browser spec that touches a changed screen, not only those of the brief: `e2e/a11y/role-apps.spec.ts` was missed once and made a whole run red.
- One call of `access.viewers` keeps the roles and units of all members of a workspace for 30 s; the briefs of S11, S12a and S16 say how their tests wait.
- `main`'s first load is measured after each merge and goes into `MEASURED` of `tui02-checks.mjs`.
- S17 needs a Fable review: `plan.json`, note "FABLE"; else a line in `autobuild/FABLE_OWED.md`.
- Never write how an unrepaired fault works into a file or a pull request (order 685).

## Open findings

- TUI02-M5-1 (for the keeper): `portal-links.test.ts`, "T20D attack 3", needs about 5 s of its 5 s here, on main alone too.
- TUI02-M5-2 (this track): `kept-rules.test.tsx`, "condition: 100 lines in one group", 5.0 to 5.5 s of 5 s. The redraw work in S09 aims at it; else split the case without losing an assertion before S16. The limit stays.

## To report at the closing

- `access.explain` got stricter in S10: see its review.
- A new role opens none of the CRM's pages until it is added to them and to the menu group "Sales"; the role editor does not say so.
- No browser test opens `/settings/groups` by its address with `org.units` on.
- A condition that is too deep or too large says "1 line is not finished.", which does not name the reason.
- `autobuild/SPEC.md` line 118 still says 319.73 kB.
- When units cannot be loaded, every unit cell of a list shows its own alert (low).
- `members.list` pages by offset (review items of S10).
- `packages/db/test/ads-pace.test.ts` and `tools/kpi/test/totals.test.ts` were red once each, cause unknown.
