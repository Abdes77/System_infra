# TAB4M3 · On the merged code of track TAB3: compare, repair our side, prove

## Outcome

Everything this track built so far works on the code of track TAB3 (modes, hard limits, the gate before a start, the watch, the staff decisions). From here on a test can start, and only through that gate. The track session made and committed the merge before this step was issued (autobuild/steps/TAB4-session.md, point 3); you merge nothing.

## Read

- autobuild/steps/TAB4-common.md; autobuild/steps/TAB4-session.md, point 3
- **autobuild/reports/TAB4-merge-TAB3.md**: each conflict, what was kept, what was repaired; autobuild/reports/TAB3-merge-TAB2.md (or under autobuild/archive/TAB3/reports/): each conflict of TAB3 with TAB2 and the cases that prove it
- docs/DECISIONS.md, the line `- TAB4 merge: TAB3 at …`; the lines `For later steps` of the reports of TAB3 that name TAB4

## What later steps rely on

Look at each on the merged code. A name that differs goes into `Plan changes needed:` with the step it concerns. Nothing: `Plan changes needed: none`.

- packages/server/src/experiments/gates.ts: `startGate(test, run)`, `useRefusal(kind, { ref, content }, limits, missing, read)`, `isInUse`, `withConfirmation`, `Confirm { codes, rev, amounts? }`; the detail of `limits_missing`: `{ codes, rev, amounts }` with amounts by version. `startGate` compares codes only while one is missing, amounts whenever they were sent (`isAsShown`, `areConfirmed`); TAB4S04a adds what a proposal of the AI needs beyond that. TAB3 was told of this gap (order 530) and closes it in its step TAB3S09d. **Is S09d in the merged code**, write its function, its code and its detail under `Plan changes needed:` for TAB4S04a, S07b and S08a, which then call it instead of writing it, and show by a case that a start by the AI with `{ codes: [], rev }` and a complete list still passes. Is it not: say so, and the three briefs stand as they are
- packages/server/src/experiments/policy.ts: `policyOf(kind, { fresh? })` → `{ mode, limits, off, readAt }`, `limitsOf(kind)`, `tenantOff(kind, tenantId, opts)`; locks.ts: `lockSubject(tx, { kind, subject }, tenantId?)`
- packages/experiment-rules: `heldTo`, `checkFacts`, `missingCodes`, `withEngineValues` (`test_share_most` 2,000, `tests_at_once_most` 3)
- packages/server-admin/src/experiments/store.ts: `createPlatformTest(tx, input, by)` (one test per `key`), `forecastAhead(testId, confirm, now)` (null when it cannot be read), `startPlatformTest(tx, testId, by, confirm?, now?, forecast?)`, whose comment says that a caller's transaction can go on after a refusal; policy.ts: `policyIn(tx, kind, 'share' | 'update')`, `readerOn(conn)`; alerts.ts
- packages/server/src/experiments/tenant-store.ts: `createTenantTest(db, actor, input, { by })`, `startTenantTest(db, actor, testId, { by, rev, now })`, which makes its own forecast
- packages/server-admin/src/procedures/experiments.ts: `lookInto(errors, context, tenantId, access)` has a fourth argument since TAB3S10a and answers the tenant's database: our calls (TAB4S07a, S06b) are repaired here. `gateRun` (store.ts) is private and `useRefusal` is not exported by `@erp/server/experiments`: TAB4S04a and S04b change that
- `experiments.start` with `confirm { codes, rev, amounts }`, all three required; tables `experiment_applies` of both homes (`by`, `undone_at`)

- From the review of TAB4S06a: result-text.ts holds the 14 days of the watch as a constant, guarded by a case against `nextMove`. Does TAB3 export its `WATCH_DAYS` from `@erp/experiment-rules`? Then that one is used.

## Owns

- What our own files need to stand on it. Nothing of TAB2 or TAB3 is changed; a fault there is `Findings:`.

## Done when

- the report has `TAB3 head: <40 digits>`; `Condition: <all building steps done, which review passed the guard, a dropped review and who made up for it, each with its file>`; `Merged files: <each conflict, what was kept, the case that proves it>`; `Merged by hand: <files of isolation, permissions or the guard among them, or none>`; `Frozen: <full paths of merged contract files, or none>`. When TAB2 came with this same merge (TAB4M2 was dropped): also `TAB2 head:`, and everything autobuild/steps/TAB4M2.md asks under "Compare first" and "Done when"
- docs/DECISIONS.md, our section: that the head was taken before TAB3 is in `main`, and by which rule
- no line of either side was lost (compare each merged file with both parents); `node tools/checks/frozen.mjs --reviewed` exits 0
- `pnpm test packages/server/test/experiments packages/server-admin/test/{experiments,fleet} packages/db/test packages/experiment-rules packages/api-contract-admin` passes, our own suites among them
- `pnpm kpi:k1 --gate` exits 0
- one case of packages/server-admin/test/experiments/results.test.ts whose rows were planted (`waits`, put into use, watched to its end; TAB4S06b) is told once more through TAB3's real moves, with the same lines
- the three phases and one full `pnpm verify` exit 0

## For the reviewer

An independent review of a merge that touches permissions, tenant tables and frozen contracts: was a line of a side lost, does our code reach a start or an apply anywhere, is `Merged by hand:` complete, is the evidence in `Condition:` true?

## Out of scope

- Merging anything, using anything of TAB3, repairing TAB3, its acceptance run.

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs needs TAB2 TAB3`
- `pnpm db:migrate && { pnpm db:migrate --target test & a=$!; pnpm db:migrate --target split & b=$!; wait $a && wait $b; }`
- `node autobuild/steps/tab4-checks.mjs tests packages/server/test/experiments packages/server-admin/test/experiments packages/server-admin/test/fleet packages/db/test packages/experiment-rules packages/api-contract-admin`
- `pnpm kpi:k1 --gate`
- `node tools/checks/frozen.mjs --reviewed`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs verified TAB4M3`
- `node autobuild/steps/tab4-checks.mjs report TAB4M3 'Rule 14:' 'For later steps:' 'Findings:' 'TAB3 head:' 'Condition:' 'Merged files:' 'Merged by hand:' 'Frozen:' 'Plan changes needed:'`
