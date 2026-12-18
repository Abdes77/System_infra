# TINTS03 review

Reviewed `git diff 55425432..c178cf48`: `packages/server/src/integrations/mapping.ts`, its test, `THIRD_PARTY.md`, `docs/DECISIONS.md` and the step report.

## Problems found and fixed

1. **Low: a capped text could be cut in half inside a character.** `applyMapping` cut strings with `slice(0, 10000)`. If a character made of two UTF-16 units (an emoji, for example) sat across the limit, the vendor got a lone surrogate, which is a broken character. Fixed with `capText` in `mapping.ts`: it leaves that character out whole. Test: the "cuts text at 10,000 characters" case now has an emoji across the limit and one that fits just inside it.
2. **Low: a target named `__proto__` was silently dropped.** The target pattern accepts `__proto__`. `fields[target] = value` on a plain object does not create a field for that name: a primitive value is ignored. The mapping lost that field without any sign, and `Object.hasOwn` never saw it, so "first entry wins" did not apply to it either. Fixed: the field is now created with `Object.defineProperty`, so every target becomes an own field and the payload keeps `Object.prototype` as its prototype. New test: "sends a target named like an Object.prototype member as an own field".

## Checked, no change needed

- **Transforms against the stored forms of records.md §2.1:**
  - `money` (`{ amount, currency }` in minor units) goes to major units through `currencyDigits` and `fromMinor`; the tests cover currencies with 0, 2 and 3 digits.
  - `date` and `dateTime` come out in UTC.
  - `email` uses `normalizeEmailKey` and `phone_e164` uses `normalizePhoneKey`. A number without `+` and with a `country` goes through libphonenumber-js `parsePhoneNumberFromString`, which only accepts a valid number.
  - The system names of §2.5 are read from the `RecordRow` itself; field ids are read from `values`.
- **Hidden equals unknown:**
  - `mappingIssues` gives a hidden source exactly the issue an unknown source gets.
  - It never compares a hidden source's type, so `transform_mismatch` cannot tell a hidden source from an unknown one.
  - A type the holder cannot read hides the system names too.
  - The test compares the issues for a hidden source with those for an unknown source.
- **Other `mappingIssues` checks:** prefixed targets are checked against the parent object and the parent's required fields. Every issue code has a test.
- **No duplicates of existing code (MUST):**
  - `libphonenumber-js`, the `address-keys.ts` normalizers, `definitionHash`, `currencyDigits`, `fromMinor`/`toJsNumber` and `SYSTEM_FIELDS` are all imported, not copied.
  - The ported `valueAt`, `asText`, `transformValue`, `applyFieldMapping`, `MAX_FIELD_LENGTH` and `splitName` match the source at commit 5e75fe36 (compared against a local clone).
  - No `splitName` or `asText` existed on main before this step.
- **No `eval`:** the only `RegExp` is built from the adapter author's `customTargets`, which is data and not tenant input. `pnpm check:no-eval` passes.
- **`THIRD_PARTY.md`:** the rows for mapping.ts, `splitName` and the test case are in TINTS02's format. The source files have no copyright notice to keep. Nothing was copied from n8n or from the SPEC §4 projects.
- **`docs/DECISIONS.md`:** the five required lines are at the end, followed by one line on the choices the brief left open.
- **Scope:** nothing outside the paths the step owns was changed, there is no UI, and no frozen contract file was changed.

## Commands run (after the fixes)

- `pnpm test packages/server/test/integrations/mapping.test.ts`: 30 passed.
- `pnpm check:no-eval`: `no-eval ok: 1935 files`.
- `pnpm check:licences`: `licences ok: 770 packages`.
- Biome on both changed files: clean.
- `pnpm verify`: `verify: ok in 613.5 s` (892 test files and 32513 tests passed), exit code 0.
