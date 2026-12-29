# TIMPCS05 · The operations

## Outcome

A person with the right to change the workspace gets ready draft operations for the set-up; everybody else gets none and learns nothing. The call changes nothing.

## Read

- autobuild/SPEC.md (Q40.519, Q40.523); autobuild/steps/DIFFERENCES.md (D9, D16, D17, D34); docs/design/part-40-settings.md P2, P3, P10, 4.3, 5.1 (step 4), cases 53 to 55
- packages/server/src/intake/setup.ts, procedures/intake/setup.ts (TIMPCS04, TIMPCS04a); packages/server/src/intake-setup/{ops,types}.ts
- packages/server/src/procedures/builder.ts (`draftGet`, `draftApply`: only read), packages/server/src/config-edit-rules.ts (`grantOfKind`, `THEME_FEATURE`)
- packages/config/src/{limits.ts (`configLimitsOf`),server/contract.ts (`DraftView`)}; packages/server/test/isolation/intake-setup-cases/ops.ts

## Owns

- packages/server/src/intake/setup.ts, procedures/intake/setup.ts, packages/api-contract/src/contract/intake/setup.ts
- packages/server/test/intake/setup-ops.test.ts (new); packages/server/test/isolation/intake-setup.test.ts (`BUILT`: `ops`); docs/ARCHITECTURE.md (the row `intake.setup`)

## Do not change

- `packages/server/src/procedures/builder.ts` and `publishing.ts`, `packages/config/**`, `packages/permissions/**`, `packages/records/**`,
  `packages/intake/**`, `packages/server/src/intake-setup/**` (a defect there: report it, do not repair it), `docs/contracts/**`,
  every `test/contract/**`, every screen. No row in `autobuild/UI_DEFERRED.md`.
- Files of tracks TIMPS and TIMPS2, built now on other branches: `intake/{load,rows,undo}.ts`, `contract/intake/{load,undo}.ts`,
  `intake/settle.ts`, the jobs of a load and an undo.
- packages/server/test/isolation/intake-setup-cases/**

## Interfaces

`intake.setup.ops`, effect `read`, {projectId, expectedRevision} →

```ts
| { state: 'ready'; baseVersion: number; expectedRev: number; batches: DraftOp[][] }
| { state: 'nothing' }
| { state: 'not_allowed'; missing: { features: string[]; grants: string[] } }
| { state: 'not_ready'; problems: { key: string; code: string }[] }
| { state: 'draft_open'; own: false } | { state: 'draft_open'; own: true; expectedRev: number }
```

In this order, and no later answer shows in an earlier one:

1. `NOT_FOUND`; `CONFLICT` `version` for another revision or a plan that changed since; `already_settled`.
2. `setupOps(items, wishes, live, room)` with `live` = **all** objects of the published configuration (`publishedConfig`), so that a new key is free also among hidden ones, and
   `room` = `configLimitsOf(t.limits)` for objects less those of the workspace's own document.
3. **The rights**, from `t.features` and `t.grants`, against the `features` and `grants` `setupOps` names: something missing → `not_allowed`, **before the draft is read** (case 54).
   When `setupOps` names a problem it sent nothing and its lists are empty, so then the rights are worked out from the items too (D34): any item that is not left out and creates or adds
   something needs `builder`, `config.publish` and `config.edit.data`; a new type also `customize`; a look `builder`, `builder.theme`, `config.publish`, `config.edit.pages`. Nobody without them hears of a problem.
   A read-only preview (`readOnlyPreview`) is `not_allowed` too. `grants` are what the person holds, never what their role is called.
4. A problem of an item that is not left out → `not_ready`, no operations (D17). No batches → `nothing`.
5. The draft (`getDraft`): open → `draft_open`. `own` only when `updatedBy` is this person **and** every object that differs from the published document has the body
   it has after **some first part** of these operations (D16: a new type comes in one batch and gets its label field in a later one); then `expectedRev` too. A half-applied set-up is `own`; one foreign change in it makes it `own: false`.
6. `ready`: `baseVersion` and `expectedRev` of one read of the draft view, whose version is the one `setupOps` was given; when they differ, read once more, then `CONFLICT` `version`.

The batches are what `builder.draftApply` takes as they are (`DraftOp` schema of the contract, at most 200 each). The same call gives equal batches. No commit, no lock, no audit entry; say in the contract's comment
what the client does with it: apply batch by batch with the revision of each answer, publish with `baseVersion`, then `settle`; when publishing is refused, show the issues and offer `draftDiscard`.

The contract's schema of a draft operation exists in `packages/api-contract/src/schemas/config.ts`: use it, write no second one.

**Shared with TIMPS and TIMPS2** (built at the same time elsewhere). Add single lines only, reorder and reformat nothing:
`assistant/rules/intake.ts` (`setup.ops`: never, PRIVATE), `test/isolation-inputs/intake.ts`, `test/billing-stage/matrix.test.ts` (a read).

## Working on this machine

- It has 4 processors and 15 GB. Split slow commands that do not depend on each other and share no database, port or output file, and run
  them side by side in one call. `node autobuild/steps/timpc-checks.mjs static` does so for typecheck, lint and check (about 90 to 180 s). Two vitest runs may not
  (one test database). Every check still runs as often as planned. A script you write to measure or check ends within about a minute.
- `pg_ctlcluster 16 main start` first. Format: `pnpm exec biome check --write <paths>`.
- A test file that changes something process-wide (environment, a registry, module mocks) undoes it at its end, as `whole-path.test.ts` does.
  Never touch `tools/test/count-baseline.json`; name a renamed test in the report under `For the chain session:`.
- **The whole `pnpm verify` comes last and you do not wait for it**: it takes 2,300 to 4,300 s here. First everything of "Done when". Then count the tenants of `erp_test` (`platform.tenants`), run
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, `vacuum analyze` the database, count again; both counts go into the report.
  Then write the report, with `Log: /tmp/TIMPCS05-verify.log` and, alone on a line, `Verify: runs`. Then start the run, with nothing heavy beside it, and end:
  `setsid nohup node autobuild/steps/timpc-checks.mjs whole TIMPCS05 > /dev/null 2>&1 &`. This is your leave for one command after the report (RULES rule 13). Change no file after it.
  The track session waits, writes `Verify: exit 0` when the log says so, and runs the gate. Never write that line yourself.
- **After a red run** you are a fresh builder and get the failing part of the log. A failure this step caused is yours to repair. A time limit outside the
  step: run that file alone and say so in the report. Then end as above, with a new whole run.
- **Reviewer:** never a whole `pnpm verify`. Changed code: the tests of "Done when", then `static`, and in the review the line
  `Verify: tests of the changed parts, typecheck, lint, check exit 0` and a list `Changed after the whole run:` with the path of every file you changed or added (the next
  step's run covers them). Changed only `docs/`: `Verify: documents only, check exit 0`. Changed nothing: neither.
  For each refusal ask: would its test still pass without the check it names? Take it out once, see the test fail, put it back.
- The report has `Rule 14:` (what was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).

## Done when

- `pnpm test packages/server/test/intake/setup-ops.test.ts` passes with tests named `ready:` (the batches go through the real `builder.draftApply` and `builder.publish`), `nothing:`, `rights:` (each feature and
  grant alone missing; the look; an item with a problem; a set-up over the size limit), `draft:` (own; own with a foreign change; a colleague's), `half applied:` (over 200 operations with a new type, cut between two batches: `own: true`), `not_ready:`, `keys:` (a hidden field holds the key;
  the new one gets another and nothing says why), `changes nothing:` (all tables of the configuration and the audit log)
- `node autobuild/steps/timpc-checks.mjs cases 53 54 55 57 58` exits 0
- `pnpm test packages/server/test/isolation/intake.test.ts packages/server/test/isolation/procedures-valid.test.ts packages/server/test/assistant/parity.test.ts
  packages/server/test/billing-stage/matrix.test.ts packages/api-contract/test/contract.test.ts` passes
- `node autobuild/steps/timpc-checks.mjs static` exits 0, run once, before the whole verify; the whole verify is started last and the report says `Verify: runs`

## Out of scope

- Applying or publishing anything on the server (P2); `settle` (TIMPCS06).

## Note for the reviewer

Permissions (section 12). Try to learn of a draft, a hidden object or a role's content by `state`, by order, by timing of a refusal and by the size of the answer.
