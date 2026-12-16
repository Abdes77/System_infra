# Spec of track TLFX: Lead finding: the template some companies use

Part 39 (lead finding; owner, 16 December 2026, `docs/REQUIREMENTS.md` section 15). Design:
`docs/design/part-39.md`, sections 1, 2 (R12, F3), 3.4, 4.12 (the staff procedures), 5 (attack
case 11, the review of TLFX), 6 (the Deviations entry), 8 (the `docs/HUMAN_TODO.md` line of the
move) and "Tracks" (TLFX); the rulings of `autobuild/specs/part-39/DESIGN_REVIEW.md`. Step ids
`TLFXS01` to `TLFXS14`. Migrations: none. Branch `claude/final-build-tlfx`. Suggested priority 3.

Needs, all merged first: **TLFC** (the bundle `templates/crm/leadfinder/bundle.json`, an
`{ "ops": DraftOp[] }` of six `add` operations on `lead`; `composeTemplateDoc(base, bundles)` and
`TemplateBundle` exported from `@erp/config`; `seedTemplateDoc(conn, actor, { id, key, name, doc
})` in `tools/seed/templates.mjs`; the CRM fields `status`, `website`, `city`, `country` on
`lead`; the binding and `requireIncluded`). Port source: none (the design marks TLFX "leadrank:
none"), so there is no step that attaches leadrank and no licence step.

Words: a **composed template** is a template folder with only a `template.json` that names a base
folder and bundles; its document is `composeTemplateDoc` of the base folder's document and the
bundles, built each time the templates are seeded. A **superset** of a template version holds
every object of that version under the same id, kind and key. A **move** changes a tenant's pin
from its template to the newest version of a superset template, keeping every object, override
and record; it is written as an upgrade.

## Where the track starts

- `tools/seed/templates.mjs`: `readTemplate(folder)` reads `template.json` (`{ id, key, name }`)
  and every `objects/*.json`, objects ordered by id, and returns `{ ...meta, doc }`;
  `templateFolders(root = templatesDir)` lists every folder under `templates/`; `seedTemplate`
  calls `seedTemplateDoc` (TLFC), which publishes a new version only when the document differs.
  `pnpm seed:templates` (`tsx tools/seed/templates.mjs`) and `pnpm seed` (`tools/seed/index.mjs`)
  seed every folder. `packages/config/test/templates/templates.test.ts` and
  `packages/config/test/format/field-options.test.ts` read every folder with `readTemplate`.
- `templates/crm/template.json` is `{ id: '0190f200-0000-7000-8000-000000000001', key: 'crm',
  name: 'CRM' }`. No other template folder exists.
- `packages/server/src/provision.ts`: `provision(signupId, options: ProvisionOptions = {})` with
  `ProvisionOptions = { domain?, auth?, configStorage? }`; `provisionRun` reads
  `platform.latest_template('crm')` (`ProvisionError('no_template')` when none), writes the first
  configuration version with `commitVersion` (`source: 'provision'`, the one pin) when the tenant
  has none, and gives the owner the template's `admin` role. A resumed run
  (`resumeProvision`) calls `provision` again with the same options. Its tests are in
  `packages/server/test/signup/` (`provision.test.ts`, `provision-resume.test.ts`); there is no
  `packages/server/test/provision/`.
- `packages/server-admin/src/procedures/tenants.ts`: `tenantsCreate` checks `name`, `subdomain`,
  `ownerEmail`, `planKey` (issues `VALIDATION`), the plan and the subdomain, then finds or makes
  the owner, makes the signup and calls `provision(signupId)`. Contract
  `packages/api-contract-admin/src/contract.ts`: `tenants.create`
  (`adminProcedure('tenants.write')`, input `{ name, subdomain, ownerEmail, planKey }`).
- Upgrades: `planUpgrade(current, target, choices?)` (`packages/config/src/diff.ts`,
  configuration.md §10.1) finds the layer whose `templateId` is the target's and refuses
  `not_pinned` or `not_newer` (`ConfigFormatError`, path `target`); §10.4: its `doc` rewrites
  only patch entries.
  `packages/server-admin/src/config/upgrade.ts`: `upgradeCurrentOf(db)` (the published version,
  its layers and the stored draft; `stale_base` when an open draft is behind),
  `workflowUpgradeIssues`, `UpgradeOutcome`, a private `failed(tenantId, error)`, `applyUpgrade`.
  `commitVersion` with `source: 'upgrade'` takes any pins (§7.16) and checks `stackIssues` and
  `changeIssues`; its `moveTo` rebases an open draft (§7.7: `rebaseDraft`, then
  `rebaseDraftPatches` when the pins change; a touched entry that is no patch keeps its `base`).
  `stackIssues` refuses `invalid_base` for an entry whose `base.layer` names no layer of the stack
  (`packages/config/src/format/stack.ts`). `upgrades.rollback` undoes the newest version of source
  `upgrade` of one tenant.
- Staff procedures need a staff permission (`upgrades.run` for upgrades); every procedure not in
  `READ_ONLY_PROCEDURES` (`packages/server-admin/src/audit.ts`) is audited with its `tenantId` as
  target; `packages/server-admin/test/gate/gate.test.ts` lists every procedure with a handler.
- Frozen: `docs/contracts/configuration.md` ends with a section "Deviations" (appended by S036,
  then a line of T04); `packages/config/test/contract/*` and
  `packages/server-admin/test/contract/{templates,apply-upgrade}.test.ts` are frozen tests; none
  names provisioning or a template key. `pnpm contract:record` writes the record lines;
  `node tools/checks/frozen.mjs --reviewed` asks for the review report.

## Requirements

- **Q39.193 The composed template.** `templates/crm-leadfinder/template.json` is
  `{ "id": "0190f200-0000-7000-8000-000000000002", "key": "crm_leadfinder", "name": "CRM with lead
  finding", "compose": { "base": "crm", "bundles": ["crm/leadfinder/bundle.json"] } }`, and the
  folder holds nothing else. `readTemplate(folder)` with a `compose` member: reads the base with
  `readTemplate(join(dirname(folder), compose.base))`, each bundle with
  `JSON.parse(readFileSync(join(dirname(folder), path)))`, and returns `{ id, key, name, doc:
  composeTemplateDoc(base.doc, bundles) }` (no `compose` member). It throws, naming the folder,
  when the folder also has `objects/`, when the base itself has `compose` (no chains), when the
  base or a bundle file is missing, and when a path leaves `templates/` (`..` or absolute). A
  folder without `compose` reads as before (byte-equal output for `templates/crm`).
- **Q39.194 Seeded with the others.** `pnpm seed:templates` and `pnpm seed` publish
  `crm_leadfinder` through `seedTemplate`; a second run publishes nothing (`published: false` for
  both templates). Its document is a superset of the CRM document of the same checkout, plus the
  six `leadfinder_` fields, and passes every case of `templates.test.ts` and
  `field-options.test.ts` (they read every folder). Test
  `packages/config/test/templates/composed-template.test.ts`: superset by id, kind, key and body
  of every CRM object; the six bundle fields present; two reads byte-equal; each refusal of
  Q39.193 (on a temporary templates root).
- **Q39.195 Provisioning with a template key.** `ProvisionOptions` gains `templateKey?: string`
  (default `'crm'`); `provisionRun` reads `platform.latest_template(options.templateKey ?? 'crm')`
  and refuses `ProvisionError('no_template')` when none, before anything is written. Nothing else
  changes: the pin, the empty tenant document, the `admin` role (read from the chosen template's
  document). The self-serve signup passes no key. Test
  `packages/server/test/signup/provision-template.test.ts`: a tenant provisioned with
  `crm_leadfinder` has its pin and `requireIncluded` resolves; without the key it pins `crm`; an
  unknown key writes no tenant.
- **Q39.196 `tenants.create` takes `templateKey`.** The contract's input gains `templateKey:
  z.string().optional()`. `tenantsCreate` trims it; absent or empty means `'crm'`; a key that does
  not match `^[a-z][a-z0-9_]{0,39}$` or has no published version (`platformApi('admin')
  .latest_template(key)` null) is `VALIDATION { issues: [{ path: 'templateKey', code:
  'unknown_template' }] }`, checked with the other inputs before the owner user or the signup is
  made; then `provision(signupId, { templateKey })`. Test
  `packages/server-admin/test/tenants/create-template.test.ts`.
- **Q39.197 `planMove` (pure).** `packages/config/src/move.ts`, exported from `@erp/config`:
  `planMove(current: UpgradeCurrent, target: ConfigLayer): UpgradePlan`. With `pinned` the
  tenant's one layer (PINS_MAX is 1):
  1. `target.templateId === pinned.templateId` → `ConfigFormatError` `[{ path: 'target', code:
     'same_template' }]`.
  2. Every object of `pinned.doc` must have an object of `target.doc` with the same id, kind and
     key; else `ConfigFormatError` with one `{ path: 'objects.<id>', code: 'not_superset' }` per
     missing object, in ascending order of id.
  3. A relabelled current: `layers` = `[{ templateId: target.templateId, version: 0, doc:
     pinned.doc }]`; `doc` and `draft` with every entry whose `base.layer` is
     `pinned.templateId` rewritten to `target.templateId` (overrides, patch entries, tombstones).
  4. The result is `planUpgrade(relabelled, target)` with `from` set back to `{ templateId:
     pinned.templateId, version: pinned.version }`.

  `same_template` and `not_superset` are appended to `CONFIG_ISSUE_CODES`
  (`packages/config/src/contract.ts`, not frozen; like `not_newer` they have no catalog line). Test
  `packages/config/test/move.test.ts`: CRM to the composed document lists the six fields `added`
  and nothing `removed`; a tenant's own field, a full override, a patch override and a tombstone
  of CRM objects survive with `base.layer` the target and `stackIssues` of the result empty; a
  target lacking one CRM object refuses `not_superset` at that id; the same template refuses;
  same inputs, byte-equal output.
- **Q39.198 `applyMove`.** `packages/server-admin/src/config/move.ts`, exported through
  `@erp/server-admin/config`: `applyMove(tenantId: string, templateKey: string, actor: Actor):
  Promise<UpgradeOutcome>`. The newest published version of `templateKey`
  (`latest_template`; none → `ValidationError` `{ path: 'templateKey', code: 'unknown_template'
  }` thrown, the whole call refused); `upgradeCurrentOf(db)`; with an open draft, every entry of
  the stored draft that differs from the published one, is no patch entry, and has a `base.layer`
  naming the pinned template refuses the move: `ValidationError` `{ path: 'draft.objects.<id>',
  code: 'invalid_base' }` (publish or discard the draft first; decision 3); `planMove`; its
  issues and `workflowUpgradeIssues({ before: current, after: { layers: [target], doc } })` →
  `ValidationError`; then `commitVersion(db, actor, { source: 'upgrade', expectedVersion:
  version, pins: plan.pins, doc: plan.doc })`. Returns `{ tenantId, ok: true, version, plan }`;
  a failure of the tenant is `{ ok: false, code, message, issues? }` through `failed` of
  `upgrade.ts` (exported, unchanged). Nothing is written on any refusal. Test
  `packages/server-admin/test/tenants/move.test.ts`.
- **Q39.199 `tenants.moveTemplate`.** `packages/api-contract-admin/src/contract.ts`, group
  `tenants`: `moveTemplate: adminProcedure('upgrades.run').input(z.object({ tenantId: z.string(),
  templateKey: z.string() })).output(upgradeApplyResultSchema)`; handler `tenantsMoveTemplate` in
  `packages/server-admin/src/procedures/tenants.ts` (an invalid tenant id: `VALIDATION`
  `invalid_id`; an unknown tenant: `NOT_FOUND`), the success mapped as `upgrades.apply` maps it
  (`version`, `from`, `to`, `items`); one line in `procedures/index.ts`; `tenants.moveTemplate`
  appended to the list of `gate.test.ts`. Audited (not read-only), target `tenant:<tenantId>`.
  A staff member without `upgrades.run` gets `FORBIDDEN`.
- **Q39.200 The frozen clause.** `docs/contracts/configuration.md` gets, at the end of its
  section "Deviations", the entry written under "Frozen clauses changed" below, word for word;
  no other line of the file changes. `pnpm contract:record` prints the record line, which is
  appended to `docs/DECISIONS.md` with clause, reason and review filled as written below. The
  step's independent review (`opus` at `high`, an agent that did not see the work) writes
  `autobuild/reports/TLFXS08.review.md`, which lists `docs/contracts/configuration.md` by full
  path; a line in `autobuild/FABLE_OWED.md`. `node tools/checks/frozen.mjs --reviewed` passes.
- **Q39.201 The CRM upgrade path.** After a change of `templates/crm` (or of the bundle), one
  `pnpm seed:templates` publishes a new `crm` version and a new `crm_leadfinder` version (the
  composed document is built from the folders, not from the published `crm`); staff upgrade each
  template's tenants with `upgrades.apply` as usual. Test
  `packages/server-admin/test/upgrades/composed-upgrade.test.ts` (on a temporary templates root):
  a moved tenant with overrides is upgraded to the next composed version and keeps them; a tenant
  still on `crm` is upgraded to the next `crm` version and never gets a `leadfinder_` field;
  `upgrades.rollback` after a move gives the tenant back its `crm` pin and document.
- **Q39.202 Attack case 11 and hardening.** Test
  `packages/server-admin/test/tenants/move-isolation.test.ts`: a tenant moved with
  `tenants.moveTemplate` keeps every object, override and record (records of `lead`, `deal` and an
  `x_` type counted and compared by id and value before and after; the owner's roles; the open
  draft's patch entries rebased); a move onto a template that is not a superset, the same template,
  an unknown key, and a draft with a changed override each change nothing (the tenant's published
  version, draft rows and records compared); a move of tenant A leaves tenant B's version, draft and
  records unchanged; a move by a staff member without `upgrades.run` is refused and leaves no audit
  row of success; a concurrent publish between plan and commit gives `CONFLICT stale_base` and
  writes nothing. `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass.
- **Q39.203 Screens recorded.** `autobuild/UI_DEFERRED.md` gets the two rows of "Screens for
  later" below.
- **Q39.204 Written down.** `docs/HOWTO.md`: "Make a template with lead finding" (a composed
  folder: `template.json` with `compose`), and "Include the lead finding bundle in another
  template" (staff: `templates.draftApply` with the `ops` of `templates/crm/leadfinder/bundle.json`
  on the template's draft, then `templates.publish`; the template must have the CRM fields the
  binding names, else its tenants get `leadfinder_not_included`). `docs/RUNBOOK.md`: "Move a
  tenant onto a superset template" (what a move adds, its refusals and what to do about each, a
  resumed staff signup that got `crm` (decision 6), undo with `upgrades.rollback`).
  `docs/HUMAN_TODO.md`: "Move the companies that use lead finding onto "CRM with lead finding"
  (`tenants.moveTemplate`), once TLFX is merged".
  `docs/ARCHITECTURE.md` (composed templates, the template key of provisioning, the move as an
  upgrade) and `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks; attack case 11 passes | `pnpm kpi:k1 --gate`; `pnpm test packages/server-admin/test/tenants/move-isolation.test.ts` |
| K2 permissions | 100 %; `tenants.moveTemplate` needs `upgrades.run` | `pnpm kpi:k2 --gate`; `pnpm test packages/server-admin/test/gate` |
| K4 upgrade | passes (no migration) | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than `main` | `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` |
| Seeding is stable | the second run publishes nothing | `pnpm seed:templates` twice, the second printing no `published` |
| Frozen contract | recorded and reviewed | `node tools/checks/frozen.mjs --reviewed` |
| Test time | at most 15 s added | vitest per-file durations in the acceptance report |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

No measure of the part (KLF1 to KLF6) reads code of this track.

## What changes for people using the app

Staff can create a tenant on "CRM with lead finding" and move an existing CRM tenant onto it in one
call; the tenant keeps everything and gains the six lead finding fields on leads. Tenants and
people of a tenant see no new screen; the template's name appears wherever staff lists templates.

## Frozen clauses changed

One. File `docs/contracts/configuration.md`, section "Deviations" (the contract allows only an
appended section "Deviations"; the section exists, so the entry is appended at its end). New
wording:

> - D39.1 Move (part 39, track TLFX). `planMove(current, target)` (pure, `@erp/config`) and
>   `applyMove(tenantId, templateKey, actor)` (`@erp/server-admin/config`) change a tenant's pin
>   to the newest version of another template, only when that version holds every object (id,
>   kind, key) live in the tenant's pinned version. The plan is the one `planUpgrade` (§10.1)
>   gives with the target in the place of the pinned version and every entry of the tenant's
>   document whose `base.layer` names the pinned template rewritten to name the target
>   (overrides, patch entries and tombstones; §10.4 rewrites only patch entries), with `from`
>   the pin before the move. It is written by `commitVersion` with `source: 'upgrade'` (§7.16),
>   so §7.7 and §7.8 hold unchanged and `upgrades.rollback` undoes it. Refused, with nothing
>   written: the same template (`same_template`, path `target`); a target that lacks an object
>   (`not_superset`, path `objects.<id>`); an open draft holding a changed entry that is no patch
>   entry and has its `base` on the pinned template (`invalid_base`, path `draft.objects.<id>`).

Why: a tenant on `crm` must be able to get the bundle without losing anything, and
`planUpgrade` cannot do it (it refuses a target of another template, `not_pinned`). The design's
sentence names only patch entries; a full override or a tombstone left on the old template id
would fail `stackIssues` (`invalid_base`, §4.2), and `moveTo` keeps a changed draft entry's
`base`, so such a draft is refused rather than left invalid.

The line for `docs/DECISIONS.md`, on one line in the file (the date and the sha256 are the ones
`pnpm contract:record` prints):

```text
- CONTRACT <date> | file: `docs/contracts/configuration.md` | sha256: <printed> | clause:
  configuration.md section "Deviations" (entry D39.1 appended at its end); no clause number
  moves | reason: part 39 F3 and R12 (docs/design/part-39.md section 6): a move of a tenant onto
  a superset template (`planMove`, `applyMove`, `tenants.moveTemplate`) written as an upgrade, so
  a CRM tenant can get the lead finding bundle and keep every object, override and record |
  review: autobuild/reports/TLFXS08.review.md
```

No other frozen file changes: the frozen tests of `packages/config/test/contract/` and
`packages/server-admin/test/contract/` stay as they are, and `planUpgrade`, `applyUpgrade` and
`commitVersion` keep their behaviour.

## Out of scope

The bundle, `composeTemplateDoc`, the CRM fields and the binding (TLFC). Moving tenants in bulk,
a move preview procedure and any screen (staff plan a move by reading the composed version's
change list; decision 5). Choosing the template in the self-serve signup. Moving onto a template
that is not a superset, or back from `crm_leadfinder` to `crm` other than by `upgrades.rollback`.

## Decisions taken by default

1. The composed folder is `templates/crm-leadfinder/` (folder names are free; the key
   `crm_leadfinder` follows `KEY_PATTERN`), id `0190f200-0000-7000-8000-000000000002`. Bundle
   paths in `compose` are relative to `templates/`. No chains, and no `objects/` beside
   `compose`, so a composed document always equals base plus bundles.
2. `planMove` rewrites every entry's `base.layer` naming the old template, not only patch entries
   as the design's D39.1 says: other overrides and tombstones would otherwise fail `stackIssues`.
   The Deviations wording says so.
3. An open draft holding a changed full override or tombstone of the old template refuses the move
   (`invalid_base` at `draft.objects.<id>`): `moveTo` keeps such an entry's `base`, and changing
   `moveTo` would change §7.7. Patch entries of the draft are rebased by `moveTo` as in any
   upgrade, so the design's "an open draft is rebased (§7.7)" holds for them.
4. A move is `source: 'upgrade'`, so `upgrades.rollback` undoes it and the version list shows it
   as an upgrade. No `note`.
5. No preview procedure for a move (`upgrades.plan` refuses a `crm` tenant for the composed
   template, `not_pinned`): a move only adds what the composed version has beyond the tenant's
   `crm` version, it answers its change list (`items`), and `upgrades.rollback` undoes it. A
   preview procedure comes with the screen (row 2 below).
6. A signup that staff created with `crm_leadfinder` and whose provision died before its first
   configuration version is resumed by `resumeProvision` without the key (the signup row does not
   keep it) and gets `crm`; staff then move it. Recorded in `docs/RUNBOOK.md`.
7. `failed` of `upgrade.ts` is exported for `applyMove`; nothing else of `upgrade.ts` changes.
8. The design's acceptance path `packages/server/test/provision` does not exist; provisioning tests
   are in `packages/server/test/signup/`.
9. `gate.test.ts` gets `tenants.moveTemplate` appended to its list of procedures with a handler (an
   addition the new handler needs, not a weakened test).

## Screens for later

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TLFX | TLFXS11 | Create tenant (staff, `apps/admin`): choose the template (CRM or CRM with lead finding) | `tenants.create` (`templateKey`), `templates.list` |
| TLFX | TLFXS11 | Tenant page (staff): "Move to CRM with lead finding", showing what the move adds and the refusals, with undo | `tenants.moveTemplate`, `upgrades.rollback` |

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFXS01 | Composed template folder | build | `templates/crm-leadfinder/template.json`; `compose` in `readTemplate`. Proven by `pnpm test packages/config/test/templates packages/config/test/format/field-options.test.ts` | opus, medium | opus, medium | Q39.193 |
| TLFXS02 | Seeded and checked | build | `packages/config/test/templates/composed-template.test.ts`. Proven by the test and `pnpm seed:templates` run twice (the second publishes nothing) | sonnet, high | opus, medium | Q39.194 |
| TLFXS03 | Provisioning with a template key | build | `templateKey` in `ProvisionOptions`; `packages/server/test/signup/provision-template.test.ts`. Proven by `pnpm test packages/server/test/signup` | opus, medium | opus, medium | Q39.195 |
| TLFXS04 | `tenants.create` takes `templateKey` | build | Contract input; `tenantsCreate`; `packages/server-admin/test/tenants/create-template.test.ts`. Proven by `pnpm test packages/server-admin/test/tenants` | opus, medium | opus, medium | Q39.196 |
| TLFXS05 | `planMove` | build | `packages/config/src/move.ts`, export, two issue codes; `packages/config/test/move.test.ts`. Proven by `pnpm test packages/config` | opus, high | opus, medium | Q39.197 |
| TLFXS06 | `applyMove` | build | `packages/server-admin/src/config/move.ts`, export; `failed` exported; `packages/server-admin/test/tenants/move.test.ts`. Proven by the test | opus, high | opus, medium | Q39.198 |
| TLFXS07 | `tenants.moveTemplate` | build | Contract entry, handler, index line, `gate.test.ts` line; cases in `move.test.ts`. Proven by `pnpm test packages/server-admin/test/tenants packages/server-admin/test/gate packages/server-admin/test/coverage.test.ts` | opus, medium | opus, high, independent (permissions: a staff procedure; Fable owed) | Q39.199 |
| TLFXS08 | The Deviations entry | build | The entry D39.1 in `docs/contracts/configuration.md`; `tools/contract-frozen.json` from `pnpm contract:record`; the line in `docs/DECISIONS.md`. Proven by `pnpm check`, then `node tools/checks/frozen.mjs --reviewed` after the review | opus, medium | opus, high, independent (frozen contract; the report lists `docs/contracts/configuration.md` by full path; Fable owed) | Q39.200 |
| TLFXS09 | The CRM upgrade path | build | `packages/server-admin/test/upgrades/composed-upgrade.test.ts`; repairs. Proven by `pnpm test packages/server-admin/test/upgrades` | opus, high | opus, medium | Q39.201 |
| TLFXS10 | Hardening | harden | `packages/server-admin/test/tenants/move-isolation.test.ts` with the cases of Q39.202; repairs. Proven by the test, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, medium | Q39.202 |
| TLFXS11 | Screens recorded | docs | The two rows above into `autobuild/UI_DEFERRED.md`. Proven by `pnpm verify` | sonnet, low | — | Q39.203 |
| TLFXS12 | Independent review | review | An agent on `opus` at `high` that saw none of the work: the configuration contract and its Deviations entry, `planMove` against §3.3, §4.2, §7.7, §7.8, §10.1 to §10.5, `applyMove`'s refusals and that nothing is written on one, the draft rule, provisioning with a key (no tenant written for an unknown key), rollback of a move; findings into `autobuild/FINDINGS.md`; a line in `autobuild/FABLE_OWED.md`. Proven by `node tools/checks/findings.mjs --closed TLFXS12` | opus, high | — | Q39.193 to Q39.202 |
| TLFXS13 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; `pnpm test packages/config packages/server-admin packages/server/test/signup`; `pnpm seed:templates` twice; `node tools/checks/frozen.mjs --reviewed`; `git diff --stat origin/main -- e2e` empty; per-file test durations within 15 s | opus, medium | opus, medium | all |
| TLFXS14 | Documents | docs | Added lines of Q39.204 in `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/HUMAN_TODO.md`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | Q39.204 |

Order: TLFXS01, then TLFXS02; TLFXS03 and TLFXS05 after TLFXS01, beside each other; TLFXS04
after TLFXS03; TLFXS06 after TLFXS05; TLFXS07 after TLFXS04 and TLFXS06; TLFXS08 after TLFXS06;
TLFXS09 after TLFXS02 and TLFXS07; TLFXS10 to TLFXS14 last, in that order. Independent reviews:
`opus` at `high`, an agent that did not see the work, a line in `autobuild/FABLE_OWED.md`; no
step runs on `fable`. Files this track changes outside its own: `docs/contracts/configuration.md`
(the appended entry only), `tools/contract-frozen.json` (rebuilt by `pnpm contract:record`),
`docs/DECISIONS.md` (one line), `tools/seed/templates.mjs`, `packages/server/src/provision.ts`,
`packages/server-admin/src/procedures/tenants.ts`, `packages/server-admin/src/procedures/index.ts`,
`packages/server-admin/src/config/index.ts`, `packages/server-admin/src/config/upgrade.ts` (one
`export`), `packages/api-contract-admin/src/contract.ts`, `packages/config/src/index.ts`,
`packages/config/src/contract.ts` (two codes), `packages/server-admin/test/gate/gate.test.ts`
(one line), and the shared files `autobuild/UI_DEFERRED.md`, `docs/HOWTO.md`,
`docs/RUNBOOK.md`, `docs/HUMAN_TODO.md`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`.
