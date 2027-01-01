# Merge 11, notes (stopped; nothing committed)

Written 1 January 2027, 04:13 UTC. The heads named here will have moved when the track goes on: merge the `main` of that day, and use this as a list of places to read.

Source `523eda7cf8` (chain-f-bundle-23), base `74001feaed` (claude/final-build-ts6d-f), merge base `07ecfa14fa`.
The merge was aborted; the worktree `read14a` is clean on `ts6d-joined` at `458bb2ad80`, and the local branch `ts6d-merge-11` is gone.
All of this is by reading and partial. No check, typecheck or test ran. "Ours" is TS6D, "theirs" is bundle 23.

## The 19 conflicts

| File | What both sides want, and how to resolve it |
| --- | --- |
| `autobuild/FABLE_OWED.md` | Ours: 2 owed lines (TS6DS10b, 10c). Theirs: 3 rows of T15I. Keep all, theirs first. |
| `autobuild/FINDINGS.md` | Ours: 4 lines (F33/F34/F45 answered, F5 to F7). Theirs: 16 lines. Keep all, theirs first, ours last. |
| `autobuild/kpi.json` | Ours: KDB5 to KDB7 (from line 837). Theirs: another block of 11 lines, content not looked at. Keep both blocks, and theirs for K1 (measured again later). Check for duplicate keys. |
| `docs/ARCHITECTURE.md` (2 places) | (1) One long paragraph, "Alerts" of the lifecycle, changed on both sides: join by hand, word by word, not compared yet. (2) Ours: the sections beside a move (TS6DS06c, 11b). Theirs: one line, not read. Probably keep both. |
| `docs/DECISIONS.md` | Ours: about 290 lines. Theirs: about 540. Theirs first, ours last. The CONTRACT lines then need new merge lines, see `contract-frozen.json`. |
| `docs/KPI_LOG.md` | Theirs first (about 150 rows), our 10 rows last. |
| `docs/THREAT_MODEL.md` | Ours: section HM-1 and on. Theirs: about 60 lines, not read. Keep both, theirs first. |
| `docs/design/part-30.md` | One numbered step, "Read-only" of the window. Ours says how a move and a deletion keep off each other. Theirs is the same step after keeper-46, not read. Join by hand: our text plus the `closed_for` proof. |
| `packages/api-contract/src/contract/index.ts` | Ours adds `hosting`, theirs `invoicing`. Both, in that order. |
| `packages/server-admin/src/lifecycle/delete.ts` | Ours, before the line: the take-over (`ofAnotherWord`, back to `documents`) and `const resumed`. Theirs: both gone from that place, and the closing asks `sealed: await sealedOnce(tenantId)`. Keep our take-over block. Drop `resumed`: git already took their closing call, which no longer uses it. Then read whether our `earlierRemoval` still has a caller (in ours it stood in that `sealed`). |
| `packages/server-admin/src/procedures/reopen.ts` | Imports only: keep `askForTakingBack, subscriptionAfterOpening` and `pastCheckSql, removalBegunSql`. The bodies joined by themselves (our lease for an ended deletion, their subscription taken back). |
| `packages/server-admin/src/restore/swap.ts` | The header comment only: keep both sentences. Order in the code: the run's lock, the applied entry, `keepLease`, `refuseSwap`, our `refuseBesideMove`, the records lock. To confirm in the joined file. |
| `packages/server-admin/test/lifecycle/alert-rules.test.ts` | Count of rules: 29 at the base, ours 31, theirs 32. Joined **34**. Join the comment's list too. |
| `packages/server/src/auth/instance.ts` (2 places) | (1) Imports: keep `closedWithMember, inSeatScope, limitMembers` and `endOwnSession, SIGN_OUT_UNCOUNTED`. (2) `beforeAcceptInvitation`: our wrapper `noted(...)` and `moveInvitationHere`, with their new call of `inviterCovers` inside `db.read((tx) => ...)`, which asks units and groups. The second call (`NoMember`) must pass their `tx` and `user.id`. Check that it uses the transaction that is open: our rule is that nothing else asks the tenant's database between `beginChange` and `endChange`. |
| `packages/server/src/inbox/ai/reply/job.ts` | Imports only: keep `waitsForDatabase` and `channelTakenAway`. What `channelTakenAway` does on the last attempt: not looked at. |
| `packages/server/src/portal/routes/signin.ts` | Header comment only: our sentence on `TENANT_MOVING` and theirs on `portalSignOutLimit`. Our handler says the same call ends the session after the move: check that a session they take as proven (`takePortalProof`) still gets that answer. |
| `packages/server/src/procedures/index.ts` | `hosting` and `invoicing`, both. |
| `packages/server/test/workflows/email-unconfirmed.test.ts` | Imports only: keep `setHosting` and their import from `../inbox/support.ts`. |
| `tools/contract-frozen.json` | Four hashes (configuration, permissions, records, tenancy). The joined documents give new ones: compute after the merge and add one merge line each to DECISIONS. An id or hash may be a merge parent only once. Then `node tools/checks/frozen.mjs`. |

## keeper-46 (tenant migration `3002_deletion_proof.sql`) against our move

Read: the migration, our `copy/purge.ts` and `copy/hosting.ts`.

- `hosting.tenants` gets `closed_for` (only `deletion`, only with `read_only`). `tenant_fn.close_tenant_writes` writes it and now refuses with `not_closed_for_deletion` a row that is `read_only` for another reason, `incoming`, `moved` or `restored`. The two deletion functions go on only with that mark.
- **Our purge looks fine.** `copy/purge.ts` calls `tenant_fn.purge_tenant_batch` as the migrator, on rows that are `moved` or `incoming`. The function does not ask a session that is a member of its owner, so the call passes only because of that. To confirm: that the migrator is such a member in databases made by `packages/db/src/hosts/roles.ts` as well. If it is not, every cleaning and abort there would be refused.
- **Our states look fine.** Every state of a move goes through `hosting.set_state`, which now clears the mark. The policy of `hosting.tenants` is `skip`, so the new column needs nothing there.
- **`read_only` now has two meanings that can be told apart.** Our preflight refuses a source that is `read_only` at all, which still holds. Whether it should name the deletion is open.
- **One thing to settle before the merge:** the migration marks every row that is `read_only` while it runs as a deletion, on the ground that nothing else makes one. With our moves that is no longer true. It is harmless where the file runs before the first move. A window of ours keeps migrations out, but a window whose runner died is not looked at. Say so in the runbook at least.
- `copy/lost.ts` and platform migrations 3030 to 3033 against it: not looked at. They are on the platform side, and no number collides (3002 was free among our tenant migrations).
- Our delete take-over: `endWritesUnless` now throws `TenantNotBeingDeletedError` when the row is closed for something else, and the deletion takes its mark of the line back. That fits our rule that no deletion passes its line while a move is open. `removalSealedSql` says in its comment that it rests on a move refusing a tenant while `removalBegunSql` holds: ours does.

## Repairs 21 (restore, sign-in, sign-out)

- Restore: `decideSwap` and `keepLease` decide under the run's lock whether a swap was applied or the run ended. That goes together with our `refuseBesideMove` (before the snapshot and again in the swap). A refusal of the tenant's database inside `decideSwap` becomes `SwapUnsettled`, so the run is taken up again. Our `packages/server-admin/src/restore/engine.ts` and `explain.ts` were joined by git and not read.
- Still to read: a move that begins while a restore waits or has ended unsettled, in both directions.
- Sign-out: `/sign-out` ends the session in the sign-in store before the library does (`auth/sign-out.ts`). No tenant row, so no move refuses it. The portal's session is a tenant row: see `signin.ts` above.

## The queue (`olderFirst`, `without`)

- `fetch` now gives the claimed jobs oldest first, then by event. It changes no claim. Our rebuild after a switch sends by `created_at, id`, so the order stays that of the events.
- A job that waited for a move is queued anew and is then younger than the ones after it. That was so before.
- New data `without` (gated jobs the dispatcher left out). Our `waitOf` hands the same `data` on, and `sendAgain` spreads it, so a job that waits for a move keeps it.
- A rebuild makes new pointers, which are asked about the gate again. The new staff-retry path (`retried`, `sendGated`) beside a rebuild: not looked at.

## Needed beside the conflicts

- New tenant tables without an entry in `MOVE_POLICIES`: `tenant.invoicing_payments`, `tenant.invoicing_settings` (1520, 1521), `tenant.assistant_turns` (4610).
- Changed tables with an entry to read again: `tenant.ai_proposals` (4611: new columns, and its rows may change more often now), `tenant.personal_users` (5941, copied whole, so probably nothing).
- `invoicing_payments` has triggers on insert and update: whether the copy's way of writing passes them was not looked at.
- New job seen: the one that ends assistant turns (`assistant-turns-expire.ts`, `bulk`, daily). `records-import.ts` and `server-admin/src/jobs/tenant-restore.ts` changed. Their last attempts beside a window: not looked at.
- Not looked at: new migrator writers (`migrator-writers.test.ts`), new direct writes and outside calls that should ask `assertTenantWritable` (invoicing, the assistant's actions, the subscription taken back on reopening), isolation inputs, census.
- `autobuild/plan.json`, `state.json` and `steps/` stay as at `74001feaed`.
