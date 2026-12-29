# TKNW2S05b · Review

One minor problem found and fixed. No code or test was changed; no frozen contract file was changed by the step or by
this review.

## Found and changed

1. **Minor, documentation (rule 8).** `.env.example` was not kept current: `FLEET_TICKS` was described as switching the
   fleet tick only, and `ANTHROPIC_API_KEY` / `AI_MODEL` as read by the client only, with a scripted mock without them.
   The staff worker now reads all three, and has no mock. Both comments say so now; no variable was added.

## Found and left

- **For TKNW2S06.** Its contract allows a description of 600 characters and 12 regions of 60. In a script of three
  bytes per character that can pass the 4,096 bytes `knowledge_playbooks_brief_size` allows. `openGeneration` then
  throws `playbook_not_storable`, which the `generate` handler must map to `VALIDATION`; its brief does not name the code.
- **Note.** A database error in a pass is logged by the shared loop as `fleet tick: failed <code>`, so the line does not
  say it was the playbook runner. `fleet/tick.ts` is frozen for this step. The row recovers when its lease runs out.
- **Note.** A stop that lands between the claim and the call uses up one attempt, as any aborted call does by the brief.

## Checked by reading the code

- Lease: one claim statement with `for update skip locked`; 600 s against a 480 s bound on the whole call, fallback run
  included; every ending matches attempt and lease end, so a stale holder matches no row; an expired third attempt is
  failed, never claimed again.
- Versions: allocated in the insert, only the primary key's 23505 is retried, three times, then `CONFLICT`. The limit
  of three holds under the advisory lock; the unique index decides against a writer without it.
- Missing key or model: one line at start, no call, the row ends `playbook_search_unavailable`, nothing throws.
- `stop()` aborts before it waits; the worker closes only its queues, so the row can still be given back.
- No fleet part, rollout tick or cron route reads the table; no tenant table is touched; log lines hold codes and counts.
- No second scheduler, queue or model retry loop: the loop is `startFleetTicks`. No code taken from the source's
  `job.ts` or `store.ts` (compared by line), so no `THIRD_PARTY.md` row is due.
- Tests: each case of item 4 is there and asserts stored rows. The live check skips without the keys.

## Run

- After the change: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- After the change: `pnpm test packages/server-admin/test/playbooks packages/server-admin/test/fleet/tick.test.ts`: 3 files,
  65 tests passed.
- `pnpm test:live playbooks`: 1 skipped (no key here), so nothing has run against the real model yet.
- The full `pnpm verify` was not run again (gate note). The builder's log `.tmp/TKNW2S05b-verify.log` ends
  `exit 0 in 1653 s`, as its report says; only comments of `.env.example` changed since.
