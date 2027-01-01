# TAS10S09a · review

No changes needed.

I changed no code, test or document, so as the brief says I did not repeat the full `pnpm verify`. The builder's run stands:
`Verify: exit 0 in 2015 s` in `autobuild/reports/TAS10S09a.md`.

## Checked

- **The size**, built here with `BUILD_ID=20261223T100000Z-abc1234`: shell 313.81 kB (313,814 bytes, limit of the step 319.71),
  "The formula parser is not in the shell", 47 lazy files of 1,045.7 kB, `AnswerScreen-Bk6bcDrt.js` (1.92 kB) among them.
- **Nothing lazy moved into the shell.** I built this code with and without the group in scratch copies and listed the modules
  with code in each chunk. The shell holds the same 387 modules in both, the lazy chunks the same 763.
  `render/AnswerScreen.tsx` is in its own lazy chunk. No chunk imports itself through others, with or without the group.
- **`Own growth: 365 bytes` is honest.** My builds:

  | Code | Group | Shell, bytes gzip | Files | Lazy files |
  | --- | --- | --- | --- | --- |
  | branch start `dac7efae5` | no | 319,705 | 27 | 46 |
  | this branch | no | 321,511 | 29 | 47 |
  | branch start `dac7efae5` | yes | 313,449 | 10 | 46 |
  | this branch, in a copy | yes | 313,816 | 10 | 47 |
  | this branch, in the repository | yes | 313,814 | 10 | 47 |

  In a copy the growth reads 367, as the planner's did; in the repository 365. The 2 bytes are all in the entry file `index-*`,
  whose raw size is the same (270,586): the names of some lazy chunks have another hash in another folder. They are not code.
- **Speed.** The builder read a p95 of 112.4 ms and had no run without the group. I ran `pnpm test:perf` two times each way, by
  turns, on this machine; all four passed:

  | Group | Visited, p95 ms | Hovered, p95 ms |
  | --- | --- | --- |
  | yes | 86.5, 88.9 | 59.7, 60.9 |
  | no | 96.5, 96.2 | 51.2, 49.6 |

  So the 112.4 did not come back, and visited pages are not slower with the group. Hovered pages read about 10 ms slower with it
  in both pairs. Two runs of 20 samples each way do not prove a cause, and the suite passes, but TAS10S09b should know it.
- **What depends on the names of chunks:** `chunkName` is unchanged, `builder-*` and `Component-*` are still there, and
  `pnpm test:pwa` passes (9 passed). `index.html` preloads the new `runtime-*` file.
- **Tests of "Done when":** `pnpm test packages/runtime/test packages/blocks/test apps/client/test tools/bundle/test
  tools/kpi/test/k6.test.ts` exits 0, 120 files and 1,687 tests. Biome passes on the changed file.
- **Scope:** the step changed `apps/client/vite.config.ts`, one line in `docs/DECISIONS.md` and its report; the comment has three
  lines. The other changes in the diff (`PLAN_REVIEW.md`, `state.json`) are the planner's and the orchestrator's. No test, tool,
  limit, frozen contract file, dependency or copied file was touched. The line in `docs/DECISIONS.md` agrees with my readings.

## Left as it is

- The first `pnpm verify` of the builder failed on the 10 s hook limit in `tools/kpi/test/kpi.test.ts`. The file is protected in
  this step and has nothing to do with the change; the builder reported it for the chain session.
