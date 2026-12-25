STATUS: DONE

# TADB flake: the "too large" cases of `packages/ads-wire-microsoft`

## Cause

Each case packed 65 MiB of zeros with fflate (JavaScript) inside its own 5 s limit, then unpacked 64 MiB of it. The packing is preparation and took more than half of the case; three cases of `report-file.test.ts` and one of `places-file.test.ts` did it.

Phases in plain Node on this machine (4 CPUs), one run each; the ranges cover two or three runs:

| Phase | alone | 12 busy loops |
|---|---|---|
| fflate `zipSync` / `gzipSync` of 65 MiB (in the test) | 0.9 to 1.2 s | 2.4 to 5.3 s |
| Node's zlib, the same bytes | 0.14 to 0.17 s | 0.58 to 0.75 s |
| allocating the 65 MiB | 0 ms | 0 ms |
| fflate unpacking up to the limit (product) | 0.28 to 0.37 s | 1.1 to 1.2 s |
| the CRC over those 64 MiB (product) | 0.46 to 0.48 s | 1.8 s |
| reading the CSV | not reached: the answer is `too_large` before it | |

The product code is not the cause and `src` is unchanged. It must unpack 64 MiB before it may say "too large", because a claimed size is never believed. The CRC of a file that ends as too large is wasted work, about half of the unpacking; leaving it until the end would save it, but the repair does not need it.

## Change

- `report-file.test.ts`: the zip and the GZip of 65 MiB are made once in the `describe`, before the cases, and packed by `node:zlib`. fflate's `Zip` still writes the container around it.
- `places-file.test.ts`: the same for its one input.
- `docs/DECISIONS.md`: one line, prefix "TADB flake:".

No limit, case, assertion, skip or retry was touched; the two files hold 143 cases before and after. The zip is now of the kind with its sizes behind the file. The size the zip claims is still true, and the zip that lies about its size stays in `hardening.test.ts`.

The preparation stands in the `describe` body, as in `hardening.test.ts`, and not in a `beforeAll`: there no time limit applies to it, and it takes about 0.3 s alone.

Siblings: `test/unpack.test.ts` does not exist. `hardening.test.ts` ("stops soon after 64 MiB", zip and GZip) already packs once outside its cases, still with fflate; the cases only unpack. It is unchanged. Its packing costs the file about 2 s, outside every limit.

## Times

The three files (`report-file`, `places-file`, `hardening`) in one vitest run, median / slowest in ms:

| Case | alone, before (3 runs) | alone, after (3) | 4 loops, before (10) | 4 loops, after (12) | 16 loops, before (5) | 16 loops, after (5) |
|---|---|---|---|---|---|---|
| report: left while unpacking, zip | 1661 / 1809 | 775 / 822 | 3506 / 3699 | 1248 / 1779 | 9498 / 11079 | 3807 / 4022 |
| report: left while unpacking, GZip | 1459 / 1531 | 662 / 686 | 2436 / 2991 | 870 / 1276 | 8660 / 9452 | 2821 / 3090 |
| report: stops far before the end | 653 / 807 | 14 / 15 | 1415 / 1563 | 21 / 38 | 4374 / 5090 | 58 / 64 |
| places: too large, packed or not | 1586 / 1636 | 716 / 732 | 3233 / 4002 | 1324 / 1624 | 10313 / 10892 | 3314 / 3421 |
| runs green | 3/3 | 3/3 | 10/10 | 12/12 | 0/5 | 5/5 |

- With 4 busy loops the old tests stayed green here (slowest 4.0 s), so the red was reproduced with 16 loops.
- After the change the slowest case of all three files with 4 loops took 1.8 s.
- With 16 loops the slowest case after the change was 4.6 s, in `hardening.test.ts` ("6. personal data and tokens stand in no thrown message..."). That is another cause (many inputs, no large file) and was left alone; it could pass 5 s on a machine busier than that.
- A first version kept the packing by Node inside the places case; it was still red in 3 of 5 runs with 16 loops (slowest 5.8 s), so the packing moved out of the case.

## Planted faults

Each was planted in `src`, run against the old and the new tests, and taken out again. The same cases turned red with both.

| Fault | Red |
|---|---|
| limit taken out of the unpacking | the four cases of "a file that grows too large" |
| all unpacked before the limit is looked at | "stops far before the end of a much larger one" |
| one byte more allowed, packed | "has exactly the limit, or one byte more" |
| pieces of 64 KiB instead of 4 KiB | "is left while unpacking", zip and GZip |
| places: no limit for a file that is not packed | "that is too large says so, packed or not" |
| places: one byte more, not packed | the same case |
| places: one byte more, packed only | the same case |
| none (control) | none |

With the limit taken out, `unzipSingle` gave the whole 65 MiB back, so the size and the sum in the new zip are right.

## Done when

- At least 10 runs with 4 busy processes, all green: 12/12, slowest case 1.8 s (table above).
- `pnpm test packages/ads-wire-microsoft`: exit 0.
- `node tools/verify.mjs --only typecheck`: exit 0. `--only lint`: exit 0. `--only check`: exit 0. Output in `.tmp/tadb-*.log`.
- No busy loop is left (`pgrep -f 'for\(;;\)'` finds none).

The full `pnpm verify` was not run; the brief asks for the three phases and this package.

Deviations: none.

Skipped: none.

Reuse (rule 14): no search needed; `node:zlib` is part of Node and fflate was already there.
