# TIMPU1S11 review

All 41 attacks end as expected. Two of the step's six repairs were incomplete; both are finished now, each with cases. No frozen contract file, no made-up document and no expected result was changed, by the step or by me.

## Found and repaired

1. **Medium: a cut-off PNG of greys was still read as a good picture** (`src/pictures/picture.ts`). The step made a PNG without all its pixels `corrupt`, judged by its last row. In a PNG of greys (1, 8 and 16 bits tried), which is what a scanner often writes, the canvas shows the missing rows as black and not as see-through, so one with a fifth of its rows missing was read.
   - Now the data of such a picture is always unpacked and counted.
   - The count also ignored that each row ends with a whole byte: a picture 9 pixels wide with one bit a pixel passed with a fifth of its rows missing. Now it counts whole bytes.
   - Cases: "so is a PNG of greys, whose missing rows would be black".
2. **Medium: a mailbox behind a byte order mark, a blank line or in UTF-16 was read as one e-mail** (`src/kind.ts`). `isMailbox` looked at byte 0 only, while the reader of e-mails looks past all three. The second message came as text of the first: its headers and its source, so with HTML also what is hidden in it. Now it is `unknown_format`, as without them. Three cases beside "a mailbox".
3. **Low: the pattern for the line of a mailbox** went through a line again for each time (`10:00`) in it: 0.8 s for one line of 64 kB, 1.7 s for a file of 25 MB. Now 6 ms and 0.1 s. No case, because a test may not assert a time.
4. **Low: the proof of the trap covered `dns.lookup` only.** `test/fixtures/goes-out.ts` now also connects and sends a packet, and the test expects all three calls by name.
5. **Low: "`time` after the third" slow page was not asserted**, only that `time` came in a later call. Now the test expects exactly three processes.

`docs/DECISIONS.md` has one line for 1 and 2.

## Checked without a finding

- **All attacks once more at the shipped limits** (5,000 ms, 512 MB), one after another: the same answers, those with 300 MB in the test included. The four slow pages end as `time` in one call there, after three processes in 8.5 s, as they should.
- **Word, HTML and styles against the code before the step**: 1,308 random files gave the same results. They were 608 Word files (merged, wide, deleted, hidden and nested cells, tables longer than a piece, shared and missing headers), 300 long HTML texts with special characters where they are cut, and 400 pages of odd style values. The script is not kept.
- A see-through PNG of 49 million pixels, which is now unpacked twice, takes 0.8 s and 430 MB.
- Every attack the brief names is there, and every member of `DocLimits`. The deviations in the step's report are described as they are.

## Seen and left

- An e-mail whose lines end with CR alone is `empty`: `kindOf` takes it for an e-mail and the parser finds no lines in it. The step did not cause this. For TIMPU1S11B or S12.

## Commands

- `guard`: exit 0.
- `tests`: exit 0, `Test time: 51.9 s of 100 s for 20 files`, wall time 41.6 s. 1,073 tests, none skipped.
- `verify.mjs --only typecheck`, `lint`, `check`: exit 0 each.
- The full `pnpm verify` was not run: only `packages/intake-docs` and `docs/` changed (gate note).
- `hostile.test.ts` and `limits.test.ts` took about 14.4 s together in the wall-time run (12.4 + 2.0), 18 s allowed.
- No reading process is left.

KIMP32 attacks: 41 of 41 built attacks end as expected; 0 exceptions; slowest page read 2615 ms; peak 403 MB; host held at most 15 ms

Script change: the diff of d1e6fe982 in `timpu1-checks.mjs` is only the flag `--maxWorkers=1` and the printed wall time; the limit is still 100 s; the package has 1,073 tests, not fewer than 1,014.
