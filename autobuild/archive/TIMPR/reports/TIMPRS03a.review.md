# Review of TIMPRS03a: The budget and the safe archive reader

Two problems found, both fixed with a test. **`pnpm verify` did not pass after these changes: 3 runs, exit 1 each**, always on one
test of `packages/server` that this step does not touch (see "Verify"). Every check of the step's own gate passes.

## Problems found and fixed

1. **Medium: names full of `\` used about 16 times the size of the file in memory.** `openArchive` left turning `\` into `/` to `yauzl`, whose
   `replace` gives a text that holds about 32 bytes for each character as long as the name lives. An archive of 51 MB (within `maxBytes`,
   390 entries, within `maxEntries`) with names of 65,500 backslashes held 826 MB of heap after a full collection and ended a
   process with a heap of 256 MB. No limit saw it, since names are not counted.
   Changed: `nameOf` in `src/archive.ts` takes the name from `yauzl` without the replacement and does it with `split` and `join`. The names are the same.
   The same file now holds 9 MB and raises the peak by 9 MB (heap of 128 MB), where it was 771 MB.
   Test: `lists 13 MB of names, all backslashes, in a heap of 128 MB` (a child process); it failed before the fix.
2. **Low: a look at a stored entry took the whole entry from the budget.** `unpack(entry, 4100)` of a stored entry of 1.1 MB took 1.1 MB; a packed
   one takes one piece. Stored pictures that are only looked at would use up what a workbook beside them needs, and refuse
   an honest file as `unpacked_too_large` under a lowered `maxUnpackedBytes`.
   Changed: a look at a stored entry takes at most `upTo`; the rest is taken when the entry is unpacked whole.
   Test: `takes for a look at a stored entry only what was looked at`.

One `describe` title in `test/archive.test.ts` was widened to name the new test. No test was removed or loosened. No frozen contract file and no
frozen file of the step was changed.

## Checked, no change needed

- `limits.ts`, `names.ts`, `cells.ts`, `notices.ts` and `read.ts` against A2, A3, A6, A7, A8, G1 to G5 and G7.
- `archive.ts` against the code of `yauzl` 3.4.0: where its errors go, listing past the declared count, zip64 fields, overlap, the declared
  sum, stopping a stream. Two whole unpacks and a look at one entry at the same time take its bytes once.
- The tests assert outcomes, use the frozen makers, and the memory test has a control. Rule 14: nothing copied, no package added.
- The figures of the bomb of 400 MB in the last run: raised by 0, 4 and 11 MB; the control of 100 MB by 198 MB.

## Verify

- `node autobuild/steps/timpr-checks.mjs tests 2` (247 tests pass), `frozen`, `surface`, `bundle`, `shared`: exit 0 each.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm verify`, three full runs on the same final code; all 247 tests of this package passed in the last one:

  | Run | Test phase | Failed |
  |---|---|---|
  | 1 | 1,635 s | `packages/server/test/isolation/print.test.ts`, "T10A case 8 ... print.render": 5,006 ms, limit 5,000 ms |
  | 2 | 1,704 s | the same test (5,006 ms), and the `beforeAll` of `runSuite` in `tools/kpi/test/kpi.test.ts` (over 10,000 ms) |
  | 3 | 1,636 s | the same test (5,009 ms) |

- Why this is taken to be the speed of the machine and not this step: no other package imports `@erp/intake-files`; in run 3 the print test ended
  more than ten minutes before this package's archive tests began; it took 4,643 ms in the builder's passing run, and 3.7 to 3.9 s alone,
  where it passed all six times. `kpi.test.ts` passed alone. `docs/BUILD_REPORT.md` (T10D) and `autobuild/CHAIN_C.md`
  (21 December) record the same timeout. Not tried: a full run today without the review's changes.
- The print test was not repaired: the brief forbids other packages, and `docs/HOWTO.md` forbids raising the limit. It needs a repair by whoever owns it, or
  full runs on this machine will go on failing.
- `.tmp/timpr-verify-TIMPRS03a.json` is still the builder's run, from before these changes. It was not replaced, since no run since then ended with exit 0.

Before run 3 the local database `erp_test` was vacuumed (no rows removed); it made no difference. The local PostgreSQL was started for the runs and is left running.

## For the next steps

- Do not use `replace` or `replaceAll` on a long text from a file where every match becomes one character: the result may hold 32 bytes for each character.
  This matters for cells and names in TIMPRS03b, S04 and S06.
