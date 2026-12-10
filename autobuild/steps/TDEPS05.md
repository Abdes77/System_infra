# TDEPS05 · Documents: deploy the repository as it is, the test hosting mode, drain mode without an every-minute cron, go-live notes, decisions, architecture

## Outcome

The owner can deploy the committed repository, run a free test deployment on `*.vercel.app`, and
keep background work running on a hosting plan without an every-minute cron, by following the
documents alone (QDEP.3, QDEP.4). Every fact comes from the code as TDEPS01 to TDEPS03 left it
and from their reports and `- TDEPS0n:` lines of `docs/DECISIONS.md`: copy variable names,
commands, routes, reasons and file paths exactly; invent nothing. Shared documents only get new
sections or new lines (`autobuild/CHAIN.md` rule 4); nothing other tracks wrote is removed or
reworded (a check counts removed lines).

1. **`docs/RUNBOOK.md`**, three new sections at the end, these exact headings:
   - `## Deploy the repository as it is (track TDEP)`: what the build does (`tools/build/functions.mjs`
     bundles each function at build time; what it writes, where `vercel.json` stays the source of
     headers, rewrites and crons; the hosted entry `apps/<app>/server/hosted.ts`), that a plain
     Vercel deploy and the CI deploy (`vercel build`, `vercel deploy --prebuilt`) both run it, that
     `pnpm check:deploy-build` (inside `pnpm verify`) proves it locally, and what to do when the
     check fails (its messages: a `.ts` import, an unresolved `@erp/` module, a health answer that
     is not 200).
   - `## Test hosting on a shared platform domain (track TDEP)`: when to use it (a free test, never
     the real domain); the variables of each project with example values (`DEPLOY_MODE=test`,
     `APP_ENV` = the value TDEPS02 chose, `APP_DOMAIN` = the client project's host,
     `TENANT_DOMAIN=vercel.app`, `ADMIN_HOST` = the admin project's host, and the rest as in
     "First deployment"); how a workspace gets its address (a `<name>.vercel.app` alias of the
     client project); what is refused and the `/api/health` reason when it is; that `pnpm staff:owner`
     then prints `https://<ADMIN_HOST>`; how to leave test mode (unset `DEPLOY_MODE`, set the real
     domains) and why production refuses it.
   - `## Background work without an every-minute cron (track TDEP)` (QDEP.3): on a plan with no
     every-minute cron (Vercel Hobby: one run a day), an external monitor (the test used Better
     Stack) calls `GET` or `POST /api/internal/cron` of each project with the header
     `Authorization: Bearer <CRON_SECRET>` (or `x-cron-secret`, `packages/server/src/routes/cron.ts`)
     every 15 or 30 minutes; each call runs one bounded drain pass and the sweep (budgets from
     that file); what it changes: background work (invitation emails, automations, imports) waits
     up to one interval, usage and custom-domain checks run less often; nothing in the code is
     weakened; the monitor's secret header is a secret; link to "When no worker is alive (drain
     mode)" and "Uptime from outside".
   `node tools/checks/runbook.mjs` must still pass.
2. **`docs/HUMAN_TODO.md`**: lines named here, nothing else. Under `## 6.` after its last item, an
   item `6.TDEP-1` (the deploy now runs the function build; confirm with
   `https://<host>/api/health` answering 200, item 9.4 as before) and an item `6.TDEP-2` (an
   optional free test on Vercel Hobby: the runbook section, the external cron monitor, and the
   Hobby limits: no every-minute cron, function duration and the regions the plan allows, no
   custom domain needed; the owner checks the current limits on Vercel's pricing page). Under
   `## 11.` after its last item, `11.TDEP-1`: the build proved the function build locally only;
   the first real deploy is the proof (what to look at if it fails).
3. **`docs/ARCHITECTURE.md`**: one new section at the end, `## Deployment build and test hosting
   (track TDEP)`: the build output and where it comes from, the check, the hosted entries,
   `DEPLOY_MODE`/`ADMIN_HOST` and which functions read them, the refusal reason, and that
   `resolveTenant` and the production check are unchanged.
4. **`docs/DECISIONS.md`**: at the very end, lines `- TDEPS05: …` for what this step decided (at
   least: the cron interval the runbook recommends and why).

Rule 14 of `autobuild/RULES.md` does not come into play: no code is written.

## Read

- `autobuild/SPEC.md`; the `- TDEPS01:` to `- TDEPS04:` lines at the end of `docs/DECISIONS.md`
- `autobuild/reports/TDEPS01.md` to `TDEPS04.md` (deviations, names)
- `tools/build/functions.mjs` and `tools/checks/deploy-build.mjs` (first 40 lines each),
  `apps/client/vercel.json`, `packages/server/src/domain.ts` (the test-mode functions),
  `.env.example` (the `DEPLOY_MODE` and `ADMIN_HOST` lines), `tools/staff/owner.mjs` `adminAddress`
- `packages/server/src/routes/cron.ts` lines 1 to 30 and 75 to 110
- `docs/RUNBOOK.md` sections "When no worker is alive (drain mode)", "First deployment",
  "Uptime from outside"; `docs/HUMAN_TODO.md` sections 6 and 11 (the item style);
  the last section of `docs/ARCHITECTURE.md` (the style)

## Owns

- `docs/RUNBOOK.md`, `docs/ARCHITECTURE.md` (new sections at the end), `docs/HUMAN_TODO.md`
  (the three items named above), `docs/DECISIONS.md` (new lines at the end)

## Do not change

- Code, tests and checks (`packages/`, `apps/`, `tools/`, `e2e/`, `templates/`), `docs/contracts/**`,
  `docs/security/**`, `docs/acceptance/**`, `docs/BUILD_REPORT.md` (TDEPS04's), `CLAUDE.md`.
- Any line other tracks wrote in the shared documents.

## Interfaces

- Consumes: the names of TDEPS01 (`tools/build/functions.mjs`, `pnpm check:deploy-build`, the
  hosted entries) and TDEPS02 (`DEPLOY_MODE`, `ADMIN_HOST`, the refusal reason).

## Done when

- `pnpm verify` exits 0 and `node tools/checks/runbook.mjs` exits 0.
- `docs/RUNBOOK.md` has each of the three headings exactly once, and together they name
  `pnpm check:deploy-build`, `tools/build/functions.mjs`, `DEPLOY_MODE=test`, `ADMIN_HOST`,
  `vercel.app`, `pnpm staff:owner`, `/api/internal/cron`, `Authorization: Bearer`, `CRON_SECRET`, `drain`.
- `docs/HUMAN_TODO.md` has items `6.TDEP-1`, `6.TDEP-2` (with the word `Hobby`) and `11.TDEP-1`.
- `docs/ARCHITECTURE.md` ends with the section `## Deployment build and test hosting (track TDEP)`.
- `docs/DECISIONS.md` ends with at least one `- TDEPS05:` line.
- `git diff` of the four documents since the plan commit removes no line.

## Out of scope

- `docs/BUILD_REPORT.md` (TDEPS04); any code; the owner's real deployment.
