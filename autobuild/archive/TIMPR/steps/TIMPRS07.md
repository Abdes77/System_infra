# TIMPRS07: Limits and errors

## Gate

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The full
`pnpm verify` takes 1,150 to 1,370 s, more than one shell call may last (600 s), so you run it once and last, like this:

    pg_ctlcluster 16 main start; mkdir -p .tmp; (pnpm verify > .tmp/timpr-verify.log 2>&1; echo "exit $?" >> .tmp/timpr-verify.log) &
    timeout 540 sh -c 'until tail -1 .tmp/timpr-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0
    cp .tmp/verify/vitest.json .tmp/timpr-verify-TIMPRS07.json    # only after "exit 0"

Start no other `tools/verify.mjs` or `pnpm verify` while it runs (it empties `.tmp/verify`), and change no file outside `docs/` and your report after
it began, else run it again: the gate compares the times. A later attempt needs a run of its own. Report line: `Verify: exit 0 in <s> s`.
Never raise a limit, add a skip, retry, `only`, `todo`, `fails`, nor remove or loosen a test (`docs/HOWTO.md`, "Keep `pnpm verify` under its limit").

## Outcome

Every member of `ReadLimits` is proven to stop a read before the memory it protects is used, nothing throws, and `pnpm test packages/intake-files` measures and prints KIMP10.

## Read

- `autobuild/SPEC.md` Q40.28 to Q40.30 and KPIs; `docs/design/part-40.md` 14.2; `autobuild/steps/TIMPR-DETAILS.md` G; all of `packages/intake-files/src/`
- `autobuild/steps/timpr-checks.mjs` (`figures`: what is read); `packages/server-admin/test/gate/entry.test.ts` (`SPAWN_TIMEOUT`: how a test that starts processes names its limit)

## Owns

`packages/intake-files/src/**`; new tests and `test/damage/` in `packages/intake-files/test/`.

## Do not change

- **Frozen, for the builder and the reviewer** (the check `frozen` compares with the commit of TIMPRS02b): `test/fixtures/`, `test/cases/`, `test/make/`,
  `test/make-fixtures.ts`, `test/fixtures.test.ts`, `autobuild/steps/timpr-checks.mjs`. If a case contradicts the design or `TIMPR-DETAILS.md`, change nothing there: finish everything
  else, then write `STATUS: BLOCKED` with the case id, what it expects, and the line it contradicts. The section "Accepted deviations" of `TIMPR-DETAILS.md` is no such contradiction.
- Never: `packages/intake` (another track builds it), `tools/`, `vitest.config.ts`, `package.json` at the
  root, any other package or app, `autobuild/` except your report. In the lists other chains also change
  (`pnpm-workspace.yaml`, `tools/checks/layout.mjs`, `tools/checks/pins.mjs`, `.dependency-cruiser.cjs`) lines are only added.
- Rule 14 of `autobuild/RULES.md`: use what exists. A package reads the format; we write only what no
  allowed package does. Nothing is copied or adapted from the projects `CLAUDE.md` forbids; a file or
  passage copied from anywhere else gets its `THIRD_PARTY.md` row, and its licence is one `CLAUDE.md` allows.

## How the 5 s and 512 MB are measured

- `test/damage/worker.ts` runs in **its own process**, plain `node --max-old-space-size=448 worker.ts <seed> <from> <to>`: the heap cap makes a runaway heap die instead of eating the machine. The cap does not cover `ArrayBuffer`s, so
  the worker also reports its peak resident memory (`process.resourceUsage().maxRSS`) after every file. A `ulimit -v` cap does not work with Node; do not use one.
- For each file the worker writes `start <n>` with a synchronous write, reads, then writes the time, the outcome (bundle or code) or the exception, and the peak. The parent kills it (`SIGKILL`) when a file has run for 5 s, since a
  synchronous loop cannot stop itself, records the file as over 5 s, and starts a new worker at the next file. A worker that dies counts as over 512 MB (heap) or as an exception, by its exit.
- Peak memory only ever rises in a process that reads many files. A file at which it passes 512 MB is measured alone in a fresh process and **that** reading counts; this is not a retry, say so in the code.
  A run over 5 s is never run again.
- `ok: true` results are checked too: 14.1 holds, the limits hold.
- The fixed and hostile cases, `heavy` included, run through the same worker. Each hostile case has frozen ceilings `maxMs` and `maxPeakMb` (default 5,000 and 512); one with a lower memory ceiling is measured alone. A reader that takes 1.5 GB and then answers the right code **fails**. The `heavy` inputs are
  written to `.tmp/` by a process of their own, one after another, and each read alone; they must take under 2 s on a quiet machine, so that 5 s holds beside a full verify.
- A failing file is named by seed and number and can be run alone: `node test/damage/worker.ts <seed> <n> <n+1>`.

## The damage

2,000 copies of the committed fixed files, 400 per format (csv, xlsx, vcard, json, zip), seeded by an own small generator (no package): bytes flipped (1 to 32), cut (at the end, or a piece out of the
middle), a piece repeated; one to three of them per copy. For xlsx and zip, half of the copies damage the **unpacked** content and pack it again, else the CRC check hides the XML reader from every copy.

## Where it runs

In `test/kimp10.test.ts`, inside `pnpm test packages/intake-files` and so inside `pnpm verify`. No `*.slow.test.ts`, no vitest setting, no smaller number. It must be cheap by its input: fixtures under 20 kB, at most two workers at once. A test that starts processes may carry a
**named** limit like `SPAWN_TIMEOUT` with its reason; that is not the longer timeout the rules forbid, which is one put on a slow test to get it through.
The whole package suite ends within 30 s alone on this machine; put the measured time, and what the full `pnpm verify` took before and after, in the report. A slow case is
repaired in the reader or in how often a process starts.
Do not time normal reads with tight clocks.

It asserts the targets, prints three lines with `console.log` and writes the same figures to `.tmp/timpr-kimp10.json`:

    KIMP10 fixed: <n> of <n>
    KIMP10 hostile: <n> of <n>, <n> over their time, <n> over their memory
    KIMP10 damaged: <n> files, <n> exceptions, <n> over 5 s, <n> over 512 MB (slowest <n> ms, peak <n> MB)
    {"fixed":{"total","passed"},"hostile":{"total","passed","overTime","overMemory"},"damaged":{"files","exceptions","overTime","overMemory","slowestMs","peakMb"}}

In a Claude session vitest's default choice of reporter drops the lines of passing tests: run `pnpm test packages/intake-files --reporter=default` to see them. The gate reads the file.

## Limits before memory

`limits.test.ts` calls `describeCases('limits')`. Besides that, for each member and each format that can pass it, prove the order: the memory held when the read stops is bounded by the limit, not by the file (measure in a
child process: a 400 MB bomb with `maxUnpackedBytes` 10 MB must not raise the peak by more than a few tens of MB; the same for the bomb inside a workbook inside a zip, for `<row r="3000000">`, and for the padding bomb).

**Costs the earlier reviews left open** (`autobuild/reports/TIMPRS04.review.md`, `TIMPRS05.review.md`, `TIMPRS06.review.md` "Left open", `TIMPRS04.md` "For the next steps"): build G8, G9 and G11 of `TIMPR-DETAILS.md`, each with a test at the number and one above it (made in the test, not
committed as a file) and a reading of the file that showed the cost, before and after. Copy the three rules to `docs/DECISIONS.md`. G10 is measured only.

This track's own lines for `vcf` and `@types/vcf` (`pnpm-workspace.yaml`, `tools/checks/pins.mjs`) are unused since TIMPRS05: if nothing imports them, take exactly those lines out and run `pnpm install`. No other line of a shared list is removed.

**Near-limit valid files** are measured, not gated: a workbook of 250,000 by 20 cells (the plan measured 627 MB and 7 s with the bare package; the 512 MB and 5 s of KIMP10 are for damaged and hostile files, not for this one), a CSV of 50 MB, a JSON of 50 MB. The design's defaults do not change. Write a
`Near-limit reads:` list (format, size, seconds, peak MB) for TIMPRS09 and the chain session.

## Done when

- `node autobuild/steps/timpr-checks.mjs tests 7`, `frozen`, `surface`, `bundle` and `shared` exit 0.
- An exception in a reader or package becomes a `ReadErrorCode`, never a rejected promise, also for a wrong argument type inside `limits` or `fileName`; no unhandled rejection or late stream error after `readSource` ended.
- The harness itself is tested: a stand-in reader that loops, one that holds 600 MB (outside the heap too), one that answers rightly but over a case's ceiling, and one that throws are each counted as what they are.
- Each repair of a reader made here has an own test with the damaged input that showed it.

## Out of scope

Changing a default limit. Running reads in a child process in production (TIMPS decides).
