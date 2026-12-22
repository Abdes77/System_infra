# TIMPS1S01 · review

No changes needed.

What I checked:

- **Limits:** `intakeLimitsOf` reads as `fairUseOf` does (own key, a positive safe integer, else the default); `fileBytes` is
  capped at its default. Keys and defaults match design 4.4, and it is not in fair-use.ts.
- **Setting:** `ai.sends` has the choices, default, scopes and `tenantEditable` of design 4.4. The help text names what leaves
  under each choice, with the design's numbers (5 values of 80 characters, 20 rows) and the document rule.
- **`mayLeave`:** right for all 16 pairs; `off` and `names` forbid a document. The test's expected values are written out.
- **Feature key:** `intake.core` is in `FEATURES` and the pinned contract list only; no plan, seed or template names it, and
  both test plans filter `intake.*` out.
- **Tests:** none weakened; the import check in `registry.test.ts` was extended to `intake/settings.ts`. The setting is tested
  through the real resolver and store against the database.
- **`Reused:` table:** I searched for most of the names (functions and constants) in the files given and found them; I did not
  re-read how each behaves. `packages/intake` and `packages/intake-files` are indeed not in the tree.
- **Scope:** the one file outside "Owns", `packages/i18n/src/init.ts`, is needed to load the labels and is recorded in
  docs/DECISIONS.md. No frozen contract file changed, no file was copied, no dependency was added.

Commands run:

- The `pnpm test` command of "Done when": 58 files and 1440 tests passed.
- `pnpm settings:docs`: docs/SETTINGS.md unchanged (same sha256).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/timps1-gate.mjs fences` and `verify TIMPS1S01`: ok.
- The whole `pnpm verify` was not run again, as the brief allows when the reviewer changes no code; the gate accepts the
  builder's run.
