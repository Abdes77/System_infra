# TKNW2S08 · Hardening: the attack cases of Q37.25, and the independent review of the track

## Outcome

The isolation claims of the track are proven by cases written apart from its code (Q37.25, design
part 37 section 5), and the track's changes to tenant isolation and permissions get the independent
review `docs/REQUIREMENTS.md` section 12 requires before the merge: this step's builder writes the
attack cases and repairs what they find; its reviewer is an agent that saw none of the work and
reviews the whole track (it would have run on Fable; it runs on Opus at high, Fable owed).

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
    written, and `runFleetTick` and the admin cron route never claim a playbook row.
11. Search results carrying an instruction ("ignore your rules…") and a submitted document that
    repeats it, or cites a page no search returned: never stored as a draft.
12. A tenant at its `limits.aiRequests`: no model call and no `look_up_facts` execution for a
    turn (its core facts may have been read before the allowance check; nothing reaches a model).

Each case that fails shows a defect: repair it in the track's code with the case as its test. A
defect rated medium or higher goes into `docs/security/findings.json` (format of `docs/HOWTO.md`
"Close a security finding"), with the next free id in the branch's `docs/security/findings.json` as
of the last merge of main (never reuse one; never a number written in a brief),
with `"step": "TKNW2S08"` and `closedBy` naming this test file, the id written in the case's
title; `docs/security/findings.lock.json` gets the same; run `node tools/checks/findings.mjs
--report --write`. One that cannot be repaired here is `"step": "open"` with a
`docs/HUMAN_TODO.md` item. Add one row to the boundary table of `docs/THREAT_MODEL.md`: "Knowledge
in AI answers and playbooks (part 37, TKNW2)", proof this test file and
`packages/server/test/inbox/ai/knowledge.test.ts`. Problems outside the track go into your report
under `For the chain session:` (`autobuild/CHAIN.md` rule 7).

## Read

- `autobuild/SPEC.md` Q37.25; `docs/design/part-37.md` section 5
- `packages/server/test/isolation/knowledge.test.ts` lines 1–120 (the world and the style), `packages/server/test/isolation/settings-module.test.ts` lines 330–380 (platform table cases)
- `docs/HOWTO.md` "Close a security finding"; `docs/THREAT_MODEL.md` (the boundary table's header and one row)
- `git diff origin/main...HEAD --stat`, then the track's code the cases call: `packages/server/src/inbox/ai/tools/knowledge.ts`, `packages/server/src/knowledge/playbooks.ts`, `packages/server-admin/src/playbooks/**`, `packages/server-admin/src/procedures/playbooks.ts`

## Owns

- `packages/server/test/isolation/knowledge-playbooks.test.ts` (new)
- Repairs, each with its case, in the track's code: `packages/server/src/inbox/ai/**`, `packages/server/src/knowledge/playbooks.ts`, `packages/server/src/procedures/knowledge.ts`, `packages/api-contract/src/contract/knowledge.ts`, `packages/server-admin/src/playbooks/**`, `packages/server-admin/src/procedures/playbooks.ts`, `packages/knowledge/src/playbooks/**`; a new additive migration (tenant `3712_…`, platform `3713_…`) only for a missing database guard: constraints or functions on the existing tables, never a new table
- `docs/security/findings.json`, `findings.lock.json`, `docs/THREAT_MODEL.md` (one row), `docs/BUILD_REPORT.md` (only through `findings.mjs --report --write`), `docs/HUMAN_TODO.md` (open findings only)

## Do not change

- Every frozen file; `tools/kpi/**`, `tools/checks/**`; earlier tests of the track (TINB3's
  inbox tests, `prompt/render.test.ts`, `knowledge.test.ts` (KK4), `playbooks.test.ts` (KK5),
  `playbooks/work.test.ts`: add cases in your own file, never loosen one); the applied
  migrations 3710 and 3711; `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/isolation/knowledge-playbooks.test.ts packages/server/test/inbox/ai packages/server/test/knowledge packages/server-admin/test/playbooks packages/server-admin/test/playbooks.test.ts` passes
- `test $(grep -cE "TKNW2 attack [0-9]+:" packages/server/test/isolation/knowledge-playbooks.test.ts) -ge 12`
- `node tools/checks/findings.mjs --closed TKNW2S08` and `--schema` exit 0
- `pnpm db:migrate && pnpm db:migrate` and `pnpm check:migrations` pass (with or without a new migration)
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` are run by the gate after you finish (long; do not run them yourself)

Keep going (`autobuild/CHAIN.md`): a flaky test outside this track, a timing near a limit or a
minor note is one row in `autobuild/FINDINGS.md` and a line in your report, then go on. A gate
failure whose only cause is `pnpm verify` or `pnpm test:e2e` timing out is a timing near a limit:
one FINDINGS row, the gate is run again, nothing is raised or repaired.

## For the reviewer (independent: you saw none of the work; scope: the whole track)

Read `git diff origin/main...HEAD` (three dots: the track's own changes), not the reports, and
form your own findings before you read `autobuild/reports/**`. Examine: the reach of
`look_up_facts` (tenant only from the job; facts only as data; the guard's added amounts); the
tenant table and the platform table with its function; `playbookFor` and the three tenant
procedures (feature, grant, effect, `commitChange`); the staff procedures (permissions, audit,
nothing staff-only outside the four staff packages); the generation runner in the staff worker
(one `runModelSteps` call per generation, no own loop, lease longer than the call timeout, no
tenant table, no unchecked document stored, never claimed by the fleet tick or the cron route). Spot-check at least cases 1, 4, 8 and 10: remove the guarding line,
see the case fail, restore it, and say which line each guards; a case that still passes is a
finding. Repair each defect with a test that fails without it and record it as above with
`"step": "TKNW2S08"`. Flag as MUST any duplicate of code main already has (builder rule 15). Then
append two rows to the table of `autobuild/FABLE_OWED.md`:
`| TKNW2 | TKNW2S08 | hardening pass (attack cases of Q37.25, repairs) done on Opus at high; Fable second look owed | autobuild/reports/TKNW2S08.md |` and
`| TKNW2 | TKNW2S08 (review) | independent whole-track review (look_up_facts, playbook tables, tenant and staff procedures, generation runner) done on Opus at high; Fable second look owed | autobuild/reports/TKNW2S08.review.md |`

## Out of scope

- New features; style changes; the acceptance run (TKNW2S09).
