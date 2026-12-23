No changes needed.

## What was checked

- **The gate** (`extract-gate.ts`): the setting is read before anything else of the run; at `off` there is no model call, no counted request and
  no usage row. The mark holds the page row, so a superseded page or one that is gone writes nothing and ends quietly. A run cut off writes nothing.
  The registered job is the only production caller of `runKnowledgeExtract`, so no path goes round the gate.
- **The source** (`crawl-job.ts`): `ai_off` only when a run ends `ready`; the two failing ends keep their own code; `requestCrawl` and the next
  finished reading clear it. No code in the repository treats a filled `last_error_code` as a failure.
- **`extract.ts`**: known facts are public only; the internal quotes are read inside the change, by tenant and source, archived ones too;
  only public facts outrank; the same content as any active fact is still not stored twice. `verifyFacts` lets no quote under three words through,
  so an empty comparable quote cannot match everything. `git diff --numstat` against the step's base: 22 added, 7 removed; `model.ts` unchanged.
- **Security**: every query is by tenant; audit rows hold hashes, codes and counts only.
- **Honest tests**: six rules were broken one at a time (known facts, outranking, internal quotes, the source condition of the quotes, the quiet
  end, the code on the source). Each time at least one of the 15 new cases failed. The files were restored from copies; the working tree is as committed.
- No frozen contract file, no copied file, no stub.

## Commands run

- `pnpm test packages/server/test/knowledge packages/server/test/isolation`: 60 files, 2883 tests passed, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok each.
- The full `pnpm verify` was not run again, because no code changed (TWS5-common.md); the builder's report has `Verify: exit 0 in 1883 s`.

## Notes, not defects of this step

- The source's code is decided when the reading ends, as the brief says. When the setting is changed between that moment and the page runs, the code
  on the source and the codes on the pages can differ until the next reading.
- `docs/ARCHITECTURE.md` (line 6607: "`last_error_code` holds crawl codes only") and `docs/RUNBOOK.md` (line 1846: "Crawl codes are on the source")
  do not know `ai_off` on a source yet. For the track's documentation step (TWS5S16).
