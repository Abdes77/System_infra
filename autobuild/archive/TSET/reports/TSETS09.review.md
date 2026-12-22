# TSETS09 review

No changes needed.

Scope: the repairs in this step's diff (87f57af..f07a447): `packages/settings-registry/src/fields.ts`,
`packages/server-admin/src/procedures/setting-presets.ts`, their tests, the findings files,
`docs/DECISIONS.md` and `autobuild/FABLE_OWED.md`.

What I checked:

- **F-29: the text field refuses half a surrogate pair.** The `HALF_PAIR` regex has no `u` flag,
  so it works on UTF-16 code units. It matches a high half not followed by a low half, and a low
  half not preceded by a high half. A full pair (for example an emoji) is accepted; the reversed
  order `\udc00\ud800` is refused. The check sits next to the existing U+0000 refusal and runs
  before the format check. `f.text` and `f.time` are the only field kinds that take free strings,
  and `time` is regex-bound. Lists and objects reuse `f.text`, and objects are strict, so no other
  path accepts a free string.
- **F-30: `remove` and the list cursor check module and key against the patterns.**
  `MODULE_PATTERN` and `KEY_PATTERN` match the checks in migration 3791 on
  `platform.module_setting_presets`. Every stored row went through those checks, so a real
  cursor or a real row can still be removed. Removing the row of a setting that is no longer
  declared still works, because the check uses the table's patterns and not the registry.
  `invalid()` throws, so each refusal reports a single issue, as the test expects.
- **Each test fails without its repair.** I took each repair out, ran the tests and put the
  repair back:
  - Without the `HALF_PAIR` check: the `fields.test.ts` case fails (`expected []`), and TSET
    attack 14 gets a 500 INTERNAL where it expects 422.
  - Without the remove checks: the F-30 test gets a 500.
  - Without only the cursor checks: the cursor part of the F-30 test gets a 500.
  - All passed again once the repairs were back.
- **Prototype-pollution test.** The new `fields.test.ts` case adds test code only. Its
  assertions are real: `unrecognized_keys` is reported and `Object.prototype` is unchanged.
- **No earlier test weakened.** The isolation file only gains case 14 and a header line. TSETS08's
  attack cases 1 to 13 are unchanged.
- **Findings entries are honest.** F-29 and F-30 are rated low; both are a tenant's or staff's own
  input with no cross-tenant reach. The lock file entries match `findings.json`, and the
  `closedBy` files contain the ids. `node tools/checks/findings.mjs --closed TSETS09`, `--schema`
  and `--report` exit 0, and the BUILD_REPORT lines match.
- **Frozen files, copied code, FABLE_OWED.** No frozen contract file changed. No third-party
  code was copied. The two FABLE_OWED rows are the ones the brief gives, word for word.
- **Commands.**
  - `pnpm test packages/settings-registry/test/fields.test.ts packages/server/test/isolation/settings-module.test.ts packages/server-admin/test/settings-presets`:
    80 tests passed.
  - First `pnpm verify` run: failed in one unrelated test,
    `packages/server/test/connectors/call.test.ts:632`. PostgreSQL reported a deadlock (40P01)
    in the case that takes an exclusive lock on two tables while the server answers. That
    file passes 22/22 when run alone, three times in a row.
  - Second `pnpm verify` run: exit 0, 32705 tests passed.

For the chain session: `packages/server/test/connectors/call.test.ts` ("takes an exclusive lock on
the connection and call tables while the server answers") can deadlock (40P01) under the full
parallel suite. It is outside this track and was not changed here.
