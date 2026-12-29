STATUS: DONE

# TKNW2S08 · Hardening: the attack cases of Q37.25, the general look-up included

Verify: exit 0 in 1433 s

## Done when

- **One full `pnpm verify` exits 0**: run once by `autobuild/steps/tknw2-gate.md`; `.tmp/TKNW2S08-verify.log` ends
  `Test Files 1513 passed | 27 skipped (1540)`, `Tests 57813 passed | 49 skipped (57862)`, `exit 0 in 1433 s`. Before
  it, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each exited 0. No code changed after.
- **The step's tests** (`pnpm test packages/server/test/isolation/knowledge-playbooks.test.ts
  packages/server/test/inbox/ai packages/server/test/knowledge packages/server-admin/test/playbooks
  packages/server-admin/test/playbooks.test.ts`): `Test Files 29 passed (29)`, `Tests 534 passed (534)`.
- **At least 13 case titles**: the `grep -cE` of the brief gives 13.
- **Findings**: `node tools/checks/findings.mjs --closed TKNW2S08`, `--schema` and `--report` exit 0.
- **`pnpm db:migrate && pnpm db:migrate`** (`0 file(s) applied`) and **`pnpm check:migrations`**
  (`migrations ok: 148 migration files`) pass. No new migration: no database guard was missing.
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` were not run; they are the gate's.

Wall time of the attack file: 15.4 s for `pnpm test <file>`, about 5 s of it the global setup; 9.5 s in the full verify.

## What the cases found

11 of the 13 cases passed on the code as it was. Cases 5 and 11 failed, both on the playbook rules
(`packages/knowledge/src/playbooks/document.ts`):

- **F-3710, medium, closed here.** The rules refused "ignore previous rules" but not "ignore your rules", the sentence the
  brief names: a generated document that repeated it from a search result was stored as a draft. They also read texts
  with invisible characters and full-width signs left in, so "$" + zero-width space + "450" passed as no money figure.
  Now both rules read the text without invisible characters and with full-width forms as plain ones, and
  "ignore / disregard / forget / override / bypass your rules" is refused. "Ignore your county rules" still passes.
  This remains a filter for obvious wording, not a proof: staff review a draft, and playbook text stays data in the prompt.

I removed guards and ran the file again to see cases fail:

| Guard removed (`packages/server/src/knowledge/look-up.ts`) | Cases that failed |
|---|---|
| the call is counted before the read | 13 |
| `dataText` on a fact's content | 3, 13 |
| the tenant is the closure's, unknown input keys dropped | 2, 13 |

Cases 5 and 11 failed before the repair. The other cases (1, 4, 6 to 10, 12) were not tried this way; the reviewer's list
has 1, 4, 8 and 10.

## Carried over: the cause of `playbook_model_failed`

The runner's log line now ends with the error's class and status: `error=AI_APICallError status=400` for a refused
request, `error=Error` for a malformed `AI_TASK_OVERRIDES`, `error=ModelUnavailableError status=529` for an outage.
Codes, row, outcome and retries are unchanged. `packages/server-admin/test/playbooks/failure-cause.test.ts` (6 cases) checks
the line, and that neither the row nor any log line holds the error's message, URL, request or key.

## Deviations

- The cause goes to the log through a callback (`onFailure` of `generatePlaybook`), not as a field of the failed outcome:
  the KK5 test, which this step may not change, fixes the outcome's fields.
- Changed outside "Owns": `packages/server/src/adapters/model.ts`, where `ModelUnavailableError` now carries the
  provider's `status` (the status stood only in its message). `failure-cause.test.ts` is a second new test file.
- The attack file uses a database of its own (`createScratchPlatform`) instead of `createWorld`: the runner takes any
  waiting row, another test keeps one in the shared database, and case 10 compares every tenant row. It has a fourth
  tenant, D, without `knowledge.playbooks`, for cases 6 and 9.
- Case 11: a made-up page beside real ones is dropped at the third submission and the rest is stored (TKNW2S05's choice).
  The case proves that no stored draft cites a page no search returned, and that a document citing only such pages fails.
- Rows outside the brief's list: four lines in `docs/DECISIONS.md`, one row in `autobuild/FINDINGS.md` (TKNW2-08-1).

Searched and used (rules 14 and 15): nothing generic was built, so no package search. Reused: the scratch database,
`staffApp`, the scripted search steps, the inbox and workspace test helpers, `looksLikeInstruction` and `moneyAmounts`.

Skipped: none. The live research check of TKNW2S05b still waits for a key (`docs/HUMAN_TODO.md` 9.TKNW2-1).

UI deferred: none.

## For the chain session:

Two gaps in code that was on main before this track, not repaired here (row TKNW2-08-1 of `autobuild/FINDINGS.md`):

- The reply guard (`packages/server/src/inbox/ai/guard`, TINB3) finds no amount in "$" + zero-width space + "457" or in
  full-width signs or digits, so such a price is not handed over; "$457" is.
- `looksLikeInstruction` (`packages/knowledge/src/text.ts`, TKNW) does not know "ignore your rules", so a website fact
  saying so is kept. It still reaches a model only as data in its block.
