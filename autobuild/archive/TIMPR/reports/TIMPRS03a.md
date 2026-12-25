STATUS: DONE

Verify: exit 0 in 1618.8 s

The run began 2026-12-22T04:16:50Z, after the last change to any file of the step (04:14:49Z). 1,387 test files: 50,411 of 50,457 tests
passed, 0 failed, 46 skipped, none of them in this package. Copy of the result: `.tmp/timpr-verify-TIMPRS03a.json`. The run took longer than
the 1,150 to 1,370 s the brief names; this package's tests take about 5 s of it, run alone. No limit was touched, and the cause of the rest was not looked into.

## Done when

1. The five checks exit 0.
   - `node autobuild/steps/timpr-checks.mjs tests 2`: `timpr tests: 245 tests pass`
   - `... frozen`: `timpr frozen: ok`; `... surface`: `timpr surface: ok`; `... shared`: `timpr shared: ok`
   - `... bundle`: `timpr bundle: 10 packages load and run bundled`
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
2. `test/budget.test.ts`, 86 tests pass: `effectiveLimits` (each member lowered alone, 11 kinds of wrong value), every budget method at its
   limit and one over it, what is counted per table, per archive and per read, the bound of 100 notices and 200 characters, names
   (`a,a,a_2`, `__proto__`, clashes, 100,000 equal names), numbers without an exponent, long JSON integers, cuts at a surrogate pair,
   and `readSource` (`maxBytes` first, any exception becomes a code).
3. `test/archive.test.ts`, 62 tests pass.
   - Honest: all 16 fixed archives of `test/make/zip.ts` give the same bytes as `fflate` reads.
   - Lying, overlapping, encrypted and cut-off: 16 hostile makers of `test/make/zip.ts`, with the outcome of G4. The makers left out are about
     kinds, tables or workbooks (TIMPRS04, TIMPRS06).
   - Built in the test: false entry counts (0, 1, 2, 4 and 65,535 for 3), two end records, two archives in one file, zip64 fields true and false,
     data before the archive, a broken directory, broken deflate streams, strong encryption, a name in the Unicode extra field.
4. A process of its own (`test/archive-peak.ts`) unpacks a bomb of 400,000,006 bytes with `maxUnpackedBytes` 10 MB; the test allows less than 40 MB.
   Figures of the verify run, the peak (`VmHWM`) after against before:

   | The entry declares | Ends as | Bytes taken | Peak raised by |
   |---|---|---|---|
   | 400,000,006 (honest) | `unpacked_too_large` | 0 | 1 MB |
   | 10 | `corrupt` | 10 | 1 MB |
   | 10,000,000 (all the budget has) | `corrupt` | 10,000,000 | 11 MB |
   | control: 100,000,000, honest and allowed | read | 100,000,000 | 199 MB |

   The control shows that the measure sees memory that is used.

Also tried once, not in the repository: 30,000 randomly damaged archives gave only `ReadStop`, `EntryFault` or content, and no late error. A 50 MB file whose
directory holds 12 million empty extra fields was listed in 2.2 s with 94 MB more memory.

For the next steps:

- An archive whose directory cannot be read throws `EntryFault('corrupt')`, not `ReadStop`, so that a broken workbook inside a good zip is one skipped entry (F3).
- `takeTable` starts the count of rows and columns again, and `openArchive` that of entries. `takeColumns` adds to the columns of the current table.
- `Notices.add` takes the table object, not its name: call `nameTables` on the bundle, then `list()`.
- Cut names with `cutText` before `columnNames` or `nameTables`; `changed` is then the count of `header_renamed` alone.
- An allowed entry needs about twice its size while its pieces are joined (the control above).

Search (rule 14): installed packages only. `yauzl` lists the archive, decodes names and finds an entry's bytes; `node:zlib` inflates and gives the CRC-32.
Nothing was copied, no package was added, `THIRD_PARTY.md` has no new row.

Settled details: F3 does not hold for one case. An entry with PKWARE strong encryption (flag bit 6) makes its whole archive `encrypted`, also when
other entries are readable, because `yauzl` refuses to list such an archive. In `docs/DECISIONS.md`.

Deviations:

- The content is not read through `openReadStream` of `yauzl` but through our own `createInflateRaw`: `yauzl` replaces the destroy function of its stream, so a
  stopped entry keeps its zlib memory until garbage collection.
- The budget has three methods the brief does not name: `checkFile` (`maxBytes`), `checkBytes` (the declared sum, without taking it) and `startArchive`.
- A false entry count is `corrupt`, too few and too many; the brief leaves the outcome open. Over `maxEntries` real entries it is `too_many_entries`.
- `test/archive-peak.ts` is a third new file in `test/`, the script of the child process.

Skipped: none. The step has no live check.
