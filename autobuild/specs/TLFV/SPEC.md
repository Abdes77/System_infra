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
- Four tasks of this part call the model: `finder.plan`, `finder.read`, `finder.letter`, and `finder.answer`, which hears a "no". The last is **not** registered and stays on the check's list of exceptions: no machine tries other ways of hearing a "no".

## Requirements

**Q39.1101 Three automations** (design 9.9): `finder_plan` (unit: a tenant), `finder_read` (unit: a prospect that is read), `finder_letter` (unit: the letters of one prospect, drawn when the first is written). Each has one open part, its instructions; the letter also those of the second letter. The base is
today's text; with it every request is byte for byte the same.

**Q39.1102 Why not one.** Both versions would run the tenant's same plan, so a worse planning text would never show; and a new reading would choose the sample its letters are judged on.

**Q39.1103 Acts and limits.** Act `send_letter`, `give_call`. `never`: only facts that are fixed while the run lasts and that a sound version cannot touch: prospect, letter number and recipient are those of this unit. **Not a limit:** a stop, a switch, a used share, a "no" of the guard. They change by others'
hands while a letter is written, anybody could cause a touch with them, and one touch sends a version back; the claim ends such a run quietly. `most`: one message to a person a day. `output`: `checkLetter`; quotes on the page.

**Q39.1104 Figures.** Letter: `lead` (an answer that is no stop and no refusal) within 14 days after sending, finished 21 days after writing, names the winner; `stopped`, fewer is better; `letter_grade` by the judge inside the tenant, early. A letter not sent within 5 days counts for nobody. Read: grade by the judge
(names the winner, early). Plan: leads per 100 approaches of the tenant (winner), share of prospects that fit (early).

**Q39.1105 Cases.** 50 invented ones for each automation (at least 30 held, 20 to learn from, 10 must pass), from TLFP's businesses, TLFW's sites, TLFE's letters. Never a tenant's own data.

**Q39.1106 What no version can touch.** A test goes through every constant of money, law, guard, numbers a day, hours, share, caps, and shows that no content reaches it.

**Q39.1107 Queued letters.** A letter carries its version's label; before it goes out `stillInForce` is asked; if the version was put back, the letter is written again, once.

**Q39.1108 The exceptions** of the check `automations-registered` for this part are removed, but for `finder.answer`.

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
database, on concurrency, or after one failure. Reviews: Opus high. Fable: S07 once: the check before a version acts (COORDINATION section 13, point 3).

| Step | Title | Kind | Produces, and what proves it | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFVS01 | Read TSI1 as built; correct this plan | design | the plan | Opus high | Opus high | all |
| TLFVS02 | Registration and units of the three | build | `versions/register.ts`; when a unit begins and ends | Opus high | Opus high | Q39.1101, Q39.1102, Q39.1104 |
| TLFVS03 | Parts and base | build | `versions/content.ts`; same bytes | Sonnet medium | Opus high | Q39.1101 |
| TLFVS04 | Acts, limits, facts | build | `versions/limits.ts` | Opus high | Opus high | Q39.1103 |
| TLFVS05 | Figures and cases | build | `versions/figures.ts`, cases | Opus high | Opus high | Q39.1104, Q39.1105 |
| TLFVS06 | Wiring the three tasks and the queue | build | `withVersion`, `stillInForce` | Opus high | Opus high | Q39.1107, Q39.1108 |
| TLFVS07 | What no version can touch; independent review of the guards | harden | `tools/kpi/finder-versions.mjs`; findings as named tests | Opus high | **Fable high** | Q39.1106 |
| TLFVS08 | Acceptance and documents | accept | full verify | Opus high | Opus high | all |
