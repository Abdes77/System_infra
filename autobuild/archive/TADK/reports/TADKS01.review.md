No changes needed.

Checked (diff 28f9e81b..694e745c):
- `package.json` and `tsconfig.json` against Q41.101; the lines in `layout.mjs`, `.dependency-cruiser.cjs`, `pnpm-workspace.yaml`, `pins.mjs`, the lock file and `docs/DECISIONS.md` stay within what the brief names.
- Types: `tadk-checks.mjs types` ("35 types word for word"); the sources read; `src/index.ts` exports types only, by name, and nothing of `simulate`.
- `test/imports.test.ts` against the brief's rules and accepted and refused cases. A computed `import()` is not refused by this file, but `tools/checks/no-eval.mjs` already refuses it in all of `packages/**`, so nothing was added.
- `test/exports.test.ts`: asserts the exact value and type names.
- No stubs, secrets, copied files or frozen contract files.

Runs:
- `tadk-checks.mjs package`, `types`, `exports TADKS01`: ok. `pnpm check:licences`, `pnpm check:imports`, `pnpm install --frozen-lockfile`: ok.
- `pnpm verify`, second run: exit 0 (1384 files passed, 26 skipped; 50476 tests passed, 46 skipped).
- `pnpm verify`, first complete run: one suite failed, `packages/server/test/isolation/access-scopes.test.ts` (world seed: `schedule.book` answered 422 `schedule_slot_unavailable`). It is outside this step, passed alone (5 tests) and passed in the second run. Not serious for this step; it looks like an intermittent fault that is not in the list in `TADK-common.md`.
- One earlier run stopped at `no-eval` on a temporary test line of this review, which was reverted. The working tree holds no change to the step's files.
