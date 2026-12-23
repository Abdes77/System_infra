# TADVS03: review

Three problems found and repaired; the format, the check, publishing and the lists are right.

## Found and changed

1. **Should be fixed: the shared test plan could still hold the key.** The builder took `advertising.workflows` out of the plan
   `standard` in `packages/server/test/billing/support.ts`, but a second helper makes the same plan:
   `ensurePlan` in `packages/server/src/testing.ts` (used by `seedTenant`). It gives a new plan every key it does not name. On a
   fresh database (CI) the first test file to seed a tenant would make `standard` with the key, and "refuses the draft while the
   key is off" would then depend on the order of the files. Locally it did not show, because `standard` existed already. The key
   is now on that list too. The new test in `publish.test.ts` seeds a tenant on a new plan and reads its keys; it failed without
   the repair and passes with it. This concerns test plans only: no product plan had the key.
2. **Minor: a text for users was no longer true.** `run_as_required` in the catalog said "started on a schedule or by an incoming
   call", and the code is now given for an event workflow too. It now names the event; the test language was generated again
   with `pnpm i18n:test-language`. No text was added.
3. **Trivial: `about` of `trigger-event.valid.json`** spoke of a formula the file does not have. The words were cut; body and
   issues are unchanged.

Two lines for 1 and 2 were added at the end of `docs/DECISIONS.md`.

Changed after the full run: `packages/server/src/testing.ts`, `packages/server/test/advertising/reach/publish.test.ts`,
`packages/i18n/locales/en.json`, `packages/i18n/locales/ar-XB.json`, `packages/workflow/test/corpus/trigger-event.valid.json`

## The changed frozen file

`docs/contracts/configuration.md`, clause 4.2. **The new words are what the code does:** `run_as_required` is given for a
`schedule`, `webhook` or `event` trigger whose `runAs` is not a role, in `packages/config/src/format/stack.ts`, and with the same
condition in `packages/server/src/procedures/workflows.ts`. Nothing else in the clause changed. The hash in
`tools/contract-frozen.json` and in the record line of `docs/DECISIONS.md` is that of the file. No file under
`packages/*/test/contract/` changed.

## Checked

- **Every place that reads the trigger kind** (search for `'webhook'`, `trigger.kind`, `triggerKind`, `trigger_kind`):
  - `scope.ts`, `refs.ts`, `trigger.ts`, `list.ts` in the builder, `stack.ts`, `workflows.ts`: know the kind.
  - `workflow-check.ts`, `publish-check.ts`, `tree.ts`, `issues.ts`: ask for `record` or `button` by name, so an event has no
    trigger record; right without a change.
  - `config-edit-rules.ts` reads `workflowFeatureUnits`, also for a restore.
  - `runs.ts`: `StartTrigger`, `triggerKeyOf` and `triggerColumns` do not have the kind. Nothing can start such a run:
    `isStartable` compares the kind, so the button, the schedules, the hooks and the record trigger all pass it by. TADVS05A.
  - `starters.ts`, `offers.ts`: no starter and no offer, as the brief says.
- **A way to publish an event workflow that runs as a person:** none found. Publishing calls `stackIssues` in both storages, and so
  do the store for provisioning and upgrades and the staff's template store. A rollback does not call it, but goes only to a version
  that was published, so checked. `startRun` would also refuse such a body with `no_user`, since `startedBy` is null.
- **A body saved today** reads as before: the trigger union only got a member, and the four old shapes are untouched.
- **An old build and a body of the new kind:** it refuses the whole stored configuration of that tenant (`parseConfigDoc` checks
  every body), not just the workflow. That is how the format treats every added value. The same holds for a topic added later.
- **The shape:** all 61 cases, `__proto__` and the other names of `Object.prototype`, members that are undefined, the count before
  the names. The JSON schema for builder help is made without a loss of the names per topic, for input and output.
- **Names and members** against section 4 of `TADV-contract.md`: equal.
- **Tests:** they assert what they claim; nothing was weakened. The exact lists only grew.
- **Rule 7:** no copied file, nothing for `THIRD_PARTY.md`.

## For the later steps

- TADVS05B, before it takes the second half of the key's description away: no build older than this step may be serving or be the
  target of a rollback when the first tenant gets `advertising.workflows`; see "An old build" above. A later topic needs the same
  order: the build first, then its key.

## Commands

- `node autobuild/steps/tadv-checks.mjs tests` with the paths of the brief, `packages/i18n` and `packages/server/test/billing`:
  161 files, 3,114 passed, 2 skipped, ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `node autobuild/steps/tadv-checks.mjs free` and `scope`: ok
- The full `pnpm verify` was not run, as the brief says for this review.
