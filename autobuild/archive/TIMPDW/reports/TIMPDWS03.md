STATUS: DONE

TIMPDWS03 "Who uses a connection". `connectionUses(ctx, connectionId)` answers kinds and numbers for one
workspace (`workflow`, `schedule`, `inbox`). Nothing calls it yet; `connections.remove` is unchanged.

Verify: exit 0 in 1575 s

That is the last line of one `pnpm verify` of this tree, run in the background (Test Files 1437 passed, 26
skipped; Tests 51952 passed, 48 skipped; none of the skips is in this step's files). No code or test was
changed after it.

## Done when

- `node autobuild/steps/timpdw-checks.mjs uses` -> `timpdw uses: ok` (33 cases in the two files:
  U-01 to U-21, UI-01, UI-02; all passed).
- `pnpm test packages/server/test/connectors packages/server/test/procedures/connections.test.ts` ->
  `Test Files  13 passed (13)`, `Tests  304 passed (304)`; no existing test file edited.
- `node autobuild/steps/timpdw-checks.mjs untouched` -> `timpdw untouched: ok`.
- Full verify: the line above.
- Open-run default and what is not counted: named below.
- `node autobuild/steps/timpdw-checks.mjs report TIMPDWS03` on the draft -> `timpdw report TIMPDWS03: ok`.

## What was built

- `packages/server/src/connectors/uses.ts`: `defineConnectionUse`, `connectionUses`, `tableUse`, `configUse`,
  the three registrations, and for tests `removeConnectionUseForTests`.
- `packages/server/src/connectors/index.ts`: one export line, the last line
  (`configUse`, `connectionUses`, `defineConnectionUse`, `tableUse`).
- `packages/server/test/connectors/uses.test.ts`, `packages/server/test/isolation/connection-uses.test.ts`.
- `docs/DECISIONS.md`: two `- TIMPDWS03:` lines at the end.

## The open run default

A default taken by the chain session beyond the spec's "published and draft": an open run (`running`,
`waiting`, `paused`) whose own stored definition names the connection counts its workflow. Each workflow is
counted once over published, draft and open runs. The run works from its own copy and fails when the
connection is removed.

## Not counted

- T09F's kind `data_source`, until its line is added (`configUse('data_source', ...)`); likewise its
  schedules (`defineConnectionUse(tableUse('import_schedule', 'import_schedules'))`), not added here.
- Scripts: `platform.script_versions.connections` names connections by key; no server code writes them yet.
- `tenant.integration_sync_rules` (TINT) is not in `main`: not registered. The catalog test (U-16) fails
  when it arrives unregistered.

Refusing `connections.remove` for a connection in use is out of scope and is the owner's choice.

Deviations:
- Where the loader refuses a configuration, the draft side reads the draft's base version with the draft's
  entries over it, not `config_draft_entries` alone (DECISIONS). Without it, a draft left behind by a later
  publish would lose what only its base holds (second U-09 case).
- `uses.ts` also exports `CONNECTION_USE_EXCEPTIONS`, `connectionUseTables` and
  `unregisteredConnectionTables` (the pure function of U-17) for the tests; `index.ts` does not.
- `configUse`'s kind is typed as `ObjectKind` and is both the configuration kind and the use kind.

For the reviewer:
- As the brief says, `not_provisioned` counts 0. The loader gives the same error when `config_state` names a
  published version that has no row. The store cannot produce that (versions are never deleted), so it was
  not special-cased.

Existing code (rule 14): nothing generic to search for (platform registry over the platform's own tables).
UI: none. Skipped: none. No migration, feature key, procedure or dependency.
