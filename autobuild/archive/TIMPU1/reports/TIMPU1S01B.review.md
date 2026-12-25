Two problems found, both in `packages/intake-docs/src/process/parent.ts`, both fixed with a test that failed before the fix.

1. **Medium: notices were kept one by one until a page or the document was finished.** Lines and cells have a limit, notices had none before that point, and they were all added up in one go at the end. Measured with a made-up runner that offers 5,850,000 notices (inside `MAX_ANSWER`): the caller's event loop was held for 1,083 ms, over the 1 s of KIMP32, and the caller stood at 477 MB. Now equal notices are added up as each part comes (same rule, same `MAX_NOTICES`): 29 ms and 225 MB. Test: "notices are added up as they come, not all at the end".
2. **Low: a runner that tells the end of its process while `onEnd` is being set left the call waiting.** Nobody heard that end, so the job ran into `maxMs` and answered `time` for a document that was never looked at. `ReaderRunner` allows this ("once, always"). Now `run` rejects at once, as for every process that ends before it is ready. The test runner does not do this; a runner for production (TIMPU1S14) could. Test: "also when the runner tells that end as soon as it is asked for it".

What was checked besides:

- `entry.ts`, `frames.ts`, `protocol.ts`, `parent.ts`, `node-runner.ts`, `read-many.ts`, `process-tasks.ts` and both test files, read in full against the brief and design 10.1: clocks, ended pages and their count in `resume`, joining, limits, refusals, no process left.
- `partMessages`, frames and `MessageReader` together, with a throwaway script (not kept): 400 made-up parts with control characters, lone surrogates, 500 columns, places with every member and texts up to 360,000 characters. Everything came back equal; the longest frame was 912,145 bytes of 1,048,576.
- The tests assert what they claim; none was weakened. `src/types.ts` changed in comments only, as the builder's report says. No frozen contract file changed, no file was copied, no dependency was added.

Commands after the fixes, all exit 0: `timpu1-checks.mjs` `guard`, `tests` (6.8 s of 100 s for 7 files, `Speed start: 143 ms`) and `report`; `tools/verify.mjs --only` `typecheck`, `lint`, `check`. `parent.test.ts` has 81 tests and takes 1.7 s (limit 2 s).

under-load: packages/intake-docs/test/process.test.ts "in an endless loop, at the limit of a page; a new one reads on": 20/20 passed, max 1988 ms, median 1768 ms

No full `pnpm verify`: this review changed only files of `packages/intake-docs` and this report.

Known limits, left as they are:

- Low, for TIMPU1S04 and later readers: `partMessages` cuts lines, cells and names of any length, but not the `detail` of a notice. One of more than about 170,000 characters does not fit into a frame, and the document would be `corrupt`. `detail` holds no text of the document by the package's rules, so a reader that keeps to them never meets this.
- Low, for TIMPU1S07 and later: when the last page is given with `rest` and the reader then says `done`, the parent takes it that what waited was given. A reader that stops there without giving it loses it in silence.
