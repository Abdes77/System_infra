# Plan review of track T12D

Three read-only critics, round 1 (18 December 2026), each told to read `autobuild/PLANNING.md`,
`autobuild/SPEC.md`, `docs/design/part-12.md`, the plan and the briefs and to return findings
marked MUST or SHOULD:

| Critic | Model | Note |
| --- | --- | --- |
| Completeness and architecture | opus, high | ran on Opus instead of Fable (owner, 9 December 2026: Fable reviews wait); **owed to Fable** for `autobuild/FABLE_OWED.md` |
| Step design | opus, high | |
| Model, effort and cost | opus, high | |

The coordinator merged the findings into one list (G1 to G6, then per step). Every finding was
applied; `node autobuild/ab.mjs validate` then reported 0 errors and 0 warnings (19 steps:
opus/high 13, sonnet/high 3, sonnet/medium 3; no fable, nothing at xhigh or max).

## Round 1: findings and how each was applied

| Id | Level | Finding | Applied |
| --- | --- | --- | --- |
| G1 | MUST | `models` without fable | `plan.json` `models: ["haiku","sonnet","opus"]`; no step or review names fable; `fable_owed` kept on every step whose review the outline gave to Fable |
| G2 | MUST | a `protect` list on every step | the T12C standard set (every `packages/*/test/contract`, `docs/contracts` minus the documents the step changes, migrations, online, `.github`, `CLAUDE.md`, `docs/REQUIREMENTS.md`, `docs/OPEN_QUESTIONS.md`, `docs/README.md`, `docs/plan`, `docs/design`, `autobuild/archive`, `autobuild/specs`, `autobuild/UI_DEFERRED.md`, `tools/contract-baseline.json`) plus per step: the source folders of other steps; S07a/S07b protect `packages/permissions/src`, `packages/records/src`, `packages/config/src`; S08 `packages/permissions/src`, `packages/records/src`; S03b `packages/permissions/src`; S13 `apps`, `packages`, `e2e`, `tools`, `docs/contracts`; S12 T12CS14b's accept list plus the frozen set and the shared documents |
| G3 | MUST | verify budget | every test-adding step has an always-run check that reads `.tmp/verify/vitest.json` (written by `tools/verify.mjs` on the gate's verify), sums the durations of the track's test files (listed by path in the check) and fails above a running budget or when one file exceeds 15 s (30 s for the matrix and harden files); every brief names its budget and asks for a `Verify: <seconds>` report line, which the gate greps; the owner rule (verify over the limit through others' tests: run once more, note it in report and DECISIONS, go on, never raise a limit) is in every brief. Budgets: 5, 10, 30, 35, 40, 80, 85, 105, 110, 120, 140, 145, 205, 230, 245 (S10), 275 (S09). Deviation from the example "≤ 120 s by S10": the sum adds per-file durations of files that verify runs in parallel lanes, and the track adds about 17 database files; at 120 s each would get about 6 s, below the cost of one test tenant, so the per-file caps (15 s, 30 s for matrix and harden) carry the limit and the total is 275 s of file time |
| G4 | MUST | a record-line check per frozen file | S01 configuration.md and records.md; S02 permissions.md; S02a configuration.md; S03 permissions.md and records.md; S03a configuration.md; S03b records.md and permissions.md; S03c configuration.md; S04 permissions.md; S05 permissions.md (§7.3); S06 configuration.md |
| G5 | MUST | unshallow before `frozen.mjs --reviewed` | S09's check, S12's `accept:run … frozen:reviewed` and S11's K3 comparison are prefixed with `{ [ "$(git rev-parse --is-shallow-repository)" = false ] \|\| git fetch -q --unshallow origin; } &&`; S09 and S12 briefs say why (a shallow clone cannot look merge commits up) |
| G6 | SHOULD | the review is the section 12 review | every `fable_owed` step says in `why` that its opus/high review is the docs/REQUIREMENTS.md section 12 independent review (Fable owed); every "For the reviewer" heading names section 12 |
| S01 | SHOULD | opus/high | raised to opus/high |
| S02 | SHOULD | one role comparison helper; unexpanded roles issue in coverIssues; the cache now | split into T12DS02 (permissions: `expandTagRules`, fail closed in `buildAccessPolicy`, `coverIssues` returns `action` issues for an unexpanded role, permissions.md §1.3, §1.4, §2.12) and T12DS02a (configuration: every reader expands, `expandedRoleDef`/`roleDefChanged` helper used by `roleDiffers` and by S06, shape check, patches, role editor, and the expansion cache with `tag-expansion-cache.test.ts`); both opus/high with fable_owed |
| S03 | SHOULD | split policy and configuration | T12DS03 = policy (`TypeRule.actions`, `TypePolicy.actions`, `namedRule`, `actionPolicy`, read-only, intersection, service) opus/high; T12DS03a = configuration (shape, patches, `access.rules` gate, `roleVarsUsed`, role editor and `copy.ts`) sonnet/high with opus/high review and fable_owed; dependencies repointed |
| S03a | MUST | keep "records.pdf needs export" | new step T12DS03c: the resolved access gains `export` only when a held role has an export rule (frozen resolve cases unchanged, configuration.md §5.8), and `printPage`/`makePagePdf` refuse through their existing error path (false, refused or opaque), related records left out; tests in `packages/config/test/resolve-export.test.ts` and `packages/runtime/test/print/export-pdf.test.tsx`; `packages/runtime` allowed there |
| S03a | SHOULD | related records of a server PDF | T12DS03 adds the pure `actionPolicy(policy, 'export')`; T12DS03b builds the document in the request and the render job under it, with a test of a related type whose export is refused |
| S03b | MUST | records may not import permissions | TK3.2 (now T12DS03d) keeps a hand-built hidden entry in `packages/records/test/totals-access.test.ts`; `packages/permissions/test/totals-tags.test.ts` proves `expandTagRules` gives the same entry and one total refuses it; the gate greps that neither records file imports `@erp/permissions`; reviewer note fixed |
| S03b | MUST | sums on the parallel plan | TK3.1: forcing settings, `EXPLAIN (ANALYZE, FORMAT JSON)` and the statement in one transaction, `Workers Launched >= 1`, rows compared with tenant A's sums; one retry when 0 workers launched, else `ALONE_FILES` |
| S03b | SHOULD | stub only around one case | TK3.4: `vi.stubEnv` in that suite's `beforeAll`, `vi.unstubAllEnvs` in its `afterAll`; the other cases still run indexed |
| S04 | SHOULD | moving helpers; §2.13 | the brief allows moving `canonical`/`canonicalVia` to one internal module with `coverIssues` unchanged; a DECISIONS line records §2.13 instead of the design's §2.9 |
| S05 | MUST | remove order; current members; concurrency | `remove`: delegation check, then `setUserRoles(target, [], { keepHeld, memberIds })` under the per-tenant lock, then `removeMember`; `membersHolding` counts only current members (read through `../auth/` before the write); added cases remove+remove and remove+setRoles beside setRoles+setRoles; `lockRoleAssignments` and `membersHolding` exported for S06 |
| S06 | MUST | schemas of both sides | actor: published (`before`) bodies expanded with a schema whose field tags are the union of before and after tags; target: `after` body with `after`'s schema; "publisher untags a field their own tag rule hid" in the permutation and API tests; `applyOps` (`packages/config/src/ops.ts`) named |
| S06 | MUST | actor cases | `userId` set (support session included) checked as that member; `userId` null with `staffId` (staff API `tenantConfig.publish`/`rollback`) not checked; both null refused; workflow `run_as` checks unchanged for support sessions (DECISIONS line); support-session case; `packages/server-admin/test/overrides/publish-check.test.ts` added to the checks |
| S06 | MUST | last_admin on publish | refused at `objects.<id>` when no current member would hold a live `manageMembers` role; read in the write's transaction under T12DS05's lock through a new `PublishCheckInput` member; tested; the FINDINGS line and S09's hedge removed |
| S06 | SHOULD | clauses; both storages | configuration.md §7.14 and §7.15 named (reason in the record line: deviation from design section 6's §2.8); the API test runs on a storage-1 and a storage-2 tenant |
| S07 | SHOULD | split; per-file minimums | T12DS07a (pure delegation matrix, depends on S04, at least 400 cases, oracle may not import `src` functions) and T12DS07b (tags and actions through the store, depends on S02 and S03b, at least 100 cases each); both opus/high with fable_owed; S06 dependency dropped; the gate counts passed assertions per file |
| S08 | SHOULD | reuse loadAccess | the total policy and schema come from `loadAccess({ tenantId, user: { id: target }, features })`; single-role policies from `rolesOf` on the same stack with `Access.attributes`; a test that the total equals `loadAccess`'s policy; `values: null` when `field` is null |
| S09/S10 | SHOULD | integrate before harden | order is S08, S10 (integrate, depends on S03c, S03d, S05, S06, S07a, S07b, S08), S09 (harden, depends on S10 and reads its report); S10 at opus/high with a "For the reviewer" section (section 12 review of every repair, files listed) and fable_owed "second look at any permission or isolation repair made while integrating" |
| S11 | SHOULD | builder does not run K3 | the cache moved to S02a; S11's builder only checks the read path and repairs on a later attempt; done-when is verify, the cache test and a DECISIONS line; both K3 commands stay in the gate |
| S12 | MUST | room in the acceptance budget | the brief frees room under CHAIN "Room in the acceptance time budget": lower only suites far under their limit, new timeout at least 1.5 times the measured time, never `minPassed`, never a cap, a DECISIONS line with the measurements |
| S13 | MUST | suite rows in BUILD_REPORT | the brief runs `node tools/checks/report.mjs` first and adds rows (added lines only) for every suite it names, at least `views-resolve` and `access-delegation`, with the result cell; the gate greps both rows and runs `report.mjs` |
| S13 | SHOULD | opus/medium review | review `{ opus, medium }` |

Not applied: none.

## Warnings

None.
