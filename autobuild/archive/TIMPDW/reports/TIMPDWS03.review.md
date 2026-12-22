Two problems found and fixed; no open problem left.

Verify: exit 0 in 1587 s

One full `pnpm verify` of this tree after the last change to code and tests.

## Found and changed

1. **An unreadable configuration answered as "no use"** (low: the store cannot produce it today, because
   versions are never deleted). When `config_state` names a published version that has no row, the loader
   answers `not_provisioned`, and `connectionUses` counted 0 although the workspace has a configuration.
   The brief says an unread configuration must never be answered that way. `loadedObjects` in
   `packages/server/src/connectors/uses.ts` now reads the stored state in that case too: no state row is
   still 0, a missing version throws. New case in `uses.test.ts` (an extra `U-09`); with the old line it
   fails with `promise resolved "[]" instead of rejecting`. The paragraph "For the reviewer" in
   `autobuild/reports/TIMPDWS03.md` describes the old behaviour.
2. **A test helper that did not do what its name says** (medium for the test, no fault in the code).
   `publishWorkflow` in `packages/server/test/isolation/connection-uses.test.ts` only wrote to the draft, so
   no isolation case had a published workflow, the side the loader keeps in memory per tenant. It now
   publishes and asserts that no draft is open; a separate `draftWorkflow` adds the draft side. `UI-01` and
   `UI-02` cover published, draft and open run, so their expected workflow counts went from 2 to 3.

Also one comment in `uses.ts` corrected: two entries with one id are both judged, and counted once.

## Checked without a finding

- Tenant boundary: every query of `uses.ts` runs through `db.read` with `tenant_id = $1`, on both sides of
  the join; the tenant id comes only from the handle.
- The answer holds `kind` and `count` only; the errors `uses.ts` throws carry no body text. The table name in
  the query text is a checked constant.
- Fallback against `version-doc.ts` and `object-store.ts`: newest row up to the version, a null entry
  removes, the form is decided per version, the draft lies over its base version. The deviation on the
  draft's base is right: a storage 2 draft holds only what differs.
- `callConnector` is the only step type that names a connection, and no trigger does. The tenant tables with
  a `connection_id` in the migrations are the two registered and the two exceptions.
- `procedures/connections.ts` is unchanged and nothing calls `connectionUses`. No frozen contract file
  changed, no file was copied, no dependency, no secret.

## Commands run

- `pnpm test` on `packages/server/test/connectors`, `connection-uses.test.ts` and
  `procedures/connections.test.ts`: 14 files, 307 tests passed.
- `node autobuild/steps/timpdw-checks.mjs uses` and `untouched`: ok. `report TIMPDWS03`: ok on the draft of
  this file.
