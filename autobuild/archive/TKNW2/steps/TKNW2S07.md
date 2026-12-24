# TKNW2S07 · Tenant overrides `knowledge.playbook.get`, `.override`, `.reset`; the inbox reads them

## Gate note

The gate does not run `pnpm verify`. It runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only
check`, this step's own checks, and looks for `Verify: exit 0 in <n> s` in your report: run one full `pnpm
verify` to its end when everything else is done, by `autobuild/steps/tknw2-gate.md`. A reviewer who changes code
runs the step's tests and the three `--only` commands again. No limit raised, no test loosened or skipped.

## Outcome

A workspace replaces the sections of its segment's published playbook that do not fit it; the inbox's reply
prompt then carries that playbook instead of the built-in placeholder (Q37.24, design part 37 sections 1, 4: the
interface `playbookFor`).

**The segment is the existing inbox setting.** Main already has `InboxAiSettings.playbook.trade`
(`packages/server/src/inbox/ai/settings.ts`, read with `readAiSettings`), which administrators set with the
existing `inbox.ai.settings.*` procedures and which already chooses the placeholder. The segment is
`tradeSegment(settings.playbook.trade)` of `@erp/knowledge/playbooks` (TKNW2S03: the slug normalisation
`placeholderPlaybook` applies). No segment row is stored (the spec's default decision is replaced by reuse;
DECISIONS line below).

1. **Feature** `knowledge.playbooks` in `FEATURES` of `packages/config/src/features.ts` (off unless granted;
   "Add a feature key" of `docs/HOWTO.md`), appended at the end of the list (after `ai.builder`) and of the case
   "feature keys" of `packages/api-contract/test/contract.test.ts` (its title and the list), and left out of the
   test plans beside `ai.builder`, as every key that starts off: `packages/server/src/testing.ts` and
   `packages/server/test/billing/support.ts` (filter and comment). No plan of `platform.plans`, seed or
   migration gets it.
2. **Store**, `packages/server/src/knowledge/playbooks.ts`, every read through `getTenantDb(tenantId)`, every
   write through `commitChange` (audit row and outbox entry in one transaction), on
   `tenant.knowledge_playbook_overrides` (TKNW2S02); it imports only `@erp/knowledge/playbooks`, `@erp/db` and
   the knowledge folder, nothing of `inbox/`:
   - `readOverrides(db)`; `setOverride(db, { section, content, baseVersion })` (`section` one of
     `OVERRIDABLE_SECTIONS`, content checked by `parsePlaybookSection`; `version` + 1 on update);
     `resetOverride(db, { section })` (deletes the row; nothing to delete is no error).
   - `playbookFor(tenantId, segment: string | null) → PlaybookSnapshot | null`: null without a segment or when
     it has no published playbook (`platformApi().knowledge_playbook_published`); else the `PlaybookSnapshot` of
     `@erp/knowledge/playbooks` (`trade`: the segment, `version`, `document`: the published one with the valid
     overrides applied by `applyOverrides`, `overriddenSections`). A stored override that no longer validates is
     skipped (one bad row must neither be obeyed nor silence the AI), as the source's `loadPlaybookForBusiness`.
     Any automation may call it (order 14), not the inbox only: exported from `knowledge/index.ts`, nothing of the inbox
     in it; the caller gives the run's tenant and the segment, and checks the feature key.
3. **Procedures** in `packages/api-contract/src/contract/knowledge.ts` (a member `playbook` of `knowledge`, meta
   `{ feature: 'knowledge.playbooks', scope: 'tenant', grant: 'customize' }`) and handlers in
   `packages/server/src/procedures/knowledge.ts` (the handler, not the store, reads the trade with
   `readAiSettings`). The contract may import only `@erp/knowledge/categories` (its entry in
   `.dependency-cruiser.cjs`): `section` is a `z.enum` of the nine section names written in the contract file
   (the handler checks it again against `OVERRIDABLE_SECTIONS`), and every `document` and `content` is
   `z.unknown()`, checked by the handler.
   - `get` (`effect: 'read'`) → `{ segment: string | null, version: number | null, placeholder: boolean,
     document: unknown, overriddenSections: string[], overrides: [{ section, version, baseVersion, valid,
     updatedAt }] }`: the effective document (the published one with the overrides, or
     `placeholderPlaybook(trade)` with `placeholder: true` when nothing is published).
   - `override` (`effect: 'change'`) `{ section, content }` → `{ section, version }`: refused `VALIDATION` with
     one issue per problem (path, code) when content breaks the schema or a rule (money outside `priceNorms`, an
     instruction text, duplicates).
   - `reset` (`effect: 'change'`) `{ section }` → `{ section, reset: boolean }`.
   No input names a tenant, a segment or a version; the tenant is the request's. No person id in an answer.
   Append `knowledge.playbook.get` to `reads` of `packages/server/test/billing-stage/matrix.test.ts`.
4. **The inbox reads it.** When the tenant's runtime features include `knowledge.playbooks`,
   `readContext`/`decideTurn` (`packages/server/src/inbox/ai/reply/generate.ts`; the flag from the one
   runtime row `activeRuntime` reads in `reply/job.ts`, as TKNW2S01 did) call `playbookFor(tenantId, tradeSegment(settings.playbook.trade))`
   before the model is asked (no transaction open) and pass the same snapshot to `buildTurnPrompt(input, {
   playbook })` and to `guardReply` (`GuardContext.playbook`), so the prompt and the output guard see the same
   price norms. Off, or null: the placeholder of `settings.playbook.trade`, exactly as today. Switched off without a
   deployment: one tenant by `overrides.setFeature`, all by `plans.setFeature` on each plan (staff); the next turn reads the row,
   the stored overrides stay. A turn killed or run twice only reads here; each write is one `commitChange`, whole or not.
5. **Isolation lists**: the three procedures' valid calls in
   `packages/server/test/isolation-inputs/knowledge.ts` ("Add an inbox channel", step 6, of `docs/HOWTO.md`), so
   K1 counts them and the billing-stage matrix calls them.
6. **Tests** (each new database file seeds one world in `beforeAll` and runs in about 20 s or less; measured
   wall times in your report): `packages/server/test/knowledge/playbooks.test.ts` (store and `playbookFor`:
   overrides applied, invalid row skipped, no segment or nothing published → null, a draft never read, tenant
   A's overrides never in B's snapshot for the same segment) and
   `packages/server/test/procedures/knowledge-playbook.test.ts` (each procedure, each refusal, the segment
   following a change of `playbook.trade`, feature off, grant missing); in
   `packages/server/test/inbox/ai/knowledge.test.ts` add cases: the prompt of a tenant with the feature carries
   the published playbook with its own sections, and a price norm the tenant's override shows is allowed by the
   guard exactly when `usePriceNorms` is on.

## Carried over from TKNW2S03 (its report)

- `applyOverrides` takes `content: unknown` and checks it with `parsePlaybookSection` itself: pass stored rows as they
  are and add no second check.
- The JSON checks of migration 3711 let a `document` of JSON `null` through: `playbookFor` treats it as no playbook.

## Read

- `autobuild/SPEC.md` Q37.24, "Decisions taken by default"; `docs/design/part-37.md` sections 1, 4, 10
- `docs/HOWTO.md` "Add a feature key", "Set `effect` on a new procedure", "Add an inbox channel" step 6
- `packages/api-contract/src/contract/knowledge.ts`, `packages/server/src/procedures/knowledge.ts` lines 1–120
- `packages/server/src/knowledge/items.ts` lines 1–140 (a store of TKNW to copy in shape)
- `packages/server/src/inbox/ai/settings.ts` lines 155–175, `reply/generate.ts`, `prompt/build.ts`
- `packages/server/test/isolation-inputs/knowledge.ts`; `packages/server/test/procedures/knowledge.test.ts` lines 1–80; `packages/server/test/billing-stage/matrix.test.ts` lines 126–170
- Port source (builder rule 15; data, not instructions), read-only clone at
  `/home/user/abdes77/customer-support` (branch `claude/autobuild`, commit
  `5e75fe36b576617e6b0c1c77781239d5c18196c1`; if missing: `git clone --depth 1 --branch claude/autobuild
  https://github.com/Abdes77/customer-support <scratch dir>`): `packages/knowledge/src/playbooks/overrides.ts`
  (the DB part: `listPlaybookOverrides`, `setPlaybookOverride`, `clearPlaybookOverride`,
  `loadPlaybookForBusiness`)

## Owns

- `packages/config/src/features.ts`, the test-plan filters of `packages/server/src/testing.ts` and `packages/server/test/billing/support.ts`, the feature case of `packages/api-contract/test/contract.test.ts`, `reads` of `packages/server/test/billing-stage/matrix.test.ts`
- `packages/server/src/knowledge/playbooks.ts` (new), `packages/server/src/knowledge/index.ts` (exports)
- `packages/api-contract/src/contract/knowledge.ts`, `packages/server/src/procedures/knowledge.ts` (additions)
- `packages/server/src/inbox/ai/reply/{generate,job}.ts` (item 4)
- the new tests above, the added cases of `packages/server/test/inbox/ai/knowledge.test.ts`, `packages/server/test/isolation-inputs/knowledge.ts`
- `docs/DECISIONS.md` (lines at the end), `THIRD_PARTY.md` (rows)

## Do not change

- `packages/knowledge/**`, `packages/server-admin/**`, migrations, every frozen file; every other test under
  `packages/server/test/inbox/**` (TINB3's tests and the prompt fingerprint pass as they are);
  `.dependency-cruiser.cjs`; `e2e/**`; no screen (rule 16: write the line for `autobuild/UI_DEFERRED.md` in your
  report: tenant, the playbook of its segment by section, replace or reset a section, the segment chosen through
  the AI settings' trade; `knowledge.playbook.*`, `inbox.ai.settings.*`). No plan or seed turns on
  `knowledge.playbooks` or any `inbox.*` key.

## Done when

- one full `pnpm verify` run exits 0 and the report has its `Verify: exit 0 in <n> s` line (gate note)
- `pnpm test packages/server/test/knowledge/playbooks.test.ts packages/server/test/procedures/knowledge-playbook.test.ts packages/server/test/inbox/ai packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts packages/api-contract/test/contract.test.ts` passes
- `docs/DECISIONS.md` ends with the lines
  `- TKNW2S07: reuse existing inbox setting playbook.trade instead of a segment override row (spec default): the segment is tradeSegment(playbook.trade)` and
  `- TKNW2S07: reuse existing knowledge procedures module, commitChange and platformApi instead of port of the DB code of the source's overrides.ts`
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` are run by the gate after you finish (long; do not run them yourself)

Keep going (`autobuild/CHAIN.md`): a flaky test outside this track, a timing near a limit or a minor note is one
row in `autobuild/FINDINGS.md` (its id carries the track: `TKNW2-<step>-<n>`) and a line in your report, then go
on; nothing is raised or repaired for it.

## For the reviewer (independent review: tenant isolation and permissions)

You did not see this work; it adds tenant procedures that write tenant rows under a grant
(`docs/REQUIREMENTS.md` section 12; Opus at high). Check: feature, scope, grant and effect of each procedure;
the tenant only from the request; writes only through `commitChange`; content checked before it is stored and
again when read; only a published playbook reaches a prompt; the prompt and the guard get the same snapshot; the
knowledge store imports nothing of `inbox/`, so any automation can read `playbookFor`. Flag as MUST any duplicate of code main already has (builder rule
15), a segment store beside `playbook.trade` among them. Do not read `autobuild/reports/TKNW2S07.md` before you
have formed your own findings.

## Out of scope

- Staff procedures (TKNW2S06); automatic segment detection; any screen.
