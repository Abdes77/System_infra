STATUS: DONE

# TADVS03: the kind `event` in the format, checked, published and shown

- **`format.test.ts`**: every one of the 61 cases of `event-workflows.json` gives exactly its `issues`, from `treeIssues` and from
  `workflowIssues`. Passed.
- **`events.test.ts`**: topics and names unique; every name matches `^[a-z][a-z0-9_]{0,39}$`, `input.<name>` parses and its scope
  entry is `text`; every name of `Object.prototype` (`__proto__` too) is refused as a topic and as an input. The full typing
  (`input.<name> & ""` is right, `+ 1` is `type_mismatch`, another topic's name is `unknown_name`, `input.accountId` is `syntax`)
  and that each feature is a key of `FEATURES` are in `packages/config/test/workflow-check.test.ts`. Passed.
- **Corpus**: two valid and five refused files `trigger-event.*.json`; both generators draw the kind; the exact lists hold 17 values
  and 15 types. Passed.
- **`publish.test.ts`**: `stackCodes` of every case; for all five trigger kinds (compared with the contract's list, so a sixth
  cannot be forgotten) `stackIssues` and `workflows.check` agree on `run_as_required`; an event workflow is written, checked and
  published through the API; `workflows.list` and `workflows.runs` answer `event` (the run is a row put into the table: nothing
  starts one yet). Refused: key off (`feature_off` at `ops.0`, the key in `features` of the check), a person (`run_as_required`), a
  role that is gone (`missing_ref`), a role with more rights (`run_as_exceeds`), a formula on another topic's input and a `notify`
  that names the trigger's record (both `invalid_formula`). Passed.
- `node autobuild/steps/tadv-checks.mjs tests` with the paths of the brief, in one run: 144 files, 2,867 passed, 2 skipped (one each in
  `exactly-once.test.ts` and `latency.test.ts` of `packages/server/test/workflows`, neither touched here); `tadv-checks tests: ok`
- `tadv-checks free: ok`; `tadv-checks scope: ok`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `node autobuild/steps/tadv-checks.mjs save TADVS03`, on the final code:

Verify: exit 0 in 1488 s (1555 test files, 59451 tests)

Of these, 59,403 passed, none failed and 48 were skipped (the same number as in TADVS02A). An earlier full run was green too (1033 s),
but a later run of the step's tests failed once; see the first deviation. The record above was made after the repair.

Rule 14: nothing to search for: our own format, permissions and checks. Used what exists: zod, `uniqueList`, `membersEnv`, the
helpers `grantWorkspace`, `tenantRows`, `insertSql`.

Deviations:
- **`packages/server/test/billing/support.ts` changed, outside "Owns".** This helper gives the shared test plan `standard` every feature
  key it does not name. The new key was not named, so after a billing test every tenant on that plan had it, and "refused while the
  key is off" failed. The key is now on the helper's list, as every earlier key is, and the rows it had left in the local test
  database were deleted. Checked after the last full run: `standard` does not have the key. Another test database in which the
  tests ran between the two states would still hold the row in `platform.plan_features`. No product plan was ever given the key.
- `where` is one strict object per topic, not a record with a check behind it, so an unknown name is refused at its own path.
- A body of a wrong shape is refused at saving with 400 by the input check of the API, as for every kind, not with 422.
- `publish-check.ts` and `config-edit-rules.ts` needed no change; `publish.test.ts` proves it (add, update, restore, publish).
- `workflow-check.ts`: comments only.
- For the reviewer: builder help (`packages/server/src/ai/builder-help.ts`, not changed) shows its model the JSON schema of the whole
  format, so also the event topics, whether the key is on or not. It does the same with `webhook` today; a proposal
  that needs a key that is off is refused by `featureIssue`.

Frozen file changed: `docs/contracts/configuration.md`, clause 4.2, with `tools/contract-frozen.json` and its record line in
`docs/DECISIONS.md`. The line names `autobuild/reports/TADVS03.review.md`, which the review still has to write.

Provides:
- `@erp/workflow`: `WORKFLOW_EVENTS: readonly WorkflowEventDef[]`; `WorkflowEventDef { topic; feature; inputs: readonly
  WorkflowEventInput[] }`; `WorkflowEventInput { name; member }`; `Trigger` with `{ kind: 'event'; topic: string; where?:
  Record<string, string[]> }`; `WORKFLOW_LIMITS.eventWhereNames` 5, `eventWhereValues` 20, `eventInputChars` 200.
- Feature key `advertising.workflows`, off. TADVS05B takes the second half of its description away.
- `workflowTriggerKindSchema` with `event`; the builder's list facts `{ kind: 'event', topic, inputNames }`.
- For TADVS05A: `StartTrigger` in `packages/server/src/workflows/runs.ts` does not have the kind yet; `isStartable(body, 'event')`
  works as it is. Cutting at 200 characters and leaving out a missing input are written in `docs/WORKFLOWS.md` and not built yet.

Screen: the builder's workflow list and the run history must word the kind `event` (topic and inputs) when they are drawn. They read
`workflowListRows`, `workflows.list` and `workflows.runs`. No catalog text was added, because no screen reads these yet.

For the chain session: for `NOTES.md` section 8, because the table in Q41.2002 still shows the members as names. Rule: an input of an
event has a name in the workflow, lower case with `_` (`^[a-z][a-z0-9_]{0,39}$`), and a member, written as the sender writes it.

| Topic | Inputs (`name` ← `member`; the same word where only one is given) |
| --- | --- |
| `advertising.started` | `only` |
| `advertising.stopped` | `level`, `cause` |
| `advertising.change.applied` | `account_id` ← `accountId`, `change_id` ← `changeId`, `kind` |
| `advertising.limit.near` | `account_id` ← `accountId` |
| `advertising.funds.received` | `charge_id` ← `chargeId`, `purpose` |
| `advertising.funds.failed` | `charge_id` ← `chargeId`, `code` |
| `advertising.lead.received` | `receipt_id` ← `receiptId`, `account_id` ← `accountId`, `platform`, `type_id` ← `typeId`, `record_id` ← `recordId` |

Size: about 210 + 850 lines, and 130 lines of documents

Skipped: none; no live check belongs to this step.
