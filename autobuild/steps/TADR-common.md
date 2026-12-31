# TADR: what every step shares

The track builds what the five bindings to Google, Meta, Microsoft, TikTok and LinkedIn share: the list that registers them, the frame in which a real wire
talks to a simulated platform, the measuring tool, the frame of the live checks, and two rules of the running product (no raise on an unconfirmed fact about
money; no more accounts than our pace carries). It registers no binding and switches nothing on.

Short paths in all briefs: **`P/`** = `packages/server/src/advertising/platforms/`, **`PS/`** = `packages/server/test/advertising/platforms/shared/`,
**`CAP/`** = `packages/server/src/advertising/capacity/`, **`CT/`** = `packages/server/test/advertising/capacity/`, **`KB/`** = `tools/kpi/ads-bindings/`.
**`C`** = `node autobuild/steps/tadr-checks.mjs`.

**Which text wins:** the merged code; your brief (where it says "settled" it decided a point the spec leaves open or gets wrong); this file;
`autobuild/SPEC.md`. Never read the spec whole: `C req Q41.2204 Q41.1519.4` prints a requirement or one point of it. Never open `docs/DECISIONS.md` (2 MB: `tail -n 20`, append) or
`docs/ARCHITECTURE.md` whole.

## 1. Rules

- **No call to an advertising platform's API**, no key, no account, nothing that spends, no screen, no feature key switched on, no deploy.
- **A step marked [free]** uses only what is in this checkout (base: `main` fccd63fb6, with the door and the kernel `@erp/ads`). TADS and TADM are not in `main`: nothing of `binding.ts`, `core/`, `changes/`, `accounts/`, `managed/`, `ads_routes`,
  `ads_changes`; no stub, copy or guess of them. **The server does not depend on `@erp/ads` yet** (TADS adds that line): a file below `src/` never imports it, a test takes it by relative path (`packages/ads/src/index.ts`). Types the spec quotes (part A) may be used by shape where the brief says so. Never merge or copy from another track's branch; where a brief says "look at", it is
  `git show origin/<branch>:<path>`, to see that the shared form fits, and nothing of it is taken over.
- **A step after the pause** starts when `C needs` passes. The section "TADR: names that differ from the specs" of `docs/DECISIONS.md` (`grep -n "names that differ"`, written by TADRS04) wins over a name in a brief. A
  *behaviour* that is missing in another track's code is `STATUS: BLOCKED` with the exact need; it is never built here a second time.
- **What five other tracks import is settled in TADRS01a, 01f, 02b, 02c, 02d, 02f, 02e, 06a, 07a and 03.** Later steps add to those types only by optional members; a rename needs a line in `docs/DECISIONS.md` and in the report under `Shared types changed:`.
- **Names of TADS in these briefs are planned names** (its plan at `cd34e15db`, nothing built when they were written): `git show cd34e15db:autobuild/steps/TADS-contract.md`, sections 12, 13 and 15. TADRS04 holds each against the merged code; until then a name is a pointer, no promise.
- **What a change does to spending has one answer, the core's**: `lowers`, `raises` or `neither` (`facts.effect`; `effectOfChange` in the claim). Nobody works it out here. **null, where nobody judged it, is always the strict side.** What `neither` means, each rule says for itself.
- **How a change of an account's cap is judged is not final.** TADRS02g alone writes it, from TADS's confirmed text; no other step puts what a cap may do into a case, a rule, a test or a fault. A sentence marked "not confirmed, see TADRS02g" is no order; the track session replaces it before the step starts. What stands: one fact for each platform (`registerCapUnits`, filled with our
  `moneyFactsHold`, asked at each judgement, never copied, anything but true is not confirmed), and pauses and lower budgets always leave.
- **The frame's cases hold these five facts, always:** every request of a managed row carries `objects` (an empty list when it names nothing), else nothing leaves and an alarm is noted; a path a managed account may ask stands in
  `packages/server/src/advertising/transport/reach.ts`, and only a binding adds one there, in a step of its own; nothing that must work at every billing stage relies on lowering an amount (`transport/reduces.ts`: only a pause or a removal passes); an audience search
  at LinkedIn is refused for a managed row; a fee or tax on top of a budget is our cost and never goes through `bookSpend` against a customer's prepaid money.
- **Cases come before the code they judge.** Files under `protect` are frozen for your step. One that is wrong: `STATUS: BLOCKED` with what and why.
- **Migrations:** 4196 (TADRS10) and, only if a repair needs one, 4197. No other number.
- Ids are text. Money is whole minor units with its currency. Days are `YYYY-MM-DD` in the account's zone, instants are UTC. Code below `P/` and `CAP/` that a brief calls pure has no clock, no chance, no network, no database, no `process.env`.
- `pnpm check` refuses the words company, contact and deal as an identifier or in a string of `packages/*/src` (`no-crm-code`). Comments may use them.
- No tenant id, account id, name, token or platform message in a log line, an alert, a file or a test title.
- **No `URL.canParse`** in code we add or change, tests and tools too: in our Node it goes wrong after about 5,000 calls. Use `new URL` in a `try`.
- **The repository is public.** How to use a fault that is not yet repaired in `main` (isolation, sign-in, permissions, money) stands in no pushed report, brief, test name, commit message or note. The pushed text holds a number, the area, how serious it is and who repairs it. The steps go into a file outside the repository,
  `/tmp/claude-0/s/965681493157/scratchpad/private/<step id>.md`, under the same numbers (make the folder when it is missing; never overwrite a file, add to it); the track session passes it on by message. A fault repaired in the same step may be described by its repair and its test.
- **No suite of ours goes into the core list of `tools/accept/suites.json`**: ours stand outside it with their own commands, and TADRS19 names them in its report as "not in the acceptance run yet".
- **We add no job and no schedule**, so the form of `defineJob` for unpaid accounts does not concern this track; TADRS09 changes one question inside TADM's job and nothing of how it is declared.
- **Delete nothing you did not make without looking at what it holds first.** If it holds anything you did not expect, it stays, and the report says so. That goes for files, databases, rows and processes; stop only processes you started.
- At most about 770 changed lines of code and tests a step; JSON cases come on top. No limit is raised, no test skipped, loosened or sampled down.
- Rule 14 of `autobuild/RULES.md`: nothing generic is expected here unless the brief names a package. The report line is then `Rule 14: nothing generic in this step`.
- `docs/DECISIONS.md`: a choice of yours is one line `- <step id>: ...` at the very end, under `## Final build, track TADR` (add the heading once). Other lines never change.
- **No screen, and no row in `autobuild/UI_DEFERRED.md`**: part 41's screens are tracks of their own (TADU1 for customers, TADU2 for staff). Where your work needs a face, the report has the heading `For the screens:` with one line for each: what is shown, to whom, and the procedure or reading a screen would call. TADRS18 gathers them.

## 2. While you work: fast commands

The machine has 4 CPUs, 15 GB and one shared test database. Start it with `pg_ctlcluster 16 main start`. Measured here on 25 December 2026:

- `C phases` runs `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` **side by side** (about 100 s instead of about 180). They share only the folder `.tmp/verify`, into which none of the three writes.
- `C quick <test paths>` runs the three phases **and one vitest process** side by side (89 s instead of 190 s). Vitest starts 5 seconds later, because its setup may rebuild a grown test database while the phases look at it. **`C apart <test paths>`** runs the phases first and the tests alone after them: for folders with tests that fail when the processor is busy (isolation, the fleet's rules, starts of a process). Your brief names the one that your gate runs; run that one before you report.
- All of these refuse while a full verify or a long command runs.
- **One vitest process at a time.** Give it all folders at once (`pnpm test a b c`, `C tests a b c`): two processes would each take all CPUs and trip the 5 s limit of single tests.
- `pnpm test <file>` for one file while you write. Format with `pnpm exec biome check --write <your paths>`. `C types` checks the types of the track's tests, which no command of the repository does.
- **KPI tools** make databases of their own, so one of them may run beside `C phases`; never two of them together, never one beside vitest, and a reading of *time or memory* (KAD30, KAD31, the 20 ms of KAD48, K6) with nothing beside it. Several KPIs that a brief wants run one after another in one command (`a && b`).
- **A recorded reading** is the entry the tool writes into `autobuild/kpi.json` and one row `| <date> | <step id> | <KPI> | <reading> | <note> |` in `docs/KPI_LOG.md`. Tools take the step's id from a variable of their own (`K4_STEP`, `K6_STEP`, `KAD_STEP`; `grep -n _STEP <tool>`); where a tool writes no row (`k1`, `k2`), you add it. The gate's `kpis` wants both.
- Independent quick commands (reading, `C req`, `C types`, one file's test) go into one message as parallel calls.
- **Your own scripts and sample runs end in about a minute**: histories run in parallel children, one per CPU. When a reading needs longer to be reliable, the brief says so; the numbers of histories, rounds and runs of the spec are never lowered to get there.
- Tests of a file end in under 5 s each. A test file that reads files starts with `// @vitest-environment node`. No test reads anything below `autobuild/` or `docs/`.

## 3. The gate, and the full verify

**Since 31 December 2026 (the owner, board order 1263; this wins over the rest of this section where they differ)** the whole verify runs after every third step, not after each one. **Whole verify: TADRS07a and TADRS05a.** TADRS06a, TADRS12a and TADRS03 run in its place all tests of the packages they touch and of the packages that use them, together with typecheck, lint and check, which `C quick` and `C apart` hold:

```
node autobuild/steps/tadr-checks.mjs start <step id> packages
```

Everything below about the full verify holds for that run too: it is your very last command, it has the container to itself, you end at once with `VERIFY STARTED`, a red is handled the same way, and a reviewer who changed code starts it again. The line the session adds is then `Packages: exit 0`; never write it yourself. Which of the two your step runs is what its brief says under "Done when".

The gate runs the commands of the step in the plan. It does not run `pnpm verify`, which takes long (1,150 to 1,400 s on other containers; 2,726 s, 3,075 s and 2,834 s in the three runs measured here on 25 December 2026, all exit 0; about 2,490 files, 110,000 tests): **it runs for every step, once, last, to its end, with nothing beside it** (no test, no check, no server, no second agent). Since 29 December 2026 (board order 1007; this wins over a brief that says the builder waits) **you start it as your very last command and end; the track session waits for it**, because an agent that asks every ten minutes pays its whole context again each time:

```
node autobuild/steps/tadr-checks.mjs start <step id>
```

Order: everything else of the brief is done and green, the code is formatted, the report is written in full but **without any line that begins with `Verify:`**, then `start`, then end your turn at once with `VERIFY STARTED` as the first line of your final message. The session reads the result: at exit 0 it adds the line `Verify: exit 0` to your report and runs the gate; at a red it wakes you with what was red, and you go on by the list below, then start it again and end again. Never write the line yourself. This one command after the report is wanted, although your prompt says that the report is your last action. A step whose run is still open is not BLOCKED.

`start` works in the background, refuses while another heavy command runs, and records exit code, times and what code it ran over. `node autobuild/steps/tadr-checks.mjs wait <step id>` prints how it stands and what was red.

**Long commands of a brief go the same way**, because a tool call ends after 10 minutes: `C start <step id> KAD2 KAD3 K1` runs the named ones one after another, each alone, with a log and a record of its own; `C start <step id> list` prints the names there are. For the sample of the KPI tool: `sample-KAD26`, `sample-KAD26-plant`. Do them **before** the full verify, and nothing of the code after either: a record counts only for exactly the code that stands at the gate.

- Exit 0: the report has the line `Verify: exit 0`, alone on its line, once, and only then. The gate (`verified`) reads the record and refuses a run over other code than what stands there: format first, then run; after a later change of code run it again.
- Red in this track's code, in typecheck, lint or check: repair the cause, run again.
- **Red only outside the track:** run the test alone. If it passes, it was load: one line at the end of `autobuild/FINDINGS.md` (`- <date> (track TADR, finding TADR-<step>-<n>): <file>, "<test>", red in <n> of <m> full runs, passes alone.`), the same in the report, and the full run again. Never change such a test.
- **The two known ones:** when `packages/records/test/rollup/store-answer.test.ts` or `packages/records/test/owner/stored-totals.test.ts` time out, exactly these two files, and nothing else, may be taken from commit `9bd16328a` of `claude/keeper-repairs-2-c`. **Done by TADRS01f: both stand in this branch since then**, and nobody takes them again; one that times out all the same is a red like any other outside the track. How it was done:
  `git fetch origin claude/keeper-repairs-2-c && git checkout 9bd16328a -- packages/records/test/rollup/store-answer.test.ts packages/records/test/owner/stored-totals.test.ts && git reset -q -- packages/records/test`, with a line in `docs/DECISIONS.md` and in the report. The gate's `scope` lets these two through.
- **Known reds of `main`** (25 December 2026). When one of these is red: name the file in the report, weaken nothing, run that file once more alone, then the full run again; no new line in `FINDINGS.md` is needed. A step still closes only on a full run with exit 0.
  `packages/records/test/totals-tenant-parallel.test.ts`; `packages/server/test/billing-stage/states.test.ts`; `packages/intake/test/plan-size.test.ts`; `packages/server/test/knowledge/profile.test.ts (not on this branch yet)` (near line 153); `packages/server/test/isolation/resolved-cache.test.ts` (its set-up); `packages/server-admin/test/export-delete/export-delete.test.ts`;
  `packages/server/test/isolation/cross-cutting.test.ts` (sign-in cases 11 and 12 and "network: 1", at 5,000 ms); `packages/ads-text/test/hardening.test.ts` ("100,000 characters within 200 ms"); `tools/db/prune-test-tenants.test.ts` (at 120 s); `packages/server-admin/test/plans/billing-policies.test.ts` ("edits default").
  `packages/server/test/isolation/experiments.test.ts` ("TAB1 attack 6"); `packages/server/test/assistant-files/readers.test.ts` ("none takes over 2 s"); `packages/server-admin/test/restore/import-schedules.test.ts` (case A10); `packages/server/test/isolation/schedule.test.ts` ("TSCH2 attack 13").
  **The K1 gate** can go red by chance in `packages/server/test/isolation/lifecycle.test.ts`, before any answer is compared: name it in the report and run the gate once more. A K1 that is red in an answer that was compared is a leak, never chance.
- An outside test that also fails alone, or no green run after four: `STATUS: BLOCKED` with tests and runs.

**A reviewer** did not see the work: judge the diff, not the reasons. Run the step's commands (`C quick ...` or `C apart ...`). **When you changed any code file, also a test, the full verify is run again**: write your review report, then `start` with the step's id as your last command, and end at once with `VERIFY STARTED`; the track session waits for it and wakes you when it is red. The gate asks for its record. A frozen case that is wrong may be corrected by you, with the reason in your report. When you changed nothing but documents, no full verify is needed.

## 4. The report

`autobuild/reports/<step id>.md`. Line 1 `STATUS: DONE` or `STATUS: BLOCKED`; each "Done when" item with command and result; then these labels, each at the start of a line with its answer on it ("none" when there is none): `Verify: exit 0`; `Rule 14:`;
`Provides:` (exported names with signatures, for the next builders); `Deviations:`; `For the screens:` (section 1); and what the brief asks for besides.
