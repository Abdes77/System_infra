# TSI1S05 · Registering: the code's versions become rows

## Outcome

Every definition the code holds is a row on the platform, and a deployment that brings a new text brings a new version. The pointer to the version in use follows the code, forwards and backwards,
only after five minutes in which every tick saw the same base, because two builds are alive during a deployment. Two processes at once write one version.

## Read

- autobuild/steps/TSI1-common.md; autobuild/steps/TSI1-contract.md sections A, D (the files this step writes) and E
- docs/design/part-44.md lines 419 to 434 (section 5.8)
- packages/automations/src/index.ts, contract.ts (`AutomationDef`, `VersionRow`) and content.ts (`checkContent`)
- packages/server-admin/src/fleet/tick.ts and cursors.ts; packages/server-admin/src/credits/audit.ts (`AUTO_AUDIT`) and src/audit.ts (`staffAudit`); packages/server-admin/src/playbooks/store.ts (a store on `authDb('admin')` with transactions)
- packages/server-admin/test/fleet/tick.test.ts lines 1 to 90 (the style), packages/server-admin/test/playbooks/work.test.ts lines 495 to 520
- .dependency-cruiser.cjs lines 66 to 82 and 174 to 214; packages/workflow/src/canonical.ts; packages/server/src/hash.ts

## Owns

- packages/server/src/automations/: `contract.ts`, `registry.ts`, `hash.ts`, `definitions.ts`, `index.ts`; the exports `AUTOMATION_DEFINITIONS` and `contentSha256` in packages/server/src/index.ts
- packages/server-admin/src/automations/: `store.ts`, `register.ts`, `part.ts`; in packages/server-admin/src/fleet/tick.ts the name `automations` in `FleetPartName` and the part before `healthPart()`
- .dependency-cruiser.cjs (`T('automations')` for `packages/server` and `packages/server-admin`), `"@erp/automations": "workspace:*"` in both package.json, pnpm-lock.yaml (`pnpm install`); a fixture under tools/checks/fixtures/imports only if the check asks for one
- packages/server/test/automations/registry.test.ts; packages/server-admin/test/automations/: `register.test.ts`, `part.test.ts`, `support.ts`

## Do not change

- packages/automations/**, packages/db/migrations/**, packages/server/test/automations/knowledge-extract-requests.*, request-text.ts

## Rules

1. `registerBases` works per definition in one transaction: insert the automation's row if it is missing, lock it, act. A definition that fails is logged by its code and the next one goes on.
2. **First sight** of a base (no row, or no version with this format and hash): `insertVersion` with origin `code`, `parent` the one in use. No version yet at all: it is in use at once, event `registered`. Else state `ready`, event `code_ready`.
   `insertVersion` takes the row that is there when the content exists already (`existed`), whatever its origin. Two processes at once: the unique hash decides, the loser reads the winner's row.
3. **`base_seen`** (the hash of `format` and content together, so that a new format with the same texts is another base) and `base_seen_since` are updated in every tick when another base is seen (now), without raising `rev`: staff's compare-and-set must not fail because two builds take turns.
4. **Move** when `base_seen` has been this base for at least 5 minutes, it is not the version in use, the version in use **came from code**, and this base is not in `returnedBases`: `movePointer(..., byStaff: false)`, event `code_moved`. It also moves back to an older stored version (a
   deployment rolled back). "Came from code": origin `code`, or its number is `automations.base` (P6). `base` is then set to the number of this base; also when nothing moves, once the five minutes are over.
   The version in use was improved or written by staff: nothing moves; the base stays `ready`.
5. **`format` higher** than that of the version in use, after the same five minutes, and the version in use did not come from code: `upgrade` for it and for the previous one gives new versions of the same origin with `parent`; the result passes `checkContent`; the pointer moves to the new one
   (event `upgraded`) and `previous` names the new previous one. No `upgrade`, or null, or refused: the base comes into use (event `upgrade_failed`, state of the old one `kept`).
   **`format` lower** than that of the version in use, after the same five minutes (a deployment that raised it was rolled back) and the version in use not the code's: the `parent` of the version in use comes into use when it has the code's format, is `kept` and `checkContent` takes it, else the base (event `code_moved`). When the higher format is deployed again, `upgrade` finds the rows that are there and the pointer moves to them.
6. A move writes a staff audit row with no staff id and `source: 'auto'` (`staffAudit`, procedure `automations.code_moved`, target `automation:<key>`), in the same transaction. The switch `freeze` does not stop moves of code (P8).
7. The part ends after 2 seconds (`min(ctx.left(), 2000)`, looked at between definitions), reports `stopped: 'budget'` when it left some, takes no lease (every move is a compare-and-set) and never throws for one bad definition.
8. `AUTOMATION_DEFINITIONS` is empty now; tests hand in their own. A file `definitions.ts` that imports anything that runs (database, adapters) is an error: a test walks its imports.

## Done when

- `node autobuild/steps/tsi1-checks.mjs tests packages/server/test/automations/registry.test.ts packages/server-admin/test/automations/register.test.ts packages/server-admin/test/automations/part.test.ts packages/server-admin/test/fleet/tick.test.ts packages/server-admin/test/playbooks/work.test.ts` passes
- the tests hold, with an injected clock: a first base; a new base while the version in use is code's, staff's, improver's; forward, back, and forward again with two builds whose ticks alternate every 30 seconds: no move while both are alive, the version in use is that of the last build at most 5 minutes and one tick after the other one ended, and it never swings
- 20 processes or 20 parallel calls on connections of their own with the same new base write one version and at most one move; `rev` rises by one per move
- `burst_put_in_use` follows the pointer when it named the version that is left and stays otherwise; a base in `returnedBases` never moves; a higher `format` with, without and with a refusing `upgrade`, the same content under a higher `format`, and a higher `format` that is rolled back and deployed again
- a text that staff wrote first and that a deployment then brought as its base (one row, origin `staff`, `automations.base` names it): the pointer follows it; after `movePointer(..., byStaff: true)` to an older code version it is set aside, stands in `returnedBases`, and 10 ticks do not move the pointer back
- `node autobuild/steps/tsi1-checks.mjs split packages/server-admin/test/automations/register.test.ts` passes
- `pnpm check:imports` passes and `packages/automations` still imports nothing
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the line `Verify: exit 0 in <seconds> s`

## For the reviewer

Attack rule 4: a tick that comes late, a build that ticks only once an hour, an admin app and a staff worker of different builds, a clock that stands still, staff's `putBack` between two ticks. Is there an order in which the pointer names a text nobody deployed, or swings?

## Out of scope

- Picking (S06), staff's `write` and `putBack` (S10), queueing the job for results (S07).
