# TINB4S07b: independent review of the job `inbox.leads.assess` and its hooks

Four problems found and repaired, each with a test. I read the brief and the diff first. The first lines of the builder's
report came up in one early command; I read the rest only after I had written down my own findings.

## Repaired

1. **High: a lead that is won, lost or merged still cost a model call** (point 1 of the brief). The run now ends before
   the model, without a turn row, after it has ended an open write (`isWritable` in `leads/write.ts`, `leads/job.ts`).
   Such a message still costs two small changes (the claim and the end). That keeps the fold, and a `mark_not_a_fit`
   category given meanwhile. Open again, the next message assesses the lead from its whole history.
2. **High: the month's quota `ai.tokens_month` was not read** (point 2). Main has what a job needs: `quotaRefusal` of
   `limits/quota.ts`, the function the request path uses for `ai.ask`. The job calls it before the model, with the limits
   of the runtime row it read. Past the quota: no model call, turn `limit`, `error_code` `ai_tokens_month`, no failed run;
   the first message of the new month is assessed. **It refuses only where the tenant's limits are enforced**
   (`limits.enforce` or `LIMITS_ENFORCE=1`). In `observe` mode, the default, it only counts `over.ai.tokens_month`, as
   every quota on main does.
3. **Medium: the sweeper still queued a write every 5 minutes for ever while no model is ready** on the tenant's route:
   the job stops before it reaches the write. The sweeper now drops it, as it does with the feature off.
4. **Medium: the same endless loop for a deleted lead.** Once the ingest has taken the lead's state row away, the job did
   not find the lead and left the write open. It now finds a lead that has an open write, and ends that write.

`docs/DECISIONS.md` has three lines (1; 2; 3 and 4 together).

## Tests

`job.test.ts` has 8 new cases (34 in all). Each repair was taken out once, and its cases turned red: 1 four cases, 2 one,
3 one, 4 one. No existing test was changed.

## Checked, no change needed

- **Point 3, registered under `inbox.core`**: without `inbox.ai.leads` the handler does one read (the runtime row) and
  stops: no turn row, no write, no model. An outbound message costs no read in the handler.
- **Point 4, other readers of `inbox_ai_turns`**: the reply count in `claim.ts`, both queries in `cannot-answer.ts`,
  `undoQueued`, `repairLostTurns` and both in `sweep.ts` go through `message_id`, which an assessment's turn does not have;
  `opt-out.ts` reads the outcome `opted_out`; `turnOutcome` reads by id. None can take an assessment for a reply.
- **Tenant boundary**: message, lead and conversation are looked up in the run's tenant only; the isolation entry really
  assesses A's message and checks that nothing of B or C is sent.
- **What the model gets**: message texts, authors, times and platforms; no lead field. No transaction is open during the
  call, and the route comes from the same runtime row as the readiness check.
- **Website visitors**: the check comes before any write and again after the model answered. An unknown channel kind
  counts as proven in both checks alike, as in `provenIdentitySql`.
- **The fold loses no message**: an event's time is the start of the ingest's last change, and the message record is
  written before that. An event ends unassessed only when a run that began later has finished.
- **Hooks**: the reply's and the merge's events are written inside their own changes. No text is in the turn row, the
  audit rows or the events.

## Left as it is

- A `mark_not_a_fit` event that waits out its minute while its lead is merged away ends without effect, because its
  conversation is no longer that lead's (the brief's rule). The kept lead is assessed from all messages, without the category.
- The quota's usage is cached for 60 seconds per process and does not count this process's own job tokens in between, so a
  tenant can pass the quota by up to a minute of assessments. The daily limit still holds.
- F-TINB4-S07b-1 in `autobuild/FINDINGS.md` now concerns `inbox.reply` and the workflow step `ai` only.

## Runs

- `pnpm test` of `inbox/leads`, `inbox/ai`, `inbox/sweep.test.ts`, `isolation/jobs.test.ts` and `limits`: 46 files, 963 passed.
- `pnpm kpi:k1 --gate`: 0 leaks, 2580 cases, 0 failed, tenant jobs covered 53 of 53.
- `--only typecheck`, `--only lint`, `--only check`, `pnpm check:no-crm-code`: ok.
- Full verify after the last code change: 58,601 passed, 0 failed, 50 skipped. `job.test.ts` took 10.9 s (limit 20 s).
- KINB1 and K4 were not measured again: the ingest and the migrations are unchanged, and a tenant without the feature
  runs the same path as before.

No file under `packages/*/test/contract/**` or `docs/contracts/**` was changed. `THIRD_PARTY.md` has the rows for `job.ts`
and `job.test.ts`; the review copied nothing.

Verify: exit 0 in 1417 s
