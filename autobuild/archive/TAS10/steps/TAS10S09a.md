# TAS10S09a · Repair: the start of the app back to its size

## Outcome

The first load of the client app (entry and static imports, gzip) is again at most the 319.71 kB of the branch start; at the
end of TAS10S08 it is 321.51 kB. The growth goes by its cause. What `AnswerScreen` and every block do, every limit and every
test stay as they are, and `AnswerScreen` stays a chunk that is loaded when it is used.

## The cause (verified by the planner on 23 December 2026, in scratch copies of `dac7efae5` and `f5d51689b`)

- `packages/runtime/src/index.ts` has `lazy(() => import('./render/AnswerScreen.tsx'))`, and `AnswerScreen.tsx` imports
  `OpenPageProvider`, `BlockTree`, the contexts and `data/index.ts` statically. So the runtime has a second entry, and the
  bundler cuts the runtime's chunk (`src-UpK_KEyC`, 29,001 bytes) in two: what both entries reach, with TanStack Query
  (`OpenPageProvider-*`, 25,213), and what only the app reaches (`src-peEgA6u-`, 5,220). Two files compress worse than one
  and carry the names they exchange: **+1,432 bytes**.
- The rest, about 370 bytes, is the track's own code: `ShowOnlyContext` in a file of its own (159, `show-only-*`), the
  refused-settings warning in `Boundary.tsx` and the entry of `assistant.screens` in `features.ts` (`id-*`, 139), and names
  of chunks in the others.
- Rolldown would put such pieces together itself (`experimental.chunkOptimization`, on by default), but it switches that off
  for a build with a top-level `await`, and `apps/client/src/main.tsx` has one.

## Ways to try, in this order

All sizes: `pnpm bundle:report` with `BUILD_ID=20261223T100000Z-abc1234`, bytes gzip; the branch start is 319,705 so.

| Way | Shell | Verdict |
| --- | --- | --- |
| 1. In `apps/client/vite.config.ts`, `output.codeSplitting: { groups: [{ name: 'runtime', test: /\/packages\/runtime\/src\/index\.ts$/ }] }` beside `chunkFileNames` | **313,816** in 10 files (29 before) | take this one |
| 2. The same option with `includeDependenciesRecursively: false` and a pattern for the modules of the old chunk only: `packages/runtime/src/` without `render/AnswerScreen` and `device/`, `@tanstack/react-query`, `@tanstack/query-core`, `packages/records/src/expr/{check,evaluate}` | 319,833; 319,635 when `ShowOnlyContext` also moves into `packages/blocks/src/hooks.ts` | only if way 1 cannot be made to work; Rolldown's documentation warns of invalid chunks |
| 3. `ShowOnlyContext` into `hooks.ts` alone | 321,316 | not enough alone |

Way 1 names one module and takes what it imports statically with it: all of that is in the shell already, and the lazy
chunks stay lazy (1,045.7 kB against 1,047.3). Typecheck, Biome, `pnpm test:pwa` (9 passed) and
an import of every built chunk in a browser passed with it, and navigation is no slower: p95 96.0, 78.0 and 92.7 ms with the
group, 87.6 and 94.1 ms without it, on one machine.

Not allowed, though they give a smaller number:

- `/* @__PURE__ */` before `lazy(...)`: nothing uses `AnswerScreen` yet, so it would fall out of the build. That hides the
  growth until TAS7 places it, and still leaves 319,856.
- Taking the top-level `await` out of `main.tsx` (308,893): it changes how the app starts, which is outside this track. Write
  it into the report as a line for the chain session.
- Making `AnswerScreen` part of the shell, or changing `tools/bundle/report.mjs` or a limit.

## Read

- `apps/client/vite.config.ts` lines 15 to 25 and 125 to 135; `tools/bundle/report.mjs` lines 1 to 10
- `packages/runtime/src/index.ts`; `autobuild/reports/TAS10S09.md` (the replaced step), only "The missed reading"

## Owns

- `apps/client/vite.config.ts`: the group with a comment of at most four lines that says why
- `docs/DECISIONS.md`: lines under `## Final build, track TAS10`; your report
- Only for way 2: `packages/blocks/src/{hooks.ts,show-only.ts,index.ts,Boundary.tsx}` and the import lines of the `text` and `tabs` components (`ShowOnlyContext` stays exported by `@erp/blocks`)

## Do not change

- Any test, `packages/runtime/src/render/AnswerScreen.tsx`, `apps/client/src/**`, `tools/**`, `e2e/**`. They are protected: the step is about how the build cuts its files, not about what the code does.

## Interfaces

- `chunkName` stays: `pnpm test:pwa` finds the builder by its name `builder-<hash>.js` and the blocks by `Component-*`.
- The line in `docs/DECISIONS.md`, with your own readings: `- TAS10S09a: the runtime and what it imports statically are one chunk of the client's build (`codeSplitting` in `apps/client/vite.config.ts`): the lazy `AnswerScreen` had cut the runtime's chunk in two (+1.43 kB). The shell is <x> kB (319.71 at the branch start, 321.51 before the repair); no allowance above 319.71 is taken. The track's own code in the shell is <y> bytes, read by building the branch start with the same group. The price: a change in any part of that chunk loads the whole chunk again (about 174 kB gzip).`
- If way 1 does not reach 319.71 kB on your machine, say so with the numbers in that line and in the report; do not change the check.

## Done when

- `pnpm bundle:report` says at most 319.71 kB (about 313.8 is attainable), "The formula parser is not in the shell", and lists `AnswerScreen-*` among the lazy chunks.
- The report has a line `Own growth: <y> bytes`: the shell of this code minus the shell of the branch start, **both built with the same group** and the same `BUILD_ID` (the planner read 313,816 - 313,449 = 367). Without that line the smaller number would hide what the track added. A copy of the branch start: `git archive $(git merge-base HEAD origin/main) | tar x -C <folder from mktemp -d>`, then link the root's `node_modules` into it, copy each `packages/*/node_modules` and `apps/*/node_modules` with `cp -a` (their links are relative), and run `node tools/bundle/report.mjs` there. Remove the copy afterwards.
- `pnpm test packages/runtime/test packages/blocks/test apps/client/test tools/bundle/test tools/kpi/test/k6.test.ts` passes, no test edited.
- `pnpm test:pwa` and `pnpm test:perf` pass; both build the client for production, so they prove that the new files load. Copy the line `K6_NAV_RESULT` into the report. Do **not** run `pnpm kpi:k6`: it writes a reading, and TAS10S09b takes it.
- `pnpm verify` exits 0 (last section).

## Out of scope

- Every KPI reading and row (TAS10S09b), the documents (TAS10S10), other ways to make the app smaller.

## Rules for this step

- **Existing code first** (rules 14 and 15 of `autobuild/RULES.md`). The bundler's own option does the work; no package, no plugin. Your report has a line `Rule 14:` and a line `Reuse:`.
- **No change of a frozen file** (`packages/*/test/contract/**`, `docs/contracts/**`), no migration, no table, no new dependency. No code may read an environment variable at start-up: nothing here may stop a hosted app from starting.
- **Other tracks run at the same time.** Touch nothing of TAS8 (`packages/server/src/assistant/{rules/**,decide.ts,reactions.ts}`) or TAS9 (`assistant-files`). Your report has the line `For the closing merge:` naming `apps/client/vite.config.ts`.
- Never weaken, skip or loosen a test, a check or a limit.
- Start PostgreSQL with `pg_ctlcluster 16 main start` before any test; stop every server you started. Last of all run `pnpm verify` once to its end (10 to 30 minutes: in the background, output to a file) and write the line `Verify: exit 0 in <s> s` in your report. When it exits with another code, repair the cause and run it again; the gate refuses a report without that line.
- **For the reviewer of this step:** build it yourself (`pnpm bundle:report`) and compare the lazy chunks too: nothing that was lazy may be in the shell now, and `AnswerScreen` must be a chunk. Judge whether `Own growth:` is honest. Run the full `pnpm verify` only if you changed code, and then write your own line `Verify: exit 0 in <s> s`; if you changed nothing, say so and name the builder's run.
