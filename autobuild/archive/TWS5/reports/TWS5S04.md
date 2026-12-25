STATUS: DONE

Built: `packages/server/src/knowledge/{readers,settings,may-leave}.ts`, `UnknownKnowledgeReaderError` in `errors.ts`, the module `knowledge` in
`settings-module/modules.ts`, catalog keys `knowledge.settings.*` (and `ar-XB.json`), `docs/SETTINGS.md` (generated), tests
`packages/server/test/knowledge/{readers,may-leave}.test.ts`, the import list of `test/settings-module/registry.test.ts` (it now also checks that
`knowledge/settings.ts` imports the registry only).

Done when:
- `Verify: exit 0` below.
- `pnpm test packages/server/test/knowledge/readers.test.ts packages/server/test/knowledge/may-leave.test.ts packages/server/test/settings-module packages/server/test/procedures/settings-module.test.ts`:
  `Test Files 7 passed (7)`, `Tests 64 passed (64)`. Covered: every forged reader (also a proxy, `null` and the list), the closed list, no lookup by key,
  all 7 readers at 3 settings, no row, tombstone, broken live rows (a JSON null among them), tenant A's setting not used for B, `settings.module.set`
  by an administrator (in force at once) and 403 for a member.
- `node tools/checks/settings-docs.mjs`: `settings-docs ok: docs/SETTINGS.md matches the declared settings`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.

Verify: exit 0 in 1931 s
(`Test Files 1581 passed | 26 skipped`, `Tests 62601 passed | 48 skipped`. The first full run, 1908 s, had one failure outside the track,
`tools/db/prune-test-tenants.test.ts` cutoffs (d), 120 s timeout; it passes alone, 40 of 40. Row TWS5-04-1 in `autobuild/FINDINGS.md`.)

Reused: the module settings registry, `settings.module.set` (its audit, event and permission), `TenantDb.read`, the test fixtures of the module
settings and of the procedures. No package or outside code: nothing here is generic.

Deviations:
- An invalid value sent to `settings.module.set` answers 422, as the existing procedure does.
- `may-leave.ts` also exports `AI_SENDS_SQL` (a sub-select, `$1` the tenant id, giving `{ value }` or null) and `aiSendsOf(tenantId, row)`, the "SQL of
  the setting" TWS5S05 needs (line in `docs/DECISIONS.md`).
- Nothing was added to `knowledge/index.ts`: no code outside the folder reads these yet.

Skipped: none.

For `autobuild/UI_DEFERRED.md`: track TWS5, step TWS5S04: a settings screen where a workspace administrator chooses what the AI may be sent
(off, facts for everyone, internal facts too) with the help text, showing the issue when the stored value is not valid; calls
`settings.module.get` and `.set` / `.reset` with module `knowledge`, key `ai.sends`.
