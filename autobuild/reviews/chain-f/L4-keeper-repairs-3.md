# Review L4: keeper repairs 3, restore of one company (546fdcce7 against origin/main)

Independent Claude review. Read only: no test, no database, no plant was run; every finding is from
reading the code. Paths are under `packages/server-admin/src` unless named. "Branch" = brought by
this branch; "older" = already in main, but part of the same restore.

Verdict: no high finding; the two repairs, C-4's list and the later points hold as described, and
the branch is better than main. Nothing here must stop the merge (the feature is off for every
tenant). L4-1 to L4-6 should be closed before the first restore of a real company.

## Permission findings (steps given to the coordinator only)

| Nr | Area | Severity | Age |
|---|---|---|---|
| L4-1 | access review against the swap, above all a run waiting in `needs_command` | medium | the gap older, the role side known as note 24 of the branch's review |
| L4-2 | `restoreRemovedAccess` against the preview | medium | older |
| L4-3 | access changes that no list names | medium | older |
| L4-4 | the sign-in step after the swap: ways it does not run, or runs on an old plan | medium | older |

## Other findings

### L4-5 (medium, older): an undo does not bring back what the first restore set aside
`restore/swap.ts` `setAsideEvents`; `docs/RUNBOOK.md` step 8. The swap marks events processed in the
outbox, which is kept. The undo restores the rows as they were at `undoAt`, but those events stay
processed: mails, webhook calls and workflow steps that were pending never go out, and restored
workflow runs wait for a job that is gone. Members removed and invitations deleted by the first
restore do not come back either (members only with `restoreRemovedAccess`). The runbook says the
undo "brings the tenant back to just before the first one".
Prove: pending event after the point, restore, undo to `undoAt`: the event's `processed_at` is set.
Repair: let the undo reopen the ids the first run set aside and the snapshot holds as pending, or
say it in the runbook and in the report.

### L4-6 (medium, older): the preview hides deletions that are undone
`restore/count.ts` `tablesStep`. Rows are compared by primary key only. A record deleted since the
point keeps its row, so it is counted `kept`, not `added`; so is every record changed since. Staff
read `added: 0` while deleted records (also those deleted because a person asked for it) come back
to life. No table for erased persons exists yet, so nothing else says it.
Prove: delete a record after the capture, preview: `records.<type>` shows 0 removed, 0 added.
Repair: count per type `undeleted` and `changed` (version or `deleted_at` differs).

### L4-7 (medium, older): a summary mail is sent twice
`packages/server/src/jobs/notifications-digest.ts` (claim by `last_digest_on`, key by local date);
`notifications` and `notification_users` are `restore` in `packages/db/src/tenant-tables.ts`. Rows
that were `digest` at the point and went out since come back as `digest`, and `last_digest_on` goes
back too. The next summary has the key of a new day, so every member gets the old lines again.
Prove: row `digest`, capture, run the digest for day 1, restore, run it for day 2: a second mail.
Repair: a built-in step that ends restored `digest`, `queued` and `sending` rows as `skipped`, or
takes the live state of rows that exist on both sides.

### L4-8 (medium, older): the AI answers again where a person took over
`tenant.inbox_threads` (`ai_paused_until`, `ai_paused_by`, `handled_through_seq`) and
`inbox_settings.ai` are restored, `inbox_channels.ai_mode` is kept. A conversation a member took
over after the point is no longer paused; with the channel on `auto` the customer's next message is
answered by the AI, which also counts already answered messages as open. No list names it.
Opt-outs are safe (`inbox_identities` is kept).
Repair: a step with `before` that keeps the later pause and the greater `handled_through_seq`.

### L4-9 (medium, older): guard tables are compared long before they are overwritten
`restore/replay.ts` `guardTableChanged` runs in `checking` only; `restore/swap.ts` replaces every
`guard` table and looks again only at the record layout. A change of `record_type_placements` or
`record_type_columns` between the check and the swap (in `needs_command`: hours) is overwritten
without a word. Small today, because generated tables hold no records yet; serious for the posted
documents that are to become `guard`. `FINDINGS.md` has a `lockedGuardPrints` for T15D: make it part
of the swap for every guard table before then.

### L4-10 (low, branch): scans of the audit log while all saves wait
`restore/versions.ts` `liveVersions`: up to four statements over the tenant's whole audit log (no index by
action or object) run after `LOCK_WRITERS`. The rehearsal had 20,000 records and a short log. With
a long log the exclusive lock is held longer than the 5 s of a save, or the swap ends in
`needs_command`. Prove: rehearse with some million audit rows. Repair: read before the lock, and
under it only rows newer than that read.

### L4-11 (low, older): one preview can start several restores
`restore/engine.ts` `requestRun` does not ask whether the preview was used. A second start within 24
hours, after the first is `done`, rewinds all work since then; the access review passes, as nothing
of it changed. Also: a start 23 hours after its preview removes records the preview never counted,
without a word. Repair: refuse a used preview; show the difference in counts, or shorten 24 hours.

### L4-12 (low, older): copies of record data left in the stage
A worker inside `restoreStagePut` when the run is cancelled writes its page after the clear;
`finishFailure` and `finishCancel` swallow a failed clear. The page stays until the company's next
real restore. No app role can read it. Repair: `sweep` clears stages of ended runs.

### L4-13 (low, branch, known): `applyTenantAccess` without the tenant lock
Confirmed. Restore: members, invitations, sessions; deletion: invitations, members, sessions. The
insert of a run and the deletion's look for open runs are checks, not locks, so both can pass. Worst
case found: a deadlock error and a repeat. Repair: `lockTenant` first in both, and in the insert.

### L4-14 (low, older): a plain migration that fills a column is not a refusal
Only online steps refuse. A snapshot older than a migration that added a column AND filled it gets
the column's default; the report names the migration, no more. No such migration on a restored
table was found today (columns checked by search). Repair: a rule in `docs/HOWTO.md`.

### L4-15 (low, older): an export may start during a restore
A restore refuses while an export is open (`lifecycle/operations.ts`), but only in `checking`;
`hasOpenRestoreRun` is asked by the deletion only. An export begun later can hold tables from before
and after the swap. Repair: ask it when an export is requested and when it begins.

Known and still true, not counted again: ids chosen by the caller (KR3-24); the one to two seconds
before the swap that an undo loses (N2); a staff save held up is a 500 (KR3-23).

## What holds (read)

- Other companies: the owner functions refuse a row of another tenant before anything is deleted,
  set the tenant for the row policy and name `tenant_id` in every delete and insert; every statement
  of `swap.ts`, `versions.ts`, `roles.ts`, `point.ts` and `auth/tenant-restore.ts` names the tenant;
  the job reads a run only together with its own tenant. A member of two companies keeps the other
  membership and its sessions.
- Versions: one number above live, restored and remembered, read under the exclusive lock; no
  history row, so an old save is never merged.
- Events: "in the snapshot" decides, not the time; an event that turns up after the read is set
  aside; events already sent stay sent; both outbox tables; staff jobs excepted.
- Roles: both sides are built from their own pins and fields; an unreadable side lists everything;
  API keys, portal users, endpoints, sign-in and network policies, directory, webhook and mail
  evidence, opt-outs are kept; billing is outside the restore.
- Crashes: before the swap nothing is live; the swap is one transaction, found again by its audit
  entry; an unclear commit is never called failed; the sign-in step is repeatable.
- Two at once: one open run per company by a unique index, a lease per run, a try-lock in the swap.
- A move to another database: the stage is not there, so `stage_missing`, nothing changed.
- Deletion: refused both ways, by a check. The request does not look at the company's status, and the
  restore never writes it: a closed company stays closed.

## Not looked at

Any run; the tests' own quality; `restore/neon.ts` beyond its head and `restore/fake.ts`; the
rehearsal tool; whether a staff page shows the lists (the command prints counts only); calendar
events made twice after a restore; workflow steps beyond the runbook's own warning; knowledge
settings of branches not in main; T15D and part 54.
