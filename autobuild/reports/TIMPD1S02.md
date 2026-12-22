STATUS: DONE

# TIMPD1S02 · Keys and rows

Added `packages/server/src/intake/decide/{keys,candidates}.ts` and `packages/server/test/intake/decide/{keys,candidates}.test.ts`; one `- TIMPD1S02:` line in `docs/DECISIONS.md`.

KIMP50: seed 40: 2,743 of 2,743 certain pairs found; seed 50: 2,766 rows with one record, 0 wrong; 20 more books (seeds 1 to 20, 5,000 rows and 5,000 records each, measured once outside the test suite): 55,185 of 55,185 certain pairs found, 0 wrong.

Verify: exit 0
Verify time: 1705 s, 1406 files passed (26 skipped), 50955 tests passed (46 skipped); first run. No test of this track is skipped.

## Done when

- `pnpm test packages/server/test/intake/decide/keys.test.ts packages/server/test/intake/decide/candidates.test.ts`: "Test Files 2 passed (2), Tests 150 passed (150)".
- The plan's count per title, without a database: exit 0, "215 tests passed without a database".
- KIMP50, pure half: the line above. The two suite tests under `KIMP50 certain pairs` pass.
- The plan's type check of the test folder: exit 0. The plan's checks for the ground of the track and the unchanged S01/S01b files: exit 0. `autobuild/state.json` was already modified when the step began.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `pnpm check` was run again after the DECISIONS line, which was added after the full verify: exit 0.
- Full verify: `.tmp/timpd1/verify-TIMPD1S02.json` and `.exit` (0) are there and newer than every file of the track.

## Notes

- Speed, on its own, 100,000 rows against 100,000 records with hashed keys, one key per record: 1 match field 114 to 186 ms, 2 fields 167 to 231 ms, 3 fields 215 to 421 ms (6 readings each). A first version took 640 to 950 ms with 3 fields and was replaced.
- Own tests beside the suites: odd web addresses never throw; a key is its own key; names of object members are no match type; `matchRows` against a slow row-by-row version of the rule in 3,000 small worlds; 30,000 rows and 30,000 records with one key.
- With two or more match fields that speak, each row still gets its own list of candidates, as C4 asks for all ids. If thousands of rows share a key of thousands of records and also have a second match, those lists are large. TIMPD2 should know this.

For the chain session, two gaps in keys that follow the contract as written; neither is changed here, and no test covers them:

- Telephone extensions: `normalizePhoneKey` drops them, so `+1 212 555 0123 ext. 5` and `ext. 6` have the same key `+12125550123`. One row and one record of two colleagues at one switchboard would be `one`.
- Web addresses that name a person in the fragment: C4 leaves the fragment out, so `https://example.com/#/p/1` and `#/p/2` are both `example.com`. This is the same risk as the query in C7.12.

In an unseen run C7.5 holds every `one` as `suggested`; in a run a person starts, only the preview shows such a match.

Reuse (rule 14): the normalizers of `inbox/leads-resolve.ts`, the platform's `URL` and `node:crypto`. The rest is specific to this product; no search was made.

Deviations: none.

Skipped: none.
