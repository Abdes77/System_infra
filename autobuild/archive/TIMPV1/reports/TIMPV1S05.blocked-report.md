STATUS: BLOCKED

# TIMPV1S05: the Pipedrive fake and connector

The connector, the fake, the feature key, the texts and the tests are built and pass. The full verify cannot pass, because adding the feature key needs one line in each of three files this step's plan protects. I did not change them.

Verify: exit 1 in 1874 s. 1,435 test files: 1,407 passed, 2 failed, 26 skipped. 51,284 tests: 51,235 passed, 3 failed, 46 skipped. Copy in `.tmp/timpv1-verify-TIMPV1S05.json`.

One full run was made, with `taskset -c 0-2`. No code or test file changed after it, only one more line in `docs/DECISIONS.md`. All 3 failures come from the new key, none from load, so a second run would fail in the same way.

## What blocks it

| Protected file | What is wrong | Change needed |
| --- | --- | --- |
| `packages/api-contract/test/contract.test.ts` | "feature keys" compares `FEATURES` with a written list of 59 keys; there are 60 now | after `'ai.route_eu',` in that list add `'intake.pipedrive',` (and name it in the test's title) |
| `packages/server/test/billing/support.ts` | its helper gives the shared plan `standard` every key it does not leave out by name. `tools/seed/platform.test.ts` then finds `intake.pipedrive` in that plan (2 failed tests) | `k !== 'ai.route_eu',` becomes `k !== 'ai.route_eu' &&` and `!k.startsWith('intake.'),` |
| `packages/server/src/testing.ts` (`TENANT_FEATURES`) | the same list for the plans of `seedTenant`: test tenants get the key, though it should start off. No test fails by it today | `key !== 'ai.route_eu',` becomes `key !== 'ai.route_eu' &&` and `!key.startsWith('intake.'),` |

This is how earlier keys were added (`docs/DECISIONS.md`, T20ES02). The product itself grants the key to nobody: `STANDARD_PLAN` in `tools/seed/platform.mjs` names its features one by one.

Tried in a scratch copy of the repository with these three changes (without the title) and a fresh `erp_test`; the copy is deleted:

- billing, signup, api-contract, `intake/sources` and `connectors` tests: 48 files, 1,073 tests passed
- after them, `tools/seed/platform.test.ts`: 8 of 8 passed

No full verify was run with the repair.

What the orchestrator has to do: take the three files out of this step's `protect` (or make the changes itself), then have one new full verify run. **Any database on which a full verify ran before the repair keeps the key in plan `standard`, and `platform.test.ts` goes on failing there.** I dropped and rebuilt `erp_test` after my run (it was 338 MB); its plan `standard` is clean now.

## Done when

| Item | Command | Result |
| --- | --- | --- |
| A describe per operation through the real gate, `refuses`, `secrets`, `no request but GET` | the plan's vitest on `pipedrive-connector.test.ts` and `registry.test.ts` | exit 0, 108 tests passed (99 and 9), none skipped. Passing: `import_page` 10, `import_page_v1` 7, `import_fields` 9, `import_pipelines` 2, `import_users` 1, `import_files` 1, `refuses` 3, `secrets` 3, `no request but GET` 3 |
| V2, V6, V10, V11 | same run | table below |
| `registry.test.ts` with one added line; the feature is off | the plan's grep and `features.ts` checks | exit 0 each; "its feature is off: known, granted to nobody, and without it nothing is called" |
| Texts in both catalogs | `pnpm i18n:test-language`; `registry.test.ts`, "labels are catalog keys" | `en.json` and `ar-XB.json` have `connectors.pipedrive` |
| `Not confirmed` list; no writing method in the file | the plan's grep | exit 0 |
| `call.ts`, `registry.ts`, `cases.ts` untouched | the plan's git checks | exit 0 |
| Type check of the test files | `tsc --noEmit -p .tmp/kit-ts.json` | exit 0 |
| Sources and connectors together | `pnpm exec vitest run packages/server/test/intake/sources packages/server/test/connectors packages/server-admin/test/connector-types` | 20 files, 724 tests passed |
| Decisions | `docs/DECISIONS.md` | nine `- TIMPV1S05:` lines |
| Phases | `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each, after the last change |
| **Full `pnpm verify`** | `taskset -c 0-2 pnpm verify` | **not met: exit 1, see above** |

| V line | Where it is, and the test that proves it |
| --- | --- |
| V2 | `types/pipedrive.ts`: every `read` goes through `readAnswer` (`reading`, `readingRows`). Describe "answers that cannot be read (V2)": nine broken answers for each operation, 10,000 levels among them; an empty 204 or 304; lists that do not say whether they end |
| V6 | `accountOf`, used by `import_account` and `current_user`. Describe "import_account and current_user (V6)" |
| V10 | `registry.test.ts`: the one line `'pipedrive',` in `KEYS`; 9 of 9 pass |
| V11 | `waitOf`. Describe "rate headers (V11)": rows and wait together for every operation, at most a day, no wait for a missing or odd header |
| V9 (the fake's part) | 1,120 persons: "reads 1,120 persons in three pages". `LISTS_BY_START`, `offsetLists` and `deleteRow`: "a row deleted between two pages moves the rest" for all four lists |

I also put seven faults into the connector, one at a time (a wrong path, no `sort`, a filter allowed where there is none, a missing end taken as the end, and others). The tests caught each one.

Kit changes: `recordsOf` and `textOf` of `kit.ts` are exported, for the describe `secrets`. Nothing else.

Deviations:

- `import_account` is added with the code of `current_user`, as the brief says; the spec's list does not have it.
- `x-ratelimit-reset` is read as seconds, as the brief asks. S01 had decided never to read it, because the vendor does not say the unit. If it is milliseconds, the waits are longer than needed. A decision line says so.
- "Stop at half of the daily budget" is not built: no header shows it. Decision line; S10 names it.
- `import_fields` also reads `/noteFields`. S01 does not list it; the npm package has it. The kit's case `same-columns` needs a field list for notes.
- An input a list has no use for is refused, not ignored.
- `import_fields` and `import_pipelines` have no `limit` input; they always ask for 500.
- The fake is not a whole `SourceFake`: `pipedriveVendor` leaves out `objects`, `pipelines`, `users`, `files` and `notices`, because their columns and cells are decided by the source.

For S06:

- The names of the lists are `archived_deals`, `archived_leads` and `deal_products`; ids go in as text. `next` is missing at the end; it is a text for version 2 and a number for version 1.
- `updated_since` must be sent again with each cursor; the fake finds a source that forgets it.
- The fake has one organization with `is_deleted: true`. That the vendor lists such rows is not confirmed.

Skipped: no live call was made, as the brief says. Its test and `docs/HUMAN_TODO.md` entry belong to later steps.

Rule 14: the vendor's npm package `pipedrive` 43.0.2 (MIT, found by S01) was unpacked outside the repository and read for the shapes of its types. It brings its own HTTP client, so it cannot go through the gate. Nothing was copied or installed.

UI deferred: none.
