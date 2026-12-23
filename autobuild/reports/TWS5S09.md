STATUS: DONE

TWS5S09, a tenant restore never widens who may know a fact.

After the swap has replaced the rows, the replay hook `knowledge.audience` reads the audit log since the restore point. A fact last marked
internal stays internal, and `ai.sends` never comes back looser than it was. The repair is `keepStricterAfterRestore`
(`packages/server/src/knowledge/restore.ts`); the hook is `packages/server-admin/src/restore/knowledge-replay.ts`, loaded by `restore/engine.ts`.

## Done when

1. `Verify: exit 0`: the line at the end of this report, from the first full run (1586 test files passed, 26 skipped; 62723 tests passed, 48 skipped).
2. `pnpm test packages/server-admin/test/restore tools/tenant-restore/test`: `Test Files 14 passed (14)`, `Tests 166 passed (166)`. The cases, in
   `packages/server-admin/test/restore/knowledge-replay.test.ts`:
   - By a whole run through the engine (tenant A): marked internal after the point is internal, one version up, every other column as in the
     snapshot; internal in the snapshot and public since is internal, the row unchanged; no entry is as in the snapshot; an entry from before the point
     is not read; a later entry without an audience does not hide the earlier one; a fact made since is gone; `off` set since, with no row in the
     snapshot, is `off` at version 2.
   - By a whole run (tenant C): facts staged without the column `audience`. The one marked internal since is internal; the others get the default `public`.
     `all` in the snapshot and `public` since is `public`.
   - The other tenant: B is never run, holds facts with the same ids and has entries of its own. No row of B in any tenant table changed (key, `xmin`, hash).
   - The repair alone, twice in one transaction: twelve cases of the setting (`off` since over `all`, `public`, no row and a reset one; `public` over
     `all`; `all` since over `public`; a reset since over `all` and over `off`; no change), the version above the greater of the two, a restored value
     that is not one of the three, and both audit log tables.
3. Who has the hook, each in a process of its own that prints `["knowledge.audience"]`:
   - "the command loads the replay hook knowledge.audience, once" (`tools/tenant-restore/test/cli.test.ts`), which loads `cli.ts`;
   - "a process that loads the staff jobs, once" (`knowledge-replay.test.ts`), which loads `jobs/index.ts` and registers the jobs.
   With the import taken out of `engine.ts`, both failed (`[]`), and so did the two whole runs; the import was put back before the runs above.
4. The three assertions of item 3 have the values of the brief (`swap.test.ts` over several lines, as the formatter wants it). KR2 passes unchanged.

`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: exit 0 each.

Reused: `aiSendsOf` and the constants of the setting, `AUDIT_LOG_SOURCE`, `registerRestoreReplay`, and the helpers of the restore tests. No outside code
was searched: the step is specific to this platform.

Deviations:
- The hook imports the repair from a new subpath, `@erp/server/knowledge/restore`: one line in `packages/server/package.json`, which the brief does not
  name. The index exports it too, as asked. Through the index, `pnpm tenant:restore` loaded the whole server with the Stripe SDK, which writes a line of
  its own to standard error in this environment; the existing case "pnpm tenant:restore ends with the exit code" failed on it.
- A repaired setting carries the person of the audit entry as `updated_by`. A reset since is written as a live row `public`. Both are lines in `docs/DECISIONS.md`.

For the reviewer:
- Each of the four statements names `tenant_id = $1` with the transaction's tenant, the audit source included, beside the row-level policy.
- The hook catches nothing: a throw leaves the swap's transaction and rolls it back. The existing case "a replay hook that throws rolls the whole
  swap back" covers that path; no case makes this hook itself throw.

Limits, all from taking "in force before" from the audit log after the point:
- A repair writes no audit entry of its own. A value that is stricter only because of an earlier restore is therefore not seen by a later one. Example:
  internal in the first snapshot, public by the last entry; a second restore to a point after that entry, such as an undo, makes the fact public again.
- An entry's time is the start of its transaction. A change begun just before the restore point and committed just after it is in neither the snapshot
  nor the entries read. The window is the length of that one transaction.

For the chain session: other restored tables with the same question, seen in the migrations only and not tested. None is changed here.
- `inbox_threads.ai_paused_until`: a pause of the AI in a conversation set after the point is lost.
- `inbox_settings.ai`: the inbox's AI settings go back to the point.
- `user_roles` and the roles in the configuration go back too; the run's access review asks staff to confirm changed roles, but keeps no stricter side.

Skipped: none.

Verify: exit 0 in 1844 s
