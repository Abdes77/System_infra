STATUS: RESOLVED, NOT TESTED

# TINB4: merge of main 44bf6a0d12 (ours 1b8411cbb, base d156b873f)

Phase one: resolution by reading only. No install, typecheck, lint, check, build, database command or test was run, by order. Everything below that says "right" was read, not proved. Ours holds the repairs of S08i, whose review is not finished.

Commits: the merge, `eb2c2b8df` (its message names this report by an earlier name); the cherry-pick of `6aaa9b1a4`, `13f0107a5`; this report, `e63f1b58f`; then the repairs after the review (last section).

Conflicted: 26 files, 19 of code and tests and 7 documents. The 52 files changed on both sides were compared. The earlier merge of TEVL2 (`3fdb80a14`, its report and review) was read, and its resolutions taken over where they fit; its branch was not merged.

## Conflicted files

| File | Kept, and why |
|---|---|
| `server/src/inbox/ai/reply/commit.ts`, `handoff.ts`, `job.ts`, `generate.ts` | Ours. Main changed only words there (the limit is the day's or the month's), which are in our comments now. `aiLimitDedupeKey` and `limitNoticed` stay removed. Main's `readKnowledge(db, replyReader, { core: true })` replaced `coreFacts` in `generate.ts` without a conflict |
| `server/src/inbox/leads.ts` | One function `messageFacts`, not exported, with our SQL (`direction = 'in' and state <> 'staged'`) and main's `hidesText`. `senderProven` is null under the restrictions of both sides |
| `server/src/inbox/outbound.ts` | Main's `mayCreateAny` (create right) and our `assertMaySend` (create right, no locked field) became `maySendAny`, which `assertMaySend` and `reply-options.ts` ask |
| `server/src/inbox/ai/drafts.ts` | Both imports; main's `aiReplyIn` for `aiStateIn` |
| `server/src/inbox/send/job.ts` | Both: `markSent` answers whether it wrote (ours) and takes the state it starts from (main); a held message gives its claim back with the time it waits |
| `server/src/inbox/email/poll.ts`, `routes.ts`, `signals.ts` | Main's `notifyAll`; our `notifyChannelError` did the same and is gone. Our `senderProof` stays |
| `server/src/notifications/render.ts`, `kinds.ts` | Our causes and title keys with main's `{day}` and own bodies; both sets of kinds |
| `server/src/procedures/inbox.ts`, `api-contract/src/contract/inbox.ts` | Both sets of procedures and comments. `senderProven` nullable (ours) and optional (main) |
| `config/src/features.ts` (merged cleanly, then reordered), `api-contract/test/contract.test.ts` | Main's keys first, `inbox.ai.leads` last |
| `db/test/tenant-tables.test.ts` | Counted in `tenant-tables.ts`: 143 tables, 71 keep, 62 restore, 5 transient, 3 guard, 2 counter |
| `server/test/billing-stage/matrix.test.ts`, `server/test/isolation/inbox.test.ts` | All entries and cases of both |
| `THIRD_PARTY.md`, `ARCHITECTURE.md` | The two rows both sides changed were joined word by word |
| `FINDINGS.md`, `DECISIONS.md`, `KPI_LOG.md`, `OPEN_QUESTIONS.md` | Both. Compared line by line, none lost. The open questions are ninety-seven with C36-1 |
| `autobuild/kpi.json` | Main's |

Same as main: the lockfile, the KINB9 test, `docs/acceptance/suites.json`, `tools/accept/suites.json`. Same as ours: `plan.json`, `state.json`, steps and reports of this run. `autobuild/tracks/part-*.json`: we had changed none, so main's.

## Semantic conflicts outside the markers

1. **A link rule's `action`.** Main lets a branch ask for the right to update the linked record, and the CRM roles use it. Our `assertMaySendAs` rebuilt each branch from its field alone, so such a branch would have been met by reading. It hands the whole branch on now, without its condition, which it judges itself. New case in `inbox-send-rights.test.ts`.
2. **`replyOptions.maySend`** asked for the create right only and would have offered a send that ours refuses. New role and case in `part-36-reply-options.test.ts`.
3. **The key `account`.** `inbox.leads.assess` `drops` (since the review), `inbox.leads.merge` `records`. Our other jobs are in main's list already.
4. **The sweep and an account that is not open.** `inbox.sweep` `records`, so for each stored lead write it would queue one event for nothing every five minutes. It now leaves such a write as it is (`assessState` of `inbox/leads/job.ts`). New case in `leads/job.test.ts`.
5. **A trial's offer** can switch `inbox.ai.leads` off. The job is registered under `inbox.core`, so the runner does not see that; the job asks itself.
6. **The month's quota.** `leads/job.ts` asks no question of its own, and a refusal of the month is noted as `ai_tokens_month`. The members' text said "Today's AI limit".
7. **Export of a workspace.** Lines for `inbox_lead_assessments`, `inbox_merge_suggestions`, `inbox_identity_confirmations` and for our columns of `inbox_settings`, `inbox_messages`, `inbox_identity_keys`, `schedule_holds`.
8. **Our `emailMessage` helper** gives a proven sender; two cases of main's `inbox-sender.test.ts` now say "no proof" themselves.

Read and left as merged: the K1 fingerprint (it reads every table of the catalog, so ours need no entry), the restore manifest, `client-role.extras.json`, `tenant-rows.ts`, `inbox/ai/model.ts`, the model adapter, `claim.ts`, `by-keys.ts`, `csv-import.ts`, main's `unsent.ts` with our notices of meetings, main's Calendly and sweep changes with our holds. Migrations 3630 to 3638 and 3734: no number twice, all additive but for one check of `inbox_ai_turns` that is replaced by a wider one. By search: no `URL.canParse`, `fc.assert`, `postgres(` or concurrent index in our changes.

## After a restore

`written_version` stays right: the history keeps its numbers, and everything after the restore is above them. `pending_base_version` is right in the usual case: the save is refused as behind, the write is dropped and worked out again.

One gap, low (F-TINB4-mergemain-5), repaired since: see the last section. `command_log` is kept. If a write was stored at the restore point and made after it, its command id is taken already: the store answers "done" and writes nothing. The assessment then counts a write that is not on the record, until the next assessment. A merge stopped in step 6 at that moment could end without the two lead records being written.

## Decisions a reviewer must look at

In `docs/DECISIONS.md`, "TINB4, merge of main". Isolation and permissions: points 1 and 2, and `messageFacts`. Also:
- `drops` for the assessment, decided after the review.
- `mayWait` on `inbox.sweep`: on a dedicated database that sleeps, a notice about a meeting can come up to two hours late. Decided: it stays, with a condition for sleeping (last section).
- `visitor_keys` is in the export, as a hash of plain data.

## Changed test expectations

- `inbox/ai/takeover.test.ts` (main's case of the month): one fixed notice by the `system` instead of nothing, and `inbox.unanswered` instead of `inbox.handoff`.
- `inbox/ai/lost-turn.test.ts`: the new words of the limit's text.
- `inbox/leads/job.test.ts`: the month's use is counted once, and a refusal writes no usage.
- `export/export-secrets.test.ts`: `assessment_hash` is on the list of harmless hashes.
- `db/test/tenant-tables.test.ts`, `api-contract/test/contract.test.ts`: the counts and the order of the joined lists.

No test was removed or skipped, and no limit or time was raised.

## The cherry-pick

It applied with conflicts at the ends of `FINDINGS.md` and `DECISIONS.md` only. Main has not changed the profiles, their fixtures or `crm-new-fields.ts` since its parent, but it changed `headers.ts` and `propose.ts` of `packages/intake`. Three reports of TEVL2 came with it, unchanged.

## Phase two: what to run

First `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test`.

1. `pnpm typecheck`, `pnpm lint` (nothing was formatted), `pnpm check` (among them `job-account`, `knowledge-door`, `json-types`, `url-can-parse`, the OpenAPI file, the frozen contracts); the size of the client's first load wherever it is measured.
2. `vitest run packages/db packages/api-contract packages/config packages/permissions packages/records packages/jobs`
3. `vitest run packages/server/test/inbox packages/server/test/procedures` (there is no `inbox-eval` folder on this tree)
4. `vitest run packages/server/test/{jobs,background,billing-stage,limits,notifications,schedule,export,csv,import-schedules,knowledge,ai,binding}`
5. `vitest run packages/server/test/isolation`, then `pnpm kpi:k1 --gate` (240 s; it was near that before) and `pnpm kpi:k2`
6. `vitest run packages/server-admin` (restore and export)
7. `vitest run tools/seed tools/checks packages/intake packages/knowledge packages/scheduling packages/ai-evals`, with `crm-profiles`, `crm-exports`, `template-intake`, `crm-seed`, `gallery` and `inbox-demo` in it
8. `vitest run packages/runtime/test/inbox packages/blocks`, `pnpm test:contract`, then the inbox browser tests and `pnpm test:a11y`
9. `pnpm verify`

New or changed in this merge, to run first: `inbox/leads/job`, `inbox/ai/takeover`, `inbox/ai/lost-turn`, `inbox/many-admins`, `inbox/sweep`, `inbox/send/job`, `inbox/unsent-meeting`, `procedures/inbox-sender`, `procedures/inbox-send-rights`, `procedures/inbox-reply-options`, `procedures/inbox-ai`, `jobs/accounts`, `inbox/leads/write`, `inbox/leads/merge`, `server-admin/test/restore/inbox-leads`, `records/test/history/command-id`, `export/export-secrets`, the matrix `part-36*`, `db/test/tenant-tables`.

Owed besides: the unfinished review of S08i, and a second look at the repairs below.

`extractLeadFacts`, `assessLead`, `decideTurn` and `ReplyContext`: signatures unchanged against 1b8411cbb.

## Repairs after the review

The independent review said FAIL with one MUST. The repairs are commits after `e63f1b58f`; nothing was run.

**M1 (MUST), done.** `inbox.leads.assess` has `account: 'drops'`; the reason stands in the head of `leads/jobs.ts` and in `docs/DECISIONS.md`. The sweep still leaves a stored write alone while the account is not open. Tests:
- `leads/job.test.ts`: reads `account` from the registered job. The case before asked by name alone, which by reading answers `undefined`: it would have failed.
- `jobs/accounts.test.ts`: the lists of the jobs that wait or are dropped come from all registered jobs, not from main's list alone.
- `jobs/accounts.test.ts`, new: in `restricted`, `shut` and after a trial, a stored message leaves no open event and asks no model; after the company paid, the next message is assessed with the earlier one.

One thing is not made up for: the mark "not a fit" the AI set in a turn, when the account closes in the minute before its assessment ran. The lead is then assessed without that mark until another turn sets it.

**S1, done as decided.** `mayWait` stays. The condition for sleeping is in `FINDINGS.md` (adds to TS6C-L2-2) and `DECISIONS.md`. The schedule in `inbox/jobs.ts` had no comment and has one now; the head of `sweep.ts` says that not all of it repairs crashes.

**S2, done without a step in the swap**, for both halves.
- Assessment: `save` answers `conflict` when no version bears the command. The path ends: the drop clears the stored write by its command id, the next pass stores one under a new id, and an id nobody used is claimed and written. After four conflicts it gives up in any case. A finished write always leaves a version, also when no value changed, and at most 51 versions after its base, so no real write is taken for a missing one. `settleWrite` drops such a write too.
- Merge: `updateOnce` asks the history after each write. Without a version it stores a new command id in the cursor, in a change that checks the run still holds the merge, and writes once more. A write of an earlier run with a member's change after it is found in the history and not repeated. The cursor stays in its step, so `proven`, `own`, `assessed` and `unconfirmed` are never touched. Cost: one read by primary key per record write.
- For that, `versionOfCommand` of `@erp/records` takes `userId: null`.
- Tests: `server-admin/test/restore/inbox-leads.test.ts`, new, a real restore with an open assessment write and merges in step 6, step 3 (one of two conversations moved) and step 1 at the point; two cases in `leads/merge.test.ts`, one in `leads/write.test.ts`, more in `records/test/history/command-id.test.ts`.

Left open: F-TINB4-mergemain-6 (low), a merge in its first two steps at the restore point. The test proves that it ends and writes the records, not that finding.

The signatures of `extractLeadFacts`, `assessLead`, `decideTurn` and `ReplyContext` are unchanged.
