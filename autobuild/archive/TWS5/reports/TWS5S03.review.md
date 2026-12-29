# TWS5S03: review

## Found and repaired

1. **Serious (correctness).** A `social` entry that is no address at all (`example.test/acme`, `https://`, `not an address`) made
   `parseProfileValue` throw `TypeError: Invalid URL`: `zod` went on to the next check after `z.url` had refused. `saveProfile` then failed
   with that error and not with a `ValidationError`, and one such stored value would have made the whole profile unreadable. The existing
   cases only used texts that are valid addresses of another scheme. Now the check ends at the first refusal (`fields.ts`).
2. **Minor.** Social addresses were kept as typed: `https:example.test`, `https:\\example.test` and addresses with spaces and quotes were
   given out like that. They are now stored in the form a browser writes, as the source address of a field already was; the limit of 300
   also counts that form.
3. **Minor.** A language tag can grow when made canonical (`sh` is `sr-Latn`). One near 35 characters was stored and then left out on
   reading. It is refused now.
4. **Minor.** An `at` near year 9999 or 0 with an offset gave a year of another length: saved, then left out on reading. It is refused now
   (`profile.ts`).

Tests: eight new cases in `fields.test.ts` and `profile.test.ts`, and a social address in the stored row of the two cases "a stored field
that no longer parses". Against the committed code these ten fail. One line in `docs/DECISIONS.md` (`TWS5S03 (review)`).

## Checked, no change needed

- The migrations against the brief, the Drizzle definitions, the lists of "Add a tenant table"; places beside `knowledge_items` as asked.
- The order of origins, null, a cleared field, the lock before the merge, the lost first insert, stale versions, no write and no audit row
  when nothing changed; no value in the audit row or the event; the tenant is always the handle's.
- No frozen contract file changed, nothing copied, no new package, no stub.

## For later steps

- Overlapping or unsorted intervals of a day in `hours` are accepted: the brief limits only their number and open before close.
- The address a value was read at (`url`) may hold a user name and password; `social` refuses them. TWS11, which fills it, should pass
  addresses without them, since the profile goes to public readers.

## Run after the changes

- `pnpm db:migrate` twice, `pnpm check:migrations`, `pnpm check:db-access`: ok
- `pnpm test packages/knowledge/test packages/server/test/knowledge/profile.test.ts packages/db/test`: 118 files, 3241 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`
- The full `pnpm verify` was not run again (`TWS5-common.md`); the step's own report has its run, from before these changes.
