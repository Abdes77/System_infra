STATUS: DONE

# TIMPVMS06: the source `microsoft_contacts`: what changed, and looking people up

Verify: exit 0 in 2833 s

Full run of the gate note (`taskset -c 0-2 pnpm verify`, after the hash line and the prune): copy in `.tmp/ms-verify-TIMPVMS06.json`, begun 2026-12-23T20:49:58Z (last commit before it: 19:26:24Z); 73,392 tests, 73,341 passed, 0 failed, 0 todo, 51 pending (none in this source's test files). The seven shared files have the hashes taken before the run. No second run was needed. An earlier full run was cut off by the usage limit; it left no copy and counts for nothing.

## Done when

1. `sourceCases(microsoftContacts, microsoftFake)` replaces `kit cases`: describe `source cases: microsoft_contacts`, 40 passed in the full run. `.tmp/intake-sources/microsoft_contacts.json`: `missing` 0, `repeated` 0, `badRequests` 0, `badBuilds` 0, `found` 0.
   - KIMP20 complete reading: `rows` 428, `missing` 0, `repeated` 0, with `stops` 20 (the read cut off after every page).
   - KIMP21 only reading: `requests` 679, `badRequests` 0, `badBuilds` 0.
   - KIMP22 secrets: `planted` 2, `found` 0.
2. Own tests and those of TIMPVMS05, from the full run, all passed: `changes` 8, `moved` 8, `lookups` 9, `lost state` 7, `members` 1, `objects` 7, `folder tree` 15, `sizes` 16, `lists of folders` 4, `empty answers` 4, `groups` 8, `hostile answers` 11.
3. Three phases: `node tools/verify.mjs --only typecheck` and `--only lint` side by side, then `--only check`: all ok; all three ran again inside the full run. `pnpm exec tsc --noEmit -p .tmp/ms-ts-TIMPVMS06.json` (the step's test file): exit 0.

## What was built

In `packages/server/src/intake/sources/microsoft_contacts.ts`: the read of changes from the mark (the walk, then the default folder, then the others), `settle` and the lookup pages, the empty 204 or 304 after a token of changes, `cursor_expired` for a folder of the mark that is gone, at most 25 rows a page. The head of the file says that the later word wins and names the known limits.

## For TIMPVW

`deleted` may name an id that an earlier page gave as a row, and a later page may give a row for an id named as deleted. The caller must let the later word win. "The row wins" (Q40.340) would keep a person who was deleted during a read.

## Deviations

- Test correction: the TIMPVMS05 test "a removed person and a person without a member are bad_answer until lookups exist" asserted the placeholder this step replaces. It is now "a person to look up whose id is no id is bad_answer". The `kit cases` describe and its list of left-out cases are gone, as the brief says.
- Choices the brief leaves open, recorded in docs/DECISIONS.md: a lookup whose folder name is 404, for a folder the mark does not have, gives `folder_gone` and `deleted`; a lookup page whose second call is refused fails whole and is read again.
- Every row of an id that is to be looked up is held back on that page, also a whole row of the same id.
- A fault at a lookup during a whole read can name a person of a folder not yet found as `deleted` and give the row later; the test of the lookups asserts that, as the brief's rule wants it.

No `Part changes:`, `Connector changes:` or `Fake changes:`. No fault found in the files of track TIMPV1.

## Existing code (rule 14)

Nothing searched: platform-specific code over our own connector, parts and kit.

## Skipped

None. No screen (rule 16).
