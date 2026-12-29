STATUS: DONE

Way 1 of the brief: one `codeSplitting` group in `apps/client/vite.config.ts` keeps the runtime's index and what it imports
statically in one chunk. No other code changed.

Verify: exit 0 in 2015 s
Own growth: 365 bytes
For the closing merge: `apps/client/vite.config.ts` (the `rollupOptions.output` of `build`), and one line at the end of `docs/DECISIONS.md`.
Rule 14: no search made; the bundler's own option (`output.codeSplitting.groups` of Rolldown, already installed through Vite) does the work. No package, no plugin, nothing copied.
Reuse: `chunkName` and `tools/bundle/report.mjs` are used as they are; nothing ported.

## Done when

1. **`pnpm bundle:report` at most 319.71 kB**, with `BUILD_ID=20261223T100000Z-abc1234`, exit 0:
   - `Client shell (entry and static imports), gzip: 313.81 kB (target <= 350 kB)`
   - `The formula parser is not in the shell.`
   - `Lazy chunks (not in the shell), gzip: 1045.7 kB in 47 files`, among them `1.92 kB  assets/AnswerScreen-Bk6bcDrt.js`

2. **Own growth**, all four built on this machine with the same `BUILD_ID` by `tools/bundle/report.mjs`:

   | Code | Group | Shell, bytes gzip | Files (js and css) | Lazy |
   | --- | --- | --- | --- | --- |
   | branch start `dac7efae5` | no | 319,705 | 27 | 1,044.99 kB in 46 |
   | this branch before the repair | no | 321,513 | 29 | 1,047.28 kB in 47 |
   | branch start `dac7efae5` | yes | 313,449 | 10 | 1,043.62 kB in 46 |
   | this branch | yes | 313,814 | 10 | 1,045.70 kB in 47 |

   313,814 - 313,449 = 365 (planner: 367). So the shell is smaller than at the branch start because of the grouping; the
   track's own code still adds these 365 bytes: `runtime` +276, `index` +68, `boot` +28, the rest -7.
   The copy of the branch start is removed.

   Nothing lazy moved into the shell: a scratch script listed the modules with code in every chunk, with and without the
   group. The shell holds the same 387 modules (28 JavaScript files before, 9 now), the lazy chunks the same 763;
   `render/AnswerScreen.tsx` is in a lazy chunk.

3. **`pnpm test packages/runtime/test packages/blocks/test apps/client/test tools/bundle/test tools/kpi/test/k6.test.ts`**:
   exit 0, `Test Files 120 passed (120)`, `Tests 1687 passed (1687)`. No test edited.

4. **`pnpm test:pwa`**: exit 0, `9 passed (33.1s)`. **`pnpm test:perf`**: exit 0, `2 passed (2.3m)`:

   `K6_NAV_RESULT {"pages":7,"visited":{"count":60,"p95Ms":112.4,"maxMs":125},"hovered":{"count":20,"p95Ms":56.7,"maxMs":77}}`

   The p95 of 112.4 ms is under the limit of 150 ms, but above the planner's readings (78.0 to 96.0 with the group, 87.6 and
   94.1 without). It is one run, and I took none without the group on this machine, so I cannot say whether that is the
   machine or the change. TAS10S09b takes the reading that counts.

5. **`pnpm verify`**: the second full run exits 0 in 2015 s (`Tests 62739 passed | 48 skipped (62787)`).
   The first run exited 1 after 1928 s with one failure: `tools/kpi/test/kpi.test.ts > runSuite`, `Hook timed out in 10000ms`
   (62,735 passed). That hook starts a whole nested Vitest run (database setup included) inside the 10 s hook limit; it builds
   no client and does not read the changed file. Alone the file passed (22 of 22, 12.7 s in all). I changed nothing between the
   runs: the likely cause is load on the machine, which I did not prove, and the test can time out again in a later run.
   The file is protected in this step, so its hook has no longer limit from me; a line for the chain session.

`docs/DECISIONS.md` has the line of this step under `## Final build, track TAS10`, with these readings.

Deviations: none.

Skipped: none.

For the chain session (outside this track):
- The top-level `await` in `apps/client/src/main.tsx` switches off Rolldown's own joining of chunks. Without it the planner read
  308,893 bytes; it changes how the app starts, so it is not done here.
- The `beforeAll` of `runSuite` in `tools/kpi/test/kpi.test.ts` runs close to its 10 s limit in a full verify (see 5).
