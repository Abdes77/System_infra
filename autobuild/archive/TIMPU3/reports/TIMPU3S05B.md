STATUS: DONE

# TIMPU3S05B · The command, the sizes, KIMP34

The draft that lay in the working tree was read against the brief, run and checked. The code needed no repair; two of its lines in
docs/DECISIONS.md were reworded. Every figure below was measured in this session.

## Done when

### Every check of this step passes, and `pnpm verify` exits 0

The checks of the step in autobuild/plan.json, exit 0 each, on the final code:

- KPI gate (`node tools/kpi/intake-extract.mjs --print --gate` through the check's script): exit 0, lines below
- vitest over tools/kpi/test/intake-extract.test.ts, intake-extract-sizes.test.ts, intake-extract-picture-sizes.test.ts and cli.test.ts:
  `64 tests passed`
- `pnpm ai:eval --task intake.extract` (stand-in): `quality: 64/64`, `permission: 7/7`, `injection: 30/30`, `canary: 10/10`
- the sizes command with `--live` and no key: exit 2, one line (`--live needs ANTHROPIC_API_KEY and AI_MODEL; nothing was run`)
- types of the test files (cli.ts has no more errors than the 4 of before); the document reader is not loaded; `pnpm typecheck`,
  `pnpm lint`, `pnpm check`; the lines in docs/DECISIONS.md; the log of the full verify
- the three checks that read this report were not run: it is written last

Full verify: `pnpm verify` on all CPUs, one run, nothing beside it, log `.tmp/timpu3s05b-verify.log`:
`Test Files 3771 passed | 42 skipped (3813)`, `Tests 172757 passed | 92 skipped (172849)`, `verify: ok in 5507.2 s`, `exit 0`.

Verify: exit 0

### The report has the parts asked for

KIMP34: not live (no model key). The line of the command: `KIMP34: not live: no model key; quality with a real model is not
measured; not measured`. It is made only from a live report (`--report`), from `reading.pictures.target`. 7 tests titled `KIMP34:`.

KIMP33: not live, as before. KIMP33I: 0 of 438 invented values count as through, target met.

KIMP35: 100 % (38 of 38 cases pass; at least 38 required; 9 cases wait for a live run), target met. `GUARD_MIN` is 38: 24 guard cases
of text and 14 of pictures that are not live-only.

Sizes: not live. `bandRows` stays 896 (docs/DECISIONS.md). The stand-in run of intake-extract-picture-sizes.ts only proves that the
command works; its seconds mean nothing and it chooses no size:

| Bands | Turns | Tokens | Rows right (half `tune`) | Error |
| ---: | ---: | ---: | ---: | ---: |
| 896 | 52 | 106,046 | 138 of 142 | 0.007 |
| 448 | 76 | 127,541 | 136 of 142 | 0.023 |

What was built:
- cli.ts: the picture cases run after the text cases, also with `--live`; `reading.pictures` is there only when a picture case ran, and
  every member `reading` had before is computed from the text runs alone.
- intake-extract-picture-sizes.ts and its test (6 tests titled `sizes:`).
- tools/kpi/intake-extract.mjs: both suites in one call, KIMP34, `GUARD_MIN`, the detail of KIMP35.
- cli.test.ts: two tests added (two picture cases and one text case; a picture reading that threw), and `afterAll(endReader)`.

Tests corrected: four assertions or helpers of `tools/kpi/test/intake-extract.test.ts`, the ones the brief names:
1. `toContain("TIMPU3's")` now looks for `every value from a picture is marked as not checked`: the old sentence was true only until
   this track.
2. `guards()` makes `GUARD_MIN - 9` injection cases, so `22 of 22` reads `38 of 38`, `95.45` reads `97.37` and `95.65` reads `97.44`:
   the guard cases now count the pictures. One failed case and one case too few still miss the target.
3. `expect(seen).toEqual([[EXTRACT_SUITE]])` is now the exact list of both files: the command runs both.
4. The rows that `--step` writes are 4 instead of 3, with a line for KIMP34: there is one reading more.

No line of another existing test was changed or removed.

Risk:
- Nothing was measured with a real model: KIMP34 and the band size stay open until the live run of TIMPU3S07.
- A live run fails scan-03 and scan-11 whatever the model does until the band overlap is raised (another track's commit): our loss, not
  the model's. It lowers KIMP34, since scan-11 is in the half `read`.
- A misread value counts as invented, so the mark of 0.5 % is strict for a live model.
- The figures of a report row (runs, share passed, tokens, price, seconds) now include the picture cases, so they do not compare with
  rows of earlier reports of this task.

Deviations: none beyond the lines in docs/DECISIONS.md (no size is changed; `GUARD_MIN` is 38; a report with too few picture documents
gives KIMP34 no value and is not refused).

Skipped: the live run (needs a key; it belongs to TIMPU3S07).

Verify notes: one run, not cut off, no failed test. It took 5507 s, more than the 55 to 65 minutes expected here.

Time notes: none.

Existing code (rule 14): the step is made for this product; nothing was searched for, copied or added as a dependency.
