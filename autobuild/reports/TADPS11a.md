STATUS: DONE

Step TADPS11a: useless search words (`policies/terms.ts`) and the port for a fresh text (`refresh-port.ts`).

Done when
- Every day case with `"step": "TADPS11a"` passes (DT-01 to DT-12): `terms.test.ts`, "every day case of the words".
- Table-driven (80/81 characters, 10/11 words, brand inside a word and as a word, accent written two ways, 0.2 of a lead in one of three rows, 200th/201st, a row of another campaign): `terms.test.ts`, "what a word may be".
- A word that is not blocked is in no byte of the answer: attacks A-24, A-27, A-30 in `terms.test.ts`.
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/terms.test.ts packages/server/test/advertising/refresh-port.test.ts`: 2 files passed, 46 tests passed, `tadp-checks tests: ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. `tadp-checks.mjs scope`, `free`, `frozen` (613 cases), `attacks --step TADPS11a` (7 attacks): ok.
- `node autobuild/steps/tadp-checks.mjs save TADPS11a`:
Verify: exit 0 in 1204 s (1564 test files)

The first full run was red (1214 s; 13 tests in `billing/self-service`, `billing-stage/states`, `isolation/billing`, `isolation/procedures`), also with the four files alone. Cause: a public test plan left in the local test database `erp_test` (`t6p-1e34c154d980`), probably by my own earlier `save` that was killed before it finished, together with a defect outside this track. I set `public = false` on that one row; the four files then passed alone (952 of 952) and the second full run was green. The defect is in `autobuild/FINDINGS.md`, TADP-F4: a public plan saved by staff makes `billing.plans` answer 500. It is not mended here.

Rule 14: no search. The step is platform rules and a port of our own; it uses `waste` of `@erp/ads-signals`, `evaluate` of `@erp/records/expr`, `node:crypto` and Unicode support of the language. No new package, no copied file.

Provides:
- `policies/terms.ts`: `termId(campaignId: string, text: string): string`; `type TermSum = { campaignId, termId, spendMinor, clicks, leads }`; `wastefulTerms(input: DayInput, sums: readonly TermSum[]): string[]` (sorted ids; sums of one id are added up; `input.terms` is not read); `planTerms(input: DayInput): DayDecision[]` (changes by subject, then `bad_input`, `full`, `results_not_measured` by subject; or one `list_incomplete`).
- `refresh-port.ts`: `AdRefresh`, `RefreshAd`, `registerAdRefresher(fn)`, `adRefresher()`.
- For TADPS11b: take the id of a word from `termId`, which normalises the text itself. A broken figure in a sum is not named by `wastefulTerms`, so it gives no `bad_input` row unless its row reaches `planTerms`. `wastefulTerms` also does not know keywords, brands or lengths; `planTerms` checks them on the text.
- For TADPS08b: `planTerms` can answer a `results_not_measured` row for the account, like the waste rules; count and note it once.

Deviations:
- Choices are in `docs/DECISIONS.md`, four lines `TADPS11a`: the tenant's condition only narrows; what is refused for control characters and how a brand is found; `full` and `bad_input`; the `results_not_measured` row.

Size: about 520 lines with tests (`terms.ts` 219, `refresh-port.ts` 26, tests 279).

Skipped: none.
