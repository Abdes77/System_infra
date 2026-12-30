# TIMPVGS03 · Review

Two small faults in the fake, both fixed. Nothing found in the answers, the people, the hand-written rows or the tests that
had to change.

## Found and fixed

1. **Low: a group added after a deletion could get the place of another group** (`fakes/google-contacts.ts`, `addGroup`).
   Its place was the number of groups plus one, and page tokens go by place. After `deleteRow('contact_groups', ...)` two
   groups shared one place, and a read in pages lost the new group. The place is now one more than the highest.
2. **Low: `memberships: []` after a group was deleted** (`deleteRow`). A person whose only group went kept an empty list,
   which the fake shows nowhere else: a person without groups has no `memberships`. The member is now taken out.

Both are proved in the existing test "deleteRow removes a person without moving the pages, and tells a sync" (assertions
added, none changed). Each new assertion was seen to fail without its fix.

## Checked

- The query rules against the table of TIMPVGS05, the tokens (place, query, page size, expiry) and the errors.
- The columns, their order and the hand-written cells against TIMPVGS08 and `cells.ts`; the member counts by hand.
- By reading, not by running: `edit`, `asked`, `raw`, `freeText`, `ids`, `fixedFields` and the world against the kit's cases
  and faults. The kit cannot run against this fake before the source exists (TIMPVGS08).
- The report's full run: `.tmp/google-verify-TIMPVGS03.json` has 73086 tests, 0 failed, 51 skipped, all 36 of this step passed.
- No frozen contract file changed, no file copied from elsewhere, no secret, nothing outside the step.

## Run after the fixes

The change is only under `test/intake/sources`, so by the brief's gate note no new full `pnpm verify` was run; the step's
full run was made before these two fixes.

- `pnpm exec vitest run packages/server/test/intake/sources/google-contacts-fake.test.ts`: 36 passed.
- `pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS03.json`: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
