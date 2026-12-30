# TUP5S09c · The restore rehearsal knows the table the export leaves out

## Gate note

The gate does not run `pnpm verify`; TUP5S09a, the next step, runs it whole on the same source. You do not run it either. `pg_ctlcluster 16 main start` first. No two commands that create or rebuild databases at the same moment. No process you started runs when you finish.

## Outcome

`pnpm rehearse:restore` passes again. It fails now with "manifest matches the live counts ... tenant.personal_users undefined against 0" (finding TUP5-F7): the company's export leaves `personal_users` out on purpose (`UNEXPORTED_PERSONAL_TABLES`, packages/db/src/tenant-tables.ts), and the rehearsal takes it for a lost table. This track made the table, so this track repairs it.

## Read

- autobuild/reports/TUP5M6.md, the paragraph "OPEN, finding TUP5-F7" (the repair, tried before)
- tools/rehearse/restore.mjs, lines 1 to 30, 120 to 180 and 255 to 345; `git show 4d85c277fc -- tools/rehearse/restore.mjs` (the same case, settled for the voice recordings: not compared, and checked to be absent)

## Owns

- tools/rehearse/restore.mjs; autobuild/FINDINGS.md (TUP5-F7: its state, in the same line); docs/DECISIONS.md (one added line); autobuild/reports/TUP5S09c.md

## Do

1. In tools/rehearse/restore.mjs treat the tables of `UNEXPORTED_PERSONAL_TABLES` exactly as `RECORDINGS_TABLE`: taken out of the counts that are compared, **and** checked to be absent from the archive. The list is imported, never written out a second time. No other assertion changes and none gets weaker; every other table is still compared.
2. Prove the new assertion: with `personal_users` put back among the exported tables for a moment (or the entry planted in the manifest that is read), the rehearsal is red; take it back.
3. Add to docs/DECISIONS.md, at the end, one line `- TUP5S09c: ...`: the rehearsal is repaired by this track; its own check `surface` lets `tools/rehearse/restore.mjs` through since then and nothing else under `tools/rehearse/`, because the track's table is what the rehearsal must know. Do not change the older line that says it is left red.
4. Mark TUP5-F7 in autobuild/FINDINGS.md as repaired by TUP5S09c.

## Done when

- `pnpm rehearse:restore` and `pnpm rehearse:tenant-restore` exit 0 (their last lines in the report)
- the planted fault of point 2 was red (its line in the report)
- `node autobuild/steps/tup5-checks.mjs surface` passes; `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0

## Out of scope

Everything else: product code, the other rehearsals, limits, the merge of `main`.
