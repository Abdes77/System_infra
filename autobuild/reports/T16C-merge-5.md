# T16C, merge 5: main 79c123d8e2 (30 December 2026)

Parents: `eedb7d48e2` (T16CS02b built) and `79c123d8e2` (`main`, with pull requests 234 and 292). Five conflicts, all lists; main's entries stand first, ours after them:

- `packages/config/src/feature-keys.ts`, `packages/config/src/features.ts`, `packages/api-contract/test/contract.test.ts`: main's three `intake.*` keys, then `invoicing.core` and `inventory.core`.
- `docs/DECISIONS.md`: main's text whole (no line of it missing), then the sections of T15I and T16C.
- `tools/test/count-baseline.json`: both sides' entries; 147,237 tests, which is the sum of the entries.

`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node tools/checks/frozen.mjs`: exit 0. No test was run on the merged content; the full verify of the next step is its first whole run.
