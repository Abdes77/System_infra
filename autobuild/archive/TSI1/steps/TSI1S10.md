# TSI1S10 · The staff's permission and procedures

## Outcome

The owner's staff see every automation and its versions, write a version of their own, put an earlier one back with a reason, and switch to the code's version for everybody, one automation or one tenant. Nobody else can.

## Read

- autobuild/steps/TSI1-common.md; autobuild/steps/TSI1-contract.md sections A, E and F (the procedures are fixed there)
- docs/HOWTO.md, "Add a staff permission"; packages/api-contract-admin/src/roles.ts, meta.ts, and contract.ts lines 1635 to 1700 and 1788 to 1822 (the form of a router)
- packages/server-admin/src/auth/names.ts (`staffNames`); packages/server-admin/src/procedures/rollouts.ts (cursors, refusals), playbooks.ts (a store's refusals mapped, the audit row in its transaction), index.ts, base.ts; packages/server-admin/src/audit.ts (`READ_ONLY_PROCEDURES`, `REDACTED_INPUT`)
- packages/server-admin/src/automations/ (S05)
- packages/server-admin/test/playbooks/procedures.test.ts (the form of the test), test/coverage.test.ts lines 100 to 150, test/staff-roles/matrix.test.ts lines 1 to 60, packages/api-contract-admin/test/contract.test.ts lines 15 to 50 and 340 to 420

## Owns

- packages/api-contract-admin/src/: `roles.ts` (two names in `STAFF_PERMISSIONS`), `automations.ts` (the router and its schemas, so that `contract.ts` gets only an import and one line); packages/api-contract-admin/test/contract.test.ts (the group and its permissions)
- packages/server-admin/src/automations/: `store.ts` (more functions), `read.ts`; packages/server-admin/src/procedures/automations.ts, the lines in `procedures/index.ts`, `audit.ts`
- packages/i18n/locales/en.json `admin.permissions` for both names, then `pnpm i18n:test-language`
- packages/server-admin/test/automations/procedures.test.ts; lists in packages/server-admin/test/coverage.test.ts that rightly grow

## Do not change

- packages/automations/**, packages/db/migrations/**, packages/server/test/automations/**; `STAFF_ROLES.support` (P7: only the owner role holds the new names, so no migration of `staff.roles`)

## Rules

1. **First** the permission tests: every procedure with its permission in contract.test.ts, and in procedures.test.ts each of the nine as owner, as support, as a custom role with only `automations.read`, and without a session. Then the code.
2. Reads run no tenant query and return no tenant data but the tenant's id and name in `tenantSwitches`, the one read the drawer for a tenant needs: every key with its stored `rev`, also where nothing is stored, so that the emergency switch of any tenant can be used. Names of staff only in the reads (contract, F). `list` works when the tick has never run: `registered: false`, from `AUTOMATION_DEFINITIONS`. An automation whose definition this build does not have is listed with `inCode: false` and can be read, not written.
3. `write`: `basedOn` exists; `checkContent(def, content)`; a problem answers `VALIDATION` with path `content.<part>` and the kernel's code, never the text. Stored with origin `staff`, `parent` = `basedOn`, state `written`, event `written`. The same content again answers the row that is there, `existed: true`, and writes no second event. It is **not** put in use.
4. `putBack`: the version's state is `kept` or `returned`, else `CONFLICT` `not_used_before`; the one in use: `already_in_use`; `returned` without `confirm: true`: `needs_confirm`; another `format` than the code's, or a content `checkContent` refuses today: `other_format`; `rev` not the row's: `stale`. `reason` 3 to 500 characters after trimming. `movePointer(..., byStaff: true)`,
   event `put_back`. A version of the code that is replaced (origin `code`, or the row `automations.base` names) gets `set_aside` and so stands in `returnedBases`; without it every process would go on with its own base. The mark goes when the version comes into use again.
   **A waiting base may not undo staff's choice** (found by S05's review). When the version put back came from code (origin `code`, or `automations.base` names it) and another stored version is a base that a deployed build brings (the content of this build's `AUTOMATION_DEFINITIONS`, or the row `base_seen` names), that version gets `set_aside` in the same transaction too, whatever its state; else the next tick replaces what staff chose.
   So that staff can still choose it later, `putBack` also takes a version in state `ready` that has `set_aside` (it was deployed, it is no untested text); `ready` without the mark stays `not_used_before`. A base that is deployed afterwards comes into use as always. Changes to `movePointer` or `register.ts` for this keep every test of S05 as it is.
   Known limits, left as they are and told to S14: a deployment rolled back to a text staff had set aside leaves the pointer on the version of the deployment that was rolled back, until staff act; a text of staff that was once the base and is put back over a newer base counts as staff's, so the next deployment stays `ready`.
5. `switch`: exactly the fields of its scope (`all`: neither key nor tenantId; `automation`: key; `tenant`: tenantId, key optional), at least one of `freeze` and `base`; `rev` is that of the switch row (0 when there is none), a wrong one is `stale`; **the key is in `AUTOMATION_DEFINITIONS` or in the table, else `NOT_FOUND`** (a mistyped key must not answer "on"); one that is in the code but not registered yet is taken; the tenant exists and is active; `auto_base_for` and `auto_base_until` are never read or written. Event `switched`
   **without** the tenant's id (P5); the audit row names it.
6. Each write is one transaction on `authDb('admin')` with its event and `context.audit.record(tx, { target: 'automation:<key>' or 'automations' , detail })`; `write` stands in `REDACTED_INPUT` with `content`; the six reads stand in `READ_ONLY_PROCEDURES`.
7. Two staff at once: one wins, the other gets `stale`. Staff and the tick at once: likewise.
8. **The tenant first** (order 477 of the board, main's rule for staff transactions). `switch` with scope `tenant` locks the tenant's row before it reads or writes `automation_switches`, in the same transaction: `select status from platform.tenants where id = $1::uuid for update`, and judges "exists and is active" from that answer. The one function for it, `lockTenant(tx, tenantId)` of
   packages/server-admin/src/tenant-lock.ts, comes with the merge of `main` before S13; do not create that file here: keep the statement in one small function of `store.ts`, so that the merge replaces one call. A test: a deletion of the tenant (or another transaction that holds its row) and `switch` at once end one after the other, without a deadlock.

## Done when

- `node autobuild/steps/tsi1-checks.mjs tests packages/server-admin/test/automations/procedures.test.ts packages/api-contract-admin/test/contract.test.ts packages/server-admin/test/coverage.test.ts packages/server-admin/test/staff-roles/matrix.test.ts` passes; the whole of `packages/server-admin` and `packages/api-contract-admin` **(gate)**
- `procedures.test.ts` covers every refusal of the contract, both sides of every compare-and-set with 10 calls at once, keyset pages without a gap or a double, and one audit row per write and none per refusal
- a round trip with the engine: `write`, a version in use moved by `putBack`, the next `withVersion` of a tenant runs it; `switch` base for one tenant, one automation and all changes the very next run and only there; after a put-back over a code version, and over a base whose row staff wrote first, 10 ticks do not move the pointer and the next run follows it; the same when a base waits in state `ready` (seen by a tick, and brought by this build but seen by no tick yet), after which that base can be put back, and a base deployed later comes into use. In a database of its own (common rules, "Rows that every test shares"); also with `node autobuild/steps/tsi1-checks.mjs split packages/server-admin/test/automations/procedures.test.ts`
- `pnpm kpi:k2 --gate` exits 0 **(gate)**
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the line `Verify: exit 0 in <seconds> s`

## For the reviewer (Review F: a permission, and the tenant data of S07)

You did not see the work. First the permission. Judge: is each procedure held to the right permission, also through `support` sign-in and a custom role; can a staff member without `automations.manage` change what a tenant's automation says by any other procedure; can a content pass that the kernel would refuse in a run; can `putBack` bring back what was refused and never in use; what
does the audit row say and hide; can the emergency switch fail when it is needed (many versions, a tick under way, a wrong `rev`, a tenant with no row yet)? Who learns the name of a staff member through these calls?

Then tenant isolation in S07, whose review was on Opus: read packages/server/src/automations/`results-job.ts` and `retention.ts` and packages/server-admin/src/automations/`queue-results.ts` with the rules of autobuild/steps/TSI1S07.md. Can the job read or write outside its tenant, can an automation's `results` make it do so, can the tick queue the job for a wrong tenant or on a wrong database,
can retention delete anything but old units of its own tenant? Repair with a test in either part.

## Out of scope

- The pages (S10a, S10b). `apply`, `gate`, trials, cases, spending, the improver (TSI2 to TSI4).
