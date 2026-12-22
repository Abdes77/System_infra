STATUS: DONE

TDSNS08: design selection, tenant side (attempt 4)

The work comes from attempts 1 to 3 and is already in the tree (commit cce62da0 plus the working-tree edit to matrix.test.ts). Attempt 3 failed only because `pnpm verify` ran past the 1,000 s gate: it reached 891 of 916 test files while a cold typecheck (49.2 s) ran beside the tests. This attempt changes no code. It ran the full verify again on the same tree, which also left the turbo typecheck cache and vitest's duration cache warm, and it adds one `- TDSNS08:` line to docs/DECISIONS.md.

What the step contains:
- Contract: `packages/api-contract/src/contract/design.ts` (`design.settingsGet` has effect `read` and `design.settingsSet` has effect `change`; both have feature `design.packs`, scope tenant and grant `customize`). It is registered in `contract/index.ts`.
- Handlers: `packages/server/src/procedures/design.ts`, registered in `procedures/index.ts`.
  - An unknown key answers `VALIDATION` `{ path: 'pack', code: 'unknown_pack' }` before anything is written.
  - The set is one `commitChange` on the tenant db. It inserts first, then locks the row and updates it, and never deletes. Action `design.settings_set`, object `design_settings`/<tenant id>, audit `{ before, after }`, outbox event `design.settings_changed` `{ pack }`.
- Client host (`apps/client/server/index.ts`):
  - `/api/branding/colors` now answers `{ colors, design }`. A host without a tenant still answers 404.
  - New route module `GET /api/design/default` (stage open, `cache-control: no-cache`) answers `{ design: platformDesignPack() }`.
- Shared tests:
  - In `matrix.test.ts`, `design.settingsGet` is appended to the last line of the `reads` list, a one-line change.
  - New file `packages/server/test/isolation-inputs/design.ts`.
  - Two cases added to `theme-public.test.ts`: A's host shows A's pack and never B's, and the app host's `/api/design/default` answers the platform default inside `withPlatformDesignPack`.
- `docs/ARCHITECTURE.md`: one added line in the procedure table of section 10. `packages/api-contract/test/contract.test.ts` reads that table.

## Done when

1. `pnpm verify` exits 0.
   - Command: `pnpm verify` (full run, in the background, timed)
   - Output: `Test Files 899 passed | 17 skipped (916)`, `verify: pnpm test ok in 934.2 s`, `verify: ok in 934.3 s`, exit 0 in 935 s. Typecheck 0.5 s, lint 3.3 s, check 61.4 s.

2. `settings.test.ts` proves what the brief lists.
   - Command: `pnpm exec vitest run packages/server/test/design/settings.test.ts packages/server/test/billing-stage/matrix.test.ts packages/server/test/isolation/theme-public.test.ts`
   - Output: `Test Files 3 passed (3)`, `Tests 38 passed (38)`.
   - The cases in `packages/server/test/design/settings.test.ts`:
     - NOT_FOUND without `design.packs`, and nothing written
     - FORBIDDEN without `customize`, and nothing written
     - needs a session
     - `effective` follows the platform default while the tenant has no choice
     - VALIDATION `unknown_pack`, and nothing written
     - a set writes the row, one audit row `design.settings_set` and one outbox event in one transaction
     - `null` resets to the platform default
     - two concurrent first writes give the right `before`
     - in the read-only stage the get answers, and the set is refused and writes nothing
   - The tests that set or assert the platform default run inside `withPlatformDesignPack`.

3. The step's first check passes: the same vitest command as in item 2, 3 of 3 files passed.

4. `pnpm kpi:k1 --gate`
   - Output: `K1: 0 leaks (1511 cases, 0 failed; tenant tables covered 66 of 66; tenant procedures covered 133 of 133; tenant jobs covered 32 of 32)`, exit 0.

5. `pnpm kpi:k2 --gate`
   - Output: `K2: 100% (12134 of 12134 matrix cases pass, 0 fail ...)`, exit 0.

Deviations:
- `effective` in both procedures is the stored valid choice, otherwise the platform default. It is not computed with `designOf`, because `designOf` uses a 30 s tenant-state cache that would answer a stale value right after a grant. The request path has already checked the feature. This is recorded in docs/DECISIONS.md.
- One line was added to the procedure table in `docs/ARCHITECTURE.md`, which the contract test requires. This is recorded in docs/DECISIONS.md.
- Attempt 4 changed no code. A full verify on this 4-CPU machine takes about 930 to 980 s against the 1,000 s gate. No test or phase was dropped. This is recorded in docs/DECISIONS.md.

Skipped: none.

Rule 14: this step does not qualify for a library search (permissions, procedures and audit are platform-specific), so nothing was searched or used.

UI deferred (for `autobuild/UI_DEFERRED.md`): TDSN, TDSNS08/TDSNS13. A workspace design-pack picker that lists `packs` (nameKey from the catalog), shows `pack`, `effective` and `platform`, and saves a choice or "follow the platform default" (null). It calls `design.settingsGet` and `design.settingsSet`.
