# TEVL2S05 · Command `pnpm ai:eval:inbox` for `inbox.reply`: stand-in, live, report, baseline

## Outcome

A person measures the inbox's replies with one command (Q37.117). Without a key it plays the
stand-in run; with a key and `--live` the real model writes the replies, plays the customer and
judges. This step knows the task `inbox.reply`; TEVL2S07 adds `inbox.leads`.

`pnpm ai:eval:inbox [--task inbox.reply] [--live] [--repeat n] [--scenarios id,id] [--out dir]
[--baseline file] [--write-baseline] [--stand-in-report]`

| Call | What it does | Exit |
| --- | --- | --- |
| no `--live` | the stand-in run of `runInboxEval`, once; prints the verdict and each failed check; writes nothing | verdict's code (0, 1, 3) |
| `--live`, `ANTHROPIC_API_KEY` or `AI_MODEL` missing | prints one line `ai:eval:inbox: skipped: --live needs ANTHROPIC_API_KEY and AI_MODEL; nothing was run`, before the database is touched | 0 |
| `--live` with both | the live run on the default route, four conversations at a time; writes the files below; compares with the baseline when there is one | verdict's code |
| `--live --write-baseline` | the same, and saves the baseline when the run is complete and passed | verdict's code |
| `--stand-in-report` | the stand-in run, writing the files a live run writes (`live: false`): the proof of the report without a key | verdict's code |
| a run in which a conversation crashed | see "A crashed turn" below; no baseline is saved | 3 |
| a bad argument; `--write-baseline` without `--live` or with `CI` set; `--live` with `--stand-in-report` | one line, nothing run | 2 |

**A crashed turn.** `runConversation` does not fail when the bot throws: it records the row with
`ended: 'error'`, and the check `bot_completed` counts only live, so a bot that always throws would
leave a green stand-in run. `runInboxEval` (TEVL2S04b) therefore returns `fatal` when any row has
`ended === 'error'`; the command gives it to `decideVerdict` as `fatal` (INCOMPLETE, exit 3), in
every mode, prints the crashed scenarios and saves no baseline.

Files, in `--out` (default `docs/ai-eval`), `<date>` the UTC day:

- `<date>-inbox.reply.json` in **T13C's shape** (`EvalReport` of `../ai-eval/cli.ts`): made with its
  `buildRow` and `reportName`, one `RunRecord` per conversation (kind from `kindOf`; passed from the
  grade; the bot's model id; the usage of `row.usage.bot`; seconds the median of its replies), an
  error row being a failed run. One row: `model` `default`, `effort` `default` (an inbox task has no row in `AI_TASKS`,
  so no effort is sent). `cases` and `repeat` as T13C.
- `<date>-inbox.reply.run.json`, `.run.transcripts.json`, `.run.md`, `.run.html`: the library's
  `writeRunFiles` and `writeReports` (task name `inbox.reply.run`) with verdict and comparison, the
  key passed in `redact`. A crashed row is a failed run in the first file too.
- The baseline: `docs/ai-eval/baselines/inbox.reply.json` (`--baseline` names another), read with
  `loadBaseline`, compared with `compareBaseline`, written with `baselineFrom` and `saveBaseline`.
  It is written by a person after a live run, never in CI; none is committed now.

Built as T13C's command is, whose files stay as they are:

- `tools/ai-eval/inbox.mjs` (plain node: arguments first, then `tools/db/ensure.mjs` and
  `db:migrate --target test`, then `tsx` with the server's tsconfig), root script `ai:eval:inbox`.
- `packages/server/test/inbox-eval/args.ts` (`parseInboxEvalArgs`, imports only what the launcher
  can load; `ArgError` of `../ai-eval/args.ts`), `cli-env.ts` (first import of `cli.ts`; uses
  `testDatabaseEnv` of `../ai-eval/cli-env.ts`, so the shell's database URLs are never used),
  `cli.ts` (`runInboxCommand(options, now)`, exported for the test, and `main`).
- The stand-in run uses no key even when the shell has one (`withInboxEval` installs the model; `customer` and `judge` are the library's stand-ins).
- At the end the command closes what it opened, and exits by itself.

## Read

- `autobuild/steps/TEVL2-common.md` (all of it); `autobuild/SPEC.md` Q37.117, KE4, "Decisions taken by default"
- `tools/ai-eval/run.mjs`; `packages/server/test/ai-eval/{args,cli-env,cli}.ts` and `cli.test.ts` lines 1-140
- `packages/server/test/inbox-eval/{run,scenarios,bot,seed}.ts`
- `packages/ai-evals/src/run/{files,baseline,verdict}.ts`, `src/report/write.ts`; `packages/server/src/ai/prices.ts`

## Owns

- `tools/ai-eval/inbox.mjs`; `packages/server/test/inbox-eval/{args,cli-env,cli}.ts`, `cli.test.ts` (new); `run.ts` (what the command needs)
- `package.json` (the one script); `docs/DECISIONS.md` (lines at the end)

## Do not change

- `tools/ai-eval/run.mjs`, `packages/server/test/ai-eval/**` (T13C's set and KPI), `packages/ai-evals/**`, `packages/server/src/**`, the tests of TEVL2S02 to S04b, `tools/checks/**`, `e2e/`, `docs/ai-eval/` (nothing is committed there).

## Interfaces

- Consumes `runInboxEval`, `replyScenarios`, `kindOf`. Provides the task list `INBOX_EVAL_TASKS` that TEVL2S07 extends.

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line)
- `pnpm test packages/server/test/inbox-eval/cli.test.ts` passes: every argument and refusal of the
  table; the report of a stand-in run with `--stand-in-report` over four scenarios has every key of
  `EvalReport` and `ReportRow` with its type, and the four library files read back; nothing is
  written into `docs/ai-eval`; a baseline is refused from a stand-in run and with `CI` set, and
  saved and compared from a made-up live `RunResult` (a worse one gives exit 1); **each baseline
  case sets or removes `CI` itself and restores it** (the gate runs with `CI=true`); a bot that
  throws in one conversation, and one that always throws, give exit 3, name the scenarios and save no baseline; a key placed in a transcript never reaches a file
- `pnpm ai:eval:inbox` plays the 34 scenarios, exits 0 and leaves `git status` clean; with `--stand-in-report --out .tmp/tevl2-report` it writes the five files
- `env -u ANTHROPIC_API_KEY pnpm ai:eval:inbox --live` prints the skipped line and exits 0
- `docs/DECISIONS.md` ends with `- TEVL2S05: reuse existing buildRow and reportName of test/ai-eval/cli.ts (T13C) instead of port …`, a line `- TEVL2S05: --live needs AI_MODEL beside ANTHROPIC_API_KEY (the adapter has no default model) …`, one that names the options beyond the spec (`--repeat`, `--scenarios`, `--out`, `--baseline`, `--write-baseline`, `--stand-in-report`), and one that says the live run without a key is skipped with exit 0 (the spec), where T13C's exits 2
- `cli.test.ts` takes under 20 s

## Out of scope

- A row for the inbox tasks in `AI_TASKS` (a model choice per task: the inbox tracks); a live run; `inbox.leads` (TEVL2S07); `docs/HOWTO.md` and `docs/HUMAN_TODO.md` (TEVL2S09).

## For the reviewer

The live path cannot run here: read the live branch of `run.ts` and of `cli.ts` line by line. No stand-in can end in a live report, the key
reaches no file and no output, the run is bounded (900 s per conversation, the model budget per turn, repeats), and the database is the test one.

## For the orchestrator

The next step needs `main` with TINB4 merged into this branch **before it is issued**: `next` fixes a
step's base commit and the hash of its protected paths. A passed review gate issues the next step at
once, unless the run is paused; a gate still runs while the run is paused, closes the step and then
answers `paused`. So:

1. When this step's reviewer has finished, before its gate:
   `node autobuild/ab.mjs pause "waits for TINB4 in main"`, then run the gate as usual. If it passes,
   the step is closed and nothing is issued. If it fails: `resume`, `next` (the second review), and pause again before that gate.
2. Do this also when TINB4 is already in `main`: the merge has to come first.
3. When `git fetch origin main && git cat-file -e origin/main:autobuild/archive/TINB4` holds: merge
   `origin/main` (conflicts by `autobuild/CHAIN.md` "Rules that keep parallel tracks from
   colliding"), `pnpm install`, `pg_ctlcluster 16 main start && pnpm db:migrate --target test`,
   commit, then `node autobuild/ab.mjs resume` and `next`.

## Rules

Common file sections 2 and 3: slow commands side by side, `pg_ctlcluster 16 main start` before
database commands, every server stopped, no `e2e/` change, no screen, existing code first, nothing
from n8n, no model identifier in comments.
