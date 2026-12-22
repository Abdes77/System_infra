# T07D review repair: independent review

Date: 18 December 2026. Branch `claude/final-build-t07d`, working tree over `d54c2d76`
(`git diff HEAD`, uncommitted). The reviewer did not write the repair.

## Verdict

**Approved with fixes.** The five findings are answered in the code, and the tests fail without
the repair. The reviewer found two gaps and fixed them in the working tree:

- the frozen contract records.md §6.8 and §6.9 still promised the old behaviour;
- the create path of MUST 1 had no test.

## What was checked

### 1 (MUST) `currency_mix` of a hidden `save` field

`computeStored` (`packages/records/src/store/computed.ts`) now passes `evaluateSave` either `true`
(a system write) or `hiddenFieldsOf(ctx.policy, type)`. A field in that set gives `null` on
`currency_mix` instead of refusing.

- **Policy on every write path.** Every store is built by `createRecordStore`
  (`packages/records/src/store/index.ts`), which applies `effectivePolicy`. The callers are
  `packages/server/src/context.ts` (procedures, CSV import, page actions and offline sync, which
  all go through the procedures), `packages/server/src/workflows/principal.ts`,
  `packages/server/src/inbox/records.ts`, `packages/server/src/usage-sweep.ts` and
  `packages/server-admin/src/procedures/tenant-config.ts`. `create` and `update`
  (`packages/records/src/store/write.ts`) pass that context to `computeStored` and `checkRules`.
- **System callers keep their old behaviour.**
  - `applyDeleteRules` (`links.ts`) and `fillNumbers` (`numbering.ts`) still pass
    `{ system: true }`.
  - Under `systemPolicy()` (inbox, provisioning) nothing is hidden, so `currency_mix` still
    refuses.
  - The `job` and recalculation paths do not change.
- **No visible field reads the `null`.** `effectivePolicy` is a fixpoint, so every computed field
  in any mode that reads a hidden field is hidden too. A `save` plan reads only its own record.
  Defaults are evaluated on the sent values, and hidden keys have been dropped from those. A
  computed field may not be `unique`, `required`, defaulted or numbered (`plans.ts`
  `invalid_setting`), so no unique-key refusal or required-field refusal is left.
- **Other errors.** `evaluatePlan` returns every evaluation error rather than throwing it, and
  only `currency_mix` refused. `fromFValue` does not throw, and `toMinor` stays inside safe
  integers, so no overflow can depend on a hidden value.
- **What the saver can observe:**
  - The returned row leaves hidden fields out.
  - The version always goes up by 1.
  - `history` filters changes by the reader's policy and drops entries that become empty.
  - The merge rule's `mine` never holds a computed field.
  - Search matches only against the fields the reader can see.
  - `records.computed` never computes a hidden field.
  - A `ConflictError` row is filtered.

  None of these depends on whether the hidden total became empty.
- **The stored empty value.** A user who can see the field later sees an empty value, the same as
  after a system write. Any refusal would depend on the hidden currency, so an empty value is the
  only answer that does not leak. A saver who can see the field is still refused (tested).
- **A field hidden directly.** A `save` field hidden by a role but reading only visible inputs
  also gives an empty value now. Nothing leaks either way; the behaviour is documented.
- **Accepted by design.** A rule's own result can still depend on hidden values: rules are read
  as the system (design part-07 2.24 and attack case 5, `rule_failed` with only the rule id). This
  is unchanged and outside this repair.

### 2 (SHOULD) Rule path

`checkRules` uses `path: ''` when `rule.fieldId` is in `hiddenFieldsOf` of the effective policy.
That set includes a computed field hidden only through `effectivePolicy` (tested with `double`,
`qty * 2`, `qty` hidden). The same applies to `rule_error`. A visible `fieldId` keeps its path.
This matches `formulas.plans` and `config.resolved`.

### 3 (SHOULD) `tools/checks/findings.mjs`

The logic is identical to `6c5c8d32^`, the version before T07DS15. Only comments differ
(`git diff 6c5c8d32^ -- tools/checks/findings.mjs`): `isFile` is used for proofs, and `itemsOf`
takes each whole item. `docs/THREAT_MODEL.md` was checked as follows:

- **TPERF row.** It names `packages/records/test/scope-index/leak.test.ts`, `agreement.test.ts`
  and `plan.test.ts`. All three exist, and they are the leak, agreement and planning suites of the
  scope index.
- **Print row and three T21B rows.** These now hold only paths. Their notes moved to the control
  cell with the same meaning.

`--schema` passes. The new findings test fails against the T07DS15 checker (1 failed).

### 4 (SHOULD) `docs/contracts/permissions.md` §6.2

- **Additions only.** The old line is a prefix of the new one, and the line count is the same.
- **Accurate.** `systemPolicy()` in `computed.ts` is used by:
  - `recalcJobSlice`, `computeJobValues` and `recomputeChanged`, which compute `job` values as the
    system;
  - `systemReader` and `checkRules`, which read rule inputs as the system.

  §3.10 says read conditions are not inherited.
- **Recorded.** The sha256 `5fad0d8d…` matches the file and the manifest.

### 5 (Minor) The frozen test title

`packages/permissions/test/contract/system-importers.test.ts` is byte-identical to HEAD with
"seven" replaced by "eight". The sha256 `8d4274f5…` matches the file and the manifest.

### Tests fail without the repair

With `packages/records/src/store/computed.ts` reverted to HEAD:

- `computed.test.ts` fails 2 (json and table).
- `rules.test.ts` fails 2.
- "T07D attack 5b" in `formulas.test.ts` fails with 422 `currency_mix` naming the hidden total.

The tests check values: stored totals, refusal issues, equal answers for EUR and USD, no hidden
id in the response text, and rows unchanged. Nothing was skipped or weakened.

## Findings of this review, and fixes

1. **SHOULD: the frozen records.md §6.8 and §6.9 contradicted the code.**
   - Problem: they say `currency_mix` refuses with `{ path: <field id> }` and a rule refuses with
     `path: <fieldId, or ''>`. Neither statement mentions the new exceptions for hidden fields.
   - Fix: a sentence is appended to each clause, with nothing deleted. A `save` field hidden by the
     effective policy stores no value on `currency_mix`, and a rule at a hidden field refuses with
     `path: ''`. Under `systemPolicy()` nothing changes.
   - The `docs/ARCHITECTURE.md` paragraph says the same.
   - Recorded with a `- CONTRACT` line for `docs/contracts/records.md` (sha256 `cbd1cfea…`) and
     a decision line.
   - Note: the reviewer wrote this sentence. It only describes the reviewed behaviour, but the
     next independent reading should look at it.
2. **SHOULD: the create path of MUST 1 was not tested.** Both new tests update.
   - Fix: `computed.test.ts` gains "on create too". A hidden fee is filled by a default the saver
     cannot see, EUR in one schema and USD in another. The saver's create gets the same answer for
     both. The total is stored empty for EUR and as 507 USD for USD. A saver who can see the fee is
     refused naming the total, and nothing is written.
   - It fails on the HEAD code (`ValidationError` `currency_mix`) on both storages.
3. **Note, not fixed: a hidden field's default can be refused by name.** On create, a default of
   the wrong shape is a `ValidationError` of its field (records.md §6.8), also for a hidden field.
   It depends only on the configuration and the sent values, never on hidden stored values. This
   predates the repair.

## Changed frozen files (full paths)

- `/home/user/System_infra/docs/contracts/permissions.md` (`docs/contracts/permissions.md`)
- `/home/user/System_infra/packages/permissions/test/contract/system-importers.test.ts`
  (`packages/permissions/test/contract/system-importers.test.ts`)
- `/home/user/System_infra/docs/contracts/records.md` (`docs/contracts/records.md`)

## Commands and exit codes

| Command | Exit | Result |
| --- | --- | --- |
| `vitest run` computed, rules, defaults, findings and the isolation `formulas.test.ts` | 0 | 135 passed |
| the same new tests with `computed.ts` and `findings.mjs` from HEAD | 1 | 5, 2 (create case) and 1 fail, as expected |
| `pnpm test:contract packages/permissions/test/contract` | 0 | 831 passed |
| `node tools/checks/frozen.mjs` | 0 | 52 frozen files match |
| `node tools/checks/findings.mjs --schema` | 0 | |
| `node tools/checks/findings.mjs --report` | 0 | |
| `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` | 0 | 3773 deleted |
| `pnpm verify` | 0 | 12 m 49 s; 959 files, 34309 tests passed |
| `pnpm kpi:k1 --gate` | 0 | 0 leaks, 1605 cases |
| `pnpm kpi:k2 --gate` | 0 | 100 %, 12524 cases |
| `git checkout autobuild/kpi.json` | 0 | restored |
| `node tools/checks/frozen.mjs --reviewed` | see the report to the caller | run after this file was written |

## Second reader: records.md §6.8/§6.9 sentences

An independent reader who did not write the sentences or the repair. Read only; no test suite run.

**Verdict: PASS. The two sentences are accurate and complete. Nothing was changed.**

Checked against the code (`packages/records/src/store/computed.ts`, `write.ts`, `index.ts`,
`access.ts`, `formula/classify.ts`, `formula/plans.ts`, `system.ts`):

- **Which policy.** `createRecordStore` (`store/index.ts`) sets `ctx.policy` to
  `effectivePolicy(deps.policy, deps.schema)`. `create` and `update` (`write.ts` lines 302/307 and
  521/526) pass that `ctx` to `computeStored` and `checkRules`. `hiddenFieldsOf` reads `hidden` of
  `policy.types[type.id] ?? policy.all`, the same entry as `access.ts` `ruleOf` and `classify.ts`
  `entryOf`. So "the store's policy as `effectivePolicy` makes it" is right. It covers fields hidden
  directly and computed or number fields hidden through `effectivePolicy`.
- **`currency_mix` (both create and update).** `evaluateSave` throws only when
  `quiet !== true && !quiet.has(fieldId)`. A hidden `save` field gets `out[fieldId] = null` and is
  deleted from `whole`. On create, no value is stored ("stores no value"). On update, the stored
  value is removed ("removes the stored value"). Both match the existing wording for other
  evaluation errors in each clause.
- **The parenthesis "a visible `save` field reads no hidden field, so it still refuses".** This
  holds. `formulaMode` makes a formula `save` only when it is not cross-record, has no needs, is
  not volatile and reads no `read` field, so it reads only its own row. `effectivePolicy` hides any
  computed field that reads a hidden field of its own type, including a hidden computed field at
  any depth, or any custom field of a type the policy may not read. System fields are never hidden.
  Read conditions do not matter for own-row reads.
- **Rules.** `checkRules` computes `path` before the code is known:
  `rule.fieldId === undefined || hidden.has(rule.fieldId) ? '' : rule.fieldId`. So `path: ''`
  applies to `rule_failed` and to every kind of `rule_error`: an evaluation error, a `partial`
  input, or a store refusal while inputs load. This holds on create and update, including a merged
  update. §6.8 names both codes. §6.9 says "refuses with `path: ''`" and "as in §6.8", which covers
  both.
- **`systemPolicy()`.** Its `all` has `hidden: []`, reads every type and has no type entries.
  `effectivePolicy` then hides nothing (`hidesSomething` is false), so `hiddenFieldsOf` is empty and
  both refusals are unchanged. The store's own system writes (`links.ts` clear rule,
  `numbering.ts` fill, the job and recompute paths) pass `system: true` or `true` and are not
  affected.
- **Consistency.** The sentences agree with the rest of §6.8/§6.9: the base rule "`currency_mix`
  refuses ... `{ path: <field id> }`" and "`{ path: <the rule's fieldId, or ''> }`" are stated as
  exceptions, not contradicted. They agree with permissions.md §3.10, where the effective policy is
  the store's policy and `H` includes inherited hiding. They agree with §6.2: `hiddenFieldsOf` uses
  the saver's policy, not `systemPolicy`, and §6.2's uses of the system policy are unchanged. They
  also agree with the `docs/ARCHITECTURE.md` paragraph.
- **Added text only.** `git diff HEAD -- docs/contracts | grep '^-[^-]'` is empty. That grep
  cannot see a changed list-item line, because such a line starts with `--`. So I also compared
  every changed line of HEAD with the working tree. records.md lines 164 and 169, and
  permissions.md line 82, are each the old line followed by appended text. Nothing else differs,
  and the line counts are the same: 235/235 and 118/118.
- **CONTRACT line.** `- CONTRACT 2026-12-18 | file: ... | sha256: ... | clause: records.md §6.8,
  §6.9 | reason: ... | review: autobuild/reports/T07Dreviewfix.review.md` uses the same format as
  the T07DS07 and T07D close lines. Its sha256 `cbd1cfea13d4951650410be8913bea8df1aafad7f2e46e96a71bcfc0990ca5c6`
  equals `sha256sum docs/contracts/records.md` and the entry in `tools/contract-frozen.json`. The
  permissions.md line (`5fad0d8d…`) also matches both.
- **Commands.** `node tools/checks/frozen.mjs` exited 0 ("52 frozen files match the manifest").
  `node tools/checks/frozen.mjs --reviewed` exited 0 ("... and are reviewed").

Notes. Neither note blocks the change, and neither needed an edit:

- `rules.test.ts` covers the hidden `path: ''` for `rule_failed`, for a field hidden directly and
  for one hidden through `effectivePolicy`. No test covers a `rule_error` at a hidden field. The
  code takes `path` before the code on one line, so the behaviour is the same, but a case would pin
  it down.
- `hiddenFieldsOf` does not filter `hidden` to the type's own field ids, as `access.ts` `hiddenOf`
  does. It is only asked about the type's own `save` field ids and rule `fieldId`s, so the result
  is the same.
