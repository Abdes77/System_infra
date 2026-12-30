# Review of the merge of main into TSI1 (cd8c548920)

Two problems found, both repaired in the working tree with a test. No change of main was lost, and nothing
of main became weaker. No fault of main was found in the parts read.

## Found and repaired

1. **Medium: jobs for a sleeping database** (`packages/server-admin/src/automations/queue-results.ts`). Main
   lets the client worker's lane of a dedicated database sleep for up to an hour and wakes it by a touch
   (`touchDatabase`). The hourly pass of this track sends `automations.results` straight into the queue of
   the tenant's database, which is no write that touches. The job would have waited for up to an hour. No
   data is lost by it, and no tenant has a trial before TSI3. Now each database that got a job is touched
   once, not waited for, as main's own dispatcher does for the staff queue. Test: "touches each database
   that got a job once, so that a sleeping one wakes, and no other" (`queue-results.test.ts`).
2. **Low: the isolation world had no row in `tenant.automation_units`** (`packages/server/test/isolation/world.ts`).
   A new row of B was seen by the count, but a change or removal of B's rows was not, except in the cases
   that plant rows of their own. The world now holds one per tenant. Test: "holds a row of the units, the
   totals and the switches, and a change or removal of any is seen" (`isolation/automations.test.ts`): it
   changes and deletes B's row in each of the three tables, and the fingerprint names exactly that table.

## Checked, in the order asked

- **a. Main's changes**: every line main added since the merge base was looked for in the result; what is gone
  is only counts, titles, comments and imports this track extends. Counts of `keep` tables: 66 and 64, main's
  65 and 63 and one more. Lists of read-only procedures, exemptions and support's refusals: only our entries
  added. Frozen files and `tools/accept/suites.json` are main's. Of this track nothing is lost but copies main has too.
- **b. Deletion**: `lockTenant` comes first; `automation_totals_put` holds the tenant's row `for key share`, which
  that lock waits for, and a later call finds no tenant. The staff's switch takes the same lock before it
  writes. Both platform tables are emptied after the tenant's row; the units go with the purge.
  Events name no tenant. Restore: `keep` for all three, with true reasons.
- **c. Isolation**: `automation_totals` and `automation_switches` are read whole (`x::text`) by tenant id, with a
  row each; see 2 for the units. No exemption was added.
- **d. Permissions**: the two names are added to the list of permissions only. `support` and the defaults are
  main's; the six reads need `automations.read`, the three writes `automations.manage`.
- **e. `runKnowledgeExtract`**: stage, allowance (month, then day), version, model, usage, limits, store. A refusal
  returns before `withVersion`: no version, no unit, no failure, no usage. The usage is written in one
  `finally`, and `withVersion` calls the run once. A page superseded meanwhile is no failure either.
- **f. `exceptions.json`**: read against the code. `ai/ads-text` belongs to TSI6 (part 44, 9.1); the plan of
  `intake/ai-map` is confirmed by a person (part 40; nothing calls it yet). The seven schedules sweep, sync
  or check; `experiments.tenant-tick` only sends index rows again and deletes old units, it decides no test.
- **g. JSON**: every write of this track sends a text through `$n::text::jsonb`, or an object through `tx.json` in
  `e2e/db.ts`; `totals.ts` reads a parameter by `$6::jsonb`, right with the shared types. Nothing is encoded twice.

## Commands

| Command | Result |
| --- | --- |
| tests: `packages/server/test/isolation`, `packages/server-admin/test/automations`, `packages/server-admin/test/fleet` | 4,302 passed, 96 files |
| tests: `packages/server-admin/test/export-delete`, `knowledge-extract.test.ts`, `packages/server/test/knowledge`, `packages/db/test/json-encoding.test.ts` | 210 passed, 13 files |
| `node autobuild/steps/tsi1-checks.mjs static` | typecheck, lint, check: exit 0 each |
| `node autobuild/steps/tsi1-checks.mjs fixtures` | ok |
| `node tools/checks/frozen.mjs --reviewed` | exit 0 now that the merge is committed (the builder's one red item) |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0 |

Not run: the full `pnpm verify`, `pnpm test:e2e`, K1, K2 (the next step does), and the run with split databases.
The touch is tested with stand-ins for the queue and the touch, not against a lane that really sleeps.

For the documents (TSI1S14): the hourly pass touches the databases it queued a job in.

Frozen files changed: none.
