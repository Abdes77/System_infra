# TSI1: the facts of the spec against the code (checked while planning, 23 December 2026)

This replaces step TSI1S01. Checked on `claude/final-build-tsi1-a` at 4ca6b7426 (main, the part 58 design and TKNW2
merged in). A fact of `autobuild/SPEC.md`, "Where the track starts", that is not named here holds as written.

## Differences

| Spec says | The code | What the plan does |
| --- | --- | --- |
| A definer function grows a frozen list in `packages/db/test/contract/platform-api.test.ts` | That list (`FUNCTIONS`) holds only the functions `docs/contracts/tenancy.md` section 3 names; it filters the catalog by it. The functions of tracks TSCH, TKNW2, TOAU and TSET are in neither. They stand in `packages/db/test/client-role.extras.json`, in `SURFACE` of `packages/server/test/isolation/client-functions.test.ts` (row CF-8), in `packages/server/test/isolation-inputs/platform-api.ts` and in row CF-8 of `docs/THREAT_MODEL.md` | Follow those tracks. **No frozen contract file is expected to change in TSI1.** If one must, the step writes its record line (common rules) |
| Hashes: `@noble/hashes` | `packages/server` does not have it; it has `sha256Hex` in `packages/server/src/hash.ts` (`node:crypto`) | Use `sha256Hex(canonicalJson(...))`; no new dependency |
| Units are written "without an audit row of its own" | `TenantDb` has only `read`; every write needs `commitChange`, which demands an audit entry and at least one event | Inside the automation's change: no own audit row. The three writes that have no such change (failed run, results, retention) are `commitChange` with an audit entry of counts and codes |
| A person's change sets `edited_by` | Holds: `updateItem`, `archiveItem` (`items.ts` lines 351, 405). `removeSource` archives without it, and deletes the source and its pages | Figure: source gone means no value |
| The unit is the page | `tenant.knowledge_items` has `page_url` (the final address after redirects), not `url_hash`; `knowledge_crawl_pages.url_hash` is of the address before them | Unit id: `<sourceId>:<sha256 of pageKey(pageUrl)>`, 101 characters, computed from the same `pageUrl` that is stored with the facts |
| `askForFacts` | Answers `[]` both for an unreadable answer and for no facts | S08 adds `readable` to its result |
| Tick parts | Names are asserted in `packages/server-admin/test/playbooks/work.test.ts` line 510 | S05 adds the name there |
| The daily cleanup | Two exist: the tenant job `lifecycle.sweep` (`packages/server/src/jobs/lifecycle-sweep.ts`, feature `core`) and the tick part `sweep` (`sweepPart` in `packages/server-admin/src/fleet/tick.ts`) | Units go into the first, totals into the second; no new schedule for it |
| Screens of `apps/admin/src/views` | Newer pages live in `apps/admin/src/routes/<feature>/` with `queries.ts` beside the page | Follow the newer form |

## New since the spec was written

- **TKNW2** added `look-up.ts` and `playbooks.ts` to `packages/server/src/knowledge/`: neither calls a model nor has a schedule. It did
  add **one caller**: `packages/server-admin/src/playbooks/generate.ts` calls `runModelSteps` (the staff's research of an industry
  playbook; a person reads, edits and publishes every draft). Q44.211 lists it as an exception. `neutral` of `model.ts` is exported now.
- Callers of `askModel`, `askText`, `runModelSteps`, `inboxModelTurn` in code (not in a comment), outside `packages/server/src/adapters`:
  `packages/server/src/` `ai/loop.ts`, `procedures/ai.ts`, `ai/builder-help.ts`, `workflows/ai-step.ts`, `knowledge/extract.ts`,
  `knowledge/model.ts`, `inbox/ai/model.ts`, `inbox/ai/reply/generate.ts`, and `packages/server-admin/src/playbooks/generate.ts`.
  `packages/ai-evals` names them in comments only.
- 22 schedules (`defineSchedule`), all housekeeping: `workflows.cleanup`, `records.import.sweep`, `print.outputs.cleanup`, `files.sweep`,
  `import_schedules.arm`, `ai.conversations.expire`, `notifications.digest`, `notifications.cleanup`, `assistant.files.sweep`,
  `records.commands.sweep`, `connections.oauth.refresh`, `records.counts`, `limits.measure`, `api_keys.audit`, `records.index.fill`,
  `lifecycle.sweep`, `schedule.holds.sweep`, `schedule.calendly.sync`, `inbox.email.poll`, `inbox.sweep`, `inbox.routes.reconcile`,
  `inbox.whatsapp.templates.sync`. No `advertising.*` schedule exists yet.
- The base of `knowledge.extract` cut into parts passes `defineAutomation` and `checkContent` (tried): `service_area` and
  `record_facts` must stand in `toolNames`.

## Other branches that touch `packages/server/src/knowledge/`

- `claude/final-build-tws5` (27 files): changes `storeWebsiteFacts` and `knownFacts` in `extract.ts` and puts `extract-gate.ts` in front, which imports
  `changedPageOf`, `ExtractionSuperseded`, `markPage` and `runKnowledgeExtract`. S08 therefore keeps these four names and their
  signatures and changes only the body of `runKnowledgeExtract`; its own code goes into new files.
- `claude/final-build-timpu2`: exports `cut` and `neutral` of `model.ts` (two words). `tas8`, `tas9`: `neutral` only. No clash.
- `claude/final-build-ts10b`, `tvsp2-b-a`: tests only (`extract.test.ts`, `model.test.ts`).

## `apps/admin` on other branches

- `claude/final-build-tui08` and `tui19` share commit `442d25f13` ("Staff page parts and the page scan helper"): `apps/admin/src/views/page-parts.tsx`, its tests,
  `apps/admin/test/staff-page.tsx`, `e2e/plan-pages.ts`, texts `admin.pageParts`. It sits on an ancestor of this branch and merges without a
  conflict (tried with `git merge-tree`). The orchestrator merges it before step TSI1S10a (`autobuild/PLAN_NOTES.md`).
- `claude/final-build-tui01` changes no file of `apps/admin` yet.
