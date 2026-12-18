# TSETS02 review

## Problems found

1. **`resolveModule` issues not fully frozen (minor, correctness against the brief).** The brief
   says `resolveModule` returns frozen data. The issue objects were frozen, but their `problems`
   arrays, each problem and its `path` stayed mutable, so a caller could change a cached snapshot.
   Fixed in `packages/settings-registry/src/resolve.ts`: the issue list is deep-frozen
   (`deepFreeze(issues)`). Test added in `test/resolve.test.ts` ("the issues are frozen down to
   their problems, and the stored rows are left as given"). It also checks that resolving does
   not freeze the caller's stored row values: the tidied value zod returns is a copy.
2. **Docs renderer broke Markdown for a default containing two backticks in a row (minor).**
   `code()` always fenced a value that has a backtick with a double backtick. A value like
   `a``b` then closed the code span early, which broke the table cell of the generated
   `docs/SETTINGS.md` (TSETS07). Fixed in `packages/settings-registry/src/docs.ts`: the fence is
   one backtick longer than the longest backtick run inside the value, as CommonMark specifies.
   Test added in `test/docs.test.ts` ("fences a default with backticks by a run longer than any
   inside it").

## Checked, no change needed

- Contract shapes of `StoredValue`, `SettingLayers`, `ResolvedSetting`, `SettingIssue`,
  `ResolvedModule`, `SettingViewEntry`, `resolveSetting`, `resolveModule`, `moduleView` and
  `renderSettingsDocs` match the brief.
- Precedence is default < preset < tenant. A row counts only when it is inside `scopes` and
  passes `validateSetting` (no second check), and a cleared row is skipped without an issue.
- Rows are looked up through a `Map`. `__proto__`, `constructor` and `toString` are reported as
  `unknown_key` and pollute nothing. Declared keys cannot be object internals (`KEY_PATTERN`), so
  the plain `settings` and `values` objects are safe. Issues never carry the value.
- The hash is `hashValue` of `{ key: value }` over the resolved values. It is stable across row
  and object-key order and does not change for skipped rows.
- `moduleView` covers each source, an invalid tenant row (stored, `valid: false`, still has
  `tenantVersion`), a cleared row (`tenant` null, the tombstone's version), and a tenant row
  outside `scopes`. Its issues are the same as those of `resolveModule`.
- `renderSettingsDocs`: modules are sorted, rows are sorted by key, cells are escaped, an empty
  registry gives one line, a missing label throws an Error naming the key, the output is
  deterministic and ends with one newline.
- The kept source cases match the brief's list. The dropped cases (settingsWith, channelSetting,
  access rules and viewer, checkSettingValue and parseSettingValue, the @repo/core contracts, the
  catalogue prose, the comparison with a generated file) are listed in the builder's report.
- `test/entry.test.ts` (a TSETS01 test, listed under "Do not change") gained `./docs.ts` and
  `./resolve.ts` in its exact list of entry imports. The contract adds those exports to
  `src/index.ts`, so this wiring was unavoidable. It is recorded in `docs/DECISIONS.md` and
  under Deviations, and no assertion was weakened.
- `THIRD_PARTY.md` has rows for the four ported files, and the validate.ts row was extended. The
  owner's code was cloned at commit 5e75fe36 and compared. Nothing was copied from n8n, from the
  projects of SPEC section 4, or from a code base under a disallowed licence. No new dependency.
- No duplicate implementation: the step uses TSETS01's `validateSetting`, `hashValue` and
  `describeField`.
- No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed.

## Commands run

- `pnpm test packages/settings-registry`: 6 files, 158 tests passed.
- `test $(grep -c '^| packages/settings-registry/' THIRD_PARTY.md) -ge 10`: passes.
- `pnpm verify`: "verify: ok in 831.1 s", exit 0 (32573 passed, 30 skipped).
