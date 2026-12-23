Mark: **after TADM (with it TADS and TADH), TADG and TADB**.

# TADOS01 · Check what was merged


## Outcome

Every name of another track that TADO uses is known as it stands in `main`, so that briefs, cases and checks can be corrected before
anybody builds against a guess.

## Read

- `autobuild/steps/TADO-names.md`: the questions, all of them
- of `autobuild/SPEC.md` the sections "Where the track starts", "Corrections from the plan review" and the last paragraphs from
  "Asked of other tracks" on; requirements one by one with `req` where a question needs them
- `autobuild/steps/TADO-contract.md` and the briefs marked "after"; `autobuild/plan.json`: `protect` and `checks`
- `packages/server-admin/test/advertising/overview/cases/**`, `packages/server-admin/src/advertising/health.ts`,
  `packages/db/migrations/platform/4180_ads_overview.sql`
- merged code: `packages/db/migrations/{platform,tenant}/41*.sql`, `packages/server/src/advertising/**` (the names in question, not
  all of it), `packages/server-admin/src/{advertising,procedures/advertising}/**`,
  `packages/api-contract-admin/src/{roles,contract}.ts`, `tools/ads/platform-switch.mjs`

## Owns

- `docs/DECISIONS.md`: new lines at its end
- your report

## Do not change

- Any code, the cases, 4180, the plan, the briefs: you list the corrections and the session makes them.

## Interfaces and what is settled

- One line for each question of `TADO-names.md`, in its form.
- **Compared with merged code, word by word:** the columns, codes and commands in `cases/**`; the facts of `health.ts`; the lists
  and widths in `4180`; every path and command in `protect` and `checks` of the plan, and that a protected path is in `main` or made
  by an earlier step.
- `Optional tracks:` TADY, TADP, TADA, TADI, TADV, TADC, TADX, TADR, TLFM, TSI1, TSI3: in `main` or not. Say whether at least one
  source of Q41.1945 is there; if none, the session sets TADOS12 to sonnet, medium.
- `Shared files:` for each file of the spec's table "Existing files it edits", `git log --oneline --all --since='14 days ago' --
  <file>`: who else works there now.

## Done when

- `node autobuild/steps/tado-checks.mjs answers` passes
- `docs/DECISIONS.md` ends with "TADO: names that differ from the spec" and one line per difference, or "none"
- the report has `Missing:` (for the chain session), `Optional tracks:`, `Shared files:`, `Corrections to cases:` (cases,
  `health.ts`, 4180) and the section `Plan changes needed:` with, per brief and for `plan.json`, the text to replace and its
  replacement, or "none"
- `node autobuild/steps/tado-checks.mjs needs tadh tads tadm tadg tadb` and `node tools/verify.mjs --only check` exit 0. No full
  `pnpm verify`: no code changes

## Out of scope

- Writing a replacement for something that is missing.
