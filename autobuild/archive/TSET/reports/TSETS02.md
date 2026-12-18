STATUS: DONE

Done when:
- `pnpm verify` exits 0: ran it, "verify: ok in 837.6 s", EXIT 0 (32571 tests passed, 30 skipped).
- `pnpm test packages/settings-registry`: 6 files, 156 tests passed. `resolve.test.ts` covers defaults, frozen snapshot, precedence, row order, whole-value replacement, explicit null, tidied value, hash changes exactly when a value changes, invalid rows (reported without the value), unknown keys, layers outside `scopes`, `summarizeProblems`, and `moduleView` for each source, an invalid tenant row and a cleared one (`tenant` null, `tenantVersion` the tombstone's); `__proto__` and `constructor` rows reported as `unknown_key` without pollution; hash stable across row order. `docs.test.ts` covers row per setting, columns, sorting, determinism, empty registry, missing label throws naming the key, escaping.
- `test $(grep -c '^| packages/settings-registry/' THIRD_PARTY.md) -ge 10`: passes (rows for resolve.ts, docs.ts, resolve.test.ts, docs.test.ts added; validate.ts row extended).

Built: `src/resolve.ts` (resolveSetting, resolveModule, moduleView, types), `src/docs.ts` (renderSettingsDocs), `summarizeProblems` in `src/validate.ts`, exports in `src/index.ts`, fixtures extended (`englishLabels`, `label`).

Dropped source cases (listed): `settingsWith`, `channelSetting`, access rules and viewer, `checkSettingValue`, `parseSettingValue`, @repo/core contracts, the catalogue prose and placeholders table of docs, comparison with a generated file (moves to TSETS07).

Search (rule 14): nothing generic to look for; this is platform-specific code ported from the owner's repository (rule 15), no new dependency.

Deviations:
- `test/entry.test.ts` (TSETS01) lists the imports of `src/index.ts` exactly; it gained `./docs.ts` and `./resolve.ts`, the only change to that file (DECISIONS line).
- Attempt 1 changed `autobuild/plan.json` and added a DECISIONS line about it; the file was restored and I removed that line. I did not touch plan.json.
- Choices recorded in `docs/DECISIONS.md` (TSETS02 lines): issues sorted by layer then key; duplicate rows of a key count as the last; cleared row of an unknown key raises no issue; `summarizeProblems` reports zod codes, not English messages.

Skipped: none.
