STATUS: DONE

# TIMPS1S09a · The import mark

Verify: exit 0 in 1349 s
Added to verify: 3.7 s

## Done when

1. `pnpm test packages/server/test/intake/mark.test.ts`: `Tests 12 passed (12)`, printing `KIMP17 small: runs=0 setsOff=12 byHand=10`
   (ten records of each kind; the 12 are ten creates plus a change and a delete that undo made in a load that sets off workflows). It covers
   - every state (6) with version null, the event's and another one, by `command_id` and by `undo_command_id`;
   - passes 1 to 4, 3 and 4 with `import_id` and `line` null; another record, type and workspace; every noise kind;
   - the trigger job without a matching workflow: 0 statements on the ledger, 0 commits. With one: 1 statement; 0 commits when quiet, 1 when loud;
   - `explain` of the statement as sent, on 20,000 more ledger rows of one workspace: no `Seq Scan`; `intake_writes_pkey` looked up by `command_id`,
     `intake_writes_undo_idx` by `undo_command_id`;
   - `linkOf`.

   Two rules taken out for a moment, then put back: without the `if` in `runTrigger` 2 of these tests failed; without the
   version rule 1 failed, and the gate's case 8 as well.
2. `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/mark.slow.test.ts`: `Tests 4 passed (4)`, `KIMP17 runs=0 setsOff=1000 byHand=1000
   (of 1000 records each)`, in 73 s and again in 94 s. It also asserts that the job handled all 3,000 events with outcome `done`.
3. `node autobuild/steps/timps1-gate.mjs cases 8 9`: `timps1-gate cases: ok`, exit 0; `mark` is mounted in `isolation/intake.test.ts`.
4. `pnpm test packages/server/test/workflows`: `Test Files 31 passed (31)`, `Tests 321 passed | 2 skipped (323)`; no file there was changed.
5. `git diff --stat HEAD -- packages/server/src/jobs/workflows-trigger.ts`: `1 file changed, 2 insertions(+)`, none removed.
6. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
7. The whole `pnpm verify` ran once, after the last change of code: exit 0, `Tests 57860 passed | 48 skipped`.
   `timps1-gate fences`, `added TIMPS1S09a` and `verify TIMPS1S09a`: ok.

## Built

- `packages/server/src/intake/mark.ts`: `importMarkOf`, `isQuiet`, `ImportMark`, `NoiseKind` (re-exported from `store.ts`, where S04 put it).
- `linkOf` in `intake/store.ts`: `{ projectId, sourceObject, sourceKey, recordVersion, sourceChangedAt, runId }` or null. Of several links
  the one with the highest `record_version` answers. `source_owner` (an e-mail address) and `content_hash` are left out.
- One import and one `if` in `jobs/workflows-trigger.ts`. Two `- TIMPS1S09a:` lines in docs/DECISIONS.md, one KIMP17 row in docs/KPI_LOG.md.

What makes noise today (C6), confirmed by a search for `onEvent('record.`: `workflows.trigger` (`record.*`), `formula.recompute` (`record.*`) and
the links job in `jobs/record-jobs.ts` (`record.deleted`). The last two are bookkeeping, so `workflows.trigger` is the only noise.

For the chain session: neither `packages/server/src/integrations/jobs.ts` nor a webhook fan-out is in the tree. Each must get this, first thing
in its handler, before it writes a row, with a test (`w` is `{ typeId, id, version }` of the event's payload):

- TINT, `integrations.plan`: `if (await isQuiet(ctx.db, w, 'integrations')) return;`
- T09E, `webhooks.fanout`: `if (await isQuiet(ctx.db, w, 'webhooks')) return;`

Rule 14: platform-specific, so nothing was searched or copied; `commandIdOf` is the reuse. Rule 16: no screen was left out.

## For the reviewer

- Can a member make a write of their own quiet? By `command_id` only with an id the load handed over for that very record and has not yet
  settled, or at the version it settled. No record, history or workflow answer I searched returns a command id.
- The weaker side is `undo_command_id`. As the brief and C5 say, only type and record are checked, not state or version, since the ledger keeps no
  version for undo's write. So a person who somehow knew an undo id could hide one write to that same record, if undo never used the id (a row it
  `kept`) or the command log has forgotten it. I kept the rule as written. Closing it needs a column for undo's version, which is TIMPS2's subject.
- Can an imported write start a run? Not while its ledger row and run stand. The sweep (S10) must keep both for 30 days, as design 5.7 says.

Deviations:

- `packages/server/test/intake/mark-support.ts` is a file "Owns" does not name: both tests share its workspace, loads and ledger rows.
- Both tests register only the job `workflows.trigger`. The other subscribers wait for the same single place of a workspace and would only add time.
  The isolation cases run with every job of the server.

Skipped: none.
