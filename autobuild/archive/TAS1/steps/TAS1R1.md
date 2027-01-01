# TAS1R1: `kas-speed.test.ts` leaves its neighbours their processors

A repair between TAS1S10b and its gate; its report is `autobuild/archive/TAS1/reports/TAS1R1.md`.

## What is wrong

`tools/kpi/test/kas-speed.test.ts` (ours, TAS1S10b) runs several child processes, a bundler that takes 1 GB,
a fill over four connections and copies of databases, while vitest runs other files beside it on the same
2 to 4 processors. In both red GitHub runs of 30 December (run 52784287209 and its re-run)
`tools/checks/test/public-api.test.ts` ran in the same seconds and took 5.15 and 5.19 s of its 5 s; without
our file beside it, 1.8 and 3.1 s.

## What is asked

Our file, with everything it starts (node children, esbuild, PostgreSQL backends), uses about ONE processor at
any moment. Measure before you change: processor time of the whole process tree and of the PostgreSQL backends
in windows of about 1 s, over the whole file, per phase. Then repair the cause of each peak, for example:

- one bundle at a time, and not beside the fill; the bundler held to one thread (`GOMAXPROCS=1` for esbuild's
  own process, if that can be given without touching how the KPI itself runs);
- a smaller fill, or one part at a time, given by an option whose default is what the KPI uses today;
- one busy child at a time; the two runs of KAS10 may stay beside each other only if both mostly sleep:
  show it by the numbers, else run them one after the other; no busy waiting anywhere;
- do not do the same work twice (a database, a bundle, a seed that both halves can share).

Look with the same measurement at `tools/kpi/test/kas7-run.test.ts` and
`packages/server/test/assistant/injection.test.ts` and `injection-2.test.ts`. Change them only if they too
hold more than about one processor for more than a second or two; else write the numbers and leave them.

## What does not change

- Every proof of the file stays: each `expect` and each fault keeps its meaning. A size may be smaller only
  where the check still fails with the fault in it: show it for each size you change.
- No time limit is raised, of ours or of the neighbour. The neighbour is not touched.
- `tools/kpi/assistant/**` measures as before when run by `pnpm kpi:assistant`: same sizes, same number of
  connections, same order. A new option has the old behaviour as its default.
- `ALONE_FILES` of `vitest.config.ts` is only the last way, with the reason in the report: the file is long.
- The whole length of the file does not grow by more than about 30 s; shorter is better.

## Proof

1. The table before and after: per phase, seconds, mean and highest processors in a 1 s window.
2. `pnpm test tools/kpi/test/kas-speed.test.ts` green three times.
3. Beside each other, three times: `pnpm test tools/kpi/test/kas-speed.test.ts tools/checks/test/public-api.test.ts`,
   with the seconds of `public-api.test.ts` before and after the change.
4. `pnpm test tools/kpi/test` green; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`:
   run these three beside each other, but not beside a measurement.

A measuring script that you write ends in about a minute where the thing measured allows it. No full
`pnpm verify` here: GitHub's run on the pushed head is it (order 1031). Do not commit and do not push. One line
`- TAS1R1: ...` in `docs/DECISIONS.md` beside the other lines of TAS1.

Report: `STATUS: DONE` or `STATUS: BLOCKED` on the first line, then the proof above with its numbers, what
was changed and why, and `Verify: open, GitHub's run (order 1031)`.
