# TAS8S12r · Acceptance and documents

## Outcome

The track's numbers are measured once on the finished code and its documents are written. No code of the track changes here.

**1. Acceptance.** Run in the background with output in `.tmp/`, and wait (one at a time; single waiting commands of at most 9 minutes):
- one full `pnpm verify` to its end (20 to 27 minutes; output in `.tmp/verify-TAS8S12r.log`, print only its last lines); the report holds, at the start of a line, `Verify: exit 0 in <seconds> s`
- `K4_STEP=TAS8S12r pnpm accept:run --only test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`
- `K6_STEP=TAS8S12r pnpm accept:run --only kpi:k6`
- `KAS_STEP=TAS8S12r pnpm kpi:assistant --gate`

**K1 and its time limit.** `pnpm kpi:k1` needs about 280 s here and its suite is stopped at 240 s (`tools/accept/suites.json`); that limit is not raised, and the suite is not made faster in this track. So also run `pnpm kpi:k1 --gate` by itself, not across a half hour (:00 or :30), after the acceptance run, so that its reading is the last one in `autobuild/kpi.json`.
The report holds, at the start of a line, `K1 direct: exit 0 in <seconds> s` (with the real exit code) followed by the command's own line with leaks and cases. A stopped suite stays recorded as a fail over its time limit: never edit `docs/acceptance/suites.json` by hand, say it plainly in the report, in `docs/BUILD_REPORT.md` and as a line `For the chain session:`. With `--strict` the acceptance command then exits 1; that is expected for this one suite only.

The commands of the list that go through `accept:run` or `kpi:assistant` write `docs/acceptance/suites.json`, `autobuild/kpi.json` and `docs/KPI_LOG.md`. **K6 is compared with the reading at the start of the track** (`autobuild/kpi.json`, 23 December 2026): navigation p95 **80.3 ms** (visited 80.3, hovered 46.9), shell **319.71 kB** gzip. Its noise: with the same shell the readings of 22 December 2026 ran from 63 to 98.9 ms.
So K6 is "not slower" when p95 is at most 98.9 ms and the shell at most 320.2 kB. Above that measure twice more on the idle machine and take the middle one; if it is still above, say so plainly in the report and in the `docs/KPI_LOG.md` row, and look with `pnpm bundle:report` for what grew. Never change a target or a limit.
Start nothing else while a KPI runs. `pg_ctlcluster 16 main start` first. **A suite that fails is not repaired here and does not stop this step**: write in the report what failed, the failing cases and whether this track's code caused it (a finding of the track also as an open entry in `docs/security/findings.json` when it is one of security), finish the documents with the failed reading as it is, and report `STATUS: DONE` with that item marked not met.
The gate then fails on the recorded reading; the repair comes as a step of its own by `replan` (opus, high), not from you. A failure without any connection to the track is also a line `For the chain session:`.

**2. Documents (Q46.13).** Added sections and lines; what other tracks wrote stays. Plain, short English.
- `docs/ARCHITECTURE.md`: new section "The assistant: what it may do (track TAS8)": the two doors and the gate; the rules, classes and the check; `findActions`, `runAction`, `forModel`; grounds and cards; the permit, `decide`, reactions; the approval of `runAction`; the switch and the stop for all; tables `tenant.assistant_settings`, `platform.assistant_switch`; the interfaces TAS1 uses, with file names; and the rule for TAS1 and TAS6 that an audit row about a `personal.*` procedure names that procedure in `detail.procedure`.
- `docs/HOWTO.md`: check that "Tell the assistant about a new procedure" and "Tell the assistant that something reacts to a save" exist and match the code; correct them.
- `docs/THREAT_MODEL.md`: new section "The assistant acts as the user (track TAS8)" from design 5.3: the walls that stand now (it can use only what the user may; `always` and `never` depend on neither model nor switch; the card is the server's; staff can put all tenants on `ask_always` within 10 seconds, or stop it), the walls TAS1 adds (literal words of the message, "yes" read by code,
  20 unasked saves a turn and 200 a day), what is left; each wall with its test file.
- `docs/RUNBOOK.md`: new section "Stop the assistant for everybody (track TAS8)": the four modes (`on`, `ask_always`, `read_only`, `off`) and when to use which; staff call `assistantSwitch.set` with a reason (no screen yet); it holds everywhere within 10 seconds; one tenant: take the key `assistant.core` away (30 seconds); how to see the mode; what happens when the database cannot be
  read (last value for 5 minutes, then off); `assistant.autosave` stays off outside the test tenant until a live report of TAS1 has KAS4, KAS11 and KAS16 at their targets.
- `docs/plan/decisions/023-ai-layer.md`, table "Harness" (this brief is the permission to edit this one file under `docs/plan`): the row "Own harness on the official Anthropic SDK" becomes "Rejected on 22 December 2026"; the row "Open-source harness" becomes "**Chosen**: the AI SDK's loop through `runModelSteps`; ours are only rights, asking, limits, audit; DeepSeek Harness compared in
  `docs/design/part-46.md`, D1"; in the paragraph that starts "The assistant never writes directly", "on confirmation the app, not the AI, sends the command" gains "except changes a user allowed without asking (part 46, D6)".
- `docs/DECISIONS.md`: at its end, one line for each default this track took that is not there yet (the lines "Part 46: …" are; do not repeat them): one row per procedure in the server, not in `ProcedureMeta`; in doubt the stricter class; `off` after 5 minutes without the platform row; the type may be left out of an update only when the name is unique over all readable types; and the "Deviations" of the reports `autobuild/reports/TAS8S*.md` that change how something works.
- `docs/BUILD_REPORT.md`: a short section "Track TAS8" with the KPI table (target, reading, verdict); `autobuild/UI_DEFERRED.md`: check the line of TAS8S09r.

## Read

- `autobuild/SPEC.md` (requirements, KPIs); `docs/design/part-46.md` sections 5.3 and 11 point 1; `packages/server/src/assistant/*.ts` (head comments and exports)
- the last section of each document named above (for its form); the first 30 lines of `tools/accept/run.mjs`
- `autobuild/reports/TAS8S*.md`: only "Deviations" and `For the chain session:`

## Rules

- Builder rule 15 (`autobuild/RULES.md`): reuse what this repository has, never a second copy; the report
  names what was reused. Never edit `autobuild/RULES.md`, the plan or a brief; no commit.

## Owns

- the documents named; `docs/acceptance/suites.json`, `autobuild/kpi.json`, `docs/KPI_LOG.md` (by the commands); `docs/HUMAN_TODO.md` only for an open finding

## Do not change

- Code, tests, checks, migrations, `tools/accept/suites.json`, `tools/kpi/**`, frozen files, every other file under `docs/plan` and all of `docs/design`.

## Done when

- first: `git rev-parse --is-shallow-repository` prints `false` and `git rev-parse origin/main` works (the comparison with `main` and
  the frozen check need the history). Repair: `git fetch --unshallow origin`, then `git fetch origin main:refs/remotes/origin/main`
- `docs/acceptance/suites.json` has `pass` for `test:e2e`, `check:selftest`, `frozen:reviewed`, `kpi:k2`, `kpi:k4`, and for `kpi:k1` either `pass` or a fail with `timedOut` (then the direct run passes and the report has its `K1 direct:` line), and a reading of `kpi:k6`, all from this step's run
- `autobuild/kpi.json` has passing `KAS1`, `KAS2`, `KTAS8F`, `K1`, `K2`, `K4`; `docs/KPI_LOG.md` has rows of `TAS8S12r` for K4, K6, KAS1, KAS2 and KTAS8F
- the documents above are written; after them `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node tools/checks/findings.mjs --schema` exit 0
- `git diff --stat $(git merge-base origin/main HEAD) -- e2e` is empty (no browser test was added)
- the report has, per requirement Q46.1 to Q46.14, the test or file that proves it, the K6 comparison in one sentence, and a line `Deploy:` (what a merge does to the hosted app: migrations tenant 4600 and platform 4601; no new variable; nothing checked at start)
- the full `pnpm verify` ran once and the report has its line; the gate reads the line and runs the three phases

## For the reviewer

**Read the change without the build's own reports:** add `-- . ':!autobuild'` to the `git diff` of your prompt (first with `--stat`). The plain diff shows the builder's report before you have formed your own findings. Open the report only afterwards.

You did not see the work. Compare every number in the documents and the report with `docs/acceptance/suites.json` and `autobuild/kpi.json`; every statement of the new sections with the code; the texts of `023-ai-layer.md` with the wording above; and look for a claim that something works which only TAS1 will bring. Do not run the acceptance suites or the full `pnpm verify` again (this replaces that sentence of your prompt and reviewer rule 4); the three `--only` phases are enough.

## Out of scope

- Merging `main`, the pull request, moving files to the archive (the track session closes the track).
