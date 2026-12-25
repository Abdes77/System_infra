# TAS8S12r · Acceptance and documents

## Outcome

The track's numbers are measured once on the finished code, with `main` merged in, and its documents are written. No code of the track changes here.

**What changed since this brief was written** (TAS8S11r, 25 December 2026; the code and the last lines of `docs/DECISIONS.md` win over design D6 and over the lists below):
- The permit reads **closed sentence forms only** (`packages/server/src/assistant/permit-forms.ts`; one order per message, free text and new names in quotation marks, en, sv, de, ar); every other message asks. ARCHITECTURE, THREAT_MODEL and the note in `023-ai-layer.md` say so and never that "every message that holds the words" saves.
- `takeCovered` in `decide.ts` checks an entry and uses it up in one step; `busyRefusal` answers `TENANT_BUSY` at both doors; the reaction `access` asks who may read or act on a record; `assistantSwitch.set` takes an optional `expected`; `assistant.autosave` is needed for "do not ask"; a failed read of the mode is reported.
- `ai.ask`, `ai.converse`, `ai.actionConfirm` and `assistantFiles.*` do not ask the switch: an open proposal can still be confirmed after a stop. The runbook says this plainly, with what staff do instead.
- `kpi:k1:selftest --whole` ran in TAS8S11r (exit 0 in 2,001 s) before the last repairs and merges; it runs again here.
- A full `pnpm verify` red only on a time limit outside the track: the brief's rule stands (a line `For the chain session:`), and one more run is allowed with nothing beside it.

**1. Acceptance.** `pg_ctlcluster 16 main start` first, then once `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` (it only deletes closed test tenants of earlier runs; no case changes). Run each command in the background with output in `.tmp/`, and wait (one at a time; single waiting commands of at most 9 minutes; nothing else runs on the machine beside any of them). Together about 2.5 to 3 hours.
1. one full `pnpm verify` to its end (17 to 45 minutes; output in `.tmp/verify-TAS8S12r.log`, print only its last lines); the report holds, at the start of a line, `Verify: exit <code> in <seconds> s` with the real exit code. It is not run until green: a red one goes into the report with its failing cases (one exception above)
2. `K4_STEP=TAS8S12r pnpm accept:run --only test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k1:selftest,kpi:k4 --strict`
3. for `kpi:k1` and `kpi:k2`, only where the suite missed on time alone: the direct run (next paragraph)
4. `pnpm kpi:k1:selftest --whole`, always, once, directly to its end (20 to 40 minutes): the track adds the file `packages/server/test/isolation/assistant.test.ts` (`docs/HOWTO.md`, the row of `pnpm kpi:k1:selftest`)
5. `K6_STEP=TAS8S12r pnpm accept:run --only kpi:k6`
6. `KAS_STEP=TAS8S12r pnpm kpi:assistant --gate`

**Suites that miss only on time** (the keeper's ruling, board orders 327 and 402). Three suites need more time on these machines than `tools/accept/suites.json` gives them: `kpi:k1` (limit 240 s; main read 354.8 s), `kpi:k2` (100 s; 125.7 s), `kpi:k1:selftest` (300 s; 771 s). No limit is raised, no check changed, no suite made faster here. When `docs/acceptance/suites.json` has such a suite as `fail` with `timedOut: true`, run its command once directly to its end: `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`; for the self-test the `--whole` run of point 4 is that run. The report then holds both readings, at the start of a line and in exactly this form, followed by the last line the command printed itself, copied whole (K1 and K2: leaks or per cent, cases, coverage):

    K1 direct: exit 0 in <seconds> s (limit 240 s, stopped at <seconds> s): missed on time, complete run passed
    K2 direct: exit 0 in <seconds> s (limit 100 s, stopped at <seconds> s): missed on time, complete run passed
    K1 selftest direct: exit 0 in <seconds> s (limit 300 s, stopped at <seconds> s): missed on time, complete run passed

Write the real exit code; with any other than 0 the line ends `: failed`, and the failing cases follow. A suite that passed inside its limit needs no direct run; the self-test's line is there in every case and then ends `: passed`. The stopped suite stays recorded as a fail: never edit `docs/acceptance/suites.json` by hand, say it plainly in the report, in `docs/BUILD_REPORT.md` and as a line `For the chain session:`. With `--strict` the acceptance command then exits 1; that is expected for these three only. Any other suite that ends on its limit, `test:e2e` (2,400 s) included, is a failed suite.

The commands that go through `accept:run`, `kpi:k1`, `kpi:k2` or `kpi:assistant` write `docs/acceptance/suites.json`, `autobuild/kpi.json` and `docs/KPI_LOG.md`. After the merge the first two held `main`'s readings: what the report calls a reading of this step must come from this step's run.

**K6 is compared with the start of the track** (23 December 2026): navigation p95 **80.3 ms** (visited 80.3, hovered 46.9), shell **319.71 kB** gzip. `autobuild/kpi.json` holds `main`'s newer reading since the merge (139.4 ms, 319.4 kB, on a busy machine): name it too, but do not use its 139.4 ms as the bound. Noise with the same shell on 22 December 2026: 63 to 98.9 ms.
K6 is "not slower" when p95 is at most 98.9 ms and the shell at most 320.2 kB. A p95 above that: measure twice more on the idle machine and take the middle one; still above: say so plainly in the report and in `docs/BUILD_REPORT.md`.
A shell above that: `main` grew too, and the rule is "not worse than on `main`" (`autobuild/CHAIN.md`). Measure `main` itself: unpack `git archive $(git merge-base origin/main HEAD)` into a new folder outside the repository, there `pnpm install --frozen-lockfile` and `pnpm bundle:report`, note its `shellKb`, delete the folder. At most 0.5 kB above that is "not worse than `main`"; more is worse: say so, and what grew (`pnpm bundle:report` here). If that copy does not build, write "shell above the start, `main` not measured", not "not worse". Never change a target or a limit.

**A suite that fails is not repaired here and does not stop this step**: write in the report what failed, the failing cases and whether this track's code caused it (a finding of the track also as an open entry `F-TAS8-<n>` in `docs/security/findings.json` when it is one of security, with its lock entry and its item in `docs/HUMAN_TODO.md`, then `node tools/checks/findings.mjs --report --write`), finish the documents with the failed reading as it is, and report `STATUS: DONE` with that item marked not met.
The gate then fails on the recorded reading; the repair comes as a step of its own by `replan` (opus, high), not from you. A failure without any connection to the track, and a test that fails only now and then, is also a line `For the chain session:`.

**2. Documents (Q46.13).** Added sections and lines, each new section at the end of its document unless said otherwise; what other tracks wrote stays. Plain, short English. `main` brought neighbours in the same folder, whose sections stand: "Screens made of blocks (track TAS10)", files given to the assistant (TAS9), "The assistant proposes, the person confirms (track T13B)". Point to them; never describe their code as this track's.
- `docs/ARCHITECTURE.md`: new section `## The assistant: what it may do (track TAS8)`: the two doors and the gate (`middleware/gate.ts`); the rules, classes and the check; `findActions`, `runAction`, `forModel`; grounds and cards; the permit, `decide`, reactions (every name registered in the code now, those of the merge included); the approval of `runAction`; the switch and the stop for all; tables `tenant.assistant_settings`, `platform.assistant_switch`; the interfaces TAS1 uses, with file names (also `typedParts`, the optional `fieldIds` of `reactsTo`); that nothing in the product calls `runAction` before TAS1, and that T13B's `ai.actionConfirm` is a way of its own; how `Grounds` of `rules/types.ts` stands to that of `ai/grounds.ts` in the code now;
  and the rule for TAS1 and TAS6 that an audit row about a `personal.*` procedure names that procedure in `detail.procedure`.
- `docs/HOWTO.md`: check that "Tell the assistant about a new procedure" and "Tell the assistant that something reacts to a save" exist once each and match the code after the merge (the closed list against `WRITE_ROWS` of `tools/checks/assistant-actions.mjs`); correct them.
- `docs/THREAT_MODEL.md`: new section `## The assistant acts as the user (track TAS8)` from design 5.3: the walls that stand now (it can use only what the user may; `always` and `never` depend on neither model nor switch; the card is the server's; staff can put all tenants on `ask_always` within 10 seconds, or stop it, as long as the platform row can be read: else the last value for up to 5 minutes, then off), the walls TAS1 adds (literal words of the message, "yes" read by code,
  20 unasked saves a turn and 200 a day: say which part is built and waits for its caller), what is left; each wall with its test file (a cell holds only paths of test files that exist).
- `docs/RUNBOOK.md`: new section `## Stop the assistant for everybody (track TAS8)`: the four modes (`on`, `ask_always`, `read_only`, `off`) and when to use which; staff call `assistantSwitch.set` with a reason (no screen yet; it needs `jobs.manage`, which of the seeded roles only the owner holds); it holds everywhere within 10 seconds; one tenant: take the key `assistant.core` away (30 seconds; today it guards only the user's own settings, TAS1 asks for it); how to see the mode; what happens when the database cannot be
  read (last value for 5 minutes, then off); **what the switch does not stop**: look with a search for `assistantMode` who asks it, and name the AI features that do not, each with its own key (`ai.chat`, `ai.actions`, `assistant.files`, `assistant.screens`, when they still do not); `assistant.autosave` stays off outside the test tenant until a live report of TAS1 has KAS4, KAS11 and KAS16 at their targets.
- `docs/plan/decisions/023-ai-layer.md`, table "Harness" (this brief is the permission to edit this one file under `docs/plan`): in the row "Own harness on the official Anthropic SDK" the cell "Verdict" becomes "Rejected on 22 December 2026"; in the row "Open-source harness" it becomes "**Chosen**: the AI SDK's loop through `runModelSteps`; ours are only rights, asking, limits, audit; DeepSeek Harness compared in
  `docs/design/part-46.md`, D1" (one line in the table); in the paragraph that starts "The assistant never writes directly", "on confirmation the app, not the AI, sends the command" gains "except changes a user allowed without asking (part 46, D6)". Nothing else in the file.
- `docs/DECISIONS.md`: at the end of the file, under a new heading `## Final build, track TAS8: acceptance`, one line for each default this track took that is not there yet (the lines "Part 46: …" and "TAS8S…" are; do not repeat them): one row per procedure in the server, not in `ProcedureMeta`; in doubt the stricter class; `off` after 5 minutes without the platform row; and the "Deviations" of the reports `autobuild/reports/TAS8S*.md` that change how something works and have no line. (That an update may leave out the type is there: TAS8S08cr, TAS8S11r.)
- `docs/BUILD_REPORT.md`: a short section `## Final build, track TAS8` with the KPI table (target, reading, verdict; a suite over its limit as "missed on time, complete run passed", with both times), K3, K5 and K7 as not measured by this track, and the staff page that is missing. The table "Suites" above belongs to the keeper; `node tools/checks/report.mjs` is red on `main` for reasons of its own (orders 207 and 360) and is not run.
- `autobuild/UI_DEFERRED.md`: only check that the line of TAS8S09r is still there; change nothing and add no row (builder rule 16). Since 23 December 2026 screens are built with their feature, and no track holds this one: put the line in the report, `For the chain session: the staff page for assistantSwitch.get and .set (see and change the mode, with a reason) has no track; proposed for part 59.`

## Read

- `autobuild/SPEC.md` (requirements, KPIs); `docs/design/part-46.md` sections 5.3 and 11 point 1; of `packages/server/src/assistant/` the track's own files (`access`, `card`, `decide`, `find`, `index`, `mode`, `names`, `permit`, `reactions`, `resolve`, `run`, `text`, `rules/types`: head comments and exports), not `screens.ts`, `screen-*.ts` and `files/` of TAS10 and TAS9
- the last section of each document named above (for its form); the first 30 lines of `tools/accept/run.mjs`
- `autobuild/reports/TAS8S*.md`: only "Deviations" and `For the chain session:`

## Rules

- Builder rule 15 (`autobuild/RULES.md`): reuse what this repository has, never a second copy; the report
  names what was reused. Never edit `autobuild/RULES.md`, the plan or a brief; no commit.

## Owns

- the documents named; `docs/acceptance/suites.json`, `autobuild/kpi.json`, `docs/KPI_LOG.md` (by the commands); `docs/HUMAN_TODO.md`, `docs/security/findings.json` and `docs/security/findings.lock.json` only for an open finding

## Do not change

- Code, tests, checks, migrations, `tools/accept/suites.json`, `tools/kpi/**`, frozen files, every other file under `docs/plan` and all of `docs/design`.

## Done when

- first: `git rev-parse --is-shallow-repository` prints `false` and `git rev-parse origin/main` works (the comparison with `main` and
  the frozen check need the history). Repair: `git fetch --unshallow origin`, then `git fetch origin main:refs/remotes/origin/main`
- `docs/acceptance/suites.json` has `pass` for `test:e2e`, `check:selftest`, `frozen:reviewed`, `e2e-gate:reviewed`, `kpi:k4`; for `kpi:k1`, `kpi:k2` and `kpi:k1:selftest` either `pass` or a fail with `timedOut` (then the direct run passes and the report has its line); and a reading of `kpi:k6`; all from this step's run, newer than the last commit that changed code
- the report has the line `K1 selftest direct: exit 0 in <seconds> s` of the `--whole` run
- `autobuild/kpi.json` has passing `KAS1`, `KAS2`, `KTAS8F`, `K1`, `K2`, `K4`; its `K1` and `K2` are the readings of this step; `docs/KPI_LOG.md` has rows of `TAS8S12r` for K4, K6, KAS1, KAS2 and KTAS8F
- the documents above are written, with the headings as given; after them `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node tools/checks/findings.mjs --schema` exit 0
- `git diff --stat $(git merge-base origin/main HEAD) -- e2e tools/accept/suites.json` is empty (no browser test was added, no limit touched)
- the report has, per requirement Q46.1 to Q46.14, the test or file that proves it, the K6 comparison in one sentence, and a line `Deploy:` (what a merge does to the hosted app: migrations tenant 4600 and platform 4601; no new variable, `KAS_FULL` is for tests only; nothing checked at start; both new keys off and in no plan)
- the full `pnpm verify` ran once and the report has its line; the gate reads the line and runs the three phases

## For the reviewer

**Read the change without the build's own reports:** add `-- . ':!autobuild'` to the `git diff` of your prompt (first with `--stat`). The plain diff shows the builder's report before you have formed your own findings. Open the report only afterwards.

You did not see the work. Compare every number in the documents and the report with `docs/acceptance/suites.json`, `autobuild/kpi.json` and the logs in `.tmp/`; every statement of the new sections with the code; the texts of `023-ai-layer.md` with the wording above; look for a claim that something works which only TAS1 will bring, that the switch stops something that never asks it, and for a suite called passed that was stopped on its limit. Do not run the acceptance suites or the full `pnpm verify` again (this replaces that sentence of your prompt and reviewer rule 4); the three `--only` phases are enough.

## Out of scope

- Merging `main`, the pull request, moving files to the archive (the track session closes the track); the staff page of the switch.
