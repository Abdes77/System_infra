STATUS: DONE

# TSI0S01 · Package and contract

`packages/automations` exists with `src/index.ts` (final, 17 values and 26 types), `contract.ts`, the ten function files, `not-built.ts`, `test/surface.test.ts` and `test/pure.test.ts`. Every body but `STAGES` throws `not built: TSI0S0n`, as the brief asks. Shared files: the named lines in `.dependency-cruiser.cjs`, `tools/checks/layout.mjs`, `pnpm-workspace.yaml`, `tools/checks/pins.mjs`, and `pnpm-lock.yaml` through `pnpm install`.

## Done when
- `pnpm install`, then `pnpm install --frozen-lockfile`: exit 0.
- `node autobuild/steps/tsi0-checks.mjs tests surface pure`: "Test Files 2 passed (2), Tests 38 passed (38), tsi0 tests ok".
- `node tools/verify.mjs --only typecheck`: exit 0, 42 of 42 tasks. `--only lint`: exit 0 (warnings only; 17 of the unused-parameter warnings are in the unwritten bodies and go when S03 to S06 fill them). `--only check`: exit 0, "check ok: layout, pins, licences, imports, ... selftest".
- With `const zz: number = 'x';` put into `test/surface.test.ts` for a moment, `--only typecheck` exited 1 (`test/surface.test.ts(148,7): error TS2322`); removed again, the package typecheck passed.
- `node -e "import(...src/index.ts).then(m=>console.log(Object.keys(m).length))"`: 17.
- `git diff` of the shared files: only the lines named under Owns (plus the lockfile entries of `fast-check` and its dependency `pure-rand`).

The full `pnpm verify` was not run, as the brief says.

## Existing code
No search: the step is this product's own contract. `fast-check` 5.0.1 (MIT) is the dev dependency the brief names; `tokens` of ads-signals is imported, not copied.

Deviations:
- `surface.test.ts` also checks the values and freezing of `STAGES`.
- `pure.test.ts` is somewhat stricter than listed (see the TSI0S01 line in `docs/DECISIONS.md`).

Skipped: none.
