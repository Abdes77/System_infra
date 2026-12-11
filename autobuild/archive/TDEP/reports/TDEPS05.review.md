# TDEPS05 review

Step kind: documents only. I checked each fact in the new sections against the code that TDEPS01 to TDEPS04 left. I fixed four factual errors in `docs/RUNBOOK.md`. All four are in lines this step added, so the "no line removed since the plan commit" counts stay the same.

## Problems found and changed

1. **Medium: wrong expectation for the session route.** "Deploy the repository as it is (track TDEP)" said the check expects the session route to answer "500 without a database role set". `tools/checks/deploy-build.mjs` actually requires `r.status < 500` for `GET /api/auth/get-session`. A 500 from that route is a failure. Corrected to "(any answer below 500)".
2. **Low: wrong message named for the 30-second timeout.** The runbook said a slow start shows under `does not start under plain node`. The check really kills the child with `no answer within 30 s, killed`. Added that message. I also added `esbuild could not bundle: <warning>`, the check's other failure message, which the section did not mention.
3. **Low: the health answer does not name the problem.** The runbook said `/api/health` gives `deploy-mode-invalid` "with the problem named". The body is only `{ ok: false, reason }` (`packages/server/src/routes/health.ts`). The problem text goes to the function log (`api: refusing to serve: …` in `packages/server/src/app.ts`, `admin api: refusing to serve: …` in `packages/server-admin/src/app.ts`). Corrected.
4. **Low: the admin project runs no sweep.** "Background work without an every-minute cron" said every call runs a drain pass and the sweep. The admin's `/api/internal/cron` (`packages/server-admin/src/app.ts`) only drains the staff queue. Corrected to say the sweep runs on the client project only.

## Checked, no change needed

- Variable names, routes, headers and paths match the code:
  - the `buildCommand` lines, `FUNCTION_DIR`, `.vc-config.json` (`maxDuration` 30), `crons.json` and `CRON_MODE` handling in `tools/build/functions.mjs`
  - `CHECK_EXTERNALS` (`pg-native`) and the scan messages
  - `deployModeProblem` refusals, `platformHosts`, `self_signup_off` and `reserved_subdomain`
  - `pnpm staff:owner` printing `https://<ADMIN_HOST>`
  - `givenSecret` (Bearer or `x-cron-secret`) and `DRAIN_BUDGET_MS` 12 s
- The ARCHITECTURE section is accurate. Only the two `api/index.ts` lines were replaced.
- HUMAN_TODO items 6.TDEP-1, 6.TDEP-2 (mentions Hobby) and 11.TDEP-1 are placed as the brief asks.
- DECISIONS ends with `- TDEPS05:` lines.
- The four FABLE_OWED rows use the commits from `git log --grep='^TDEPS0[34]'` (b163b873..4bedf017, 59d6341d, 2a9fe880).
- No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed. No file was copied, so `THIRD_PARTY.md` needs no row.

## Commands run

- `node tools/checks/runbook.mjs`: "runbook ok: docs/RUNBOOK.md has 8 sections".
- All 15 required words are still present in the three TDEP sections.
- `git diff --numstat 2a9fe880 -- <files>`: 0 removals in RUNBOOK, HUMAN_TODO, DECISIONS and FABLE_OWED; 2 in ARCHITECTURE.
- `pnpm verify`: "verify: ok", exit 0.
