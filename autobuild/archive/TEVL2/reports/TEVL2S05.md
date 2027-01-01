STATUS: DONE

Step TEVL2S05: `pnpm ai:eval:inbox` for `inbox.reply`.

Built: `tools/ai-eval/inbox.mjs`, `packages/server/test/inbox-eval/{args,cli-env,cli}.ts`, `cli.test.ts`, the root script `ai:eval:inbox`, five lines in `docs/DECISIONS.md`. `run.ts` needed no change.

Done when:

1. Full `pnpm verify` exited 0: run detached as common file section 1 says, log `.tmp/tevl2-verify-TEVL2S05.log`, last line `exit 0 in 1727 s`.
2. `pnpm test packages/server/test/inbox-eval/cli.test.ts`: `Test Files 1 passed (1)`, `Tests 30 passed (30)`, `Duration 9.80s`.
3. `pnpm ai:eval:inbox`: `HARNESS CHECK PASSED: 34 conversations of 34 scenarios (inbox.reply)`, exit 0, `git status` showed only this step's files (and `autobuild/state.json`, changed before the step began). It also lists two failed model checks (`hvac.one_word`, `remodeling.one_word`, `handoff_as_expected`), which the stand-in scripts break on purpose.
   `pnpm ai:eval:inbox --stand-in-report --out .tmp/tevl2-report` wrote `2026-12-23-inbox.reply.json`, `.run.json`, `.run.transcripts.json`, `.run.md`, `.run.html` (folder removed afterwards).
4. `env -u ANTHROPIC_API_KEY pnpm ai:eval:inbox --live`: `ai:eval:inbox: skipped: --live needs ANTHROPIC_API_KEY and AI_MODEL; nothing was run`, exit 0.
5. `docs/DECISIONS.md` ends with the TEVL2S05 lines (reuse of `buildRow`/`reportName`, `AI_MODEL`, the extra options, the skipped live run with exit 0, and one on exit and unknown scenario ids).
6. `cli.test.ts` takes under 20 s: 9.8 s (see 2).

Verify: exit 0 in 1727 s

Existing code: `runInboxEval`, `replyScenarios`, `kindOf`; the files, verdict and baseline functions of `@erp/ai-evals`; `buildRow`, `reportName`, `testDatabaseEnv`, `ArgError` of T13C; `parseArgs` of `node:util`. Nothing generic to search for; no file copied.

For the reviewer (the live path was not run): `cli.ts` passes `live`, `concurrency: 4` and `repeats` to `runInboxEval`; the 900 s ceiling and the stand-in refusal are in `run.ts` and `runSuite`; the baseline is read before anything is seeded; the key is replaced in every printed line and every file.

Deviations:

- An unknown `--scenarios` id is refused with exit 2 by `cli.ts`, before seeding or playing, but after the launcher prepared and migrated the test database (the launcher loads only `args.ts`).
- Exit 3 for a run that throws; exit 2 for a bad argument, a broken baseline file or a configuration error.
- The command ends with `process.exit`: the database pools have no close function and `src` is frozen here.
- The launcher passes no `DATABASE_URL` of the shell to the migration either.
- `--write-baseline` saves a passing run of a `--scenarios` subset too (the brief asks for complete and passed); a later full comparison notes the scenarios that are not in it.
- A baseline is not replaced by a run that is worse than it, because that run does not pass: to accept a lower one, remove the file first.

Skipped: the live run (KE4), out of scope for this step; `docs/HUMAN_TODO.md` gets its entry in TEVL2S09 per the brief.

UI: none (no screen in this step).
