# TSI1S09 · Every automation is accounted for

## Outcome

`pnpm check` fails when a file asks a model, or a job runs on a schedule, and it is neither a registered automation nor on a list with a reason. So nobody adds an automation the versions do not know about.

## Read

- autobuild/steps/TSI1-common.md; autobuild/steps/FACTS.md, "New since the spec was written" (the callers and the 22 schedules)
- docs/HOWTO.md, "Add a check"; tools/checks/lib.mjs, tools/checks/ai-tasks.mjs (a check that reads code), tools/checks/staff-jobs.mjs lines 1 to 60 (skipping comments and strings), tools/checks/index.json, tools/checks/selftest.mjs
- docs/design/part-44.md lines 750 to 763; packages/server/src/knowledge/automation.ts and automation-run.ts; packages/server/src/automations/results-job.ts

## Owns

- tools/checks/automations-registered.mjs, tools/checks/fixtures/automations-registered/**, its line in tools/checks/index.json, `"check:automations"` in package.json, tools/checks/test/automations-registered.test.ts
- packages/server/src/automations/exceptions.json

## Interfaces

`exceptions.json`: `{ "registered": [{ "key", "files": [], "jobs": [] }], "callers": [{ "file", "reason", "track"? }], "schedules": [{ "reason", "jobs": [], "track"? }] }`. A track that owes the work stands in `track`.

- `registered`: `knowledge.extract` with `packages/server/src/knowledge/extract.ts` and `model.ts`.
- `callers`: AI chat (`ai/loop.ts`, `procedures/ai.ts`; "part 46 decides"); builder help for both apps (`ai/builder-help.ts`; a person looks at each proposal); the AI step of a workflow (`workflows/ai-step.ts`; the instruction is the tenant's); `inbox/ai/model.ts` and `inbox/ai/reply/generate.ts` (`track: TSI5`); `packages/server-admin/src/playbooks/generate.ts` (the
  staff's research; a person reads, edits and publishes every draft).
- `schedules`: the 22 jobs of FACTS.md and `automations.results`, one reason for all of them ("housekeeping: decides nothing about a customer"), each named.

## Rules

1. Scanned: `.ts` and `.tsx` under `apps` and `packages`, without `test/` folders, `*.test.*`, `packages/server/src/adapters/` (where the four functions are defined) and `packages/automations`. Comments and strings do not count. A file counts when it names `askModel`, `askText`, `runModelSteps` or `inboxModelTurn` in code, also under an alias (`import { askModel as ask }`) or as a value handed on.
2. Schedules: every `defineSchedule(` in the same files; its job is found through `job:` or `name:`: a string, or a constant whose `export const X = '…'` is found in the scanned files. One that cannot be read is an error that says how to write it.
3. A key under `registered` must be the `key` of a `defineAutomation({` in the scanned files, and one of its files or a neighbour in the same folder must call `registerAutomation(`.
4. Errors also: an entry of the list that names a file or a job that no longer exists or no longer calls; the same file or job twice; a reason under 20 characters; a `track` that is not `^[A-Z][A-Z0-9]+$`.
5. The error text says what to do: register it (`docs/HOWTO.md`, "Make an automation improvable") or add a line with a reason to the list.

## Done when

- `node tools/checks/automations-registered.mjs` exits 0 on the repository and names how many callers and schedules it accounted for (9 files, 23 schedules)
- at least one fixture folder each for: an unlisted caller, a caller under an alias, an unlisted schedule, a schedule whose name cannot be read, a stale entry, a missing reason, a registered key that nothing registers; and one in which the names stand only in comments and strings, which must not be reported (put it into the vitest file, since fixtures must fail)
- `node autobuild/steps/tsi1-checks.mjs tests tools/checks/test/automations-registered.test.ts` passes
- `pnpm check:selftest` exits 0
- `node autobuild/steps/tsi1-checks.mjs static` exits 0

The full `pnpm verify` is not run in this step: it adds a check, a list and one test file, and all three are run here; S10 follows with a full run.

## For the reviewer

Add a call of a model by three ways of your own (a re-export, a namespace import, a dynamic name) and a schedule through a helper; which ones slip through, and is that said at the top of the check?

## Out of scope

- The inbox and advertising (their tracks remove or add lines).
