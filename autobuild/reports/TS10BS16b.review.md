# TS10BS16b: review

## Found and changed

1. **Medium, wrong contract text.** `docs/API.md` and the comments in
   `packages/api-contract/src/contract/records.ts` and `errors.ts` said that every row not written is
   named `record_type_moving`, "send only those again". The list of errors ends at 100 and a call writes
   up to 200 rows (more where the limits only observe), so a client doing that would lose rows without
   noticing. The texts now say: `failed` counts them all, and no row from the first one named so on was
   written, so send that row and all after it. The code guarantees this, also with a full list. No
   code changed.
2. **Low, missing test.** The load of the bindings moved in front of the claim, and its error is thrown
   later, inside the claimed turn; nothing tested that. New case in `records-moving/callers.test.ts`: "a
   workspace without a binding still ends as a failed turn: no model call, no lease left". It passes on
   the builder's code. `threadOf` there reads `ai_paused_until` as text for it.

## Seen, not changed

- The sentence in the import dialog ("Import these rows again in a few minutes.") is the brief's own
  wording. With more than 100 rows left, or a list filled by earlier errors, it does not say that the
  rows after the last one listed are missing too; the count of failed rows does show them.
  `schema_changed` has the clearer form ("This row and the rows after it"). For a later text change.

## Checked

- Import, by reading and by the counts in the tests: stop at the first, a middle and the last row, with
  blank and invalid rows around it, at the first write and in `again`. The refused row counts once;
  created + updated + failed is the number of rows that are not blank. Nothing written: 503. A dry run
  is untouched. `schema_changed` is as before.
- Reply: the look at the move is after the gates and the debounce and before the claim, so no lease,
  presence, model call or write; one load of the bindings; the stop-word answer is before it; the rule
  after the commit and `giveUp` are unchanged.
- Migrations, `autobuild/steps/ts10b-*.mjs` and the existing cases of `records-moving/` are unchanged.
  No frozen contract file changed. No file was copied from elsewhere.

## Run after the changes

- `pnpm test packages/server/test/records-moving packages/server/test/csv packages/server/test/inbox`:
  81 files, 1080 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run: `ts10b-suites.mjs` and the full `pnpm verify`, as the task says. The builder's proof under
  `.tmp/` is for the code before this review, so the gate has to run the suites again.
