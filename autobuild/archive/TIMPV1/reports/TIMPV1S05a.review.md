# TIMPV1S05a: review

No changes needed.

No frozen contract file changed in the step or here. `packages/api-contract/test/contract.test.ts` is not under `test/contract/`; its change is the one the brief names. No new full `pnpm verify`: nothing was changed.

## What was checked

| What | How | Result |
| --- | --- | --- |
| The connector can only read | Read `types/pipedrive.ts`: one place builds a request, always GET, host from code, path from a closed set with `Object.hasOwn`, every value checked and set through `URLSearchParams`; a cursor cannot hold `{{secret:…}}` | holds |
| No secret comes out | Read `call.ts` with the connector: the token is only in the header as a placeholder; the account answer gives `company_id` and `company_name` only; errors name the input, not its value | holds |
| No silent cut of a list | Missing or odd paging values are `bad_answer` for both versions; a place that does not move on is too; a repeated cursor is refused by `run.ts` | holds |
| Facts of S01 | Paths, versions, page sizes, `sort` constants, which lists take `updated_since`, both paging forms, compared row by row | agree |
| V2, V6, V10, V11 | Read the code and the named tests | hold |
| The fake | Compared with the brief's list; `offsetLists: ['files']` is right, because the kit takes the other three lists from the objects S06 adds | complete |
| The three key lists | `git diff` against `main`: 2 added and 1 removed, 3 and 2, 3 and 2; no assertion loosened | as the brief says |
| Honest tests | Twelve faults put into the connector one at a time (order dropped, `success: false` accepted, a missing end taken as the end in both versions, cursor and date not checked, a next start that does not move, policy left out, wrong archived path, wait limit, the person's e-mail in the account, "more" ignored) | all twelve caught; the file is back as it was |
| The step's tests | `vitest run` on the connector, registry and contract tests | 125 of 125 pass |
| Types of the test files | `pnpm exec tsc --noEmit -p .tmp/kit-ts.json` | exit 0 |
| Phases | `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| Catalogs | `pnpm i18n:test-language` | `ar-XB.json` unchanged |
| The builder's full run | `.tmp/timpv1-verify-TIMPV1S05a.json` read, not run again | 51,284 tests, 0 failed, 46 skipped; the connector's 99 pass |
| Rule 7 for reviewers | Compared the head of the files with the report; no copied file seen, no new dependency | no row needed in `THIRD_PARTY.md` |

## Seen and not changed

- Low: the list `Not confirmed` in `types/pipedrive.ts` leaves out facts of S01 that are about the meaning of rows and refusals: the flat form of custom fields on leads, the zone of times with a space, the form of a custom phone field, whether a changed line moves its deal, and what a 429 or 403 means. The file says that meaning belongs to the source, and the brief of S06 asks its file to repeat the facts it uses. S06 should list these five there.
- Low: `x-ratelimit-reset` is read as seconds although the vendor gives no unit. The brief asks for it and the file says so. If it is milliseconds, a wait of 2,000 becomes 33 minutes, up to a day at most, each time two or fewer requests are left. The live check (S09) should look at this header first.
