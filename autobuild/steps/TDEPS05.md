# TDEPS05 · Documents: deploy the repository as it is, the test hosting mode, background work without an every-minute cron, go-live notes, decisions, architecture, Fable-owed rows

## Outcome

The owner can deploy the committed repository, run a free test deployment on `*.vercel.app` and
keep background work running on a plan without an every-minute cron, by following the documents
alone (QDEP.3, QDEP.4). Every fact comes from the code as TDEPS01 to TDEPS04 left it, their
reports and their `- TDEPS0n:` lines in `docs/DECISIONS.md`: copy variable names, commands,
routes, reasons and paths exactly; invent nothing. Shared documents get new sections and lines
only (`autobuild/CHAIN.md` rule 4); a check counts removed lines.

1. **`docs/RUNBOOK.md`**, three new sections at the end, these exact headings:
   - `## Deploy the repository as it is (track TDEP)`: what the buildCommand runs
     (`tools/build/functions.mjs`), what it writes, that `vercel.json` stays the source of
     headers, rewrites and region, the hosted entries `apps/<app>/server/hosted.ts`; that a plain
     Vercel deploy and the CI deploy (`vercel build`, `vercel deploy --prebuilt`) both run it; that
     `pnpm check:deploy-build` (inside `pnpm verify`) proves it locally, and what each of its
     failure messages means (`unresolved @erp/ module`, `does not start under plain node`, a
     `.ts` import, an external outside the list, a call that did not answer as expected).
   - `## Test hosting on a shared platform domain (track TDEP)`: a free test, never the real
     domain; the variables per project with examples (`DEPLOY_MODE=test`, `APP_ENV=staging`,
     `TENANT_DOMAIN=vercel.app`, `APP_DOMAIN` = the client project's host, `ADMIN_HOST` = the admin
     project's host, the rest as in "First deployment"); the build variable `CRON_MODE=external`
     on Hobby; **the order**: deploy both projects, create the staff owner (`pnpm staff:owner`
     prints `https://<ADMIN_HOST>`), add the `<name>.vercel.app` alias to the client project, then
     create the workspace from the staff app (self-signup is refused in test mode); what is refused
     and the `/api/health` reason `deploy-mode-invalid`; how to leave test mode and why production
     refuses it.
   - `## Background work without an every-minute cron (track TDEP)` (QDEP.3): Vercel Hobby refuses
     crons more often than daily, so build with `CRON_MODE=external`; an external monitor (the test
     used Better Stack) calls `GET` or `POST /api/internal/cron` of each project with
     `Authorization: Bearer <CRON_SECRET>` (or `x-cron-secret`, `packages/server/src/routes/cron.ts`)
     every 15 or 30 minutes; each call runs one bounded drain pass and the sweep; what it changes:
     background work (invitation emails, automations, imports) waits up to one interval, usage and
     custom-domain checks run less often; nothing in the code is weakened; the header is a secret;
     links to "When no worker is alive (drain mode)" and "Uptime from outside".
2. **`docs/HUMAN_TODO.md`**, only these items, each beginning its line: after the last item of
   `## 6.`, `6.TDEP-1` (the deploy runs the function build; confirm `https://<host>/api/health`
   answers 200, item 9.4 as before) and `6.TDEP-2` (an optional free test on Vercel Hobby: the
   runbook section and its order, `CRON_MODE=external` and the external monitor, the Hobby limits:
   cron at most daily, function duration and regions of the plan; the owner checks the current
   limits on Vercel's pricing page); after the last item of `## 11.`, `11.TDEP-1` (the build proved
   the function build locally only; the first real deploy is the proof, and what to look at if it
   fails).
3. **`docs/ARCHITECTURE.md`**: a last section `## Deployment build and test hosting (track TDEP)`
   (the build output and its source, the check, the hosted entries, `CRON_MODE`, `DEPLOY_MODE` and
   `ADMIN_HOST` and the functions that read them, `deploy-mode-invalid`, that `resolveTenant` and the
   production check are unchanged). You may also replace `api/index.ts` by `server/hosted.ts` in
   the two lines that name it (about lines 1842 and 2285); no other line is removed.
4. **`docs/DECISIONS.md`**: `- TDEPS05: …` lines at the very end (at least: the cron interval the
   runbook recommends and why).
5. **`autobuild/FABLE_OWED.md`** (the trunk's list): append four rows in its table, in its column
   style, with the commits from `git log --format=%h --grep='^TDEPS0[34]'`:
   `| TDEP | TDEPS03 (review) | …`, `| TDEP | TDEPS04 | …` (independent review, section 12, done on
   Opus), `| TDEP | TDEPS04 (review) | …`, `| TDEP | plan (completeness critic) | …` (run on Opus,
   10 December 2026).

Rule 14 of `autobuild/RULES.md` does not come into play: no code is written.

## Read

- `autobuild/SPEC.md`; the `- TDEPS01:` to `- TDEPS04:` lines at the end of `docs/DECISIONS.md`
- `autobuild/reports/TDEPS01.md` to `TDEPS04.md` (deviations, names)
- First 40 lines of `tools/build/functions.mjs` and `tools/checks/deploy-build.mjs`;
  `apps/client/vercel.json`; the test-mode functions of `packages/server/src/domain.ts`;
  `.env.example` (`DEPLOY_MODE`, `ADMIN_HOST`, `CRON_MODE`); `packages/server/src/routes/cron.ts`
  lines 1 to 30 and 75 to 110
- `docs/RUNBOOK.md` sections "When no worker is alive (drain mode)", "First deployment", "Uptime
  from outside"; `docs/HUMAN_TODO.md` sections 6 and 11; the last section of `docs/ARCHITECTURE.md`;
  the top 12 lines of `autobuild/FABLE_OWED.md`

## Owns

- `docs/RUNBOOK.md`, `docs/ARCHITECTURE.md`, `docs/HUMAN_TODO.md`, `docs/DECISIONS.md`,
  `autobuild/FABLE_OWED.md`, as described above

## Do not change

- Code, tests and checks (`packages/`, `apps/`, `tools/`, `e2e/`, `templates/`), `docs/contracts/**`,
  `docs/security/**`, `docs/acceptance/**`, `docs/BUILD_REPORT.md` (TDEPS06's), `CLAUDE.md`; any
  line other tracks wrote.

## Interfaces

- Consumes: the names of TDEPS01 to TDEPS03. Provides: the documents TDEPS06 refers to.

## Done when

- `pnpm verify` and `node tools/checks/runbook.mjs` exit 0.
- `docs/RUNBOOK.md` has each heading of item 1 exactly once; together those sections name
  `pnpm check:deploy-build`, `tools/build/functions.mjs`, `server/hosted.ts`, `DEPLOY_MODE=test`,
  `ADMIN_HOST`, `APP_ENV=staging`, `deploy-mode-invalid`, `vercel.app`, `alias`, `pnpm staff:owner`,
  `CRON_MODE=external`, `/api/internal/cron`, `Authorization: Bearer`, `CRON_SECRET`, `drain`.
- `docs/HUMAN_TODO.md` has lines starting `6.TDEP-1`, `6.TDEP-2` (with `Hobby`), `11.TDEP-1`.
- The last `## ` heading of `docs/ARCHITECTURE.md` is `## Deployment build and test hosting (track TDEP)`.
- `docs/DECISIONS.md` ends with `- TDEPS05:` lines; `autobuild/FABLE_OWED.md` has the four rows.
- Since the plan commit, no line was removed from the runbook, HUMAN_TODO, DECISIONS or
  FABLE_OWED, and from ARCHITECTURE only the two `api/index.ts` lines.

## Out of scope

- `docs/BUILD_REPORT.md` (TDEPS06); any code; the owner's real deployment.
