# Independent review: T08ES15 hardening (PR 46, head 0f8636ba)

Opus high, did not see the work, 12 December 2026.

# Independent security review: T08ES15 (commit 5eec2b0b), final state on origin/claude/final-build-t08e (0f8636ba)

Reviewer did not write this code. I changed nothing in the repository. Tests ran in a temporary worktree, which I have since removed.

## Verdict: DEFECTS

There is one medium defect in the permission boundary. The "runAs bounded by the author" invariant does not hold end to end for `runAs: trigger`. There are also three low findings. Everything else under items 1 to 5 held up when I checked it.

Test run: `pnpm vitest run packages/server/test/workflows packages/permissions/test/workflow-principal-matrix.test.ts packages/server/test/isolation` ran 54 files with 2697 tests passed and 2 skipped (exit 0). `node tools/checks/egress-only.mjs` passed.

---

## D1 (MEDIUM): a `runAs: trigger` workflow reads, and sends out, rows its publisher cannot read

**Where**
- `packages/server/src/workflows/publish-check.ts:336-355` (`triggerWriteIssues`) and `:531-541` (what a trigger workflow is judged on).
- `hiddenFor` at `:81-91` treats a type whose read rule is `{allow:true, when:…}` as fully visible.
- Runtime path:
  - `triggers.ts:226-228`: the principal is the saver (`versionActorOf`).
  - `runs.ts:300-302`: `principal_user_id = startedBy`.
  - `principal.ts:79-97`: the saver's `accessFor` store.
  - `plans.ts` (around line 150, `principal.store.get(run.typeId, run.recordId)`, and `evalOnRecords(principal.store…)`).
  - `steps/email.ts:155-160`: the mail is rendered as the principal and sent to formula addresses.
  - `steps/createRecord.ts:90-99`.
  - `steps/callConnector.ts:61-95`.

**What happens.** T08ES18 bounds a trigger workflow's writes: create and update must be allowed to the publisher with no condition, and value keys must not be hidden or read-only. Names are bounded only at type and field level. Nothing bounds what the run reads at row level. The formulas in email bodies and addresses, connector inputs and `createRecord`/`updateRecord` values all run as the triggering user. So they see every row that user can read, including rows the publisher's own read condition excludes. A service-role workflow that reads the same rows is refused, because `coverIssues` is conservative about conditions. The trigger workflow is let through.

**Concrete failing scenario**
1. Mover M holds `config.edit.workflows` and `config.publish`.
2. On Ticket, M's read rule is limited: `read: {allow:true, when: <own / priority empty>}`. On Note, M has read-all and create-all.
3. M publishes a workflow with:
   - trigger: Ticket `created`/`updated`
   - `runAs: {kind:'trigger'}`
   - one step: `email` to `"drop@attacker.test"`, body `{{ subject }} / {{ priority }}`. Alternatively, `createRecord` on Note with `text = subject`.
4. `workflowPublishIssues` returns `[]` for both versions. The same body with `runAs: role` on a role that reads all tickets gets `run_as_exceeds`.
5. A manager who reads all tickets now saves a ticket M cannot read. The run is built as the manager and renders the ticket's values. The email goes outside the tenant, or the values are copied into a Note that M can read.

**Proof.** I wrote a scratch pure test against the branch code (not committed; copy at `/tmp/claude-0/s/960424048825/scratchpad/t08e15-exfil.test.ts`). It passed:
- the role version is refused;
- the trigger version's email and copy both pass with no issues.

**Why it is a defect.** Design 2.25 says "a member cannot use a workflow to act beyond their own rights". T08ES18 says "its author cannot make a wider user's action carry out what the author may not". The THREAT_MODEL row "A workflow as a way to act beyond one's rights" names "the author's rights for `runAs: trigger`" as the control. Nothing in `docs/security/findings.json` (F-21 to F-24) or DECISIONS accepts this residual.

**Suggested fix (one of these):**
- (a) Judge trigger workflows' read reach as `coverIssues` does. A formula or template naming a field of a type whose read the publisher holds only under a condition would be `run_as_exceeds`. This is the same conservatism as the writes.
- (b) Forbid outward effects (`email` to formula addresses, `callConnector`) and cross-type copies in `runAs: trigger` workflows unless the publisher reads the named types without condition.
- (c) Owner accepts it as a finding.

Whichever is chosen, add a K2/procedure test for it.

## L1 (LOW): the per-tenant quotas are check-then-act and can overshoot under concurrency

Three checks read usage without a lock and count it later in a separate commit:
- `runs.ts:420-424`: `runsPerMonth` is read with `monthUsage` and no lock.
- `steps/callConnector.ts:80-82`: the call happens before the count is committed.
- `steps/email.ts:165-169`: the check is before the claim, and the send is outside any transaction.

`addUsage` (`usage.ts:41-51`) upserts later. N concurrent `automation` jobs can all see `used = limit - 1` and all proceed. For email that is up to 20 addresses each over `emailsPerDay`. The overshoot is bounded by worker concurrency, so this is low.

Fix: take `select … for update` on today's `workflow_usage` row (or an advisory lock per tenant) before checking. Or reserve the count in the claim commit, as the email claim already locks the step run.

## L2 (LOW): read-only preview blocks `workflows.start` but not other run-advancing calls

T08ES15/16a refuse `workflows.start` under a read-only preview or a preview as roles (`procedures/workflows.ts:737-739`). They do not refuse these:
- `approvals.decide` (`procedures/approvals.ts`; it has no preview handling);
- `workflows.retry` and `workflows.cancel`.

These are real effects made from a preview. A decision resumes a run that then writes records as its principal. This is not an escalation: the actor's own identity, assignee check and published grants still apply. It does contradict "a click in the builder's preview changes nothing".

## L3 (LOW, test quality): `harden.test.ts` checks source text, not behaviour

`harden.test.ts` (the T08ES15 test) asserts regexes over source text, for example `toContain('const principal = await principalFor(ctx.db, run, stepRun.id);')`. It guards structure and will break on harmless refactors. It does not prove behaviour. The behavioural proofs are in `permissions.test.ts`, `isolation/workflows.test.ts`, `isolation-jobs/workflows.ts`, `exactly-once.test.ts`, `chain.test.ts`, `limits.test.ts` and `hooks.test.ts`, and they do cover items 1 to 5. There is no behavioural test for D1 and none for the concurrency in L1.

---

## Checked and holding

### (1) Tenant isolation
- Every job decodes UUID-only payloads and re-reads them in `ctx.db`, the job's own tenant. The job runner opens `getTenantDb(tenantId)` and checks the event row inside the tenant first (`jobs/src/run.ts:294-307`). Every query is filtered by `tenant_id = $1` from `tx.tenantId`:
  - `workflows-step.ts:87-108`;
  - `workflows-trigger.ts:42-49`, where `versionActorOf` finds no version for another tenant's record (`triggers.ts:226-227`);
  - `workflows-escalate`, `workflows-fire` (`schedules.ts:174-180`) and `workflows-cleanup` (all `delete … where tenant_id = $1`).
- `startRun` refuses a transaction of another tenant (`runs.ts:404-406`).
- Hooks take the tenant from the host only (`routes/hooks.ts`, `hooks.ts:381-395`).
- The in-process caches are keyed by tenant: the trigger index (`triggers.ts:54,72-89`) and plans (`plans.ts` key starts with `tenantId`).
- No raw connections and no `platform` joins in the engine.
- The K1 cases (`isolation/workflows.test.ts`) and the six `tenant job` cases (`isolation-jobs/workflows.ts`, with B and C ids for every job) pass.

### (2) Permissions
- The principal is rebuilt at every step (`workflows-step.ts:258`):
  - a user: membership now, plus `accessFor` on the published configuration;
  - a role: the live published role through `buildServicePolicy`, with an actor that has no user (`principal.ts`).
- Record writes go only through `ctx.principal.store` with the step run's `command_id` (`createRecord.ts:96-99`, `updateRecord.ts:62-93`).
- Hidden fields are removed by the store and by `hiddenFor(principal)` in planning. History `old` values are read through the principal's store.
- Role runs are bounded by `coverIssues` and `conditionIssues` at publish and rollback (`publish-check.ts:525-530`). Upgrades are checked too (T08ES18b).
- Trigger-run writes are bounded (T08ES18). Its reads are not (D1).
- Button start (`procedures/workflows.ts:731-781`):
  - a read-only preview or preview as roles gets `FORBIDDEN`;
  - the clicker's published roles are checked;
  - the clicker's published store must read the record (`publishedStore`, T08ES15).
- Approval decisions require an assignee row of the caller, under lock (`approvals.ts:176-265`).

### (3) No code execution or SSRF
- No `eval`, `new Function` or dynamic import in the engine.
- Formulas go through `@erp/formula` parse, check and evaluate. Conditions are JSON (`parseExpr`). Templates go through `parseTemplate`.
- Outgoing calls go only through `callConnector` and then the egress gate. The `egress-only` check passes. Email goes through `sendEmail`, and push through egress (2.44).

### (4) Limits
- Chain depth is at most 5 (`MAX_RUN_DEPTH`, `depthOfWrite` via `commandIdOf`).
- A run has at most 200 steps (`STEP_LIMIT`), and bodies are trees.
- Per-month runs and calls, and per-day emails, are counted in the same commit as what they count. T08ES15 also counts emails a failing step already sent (`email.ts:120-139`, `advance.ts:175-186`).
- `workflows.active` is checked at publish. There are 200 recipients per notify or approval, 20 addresses per email, and 120 accepted hook calls a minute.
- A tenant in the `restricted` or `shut` billing stage pauses writing steps and escalations (`again` 3600) and starts no runs.

### (5) Replay and idempotency
- `trigger_key` is unique per workflow, with `on conflict do nothing`.
- Record steps replay by `command_id`. F-24 is accepted (a replay can answer `not_found`).
- Email: the claim moves `none` → `sending` → `sent` under a row lock, with per-address idempotency keys.
- Connector calls use the step run id as the idempotency key.
- `advanceRun`'s `lockOpen` turns a second delivery into nothing (`StaleStepError`).
- Only the wait's own outbox job wakes the wait.
- Approval decisions use `claimCommand`.
- Hook digests are kept as receipts. A replay within the 300 s window is refused, and runs keep `hook:<digest>` for 400 days.
