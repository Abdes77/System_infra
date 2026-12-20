# TOBXS01 review

Reviewed only the step's commit (`git show 9467e8e5`), not the merge of origin/main in the same range.

## Problems found

1. **The older markers no longer came out as before (minor, fixed).** The brief says "`[token]`,
   `[credentials]` and the payment-key `[secret]` come out exactly as today". `KEY_VALUE` ran after the
   existing replacements and overwrote a value that one of them had already replaced. So
   `?token=<64 hex>` gave `token=[secret]` where it used to give `token=[token]`, and
   `password: a@b.co` gave `password: [secret]` where it used to give `password: [email]`. Nothing
   leaked; only the marker changed.
   Fix in `packages/server/src/adapters/scrub.ts`: `KEY_VALUE` has a bounded negative look-ahead and
   leaves a value alone when the whole value is already a marker (`[email]`, `[token]`, `[secret]`,
   `[credentials]` or `[phone]`). A value that only starts with a marker is still replaced whole. The
   pattern stays linear.
   Test: new assertions in "keeps the name and separator of key=value credentials" in
   `packages/server/test/adapters/scrub.test.ts`.
2. **A check in a test was skipped for no reason (minor, fixed).** In "removes emails, phone
   numbers, tokens and URL queries", the loop skipped the `EAAB123secret` leak check for the
   `cleanText` output. `cleanText` scrubs the value anyway, so the skip only weakened the test. I
   removed the skip, so the check now runs for all three outputs.

## Checked, no change

- No duplicate code: `scrubSecrets` is extended in place, with no second module and none of
  `URL_QUERY`, `MAX_SCRUB_INPUT`, `scrubValue`, `scrubPath` or `redact`. The existing four
  replacements come first and are unchanged. The new patterns match the source's, except
  `LONG_OPAQUE`, which is narrowed with a look-behind and the planner's rule.
- Linear time: each new pattern either starts only at the start of a run or has bounded
  quantifiers. The `\s*`/`\s+` backtracking in `BEARER` and `KEY_VALUE` costs constant work for
  each step back. Every 2 MiB input from the brief runs in under 2 s.
- Must-stay cases pass through `scrubSecrets` and `cleanText`: the 32-character hex string, UUIDs,
  the pnpm frame path, the chunk name, ISO dates, `131047` and hyphenated event names. The
  job-name exception (letters followed by a 32-character hex id) is narrow and recorded in
  DECISIONS.
- Known behaviour taken over from the source as the brief asks, left as is:
  - `basic`/`token` followed by any word of 8 or more characters becomes `[secret]`, so
    "token validation" gives "token [secret]".
  - Bare 10- and 11-digit numbers, epoch seconds included, become `[phone]`. This is the decision
    in DECISIONS.
- THIRD_PARTY.md has both rows with the source commit. Nothing was copied from a forbidden source.
  No frozen contract file changed. Only the two owned files changed under `packages`.

## Commands run

- `pnpm test packages/server/test/adapters/scrub.test.ts packages/server/test/security packages/server-admin/test/security/F-12-reporter.test.ts packages/server/test/request-path/sentry-envelope.test.ts`:
  14 files, 71 tests passed.
- Checks 2 to 5 of the step in `autobuild/plan.json` (the tsx eval, the changed-files check, the
  THIRD_PARTY rows and `pnpm check:licences`): all exit 0.
- `pnpm verify`: exit 0 ("verify: ok in 787.1 s").
