# Spec of track TLFV: versions that can improve themselves

Part 39 (lead finding, one order with advertising; `docs/REQUIREMENTS.md` sections 15 and 16). Read `CLAUDE.md`,
this spec and, of `docs/design/part-39.md`, only: 9.9, 6.4. Where this spec and section 9 of the design disagree,
section 9 wins. Branch `claude/final-build-tlfv`. Needs: TLFN, TLFP, TSI1. Step ids `TLFVS01` and on.

Rules quoted from other documents, so that you need not open them:

- A step is built by one agent and reviewed by another that did not see the work. No test, check or limit is weakened.
- Per step: its own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The last step and the
  closing run the full `pnpm verify` and `pnpm test:e2e`, with the current `main` merged in.
- A step has at most about 770 lines of code and tests; a longer one is split, not cut.
- Tests use stand-ins only: no real mailbox, website, model, or account. Nobody is asked anything: take the default, write one
  line in `docs/DECISIONS.md` under "Final build, track TLFV".
- `pnpm check` refuses the words company, contact and deal in code and strings of `packages/*/src`: write `legal_person`,
  `approach`, `business`.
- Every track with a table, procedure or job adds its cases to K1, K2 and the job isolation suite (KLF11: 0 leaks) and proves them with
  `pnpm verify`. The staff permissions `advertising.read`, `.manage`, `.money` come from TADH, TADY and TADS: if one is not in `main`
  yet, add the same line with an idempotent grant. If `defineRules` of part 46 is in `main`, each new tenant procedure gets its row there.

## Where the track starts

- Part 44 (design on branch `claude/design-part-44`, no code on 22 December 2026) says that the tracks of part 39 own the registration of their automation. Its form there: `defineAutomation({ key, format, unit, parts, base, acts,
  limits, figures, … })` in `@erp/automations`; `registerAutomation(def, server)`; `withVersion({ tenantId, key, unit, signal }, async (v) => …)` with `v.content`, `v.mayAct(act)`, `v.noteRun(…)`; cases in
  `platform.automation_cases` (invented, at least 30 held and 20 to learn from, 10 of them must pass); the recipe is `docs/HOWTO.md`, "Make an automation improvable". **What TSI1 built wins over this paragraph.**
- Limit kinds: `never` (the fact is computed by code), `output`, `most`. Figures: at most 4, one names the winner, one is early.
- Three tasks of this part call the model: `finder.plan`, `finder.read`, `finder.letter`.

## Requirements

**Q39.1101 One automation** `lead_finding`, unit `case` = one prospect. The plan has no prospect: its instructions are a part whose version is that of the tenant's latest plan; it changes only with a plan made anew.

**Q39.1102 Parts**, text only: `plan.instructions`, `read.instructions`, `letter.instructions`, `letter.second`. The base is today's text; with it every request is byte for byte the same.

**Q39.1103 Acts and limits.** Act `send_letter`: `never` without the guard's yes, a second first letter, after a stop, without a hold; `most` one to a person a day (the staff's list may lower it to none).
Act `give_call`: the same. Output: `checkLetter`, quotes on the page. Each fact comes from the database, not from the model.

**Q39.1104 Figures.** `answered` within 14 days (share, winner); `letter_grade` by the judge inside the tenant (early); `stopped` within 14 days (share, fewer is better).

**Q39.1105 Cases.** 50 invented prospects, from the sites of TLFW and the letters of TLFE. Never a tenant's own data.

**Q39.1106 What no version can touch.** A test goes through every constant of money, law, guard, numbers a day, hours, share, caps, and shows that no content reaches it.

**Q39.1107 Queued letters.** A letter carries its version's label; before it goes out `stillInForce` is asked; if the version was put back, the letter is written again, once.

**Q39.1108 The exceptions** of the check `automations-registered` for this part are removed.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Requests with the base version against today's | 100 % the same bytes | `pnpm test packages/server/test/finder/versions` |
| Limits touched by 1,000 hostile versions | every one refused, 0 letters | `node tools/kpi/finder-versions.mjs` |

Seeds are fixed and printed; a failing case is kept by name; readings go to `docs/KPI_LOG.md`.

## What changes for people using the app

Nothing.

## Frozen clauses changed

None.

## Out of scope

The improver, the trial, the return: part 44. Tests of prices: part 43.

## Decisions taken by default

1. If TSI1 is not in `main` when all else is, the part works without it; this track simply waits.
2. If part 44 changed its contract, this spec's intent holds and its names do not.

## Screens for later

None.

## Step outline

"Sonnet medium" for a step that follows this spec inside one package with its tests named; "Opus high" across packages, on the
database, on concurrency, or after one failure. Reviews: Opus high. Fable: S06 once: the check before a version acts (COORDINATION section 13, point 3).

| Step | Title | Kind | Produces, and what proves it | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFVS01 | Read TSI1 as built; correct this plan | design | the plan | Opus high | Opus high | all |
| TLFVS02 | Parts and base | build | `versions/content.ts`; same bytes | Sonnet medium | Opus high | Q39.1101, Q39.1102 |
| TLFVS03 | Acts, limits, facts | build | `versions/limits.ts` | Opus high | Opus high | Q39.1103 |
| TLFVS04 | Figures and cases | build | `versions/figures.ts`, cases | Opus high | Opus high | Q39.1104, Q39.1105 |
| TLFVS05 | Wiring the three tasks and the queue | build | `withVersion`, `stillInForce` | Opus high | Opus high | Q39.1107, Q39.1108 |
| TLFVS06 | What no version can touch; independent review of the guards | harden | `tools/kpi/finder-versions.mjs`; findings as named tests | Opus high | **Fable high** | Q39.1106 |
| TLFVS07 | Acceptance and documents | accept | full verify | Opus high | Opus high | all |
