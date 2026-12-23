STATUS: DONE

# TADTS15 · Licences, acceptance and documents

Verify: exit 0 in 1229 s

(`.tmp/tadt/verify-TADTS15.json`: success, 58,629 passed, 0 failed of 58,677. Third run; the first two are under "Full verify runs". No package file changed.)

KAD14: 100 % (28 of 28), target met.

K6: measured by the gate, row of 2026-12-22 in docs/KPI_LOG.md.
Before: navigation p95 76.2 ms, shell 317.25 kB gzip, pass (the `K6` entry of `autobuild/kpi.json` at the commit before TADTS01).
`git grep -n '@erp/ads-wire-tiktok' -- apps packages ':!packages/ads-wire-tiktok'` finds nothing (exit 1), so a difference is not this package's. K1 and K2: not run, main's reading stands.

Deploy: nothing new runs until a feature key is on and the platform's variables are set (no variable, no start-up check, no migration).

Deleted files: `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing.

## Done when

1. **Licences.** `pnpm check:licences`: `licences ok: 810 packages`, exit 0. The four runtime packages (`@noble/hashes`, `csv-parse`, `fflate`, `libphonenumber-js`) are MIT. No file copied; `THIRD_PARTY.md` unchanged.
2. **Acceptance.** `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`: all three `pass`, exit 0 (203 selftest fixtures of 37 checks, 53 frozen files). The first try failed on `frozen:reviewed` because the clone was shallow; after `git fetch --unshallow origin` (HEAD unchanged) it passes.
3. **KAD14.** `pnpm test packages/ads-wire-tiktok --reporter=default --silent=false`: 51 files, 3,036 tests passed, `KAD14 28/28 100.0 %`. One `TADTS15 | KAD14` row in `docs/KPI_LOG.md`; `node tools/checks/kpi-log.mjs KAD14` ok.
   - Requests with a credential value, a plain e-mail or a plain phone number: 0. Shown by `test/conformance.test.ts` (`checkRequest`: only the placeholder, only in the header; `checkPersonalData`), `test/harden/requests.test.ts` and `test/results.test.ts` "no plain personal data".
   - Creations without a status: 0 (`test/conformance.test.ts`, `checkStatus`).
   - Part answers read as success: 0 (`test/conformance.test.ts`: the same answer with code 20001, and code 0 without data; `test/harden/parts.test.ts`).
4. **Documents.** `docs/ARCHITECTURE.md` (table row, dependency line, point, last section), `docs/HOWTO.md` (last section), `docs/HUMAN_TODO.md` (TADT-1 to TADT-4 and further TADT-5 lines; TADT-5 with its command was there), `docs/DECISIONS.md` (five lines `TADTS15`), `docs/BUILD_REPORT.md` (last section). `git diff --numstat docs`: no line removed in the six documents; `suites.json` is rewritten by the command. Every `WIRE_NOTES` entry with `confirmed: false` has its TADT-5 line (`test/harden/notes.test.ts` passes).
5. `node tools/checks/findings.mjs --report`: ok. `node tools/verify.mjs --only check`: ok. `--only typecheck`: ok.

## Full verify runs

| Run | Result |
| --- | --- |
| 1 | exit 1 in 1172 s: `test/harden/notes.test.ts` of this package. My fault: a `TADT-5` line was not keyed by an operation name. Split into four lines under operation names. |
| 2 | exit 1 in 1268 s: one test outside the track timed out, `tools/db/prune-test-tenants.test.ts` (finding TADT-F1). It passes alone (40 of 40, 20 s). |
| 3 | exit 0 in 1229 s. |

- TADT-F1: `tools/db/prune-test-tenants.test.ts`, "deleteClosedTestTenants: cutoffs and the time limit touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)", timeout of 120 s; red in one run, passes alone. Row added to `autobuild/FINDINGS.md`.

Deviations:
- `git fetch --unshallow origin` was run (history only; no branch or commit of ours changed), as recorded for TADN-F2.
- Between runs 2 and 3 the local `erp_test` (1,371 MB) was dropped and made again (`pnpm db:setup`, `pnpm db:migrate --target test`), as CHAIN_C difference 5 and TADTS05 did. No limit or test changed.
- The `docs/DECISIONS.md` lines stand at the end of the track's own section, as the brief says, not at the end of the file (rule "only new lines at its end"): main's sections follow it.
- `docs/HUMAN_TODO.md` has TADT-5 lines beyond the steps' lists, for points of the research document and of TADTS10 that had none.

Rule 14: no search; documents only.

Skipped: the live check against TikTok (no account; TADT2 builds the tool): `docs/HUMAN_TODO.md`, TADT-5, `node tools/ads/live-tiktok.mjs`. `pnpm test:e2e` runs at closing.

Not confirmed: nothing was tried against TikTok; KAD14 proves the shapes against TikTok's pages only. The open points are the TADT-5 lines of `docs/HUMAN_TODO.md`, among them the call to action, the lead signature header, repeat protection (`request_id`), the lead regions' empty answer and the billing error codes.

For the chain session:
1. Call to action: ads need a linked TikTok account, and TikTok then wants `call_to_action_id`; `CreateAdInput` has no member. TADT2 adds the portfolio operations; until then `createAd` probably fails. One portfolio per account, goal and language.
2. Approval for Smart+ is per advertising account: the managed flow (TADM) needs a waiting state.
3. Lead notifications: header `X-Open-Signature`; switched on by a call with the app secret in the body, which the gate cannot send (TADI or TADH).
4. `setBudget` on an ad group always needs a read-back; a stop with outcome `unknown` must be sent again.
5. For a transfer `accountOf` gives the Business Center: TADM must compare the credited account with the tenant.
6. `listLeads`: after an error restart with `cursor: null`; set the next `from` no later than the start of the last read; it belongs in the job worker.
7. Spending the wire cannot see: Promote campaigns, Branded Mission ads (below account level), GMV Max (every level).
8. Smallest daily budget: plan with 50 US dollars until tried; `bid_price` is an average, not a maximum per click.
9. The contract lacks fields for: library of moved lead forms, per-ad lead reading, managed accounts in FR, BR, MX, CN, HK.
10. The briefs' verify recipe: run `node tools/verify.mjs --only typecheck` right before the full verify, else turbo's log makes the gate refuse the run.
