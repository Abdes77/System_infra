# T11FS15ab · An export slice stays within 256 MB (KL4)

## Why this step exists

`pnpm kpi:lifecycle` measured a peak of 449 and 462 MB above the start in a slice of the 2,000,000-record
export; the target is 256 MB. T11FS15a found garbage that is not collected in time, not memory the slice
needs: after a forced collection the heap is about 120 MB, no more than at the start, and with a small old
space the same slice peaks at 92 MB. The likely source is `packages/server-admin/src/lifecycle/export.ts`,
phase `tables`: an entry of up to EXPORT_ENTRY_ROWS rows is held as row objects, then as strings, one joined
string, a buffer and a second buffer in `tarEntry`. This was not profiled.

## Outcome

- **Profile first** (heap statistics, allocation sampling, or trials by halves) and say in the report what
  holds the peak.
- **The export runner needs less memory by what it does**: for example, each page becomes bytes as it is
  read and its rows are let go, the size of the entry is known from those pieces, and header, pieces and
  padding go to the writer one after another without a second whole copy; or PostgreSQL gives the lines as
  text. Smaller pages or entries are allowed when the time target still holds.
- Only if that cannot reach the target: run the slice's reading and packing where the **product** itself
  sets the limit (for example a worker thread with `resourceLimits`), so what is measured is what production
  does. Never a heap flag, a forced collection or another limit in the measuring tool.
- **Must stay true:** the archive's format, entry names, order, counts, manifest and the bytes of a row are
  the same (`docs/DECISIONS.md`, T11FS07; the contract tests); an entry never spans two slices; a slice that
  is stopped and resumed gives the same file; the snapshot, the tenant's scope (`getTenantDb`) and every
  check before the read are unchanged; nothing of a row is logged. The other callers of `jsonLines` and
  `tarEntry` keep working.
- **A test in `pnpm verify`** that pins the new way without measuring megabytes: for example the largest
  number of rows or bytes held at once, or that an entry reaches the writer in pieces, and that the bytes of
  an archive are equal to those of the old code for the same rows (big integers, binary, null, long text,
  characters outside ASCII).

## Read

- `autobuild/reports/T11FS15a.md` (finding 1), `tools/perf/lifecycle-run.ts` (KL4)
- `packages/server-admin/src/lifecycle/export.ts`, `jsonl.ts`, `tar.ts`, `writer.ts`, `ops-store.ts`, their tests

## Owns

- `packages/server-admin/src/lifecycle/**` and its tests, `autobuild/kpi.json`, `docs/KPI_LOG.md`,
  `docs/DECISIONS.md` (lines appended)

## Do not change

- `tools/**` (what is measured, the targets), other packages, migrations, contracts, `e2e/**`.

## Done when

- `pnpm kpi:lifecycle --only KL4 --gate` exits 0 **three times in a row**; the three readings, with peak
  memory and longest slice, are in the report. One miss means the repair is not finished
- `pnpm verify` exits 0 and
  `ERP_SLOW_TESTS=1 pnpm test packages/server-admin/test/lifecycle` passes
- `node tools/kpi/k3-ready.mjs` exits 0 afterwards

## Review (independent)

Opus at high, by an agent that did not see the work: the archive's bytes and counts are unchanged, no row of
another tenant can reach it, stop and resume at every point, the tool was not touched, and the new test fails
on the old code.

Rules: builder rule 14 does not apply. Choices: one line `- T11FS15ab: ...` at the end of `docs/DECISIONS.md`.

**Processes.** Never start `pnpm verify` or a test run in the background; a call that the tool moves to the
background at 600 s is waited for. Before you write the report, `ps -ef | grep -c "[v]itest"` must print 0.

**pnpm verify (owner rule of 18 December 2026).** This machine runs `pnpm verify` in about 1,700 s, over the
gate's 1,000 s limit, so the gate does not run it again: run `pnpm verify` once in the foreground after your
last code change and before the report, and give its exit code and time in the report. The gate checks that
`.tmp/verify/vitest.json` from that run passed and is newer than the step base, and runs
`pnpm typecheck && pnpm lint && pnpm check`. A test that fails is yours to fix; only the time may be over
1,000 s. A test outside this step that fails once (for example `packages/server/test/connectors/call.test.ts`,
deadlock `40P01`, a known flake of `autobuild/FINDINGS.md`): run verify again once and say so in the report.
**The reviewer too:** after its last fix, and even with no fix, the reviewer runs `pnpm verify` once in the
foreground, because the gate reads `.tmp/verify/vitest.json` and needs it newer than the builder's commit.
