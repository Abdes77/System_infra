STATUS: DONE

# TAS8S10ar: both doors compared (KAS1), and the attack cases

Verify: exit 0 in 1587 s
K1: 282 s (the five cases this step added: 0.22 + 0.11 + 0.88 + 0.26 + 0.29 = 1.77 s, from the JSON report of that run)

No product code was changed: the comparison found no difference between the two doors.

## Done when

- **KPI.** `KAS_STEP=TAS8S10ar pnpm kpi:assistant --gate`: exit 0. `autobuild/kpi.json` has passing readings:
  - `KAS1: 6416 of 6416 answers the same: 225 procedures in 16 cells; target met`
  - `KAS2: 0 of 12000 generated decisions differ; target met`
  - `KTAS8F: findActions p95 1.469 ms over 50 queries; target met`
  - The whole command took 56 s of Vitest for its three files; the 16 cells alone are inside the 120 s.
- **The assistant's tests.** `pnpm test packages/server/test/assistant tools/kpi/test/assistant.test.ts`: `Test Files 16 passed (16)`, `Tests 524 passed (524)`.
- **Seconds of `parity.test.ts` in the normal suite:** 23.1 s inside the full verify, `KAS1_RESULT {"procedures":225,"cells":4,"compared":1604,"same":1604}`.
- **The five attack cases exist and each fails without its guard:** table below.
- **K1.** `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2531 cases, 0 failed; tenant tables covered 97 of 97; tenant procedures covered 227 of 227; tenant jobs covered 49 of 49)`.
- **The three phases.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (37.5 s, 6.2 s, 110.4 s). The first `check` failed: `KAS_FULL` was missing from `.env.example`. It is added.
- **Full verify, once, after all of the above:** `verify: ok in 1586.4 s`, `Test Files 1595 passed | 26 skipped`, `Tests 62827 passed | 48 skipped`, log `.tmp/verify-TAS8S10ar.log`.

`typecheck`, KAS1 and K1 ran before the last edits, which touched only `.env.example` and `docs/DECISIONS.md`; the full verify ran on the final files.

## Guards removed, one at a time, each put back

`git diff -- packages/server/src` is empty.

| Case | What was removed | Failed |
| --- | --- | --- |
| 1 | `assistant/run.ts`, `offeredAction`: the test of `meta.scope` and `meta.access` | 1 |
| 2 | same function: `rule.class === 'never'` | 2, 4, 10 |
| 2 | same function: `rule === undefined` | 2, 4 |
| 4 | `procedures/assistant.ts`, `settingsGet`: `user_id = $2` | 4 |
| 4 | `assistant/find.ts`: `passesGate(ctx, action.meta)` | 4 |
| 4 | `assistant/find.ts`: the copy `{ ...action.found }` | 4 |
| 4 | `assistant/card.ts`: `if (isRefusal(error)) return HIDDEN` (answered an empty card) | 4 |
| 10 | `rules/assistant.ts`: `settingsSet` made a `write` row | 2, 4, 10 |
| 10 | `assistant/decide.ts`: the refusal of a class other than `write` and `always` | 10 |
| 17 | `assistant/resolve.ts`: equal made "contains" | 17 |
| 17 | `assistant/resolve.ts`: `more.length === 0` | 17 |

KAS1 was tried the same way. It fails when `runAction` ignores the gate's refusal, when HTTP drops the data of a refusal (only the quota's data then differs), and when the request path no longer checks the address.

**What KAS1 does not catch:** removing the scope and lazy-access test of `offeredAction`. All procedures of scope `app` and `public`, and the lazy one, have a `never` row, which refuses them first. Attack 1 (with stand-in rows) proves the scope test, and `run.test.ts` proves scope and lazy access.

## What was built

- `packages/server/test/assistant/parity.test.ts`:
  - Door 1 is HTTP through `testApp`; door 2 is `runAction` with the context door 1 built in that cell. Both have the same stub handlers.
  - The normal suite runs admin and sales (all, `ok`), viewer (all, `restricted`), limited (`core`, `ok`).
  - Every procedure with an input schema has a valid and a wrong input; the exception list is empty.
  - Procedures reached with a valid input (all on, `ok`): admin every one of scope `tenant` with normal access. In one full run I counted 216 of the 225 for admin and 90 for each other role; the test asks for at least 60 of those.
  - The seven real reads give deep-equal output for admin and `limited`, and each output is checked not to be empty.
- `packages/server/test/isolation/assistant.test.ts`: attacks 1, 2, 4, 10, 17 in one world, each with a control that shows the same call works where it may.
- `tools/kpi/assistant.mjs`: `KAS1`. A run with other than 16 cells is no reading.
- Its test: one existing case, "is measured with the others", now expects the third KPI. It lists every KPI, so it had to follow.

**What the stubs can hide:** checks inside a real handler (such as `settingsSet` refusing a preview) are not compared for all procedures; only the seven real reads and the older cases of `run.test.ts` go through real handlers. A search of `src/procedures` found no `.use(` middleware, so nothing stands between the gate and a handler but the input check.

Reused: `crmWorkspace`, `contextOf`, `overHttp`, `asSent`, `entryOf` and the isolation inputs, `grant`, `setQuotaUsage`, `createWorld`, `fingerprint`, `leaksOf`, `callAs`. Platform-specific, so no search for outside code (rule 14).

## Deviations

- `packages/server/test/assistant/support.ts` (not under "Owns") got `stubRouter` and `REACHED`, because both new files need them.
- `.env.example` got `KAS_FULL`; the check `env-example` asks for it.
- In the `core` cells the quotas are used up, so the quota's data is really compared. The brief names no cell for it.
- `runAction` says `NOT_FOUND` for class `never`, `public` and lazy access whatever HTTP says. There the comparison is HTTP against `gateProcedure`, as the brief has it for `never`. The list of answers "met through both doors" counts offered procedures only.
- Attacks 1 and 2 use stand-in rows over `ruleOf`: without them the scope test and the missing-row test would not be what refuses.
- Attack 4: the colleague's one role reads no record type. Reading A's record by id answers them `FORBIDDEN`, the same for every id of that type; for B's owner it is an empty answer. Update and remove are `NOT_FOUND` for both.
- Three lines in `docs/DECISIONS.md`.

Skipped: none.

UI deferred: none; the step has no screen.
