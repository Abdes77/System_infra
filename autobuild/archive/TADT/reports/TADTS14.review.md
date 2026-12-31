# TADTS14 · Review

Three problems found and repaired, each with a test that failed on the code as it was handed over
(`Tests  5 failed | 124 passed (129)`). No security finding.

## Problems

| # | What | How serious | Changed | Failed before with |
| --- | --- | --- | --- | --- |
| 1 | The list of the Business Center was taken as whole although `total_number` counted more accounts than it gave. `findAccounts` then said "nothing found", after which a second account is opened for the same customer; `readBalance` said `account_not_listed`, `not_applied`, as certain. The step's own finding 5 had repaired this for `findByMarker`, `getObject` and `listObjects` only, and the report did not name the gap | high (double opening) | `src/paging.ts` (`endsEarly` moved there from `src/objects.ts`), `src/bc-accounts.ts` (`isShort`), `src/manager.ts`; test in `test/harden/ids-cursors.test.ts` | `expected 'success' to be 'answer_incomplete unknown'`; `expected 'account_not_listed not_applied' to be 'answer_incomplete unknown'` |
| 2 | `createAd` was a success when the answer listed fewer videos than were sent, or a `creative_list` that was empty or null | medium (an ad that lacks what was asked) | `src/create-ad.ts`; test in `test/harden/parts.test.ts` | `answer-lead.json: [...]: expected true to be false` |
| 3 | `createAdGroup` was a success when the answer stated a `targeting_spec` of `null`, `[]` or a text | low | `src/create-ad-group.ts`; test in `test/harden/parts.test.ts` | `targeting_spec null: expected true to be false` |

Written down: `WIRE_NOTES` of `findAccounts` and `readBalance`, two `TADTS14` lines in `docs/DECISIONS.md`, one TADT-5 line
(`manager.findAccounts`) in `docs/HUMAN_TODO.md`.

`listAccounts` with a manager reads the same list and still gives what it has: a list to choose from does no such harm, and the
fixture `listAccounts/answer-managed-last.json` (one row on page 2 of a stated 52) holds it so. No fixture and no existing
test was changed.

## Checked without a change

- TikTok's pages against the fixtures of `findAccounts` (with `readBalance`), `moveBalance` and `createAd`; beside them the
  answers of `createAccount` and of the three status updates, and the columns of the file of leads. The step changed no fixture.
- The whole source diff, `accountOf`, the cursors, the CSV reader, the hook, the results, and all eight files of `test/harden/`:
  they attack the real operations and mock nothing. The changed existing tests (`members`, `manager`) are not weaker;
  `not-built.test.ts` went with its file.
- The items under `Not repaired:` in the report. A short page before the last, a second object beside ours in
  `setStatus`, `form_id` of the leads, and a zip that unpacks to 32 MB (still about a second, above the brief's
  limit for one parse) stay as described there.
- No frozen contract file changed, no new export, nothing copied.

## Commands

- `pnpm test packages/ads-wire-tiktok`: `Tests  3036 passed (3036)`, 25.98 s; `KAD14 28/28`. Slowest single test of a run before the
  repairs: 1.9 s.
- `pnpm --filter @erp/ads-wire-tiktok typecheck` 0; `pnpm exec biome check packages/ads-wire-tiktok` no fixes.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: 0 each.
- The full `pnpm verify` was not run, as the brief says for the reviewer. The builder's run is older than these repairs.
