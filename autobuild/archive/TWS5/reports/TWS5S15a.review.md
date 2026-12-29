No changes needed.

# Review of TWS5S15a

Reviewed: `git diff bf1ff28a6..54f9f67c7`. Only `packages/server/test/knowledge/profile.test.ts` changed besides the build
files; no product code, no frozen contract file, no copied file.

## What was checked

- **As strict as before against a leak.** The parts searched for include all three old needles (`acme`, `555`, `example.test`)
  and add `plumbing`, `010`, `0100`, `0199`. I ran the two helpers outside the test on rows of the same shape. Found every time:
  `acme`, `PLUMBING`, `+1 (555) 010-0100`, `15550100199`, `5 5 5`, `01.99`, `INFO@EXAMPLE.TEST`, `example.test`,
  `{ "a": 555 }`, and `555` written directly before or after a uuid.
- **No id or time matches.** 200,000 generated texts with ids of `newId()` or `randomUUID()` and a current ISO time: 0 matches;
  the old pattern matched 971 of them. The id `01935550-5550-7555-8555-000555010010` does not match. The rows hold no hash.
  Uuids and times become `|`, so digits never join across them.
- **The list cannot be empty unnoticed.** The guard on `parts` holds.
- **Other cases of the track (item 3).** I searched the track's changed test files for negative text matches, `includes`
  filters and mark lists, and looked at the short or generated needles. None is a short run a uuid or time can hold.
  No row in `autobuild/FINDINGS.md` is needed.

## Noted, not changed

- The part of an e-mail address before the `@` is not searched alone (`Info`). The old pattern did not search it either;
  the whole address is found by its host. The exact `toEqual` on the audit rows and events also refuses any extra text.

## Commands

- `pnpm test packages/server/test/knowledge`: 17 files, 493 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `! grep -nF '|555|' packages/server/test/knowledge/profile.test.ts`: holds.
- Full `pnpm verify` not run: the brief leaves it to TWS5S15b, and this review changed no code.
