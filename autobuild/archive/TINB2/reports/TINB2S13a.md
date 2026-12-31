STATUS: DONE

The hosts and operations cells of the staff Connectors table (`apps/admin/src/routes/connectors.tsx`) now have `className="whitespace-normal"`, formatted with Biome. One line was added to `docs/DECISIONS.md`. No test, limit or shared component was touched.

Done when (all run after the final formatting):

- `timeout 580 pnpm test:e2e e2e/admin/connectors.spec.ts`: `1 passed (14.5s)`, exit 0.
- `node tools/verify.mjs --only typecheck`: `39 successful, 39 total`, `verify: ok`, exit 0.
- `node tools/verify.mjs --only lint`: `verify: ok`, exit 0 (92 warnings and 44 infos reported by Biome, no errors).
- `node tools/verify.mjs --only check`: `selftest ok: 203 fixtures of 37 checks`, `verify: ok`, exit 0.
- Full `pnpm verify` not run, as the brief says; TINB2S13b runs it.

Deviations:

- While this step was running, commit `f9df2ea10` ("TINB2: readings of the first acceptance run") appeared, not made by this step. It contains the `docs/DECISIONS.md` line of this step, so that file no longer shows as modified. The page change is uncommitted in the working tree.
- A first formatting attempt with `pnpm exec prettier` rewrote the quotes of the page; `pnpm exec biome format --write` restored the repository style, and the diff is the two cells only.

Code reuse: no search, as the step is a class name on two existing cells.

Skipped: none.
