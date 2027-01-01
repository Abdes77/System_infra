STATUS: DONE

# TIMPCS09 · Acceptance and documents

No code, test, template or tool changed. All five commands ended as the brief describes, and the documents are written. The whole `pnpm verify` is GitHub's run on this step's commit; none was started here.

Verify: github

## Done when

**The five commands** (`origin/main` fetched at `07ecfa14fa`, which is also the merge base; the clone is not shallow):

1. `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`: exit 0. `pass 27.2 s check:selftest`, `pass 11.6 s frozen:reviewed`, `pass 0 s e2e-gate:reviewed`.
2. `pnpm kpi:k1 --gate`, after `prune-test-tenants.mjs --all` (38 deleted) and `vacuum analyze`: exit 0. `K1: 0 leaks (5090 cases, 0 failed; tenant tables covered 169 of 169; tenant procedures covered 380 of 380; tenant jobs covered 85 of 85)`.
3. `pnpm kpi:k2 --gate`, after pruning again (329 deleted) and `vacuum analyze`: exit 0. `K2: 100% (26699 of 26699 matrix cases pass, 0 fail ...)`.
4. `pnpm test --reporter=default packages/server/test/intake/setup.test.ts packages/server/test/intake/setup-back.test.ts`: exit 0. `Test Files 2 passed (2)`, `Tests 44 passed (44)`.
5. `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`: printed nothing, exit 0.

**Checks** (run after the documents):

- `node tools/checks/kpi-log.mjs KIMP44`: `kpi-log ok: row for KIMP44`, exit 0.
- `node tools/checks/findings.mjs --report`: `findings ok: docs/BUILD_REPORT.md tells what docs/security/findings.json says`, exit 0.
- `pnpm check`: exit 0, `selftest ok: 350 fixtures of 51 checks`.

**The report says `Verify: github`:** above.

**Both sections exist:** `docs/ARCHITECTURE.md`, "The set-up of an import project (track TIMPC)" (56 lines, last section), and `docs/BUILD_REPORT.md`, "Final build, track TIMPC" (last section). Counted in the former: `intake.setup.ops` 1, `revision` 6, `setTemplateSetup` 1, `not_published` 2, `undo` 4, `KIMP44` 1.

Also written: three rows in `docs/KPI_LOG.md` (K1, K2, KIMP44) and the `TIMPCS09` lines at the end of "Final build, track TIMPC" in `docs/DECISIONS.md` (P2 to P5, P9, P11, P12, P24, P25 and the differences).

**The labels named:** below.

## KIMP44:

`KIMP44: 3 types, 10 fields, 13 options, 17 cuts, 0 open, 0 doubled`. Target met: published and settled, nothing open, nothing doubled after a second round.

## Deploy:

One additive migration, tenant `packages/db/migrations/tenant/4010_intake_setup.sql`. No online step, no new variable, no start-up check. `.env.example` is as in `main`. The client's API entry registers the CRM template's set-up hints at load (a broken file is logged and left out; the start does not stop).

## Deleted files:

None: command 5 printed nothing.

## Screens owed:

No block of `@erp/blocks` reads an `intake.setup` procedure today. `list` is bound to a record type and `button` has only a label and a style, so each screen needs a setting on an existing block first (blocks first), not a new hand-built page.

1. **What your workspace lacks.** Procedures: `intake.setup.get`, `.propose`, `.save`, `.ops`, then `builder.draftApply`, `builder.publish`, `builder.draftDiscard` and `intake.setup.settle`. Blocks: `list` for the items grouped by record type, with a new setting for a source that is not a record type; `form` for one item (create, use an existing one, leave out, names of open options, the look); `text` for what needs another right, `more`, `passedOver` and publishing issues in plain words; `button` with a new action setting for the one button that applies, publishes and settles.
2. **Take the set-up back.** Procedures: `intake.setup.get` (`undo`), `builder.rollback` with `toVersion` and `expectedVersion`, `intake.setup.revert`. Blocks: `button` with that action setting, shown only when `undo.possible`, and `text` with the reason otherwise. Call `get` again after every call.
3. **Pages for a new record type.** Procedures: `intake.setup.get` (the items of kind `type` that were made) and `builder.draftApply` with `builder.publish` for the pages. After publishing, offer the builder's own "make pages"; no new block, a `button` or link that opens it.

## For the chain session:

- **Other tracks:** the section "Clash with other tracks" of `autobuild/reports/TIMPC.fable-review.md`, as repeated with its additions in `autobuild/reports/TIMPCS08.md`, still holds (TIMPS2 must write `counts.undo.kept` as the total of the load's ledger; TIMPSC's `savePlan` needs a merge by hand; the line `deleteRows(tx, 'intake_setup', …)` must survive TIMPS's `sweepRemoved`).
- **Renamed tests** (`tools/test/count-baseline.json` not touched): in `sweep.test.ts` and `tenant-tables.test.ts` (see `TIMPCS02.md`), and in `intake/setup-ops.test.ts` (see `TIMPCS08.md`). None in this step.
- **No green whole run was known when this was written.** The one TIMPCS08's review reports stopped at `packages/server-admin/test/lifecycle/archive.test.ts`, which takes the real date (another track's test).
- `pnpm test packages/server/test/intake/` takes about 700 to 800 s where the gates of this track gave it 900 s.
- Open from `TIMPCS07b.review.md`: ids in columns of persons are not held back as unnamed options.

## Rule 14:

Nothing looked for: this step writes documents only.

Deviations:
- Command 4 was run with `--reporter=default`, else vitest's short reporter hides the `KIMP44:` line.
- In TIMPCB's section of `docs/ARCHITECTURE.md` I rewrote "Left to TIMPC and the builder" and the sentence with "nothing calls it yet", as the brief allows.
- `docs/acceptance/suites.json` and `autobuild/kpi.json` were written by the commands themselves. `autobuild/state.json` was changed before this step began and is not mine.

Skipped: none. No live call belongs to this step.
