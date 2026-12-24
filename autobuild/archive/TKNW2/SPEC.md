# Spec of track TKNW2: knowledge in AI answers, and industry playbooks

Part 37 (owner, 10 December 2026, "recycle as much as possible…"). Design:
`docs/design/part-37.md` (M1, M4, M9, 3, 4, 5); port list and overlaps:
`autobuild/designs/modules-cs.md`. Step ids `TKNW2S01` to `TKNW2S10`. Migrations: tenant `3710`,
platform `3711` (block `3710`–`3719`). Branch `claude/final-build-tknw2`. Suggested priority 4.

Needs: TKNW (`retrieveKnowledge`, `coreFacts`), TINB3 (the inbox prompt and engine, the model
seam), T13C (web search through the platform's adapter on `@anthropic-ai/sdk`, for playbook
generation only). None is merged today. Port source (rule 15): `packages/knowledge/src/playbooks`,
`packages/knowledge/src/model-calls.ts`, the knowledge parts of `packages/ai/src/prompt/
business-block.ts` and `packages/ai/src/engine/tools.ts`, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`.

Words: a *playbook* is staff-maintained guidance for one industry segment (what customers ask,
how to qualify, price norms, objections, seasons, rules), researched with the model's web search
and published by staff; a tenant may replace whole sections with its own.

## Where the track starts

- TKNW: facts and retrieval. TINB3: the reply engine with the business block without knowledge,
  playbook blocks with placeholder playbooks (`placeholder-playbooks.ts`).
- T13C: `askModel` on the vendor library with tasks and routes; this track adds the task
  `knowledge.playbook` with web search allowed.

## Requirements

- **Q37.20 Knowledge for every automation, the inbox first.** The knowledge module
  (`packages/server/src/knowledge/look-up.ts`) has the read-only tool `look_up_facts({ question })` →
  `retrieveKnowledge` for the caller's tenant (closed over from the job or run, never from the model),
  with a call limit, the list of facts seen and the facts as data in one block; nothing in it knows the
  inbox, and what differs per caller (description, the sentences for no match and for the limit, the
  limits) is an option with a neutral default. An automation without a model loop calls
  `retrieveKnowledge` or `coreFacts`. The inbox is the first caller: its prompt's business block gets
  `coreFacts`, its engine the tool with the inbox's wording. TINB3's tests keep passing; cases in
  `packages/server/test/knowledge/look-up.test.ts` and `packages/server/test/inbox/ai/knowledge.test.ts`.
- **Q37.21 Tables.** Tenant `3710_knowledge_playbook_overrides.sql`; platform
  `3711_knowledge_playbooks.sql` with definer functions `platform_api.knowledge_playbook_published
  (p_segment)` (read) and staff writes through the staff side (design 3, M9).
- **Q37.22 Playbook documents.** Ported pure code (`document.ts`, `diff.ts`, `sources.ts`,
  `starter.ts`) into `@erp/knowledge/playbooks`: the schema, the rules (money only in price norms,
  distinct sources), completeness, diff between versions. Tests ported.
- **Q37.23 Generation (staff).** Staff job `staff.playbooks.generate` and staff procedures
  `staff.playbooks.list`, `.generate`, `.publish`, `.edit` in `packages/server-admin` (from
  `generate.ts`, `job.ts`, `service.ts`, `store.ts`): one append-only research conversation with
  web search through T13C's adapter (task `knowledge.playbook`), the strict tool `submit_playbook`,
  the document checks before storing a draft; staff publish a version. Scripted model and recorded
  search results in tests.
- **Q37.24 Overrides (tenant).** `knowledge.playbook.get` (the published playbook of the tenant's
  segment with its overrides), `.override({ section, content })`, `.reset({ section })` (grant
  `customize`, feature `knowledge.playbooks`), from `overrides.ts`; the inbox engine's playbook
  block reads this instead of the placeholders when present.
- **Q37.25 Isolation.** `look_up_facts` never reads another tenant, whichever automation gives it to a
  model; overrides of tenant A never reach B; a tenant cannot reach a staff procedure; the generation
  runs only on the staff side, as platform work.
- **Q37.26 No screen, no browser test; ported, recorded.**

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks; 1 tenant table, 1 platform table, 3 procedures, 1 staff job | `pnpm kpi:k1 --gate` |
| K4 upgrade | passes with `3710`, `3711` | `pnpm kpi:k4 --gate` |
| KK4 answers with facts | the source's knowledge conversations (scripted model): the needed fact reaches the prompt in at least 90 % | `pnpm test packages/server/test/inbox/ai/knowledge.test.ts` |
| KK5 playbooks | every generated fixture document passes the rules and completeness; 0 money figures outside price norms | `pnpm test packages/server-admin/test/playbooks.test.ts` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

AI replies use the business's facts. Staff research and publish industry playbooks; a tenant
replaces the sections that do not fit it. No new screen.

## Frozen clauses changed

None.

## Out of scope

Using the facts in the platform's own `ai.ask` (T13D's loop may call `retrieveKnowledge` later),
automatic segment detection, every screen.

## Decisions taken by default

- A tenant's segment is a setting of its playbook override row (`segment` key), chosen by an
  administrator; none means the placeholders.
- Without T13C's web search a generation fails with `playbook_search_unavailable`; nothing else
  degrades.

## Screens for later

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TKNW2 | TKNW2S06 | Staff: playbooks by segment, generate, compare versions, edit, publish | `staff.playbooks.*` |
| TKNW2 | TKNW2S07 | Tenant: the playbook of its segment by section, replace or reset a section, choose the segment | `knowledge.playbook.*` |

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TKNW2S01 | The fact look-up for every automation; knowledge in replies | build | `packages/server/src/knowledge/look-up.ts` (`lookUpFactsTool`, `factsBlock`) with its own test; the inbox as first caller: business block with `coreFacts`, the tool, the guard; `knowledge.test.ts` (KK4). Proven by the two tests | sonnet, medium | opus, high, independent (isolation) | Q37.20 |
| TKNW2S02 | Tables | build | Tenant `3710`, platform `3711` with its functions; Drizzle; row factories; `client-role.extras.json`. Proven by `pnpm db:migrate`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high, independent (isolation) | Q37.21 |
| TKNW2S03 | Playbook documents | build | `@erp/knowledge/playbooks` ported; tests. Proven by `pnpm test packages/knowledge` | opus, high | opus, high | Q37.22 |
| TKNW2S05 | Staff generation job on the AI SDK | build | `staff.playbooks.generate` on queue `staff` (staff package): one `generateText` call through the model adapter with the provider's web-search tool and the strict `submit_playbook` tool (AI SDK multi-step, step limit), task `knowledge.playbook` in T13C's `AI_TASKS`; no own loop; the SDK's mock model and recorded searches in tests; `playbooks.test.ts` (KK5). Proven by the test, `node tools/checks/staff-jobs.mjs` | opus, high | opus, high | Q37.23 |
| TKNW2S06 | Staff procedures | build | `staff.playbooks.*` with staff permissions; tests. Proven by the tests | opus, high | opus, high, independent (permissions) | Q37.23 |
| TKNW2S07 | Tenant overrides | build | `knowledge.playbook.*`; engine reads overrides; feature `knowledge.playbooks`; tests. Proven by the tests, `pnpm kpi:k1 --gate` | opus, high | opus, high, independent (isolation, permissions) | Q37.24 |
| TKNW2S08 | Hardening and independent review | harden | Attack cases of Q37.25, the general look-up included; an agent on `opus` at `high` that saw none of the work reviews the whole track; then the orchestrator's one Fable review at `high` (`PLAN_REVIEW.md` round 3); findings. Proven by `pnpm kpi:k1 --gate`, `node tools/checks/findings.mjs --closed TKNW2S08` | opus, high | opus, high, independent | Q37.25 |
| TKNW2S09 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; KK4, KK5; `e2e` untouched | sonnet, medium | opus, high | all |
| TKNW2S10 | Documents | docs | `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Publish a playbook"), `docs/BUILD_REPORT.md`, `autobuild/UI_DEFERRED.md` rows, `THIRD_PARTY.md`. Proven by `pnpm verify` | sonnet, medium | opus, high | Q37.26 |

Order: TKNW2S01 and TKNW2S02 first (independent); TKNW2S03 after TKNW2S02;
TKNW2S05 after TKNW2S03, then TKNW2S06; TKNW2S07 after TKNW2S03; TKNW2S08 to TKNW2S10 last.


## Change of 14 December 2026 (owner: no own AI harness)

The research conversation (Q37.23) and `look_up_facts` (Q37.20) use the AI SDK on main (`ai` + `@ai-sdk/anthropic`: `generateText` with tools and multi-step stopping) through the model adapter; nothing of the source's own loop or model seam is ported. Step TKNW2S04 is merged into TKNW2S05 (id unused). Estimate 10 → 9 steps.

## Need T13C dropped (owner's conversation, 16 December 2026)

TKNW2 no longer needs T13C. It uses the existing model adapter (`askModel` in
`packages/server/src/adapters/model.ts`, on `ai` and `@ai-sdk/anthropic`). If it needs a model per
task, it adds a small configuration on that adapter. Its plan records the DECISIONS line "reuse
existing model adapter instead of T13C".

## Order 14 of the owner (22 December 2026)

"TKNW2 released as designed, with one change: its fact look-up is written for every automation, not the
inbox only." Q37.20, Q37.25 and TKNW2S01 above say it so; `playbookFor` (TKNW2S07) is likewise read from
the knowledge module by any automation. Models follow the owner's table of the same day; the generation
of TKNW2S05 runs in the staff worker's own loop (step TKNW2S05b in `plan.json`).
