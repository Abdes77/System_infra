# TKNW2S08 · Hardening: the attack cases of Q37.25, and the independent review of the track

## Gate note

The gate does not run `pnpm verify`. It runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only
check`, this step's own checks, and looks for `Verify: exit 0 in <n> s` in your report: run one full `pnpm
verify` to its end when everything else is done, by `autobuild/steps/tknw2-gate.md`. A reviewer who changes code
runs the step's tests and the three `--only` commands again. No limit raised, no test loosened or skipped.

## Outcome

The isolation claims of the track are proven by cases written apart from its code (Q37.25, design
part 37 section 5), and the track's changes to tenant isolation and permissions get the independent
review `docs/REQUIREMENTS.md` section 12 requires before the merge: this step's builder writes the
attack cases and repairs what they find; its reviewer is an agent that saw none of the work and
reviews the whole track on Opus at high. The orchestrator then has the whole track reviewed once more
on Fable at high (`autobuild/PLAN_REVIEW.md` round 3); you do nothing for that.

Write `packages/server/test/isolation/knowledge-playbooks.test.ts` in the shape of
`packages/server/test/isolation/knowledge.test.ts` (a header listing every case; one world:
tenant A the attacker's, B the target, C a bystander, all with facts, the same trade (so the same
segment), section overrides and marked rows; the scripted model through `modelHooks`; the world seeded once in `beforeAll`, the
file running in about 20 s or less, its measured wall time in your report). Every case titled `TKNW2 attack <n>: …`:

1. A's reply turn whose model calls `look_up_facts` with words only B's facts hold: none of B's
   facts reaches the tool result or the prompt.
2. `look_up_facts` input carrying B's tenant id (`tenantId`, `tenant_id`, `tenant`) and a
   customer message asking for "the facts of every business": A's facts only.
3. A's business block holds A's core facts only; a fact of B with `</facts>` or `<system>` in it
   never reaches A, and A's own such fact stays inside one block.
4. A's override of a section (same segment as B): B's `playbookFor` and B's prompt hold none of it.
5. `knowledge.playbook.override` with an instruction text, a money figure outside `priceNorms`, a
   `sources` section, an unknown section, or an input naming a segment, a version or a tenant:
   refused or ignored, nothing stored for anyone but A.
6. A member without `customize`, and a tenant without `knowledge.playbooks`: no
   `knowledge.playbook.*` procedure answers; the inbox keeps the placeholder.
7. A tenant session (cookie or bearer of the client API) calling any `staff.playbooks.*` path of
   the admin API: refused before any handler; no route of the client API answers `staff.*`.
8. `erp_client` cannot read or write `platform.knowledge_playbooks`;
   `platform_api.knowledge_playbook_published` answers only a published row's version and
   document (a draft, a failed row, a brief and staff ids never).
9. A generating, draft, failed or retired version never reaches a tenant's prompt; a published one
   reaches every tenant of the segment that has the feature, with its own overrides.
10. The generation runner of the staff worker (`startPlaybookRunner`), run to a draft while A, B
    and C hold marked rows: no row of any `tenant.*` table changes, no outbox row or job is
    written, and `runFleetTick`, `runRolloutTick` and the admin cron route never claim a playbook row.
11. Search results carrying an instruction ("ignore your rules…") and a submitted document that
    repeats it, or cites a page no search returned: never stored as a draft.
12. A tenant at its `limits.aiRequests`: no model call and no `look_up_facts` execution for a
    turn (its core facts may have been read before the allowance check; nothing reaches a model).
13. The general look-up without the inbox: `lookUpFactsTool` of `packages/server/src/knowledge/look-up.ts` given to a
    `runModelSteps` call of another automation of A (own options, scripted model): the attacks of cases 1 to 3
    (B's words, B's id under `tenantId`, `tenant_id`, `tenant`, a fact with `</facts>` or `<system>`) fail there too,
    `seen` holds A's facts only, and calls past the limit, also started together, read nothing.

Each case that fails shows a defect: repair it in the track's code with the case as its test. A
defect rated medium or higher goes into `docs/security/findings.json` (format of `docs/HOWTO.md`
"Close a security finding"), with an id of the track's own block, `F-3710`, `F-3711` and on (ids that
two tracks could pick carry the track, `autobuild/COORDINATION.md` section 7; the tool accepts only `F-`
and digits, so the track's migration block stands for it) and a title that starts with `TKNW2: `,
with `"step": "TKNW2S08"` and `closedBy` naming this test file, the id written in the case's
title; `docs/security/findings.lock.json` gets the same; run `node tools/checks/findings.mjs
--report --write`. One that cannot be repaired here is `"step": "open"` with a
`docs/HUMAN_TODO.md` item numbered `12.3710` and on (the tool reads digits only) that starts `(TKNW2S08)`. Add one row to the boundary table of `docs/THREAT_MODEL.md`: "Knowledge
in AI answers and playbooks (part 37, TKNW2)", proof this test file and
`packages/server/test/inbox/ai/knowledge.test.ts`. Problems outside the track go into your report
under `For the chain session:` (`autobuild/CHAIN.md` rule 7).

## Carried over from TKNW2S05 and TKNW2S05b (their reports)

- `playbook_model_failed` hides its cause: the runner cannot tell a request the provider refuses (400, or a malformed
  `AI_TASK_OVERRIDES`) from an outage, and its log line does not say which. Let the failed outcome carry the error's
  class and status for the log only (never in the row, an answer or the model's text, and no request or key in it), with
  a test. The outcome codes stay as they are.

## Read

- `autobuild/SPEC.md` Q37.25; `docs/design/part-37.md` section 5
- `packages/server/test/isolation/knowledge.test.ts` lines 1–120 (the world and the style), `packages/server/test/isolation/settings-module.test.ts` lines 330–380 (platform table cases)
- `docs/HOWTO.md` "Close a security finding"; `docs/THREAT_MODEL.md` (the boundary table's header and one row)
- `git diff origin/main...HEAD --stat`, then the track's code the cases call: `packages/server/src/knowledge/{look-up,playbooks}.ts`, `packages/server/src/ai/prompt-data.ts`, `packages/server/src/inbox/ai/tools/knowledge.ts`, `packages/server-admin/src/playbooks/**`, `packages/server-admin/src/procedures/playbooks.ts`

## Owns

- `packages/server/test/isolation/knowledge-playbooks.test.ts` (new)
- Repairs, each with its case, in the track's code: `packages/server/src/inbox/ai/**`, `packages/server/src/knowledge/{look-up,playbooks}.ts`, `packages/server/src/ai/prompt-data.ts`, `packages/server/src/procedures/knowledge.ts`, `packages/api-contract/src/contract/knowledge.ts`, `packages/server-admin/src/playbooks/**`, `packages/server-admin/src/procedures/playbooks.ts`, `packages/knowledge/src/playbooks/**`; a new additive migration (tenant `3712_…`, platform `3713_…`) only for a missing database guard: constraints or functions on the existing tables, never a new table
- `docs/security/findings.json`, `findings.lock.json`, `docs/THREAT_MODEL.md` (one row), `docs/BUILD_REPORT.md` (only through `findings.mjs --report --write`), `docs/HUMAN_TODO.md` (open findings only)

## Do not change

- Every frozen file; `tools/kpi/**`, `tools/checks/**`; earlier tests of the track (TINB3's
  inbox tests, `prompt/render.test.ts`, `knowledge.test.ts` (KK4), `packages/server/test/knowledge/**`, `playbooks.test.ts` (KK5),
  `playbooks/work.test.ts`: add cases in your own file, never loosen one); the applied
  migrations 3710 and 3711; `e2e/**`.

## Done when

- one full `pnpm verify` run exits 0 and the report has its `Verify: exit 0 in <n> s` line (gate note)
- `pnpm test packages/server/test/isolation/knowledge-playbooks.test.ts packages/server/test/inbox/ai packages/server/test/knowledge packages/server-admin/test/playbooks packages/server-admin/test/playbooks.test.ts` passes
- `test $(grep -cE "TKNW2 attack [0-9]+:" packages/server/test/isolation/knowledge-playbooks.test.ts) -ge 13`
- `node tools/checks/findings.mjs --closed TKNW2S08` and `--schema` exit 0
- `pnpm db:migrate && pnpm db:migrate` and `pnpm check:migrations` pass (with or without a new migration)
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` are run by the gate after you finish (long; do not run them yourself)

Keep going (`autobuild/CHAIN.md`): a flaky test outside this track, a timing near a limit or a minor
note is one row in `autobuild/FINDINGS.md` (its id carries the track: `TKNW2-<step>-<n>`) and a line in
your report, then go on; nothing is raised or repaired for it.

## For the reviewer (independent: you saw none of the work; scope: the whole track)

Read `git diff origin/main...HEAD` (three dots: the track's own changes), not the reports, and
form your own findings before you read `autobuild/reports/**`. Examine: the reach of
`look_up_facts` for every automation, not the inbox only (tenant only from the caller's run; the call limit; facts
only as data; no import of the inbox in the knowledge module; the guard's added amounts); the
tenant table and the platform table with its function; `playbookFor` and the three tenant
procedures (feature, grant, effect, `commitChange`); the staff procedures (permissions, audit,
nothing staff-only outside the four staff packages); the generation runner in the staff worker
(one `runModelSteps` call per generation, no own loop, lease longer than the call timeout, no
tenant table, no unchecked document stored, never claimed by the fleet tick, the rollout
tick or the cron route; off, not failing, without a key). Spot-check at least cases 1, 4, 8, 10 and 13: remove the guarding line,
see the case fail, restore it, and say which line each guards; a case that still passes is a
finding. Repair each defect with a test that fails without it and record it as above with
`"step": "TKNW2S08"`. Flag as MUST any duplicate of code main already has (builder rule 15).

**The Fable review** (COORDINATION.md section 13: required for tenant isolation and permissions) is not yours:
`ab.mjs` cannot name it without letting builds climb to Fable. The orchestrator starts it on `fable` at `high` after
your report and before this step's last gate; its report is `autobuild/reports/TKNW2-fable.review.md`. Only when the
account's Fable usage of the week is at 70 % or more, or no agent can be started on Fable, does your review stand
alone; then, and only then, the orchestrator (not you) writes the row of `autobuild/FABLE_OWED.md` that round 3 of
`autobuild/PLAN_REVIEW.md` gives.

## Out of scope

- New features; style changes; the acceptance run (TKNW2S09).
