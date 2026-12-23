# Review of TEVL2S05

Four problems found and fixed in `packages/server/test/inbox-eval/cli.ts`, each with a test in `cli.test.ts`. No frozen contract file was changed.

1. **Medium: a baseline and a comparison never told which model judged.** A live run's customer and judge ports are both called `askModel`, whatever `AI_MODEL` is. The saved baseline therefore named no model, and the note "scores from different judges are not strictly comparable" could never appear, although changing `AI_MODEL` changes the judge too. The baseline, the comparison and the two report pages now name the models that answered (`namedModels`). `run.ts` and its label stay as they are: a test of TEVL2S04b fixes the label.
2. **Low: a path that cannot be used cost a whole live run.** `--out` was created only after the conversations were played, and `--baseline` naming a folder ended with a stack trace and exit 3. Both paths are now tried before anything is seeded or played, and refused with one line and exit 2.
3. **Low: `modelId` in `<date>-inbox.reply.json` could be `inbox.reply`.** A conversation in which no model answered (an opt-out, a crash on the first turn) carries the bot port's label, and that label could win as the most frequent model. Such a conversation now has no model id, as in T13C.
4. **Low: the live wiring was untested.** The live cases replaced the run and ignored what it was given, so losing `live`, the four at a time or the repeats would have passed. A test now checks that input. Another checks that a conversation without a row counts as a failed run, gives exit 3 and saves no baseline.

One line was added at the end of `docs/DECISIONS.md` for 1 and 2.

## Read and left as it is

- The live branch of `run.ts` and `cli.ts`, line by line: `withInboxEval` refuses a live run without a real model, `runSuite` refuses stand-in ports, and a result whose mode is not `live` is never compared or saved. If the live customer model gives no usable move, the library lets its stand-in customer write that turn; the customer label then names it.
- The key: replaced in every printed line, in the caught error and in the five files. The baseline file holds only scores, ids and model names.
- The database: every `DATABASE_URL` of the shell is dropped by the launcher and by `cli-env.ts`, then `.env.test` is used.
- Bounds: 900 s per conversation, the reply job's model budget per turn, 1,000 repeats at most.
- `--write-baseline` with `--scenarios` saves a baseline of that subset over a full one (the builder reports it; the brief asks only for complete and passed).
- `bot.ts` (TEVL2S02) allows 10,000 AI requests per run. All 34 scenarios with roughly 30 or more repeats (my estimate, not measured) could reach it, and the bot would then go silent and score badly instead of the run ending as incomplete. For TEVL2S09's how-to: keep `--repeat` well below that.

## Commands run

- `pnpm test packages/server/test/inbox-eval/cli.test.ts`: 34 passed, 10.69 s.
- `pnpm ai:eval:inbox`, with a made-up key in the shell: 34 conversations, exit 0, `git status` unchanged. This ran before the fixes; after them the plain command ran again with `--out` and exited 0, writing nothing.
- `pnpm ai:eval:inbox --stand-in-report --out .tmp/tevl2-report`: exit 0, the five files (removed afterwards).
- `env -u ANTHROPIC_API_KEY pnpm ai:eval:inbox --live`: the skipped line, exit 0.
- `--live --write-baseline` with `CI` set, `--write-baseline` alone, `--live --stand-in-report`: one line each, exit 2.
- Full `pnpm verify`, after the last code change.

The live run itself was not run: there is no key here.

Verify: exit 0 in 1630 s
