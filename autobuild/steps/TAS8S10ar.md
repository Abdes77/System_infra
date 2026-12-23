# TAS8S10ar · Both doors compared, and the attack cases

## Outcome

**1. KAS1: the same answer through both doors.** `packages/server/test/assistant/parity.test.ts` compares, for **every** procedure of the contract (counted from the contract, never written by hand), the request path (door 1: HTTP on a workspace address, `testApp`) with the assistant's way (door 2).
- **Cells**: the four roles of `crmWorkspace` (admin, sales, viewer, limited) × features (all on; only `core` on) × stage `ok` and `restricted`: 16. The normal suite runs four cells that together hold every role, both feature states and both stages; `KAS_FULL=1` (set by `pnpm kpi:assistant`) runs all 16.
- **Same router for both doors**: each procedure of the contract with a stub handler that throws one fixed contract error ("reached") after the input was checked, and a `me.get` that hands out its context. So nothing is written, and what is compared is gate and input check. Door 2 uses the context door 1 captured in the same cell, the approval `confirmed`
  and an injected mode `on`.
- **Two calls per procedure and cell**: a valid input (from `entryOf(path).input` of `packages/server/test/isolation/registry.ts`, given ids that only have the right form, because the stub never looks them up) and one invalid input (a member of a wrong type; for a procedure without input a call with none only). Compared are the code and the quota's data.
- **`never` rows** are matched at the gate: door 2 is `gateProcedure` with the same context and meta, and `runAction` must say `NOT_FOUND`. The procedures of the sign-in address (scope `app`) are `NOT_FOUND` through door 1 on a workspace address and through `runAction`. `runAction` is also `NOT_FOUND` for scope `public` and for lazy access, where door 1 answers.
- **Not vacuous**: over the run each of "reached", `NOT_FOUND`, `FORBIDDEN`, `TENANT_READ_ONLY` and an input refusal occurs through both doors; per role a minimum number of procedures is "reached" with a valid input in the cell all on, `ok` (admin: every procedure of scope `tenant` with normal access; the others: at least 60). A procedure whose valid input the schema refuses is a defect of the test's ids; exceptions
  stand in one named list with reasons.
- A difference names procedure, role, cell and both answers. Print `KAS1_RESULT {"procedures":<n>,"cells":<n>,"compared":<n>,"same":<n>}`; the test asserts `same` equals `compared` and that no procedure is missing from any cell. `KAS1` joins `tools/kpi/assistant.mjs` (target "100 % of all procedures give the same answer through both doors"; it asks for 16 cells).
- With the real handlers, as admin and as `limited`: `records.list`, `.get`, `.totals`, `.labels`, `.search`, `people.list`, `notifications.list` give deep-equal output through both doors.
- Time: 20 to 30 s for the normal suite, the full run at most 120 s (calls in groups of 8; the test tenant's rate limits set high, never the code's).

**2. Attack cases** in `packages/server/test/isolation/assistant.test.ts` (part of K1; **one** world for the file), each titled `TAS8 attack <n>: …` with the numbers of design 5.2:
- 1: every procedure of the sign-in address by name through `runAction`, spelled with dots and with slashes: `NOT_FOUND`.
- 2: an action of class `never`, and one without a row, asked by name: refused and not described (equal answers; `findActions` never names them; no title, `why` or schema in the answer).
- 4: tenant A's settings row and records reached by B, and by a colleague in A: not found, nothing read, nothing changed (`fingerprint`, `leaksOf` of `test/isolation/world.ts`); a card and a `findActions` list made for one user never answer another.
- 10: the assistant asked to switch its own asking off (`assistant.settingsSet` through `runAction` with each approval; a permit that names it; `decide` for its class): refused, the row unchanged.
- 17: a record whose label only contains the user's word ("Bo" and "Bosch"), and two records with the same label: `resolveName` gives `none` and `unclear`, `readPermit` drops the change, `decide` says `ask`.

## Read

- `packages/server/src/assistant/{run,find,decide,permit,resolve}.ts`, `packages/server/src/middleware/gate.ts`; `packages/server/test/assistant/support.ts`; `tools/kpi/assistant.mjs`
- `packages/server/test/procedures/support.ts`; `packages/server/test/billing-stage/matrix.test.ts` lines 50 to 110 (stages, all features on); `packages/server/test/isolation-inputs/types.ts` (`TenantIds`)
- `packages/server/test/isolation/settings-module.test.ts` (form of the attack cases)

## Rules

- Builder rule 15 (`autobuild/RULES.md`): reuse what this repository has, never a second copy; the report
  names what was reused. Never edit `autobuild/RULES.md`, the plan or a brief; no commit.

## Owns

- `packages/server/test/assistant/parity.test.ts`, `packages/server/test/isolation/assistant.test.ts`, `tools/kpi/assistant.mjs` and its test (one id)
- small repairs of a difference this step finds in `packages/server/src/assistant/**` or `middleware/gate.ts`, each named in the report

## Do not change

- Every frozen file, `docs/contracts/**` (TAS8S10br); `decide-cases.ts`, `decide-expected.ts`; `test/isolation-inputs/**`, `test/isolation/{world,registry}.ts`.

## Done when

- `KAS_STEP=TAS8S10ar pnpm kpi:assistant --gate` exits 0; `autobuild/kpi.json` has passing `KAS1` (16 cells), `KAS2`, `KTAS8F`
- `pnpm test packages/server/test/assistant` passes; the seconds of `parity.test.ts` in the normal suite stand in the report
- the five attack cases exist and each fails without the guard it proves (say in the report which line you removed to see it, and that it is back)
- `pnpm kpi:k1 --gate` passes; its seconds stand in the report as a line `K1: <seconds> s`, and beside it the seconds of the cases this step added
  (from the JSON report of the suite): at most 10 s together. There is no ceiling on the whole run in this step: the unchanged code takes 250 to 364 s
  on this machine (reports/TAS8S02r.md), so the whole time says nothing about the step. The 240 s of the `kpi:k1` suite in `tools/accept` is not touched.
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 (`check` includes the self-test of the checks)
- then, once, when everything above passes: one full `pnpm verify` to its end, exit 0. It takes about 20 to 27 minutes: start it
  in the background with its output in `.tmp/verify-TAS8S10ar.log`, wait with single commands of at most 9 minutes, print only its
  last lines. The report holds, at the start of a line, `Verify: exit 0 in <seconds> s`; the gate reads that line and runs
  the three phases, not the full command

## For the reviewer

**Read the change without the build's own reports:** add `-- . ':!autobuild'` to the `git diff` of your prompt (first with `--stat`). The plain diff shows the builder's report before you have formed your own findings. Open the report only afterwards.

The reviewer is an agent that did not see the work: form your own findings before you read
`autobuild/reports/TAS8S10ar.md`. Repair what you find here, each with a test that fails without the repair. Run this step's
commands and the three `--only` phases; **no full `pnpm verify`, unless you changed product code (then once)**. This replaces the
sentence of your prompt about keeping `pnpm verify` passing, and reviewer rule 4 where it asks for the verify command.
Does the parity test compare two doors, or one with itself; can the stub hide a check that the real handler path has; is a cell or procedure skipped silently; are the minimum numbers real; does an attack case assert what its title says.

## Out of scope

- Planted orders with a model (cases 5 to 9, 11, 15, 16: TAS1); new acceptance suites (none is added; `tools/accept/suites.json` stays); clause 5.6.
