# Review of TIMPRS07 (limits and errors)

Verify: exit 0 in 1075.9 s

No fault found in the readers (`src/`). Four faults found and fixed in what measures KIMP10. Two of them let a fault be counted as a good read. With them fixed, the figures of KIMP10 are still at target.

## Fixed

All in `packages/intake-files/test/`.

1. **Serious (a false pass): a read that was killed or died when it was read alone counted as good.** `damage/measure.ts` reads a file once more by itself when a shared process passes the file's memory ceiling.
   Of that second read it kept only the numbers. A killed read reports exactly the kill time and one that died of a full heap exactly 512 MB, and neither is above its ceiling. A wrong answer of the second read was dropped too. Now what the second read was counted as is kept.
   Test: the stand-ins "loops when it is read alone" and "fills the heap when it is read alone". Both were judged good before the change.
2. **Serious (a false pass): an error thrown after the last read of a process was lost.** `damage/worker.ts` gave it the number behind the last file, which nobody looks up. This concerned every `heavy` case and every file read alone, since those have a process of their own.
   Test: the stand-in "throws a while after it answered", judged good before the change.
3. **Minor: output still on its way when a worker is killed** could put the blame on the next file, or end the whole measuring with a wrong message. It is ignored now. Found by reading; it depends on timing at the kill, so it has no test of its own.
4. **Minor: a worker's line with a U+2028 or a carriage return in it was not understood**, so that read was missing from the count (the total of 2,000 would have failed, without a reason). No test of its own.

The stand-ins are now measured by two processes at a time, the number the brief allows, to pay for the four that were added.

## Checked, no change needed

- G8, G9 and G11 against `TIMPR-DETAILS.md`: fixed numbers, over the whole read, exactly at the number allowed, not lowered by `limits`. An entry of a zip is scanned once, and a sheet is read once, so nothing is counted twice.
- The numbers that stand for keys: no clash among 150,000 keys of each of four regular forms, in five processes with different random factors.
- Wrong argument types, and the order "limit before memory" of the 33 files. The changed tests: the bound in `text-peak.test.ts` became lower, and the million keys have a test of their own.
- The damaged copies: 400 are damaged inside an archive (half of xlsx and zip). Of the 1,600 others, two equal their fixed file (`json/no-name.bin`).
- The removal of `vcf`; no frozen file changed; nothing copied; `docs/DECISIONS.md` agrees with the code.
- The deviation "cases with a low ceiling share a process" is sound: a peak never falls, so it can only count too much.

## Commands

- `node autobuild/steps/timpr-checks.mjs` with `tests 7`, `frozen`, `surface`, `bundle`, `shared`: each exit 0. `tests 7`: 1009 tests pass; fixed 144 of 144, hostile 200 of 200, damaged 2000, slowest 32 ms, peak 118 MB.
- `pnpm verify`, one full run after the last change: exit 0, 63,261 tests passed, 48 skipped.
- Package suite alone: 27.3 to 29.6 s in four runs after the additions. The limit is 30 s, so TIMPRS08 has almost no room for a slow test.

## Left open

- As the step report says: 120 million elements other than `<c>` and `<row>` (0.5 MB of file) keep a read busy for 7.0 s (its figure, not measured again). That is over the 5 s KIMP10 asks of hostile files, but no case holds such a file and no settled rule counts them. It needs a number in `TIMPR-DETAILS.md`; none was made up here.
- G8 counts the cells of the header, so a header and 250,000 full rows of 20 cells are refused. That is the rule to the letter.

Frozen contract files changed: none.
