# Plan review of track T11A

One round. Three read-only critics in parallel, all on Opus at high (the completeness critic was
to run on Fable; owed line in `autobuild/FABLE_OWED.md`): completeness and architecture (15
findings), step design (14), model, effort and cost (9). The planning agent applied every MUST
and SHOULD; none rejected, one declined after checking (`skip_verify` on T11AS12: vitest files
such as `request-path.test.ts` read the documents it edits).

## Main changes

- Scratch-database and timing tests are `*.slow.test.ts`, one shared helper
  (`packages/db/test/dated/scratch.ts`), checked per step with `ERP_SLOW_TESTS=1`; suites
  `logs:slow` and `test:logs-v2` added in T11AS10 within the suite caps; no real 30 s or 60 s
  waits (clock and wait seams); each step reports its `pnpm verify` seconds.
- Long suites run only in gates: T11AS10's gate is the accept run of kpi:logs, kpi:k4,
  rehearse:split, logs:slow, test:logs-v2, test:e2e; T11AS11's builder only reads K3, K5 to K7.
- The switch copies late old-table rows without a twin before deleting; `mismatched` counts only
  twins that differ; months start at the oldest UUID v7 id.
- Tests that would turn verify red are owned by the step that causes them: `exports.test.ts`,
  `definer-functions.ts`, `base-tables.test.ts`, `REQUIRED_STEPS` in
  `tools/rehearse/test/online.test.ts`.
- T11AS05 depends on T11AS04; T11AS12 on T11AS11; tenancy §1.7 split by the step that makes the
  objects; isolation cases on shared databases live in `packages/server/test/isolation/logs.test.ts`
  so `kpi:k1` counts them; `docs/THREAT_MODEL.md` rows in T11AS09.
- Cron maintenance has a deps seam, skips an unconfigured database id with a log line and sets
  the cursor after an error; the sweep commits only when it deleted rows.

## Validator warning answered

"The last step should be kind accept": the documents step comes after the acceptance step because
`autobuild/CHAIN.md` (track step 3) orders the acceptance run before the refresh of documents.
T11AS11 is the accept step; T11AS12 only adds document lines and keeps `pnpm verify`.
