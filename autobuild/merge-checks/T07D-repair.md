VERDICT: OK TO MERGE

Independent review of the T07D repair, `git diff d54c2d76 a55b3272` (commit on `origin/claude/final-build-t07d`). It checks the repair of the findings in autobuild/merge-checks/T07D.md (on origin/claude/final-build). I read the code with `git show` and `git diff` and did not check out, commit or push anything. Line numbers are at a55b3272.

I ran `node tools/checks/findings.mjs --schema` on an export of a55b3272 and it exits 0. I could not run vitest because no node_modules are installed in this container, so for the tests I traced the code by hand.

## MUST

None.

## SHOULD

None.

## NOTE

- **MUST 1 is fixed on every user save path.**
  - `computeStored` (`packages/records/src/store/computed.ts:476-494`) passes `hiddenFieldsOf(ctx.policy, type)` (`:431-434`). `evaluateSave` (`:521`) refuses on `currency_mix` only for a field that is neither a system write nor hidden from the saver. A hidden field gives `null`, the same as any other evaluation error.
  - `hiddenFieldsOf` resolves the type policy the same way as `ruleOf`/`hiddenOf` in `store/access.ts:35-42` (`types[id] ?? all`).
  - The policy is always the effective one: `createRecordStore` (`packages/records/src/store/index.ts:20`) applies `effectivePolicy`, so any `save` field that reads a hidden field is itself hidden.
  - `save` fields read only their own record (`formula/plans.ts:146-154`; `cross` and `needs` make a formula `job`/`read`). So no visible `save` field can refuse because of a hidden value or a record the saver cannot read.
- **All user paths go through the same code.**
  - The only user callers are `store/write.ts:302` (create) and `:521` (update, which includes merged updates).
  - Import, workflow steps (`packages/server/src/workflows/steps/updateRecord.ts:75-87`, `ctx.principal.store`), device/offline uploads and `records.*` procedures all reach these through a store built by `createRecordStore`.
  - The other callers of `computeStored`/`evaluateSave` are system writes, which were already quiet: `links.ts:407`, `numbering.ts:252`, `computed.ts:1176` and `:2008`.
  - The reply does not vary with the hidden value: in both cases the save succeeds, and the computed field is removed from the reply by `visibleValues`. The execution path is the same, so no meaningful timing difference exists.
- **The new tests would fail on the old code.**
  - `packages/records/test/store/computed.test.ts:401` (update) and `:451` (create, with a hidden default in EUR and in USD) expect a save and the same answer for both currencies. The old code threw `ValidationError currency_mix`.
  - Each test has a control: a saver who can see `fee` is still refused, naming `money`.
  - Attack case 5b in `packages/server/test/isolation/formulas.test.ts:623` repeats this end to end over HTTP and searches the reply text for the hidden ids, keys and message. Its controls are the visible sum and A's owner.
- **Data-effect note (accepted, recorded).** A saver who cannot see an input can save a row whose hidden `save` field becomes empty where the currencies mix. A saver who can see the input would be refused instead. This matches system writes, and records.md §6.8/§6.9 and DECISIONS ("T07D review repair", MUST 1) record it. This trades integrity for confidentiality, which is the right order (permissions.md §3.4). The owner may want to know that a stored total can become empty this way.
- **SHOULD 2 is fixed.**
  - In `checkRules` (`computed.ts:1524-1526`) a single `path` variable serves both `rule_failed` and `rule_error`. It is `''` when `rule.fieldId` is hidden under the effective policy, including computed fields that are hidden only through `effectivePolicy`.
  - Tests: `packages/records/test/store/rules.test.ts:283` covers a hidden field and an inherited hidden computed field, with a control. Case 5b covers a rule shown at the hidden fee.
  - `ruleId` is still returned. It is configuration, not data, and the probing channel through rules stays as accepted by design (2.24).
- **SHOULD 3 is fixed and is at least as strict as main.**
  - The logic of `git diff origin/main a55b3272 -- tools/checks/findings.mjs` is identical to main. The diff contains only comments: `isTestPath` and `readdirSync` are gone, `itemsOf` takes the whole item again, and `isFile` is required.
  - The findings test gains a stricter case (`tools/checks/test/findings/findings.test.ts:128`): a folder with a test file, an empty folder, a trailing note and a second path each fail, with a control. No case was removed.
  - The THREAT_MODEL rows that relied on the loosened check now name single files, and their notes moved to the control cell. The check passes.
- **SHOULD 4 and the contract text are accurate and recorded.**
  - permissions.md §6.2 gains a correcting sentence. It names both system uses of `computed.ts`: rule inputs, and `job` values via `recalcJobSlice`, `computeJobValues` and `recomputeChanged`.
  - records.md §6.8 and §6.9 each gain the two exceptions for hidden fields.
  - Each change has a `- CONTRACT` line in docs/DECISIONS.md, and the sha256 values match the files at a55b3272 (5fad0d8d…, cbd1cfea…, 8d4274f5…). `tools/contract-frozen.json` was updated to match, with a review in `autobuild/reports/T07Dreviewfix.review.md`.
  - The §6.8/§6.9 change relaxes a refusal only for fields the caller may not see, so no confidentiality guarantee is loosened. It is the narrow integrity trade-off described above, and it is recorded.
- **No test was weakened.**
  - All test changes are additions.
  - The frozen test `packages/permissions/test/contract/system-importers.test.ts:56` changes only the word "seven" to "eight" in its title, and that change is recorded with a CONTRACT line. No assertion changed.
