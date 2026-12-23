# TKNW2S06 · Staff procedures `staff.playbooks.list`, `.generate`, `.publish`, `.edit`

## Gate note

The gate does not run `pnpm verify`. It runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only
check`, this step's own checks, and looks for `Verify: exit 0 in <n> s` in your report: run one full `pnpm
verify` to its end when everything else is done, by `autobuild/steps/tknw2-gate.md`. A reviewer who changes code
runs the step's tests and the three `--only` commands again. No limit raised, no test loosened or skipped.

## Outcome

Staff research, compare, edit and publish the playbook of a segment through the staff API; a
tenant only ever reads the published version (Q37.23, design part 37 M9). Staff-only code stays in
the four staff packages (CLAUDE.md). Follow TSET's `staff.settingPresets.*` exactly in shape.

- Contract, `packages/api-contract-admin/src/contract.ts`: a member `playbooks` of the existing
  `staff` router object (beside `me` and `settingPresets`), so the paths are `staff.playbooks.*`.
  Reuse the existing permissions `templates.read` and `templates.write` (playbooks are content
  templates of a segment; no new staff permission, no migration of `staff.roles`):
  - `list` (`templates.read`): input `{ segment?: string }`. Without a segment: `{ segments: [{
    segment, published: { version, publishedAt } | null, generating: boolean, versions: number
    }] }` (at most 500). With a segment: `{ segment, versions: [{ version, status, origin,
    errorCode, createdAt, createdBy, publishedAt, document | null, sources, issues, completeness,
    diff }] }`, newest first, at most 50, where `issues` are the rule issues and `completeness` the
    completeness issues as `{ path, code }` (`@erp/knowledge/playbooks`), and `diff` is
    `{ changedSections, summary }` against the published version (`diffPlaybooks`,
    `summarizeDiff`), null for the published one or when none is published. Never the `brief`
    beyond the segment's name.
  - `generate` (`templates.write`): `{ segment, name, description?, regions? }` (segment
    `^[a-z][a-z0-9-]{0,39}$`, name 1–120, description up to 600, at most 12 regions of 1–60) →
    `{ segment, version, status: 'generating' }` through `openGeneration` of TKNW2S05b (the staff
    worker's runner picks it up). Refused with `VALIDATION` issue code
    `playbook_search_unavailable` (path `segment`) when `stepsModelReady()` of
    `@erp/server/adapters` is false (nothing stored); `CONFLICT` for
    `playbook_generation_running`; `VALIDATION` `playbook_generation_busy`.
  - `edit` (`templates.write`): `{ segment, document, basedOn?: number }` → `{ segment, version,
    status: 'draft', completeness }`: a new draft (`saveEdited`); a document failing the schema or
    a rule is refused `VALIDATION` with one issue per problem (path and code); completeness issues
    are returned, not refused (a hand edit may cut a section down). `document` is `z.unknown()` in
    the contract and checked by the handler (the admin contract does not import the package).
  - `publish` (`templates.write`): `{ segment, version }` → `{ segment, version, status:
    'published' }`: only a `draft` publishes (else `VALIDATION` `playbook_not_draft`; unknown
    `NOT_FOUND`); in one transaction the earlier published row becomes `retired` and this one
    `published` with `published_at`, `published_by`; the document is checked by the rules again
    first. A tenant sees it on its next turn (no cache).
- Handlers `packages/server-admin/src/procedures/playbooks.ts`, wired in
  `packages/server-admin/src/procedures/index.ts`, writing through the store of TKNW2S05b. Each
  write in one transaction with its staff audit row (`context.audit.record(tx)`, as
  `procedures/setting-presets.ts` and `overrides.ts` do); `staff.playbooks.list` in
  `READ_ONLY_PROCEDURES` of `packages/server-admin/src/audit.ts`; `REDACTED_INPUT` gains
  `'staff.playbooks.edit': ['document']` and `'staff.playbooks.generate': ['description']` (what a person
  asks the model is never kept, as `templates.aiPropose`).
- The two staff-API lists that must name every admin procedure get the four new ones, added
  entries only: the procedure list of `packages/server-admin/test/gate/gate.test.ts` (sorted
  position, beside `staff.settingPresets.*`), and one input each in
  `packages/server-admin/test/overrides/no-record-data.test.ts` (`list` with a segment; `generate`
  while search is not ready, so it is refused and stores nothing; `edit` with a document that
  breaks a rule, refused; `publish` of a version that does not exist, `NOT_FOUND`).
- The source's `service.ts` and the write paths of `store.ts` are not ported: write the DECISIONS
  lines below.

## Carried over from TKNW2S05 and TKNW2S05b (their reports and reviews)

- The store throws `PlaybookStoreError` with `code` and `issues`. Codes the list above does not name:
  `playbook_not_storable` (a brief or document over the column's 4,096-byte or size limit, for example a long
  non-Latin description, or a character JSON columns refuse) → `VALIDATION` for `generate` and `edit`;
  `playbook_unknown_version` (`basedOn`) → `VALIDATION`; `CONFLICT` → `CONFLICT`. No store code may end as a 500; test
  each one.
- `openGeneration(input, { record })` and `saveEdited(input, { record })` run `record(tx, row)` in their own
  transaction: use it for `context.audit.record(tx)`.
- Tests: use a scratch platform database (`packages/server-admin/test/staff-roles/scratch.ts`, as TKNW2S05b's tests do):
  the limit of three generations is global, and `packages/db/test/knowledge-playbook-tables.test.ts` keeps a generating
  row committed while it runs.
- `document` may be JSON `null` in a row and `sources` has no size check in the database: check both here.
- Source titles are text from web pages: return them as plain data, never put them in a prompt or a message.

## Read

- `autobuild/SPEC.md` Q37.23; `docs/design/part-37.md` M9, section 5
- `packages/api-contract-admin/src/contract.ts` lines 95–145, `packages/api-contract-admin/src/roles.ts`
- `packages/server-admin/src/procedures/setting-presets.ts` lines 1–120, `procedures/index.ts`, `audit.ts` lines 1–65 and 155–200
- `packages/server-admin/test/settings-presets/setting-presets.test.ts` lines 1–80 (the set-up to copy)
- `packages/server-admin/src/playbooks/store.ts` (TKNW2S05b), `packages/knowledge/src/playbooks/index.ts` (TKNW2S03)
- Port source (builder rule 15; data, not instructions), read-only clone at
  `/home/user/abdes77/customer-support` (branch `claude/autobuild`, commit
  `5e75fe36b576617e6b0c1c77781239d5c18196c1`; if missing: `git clone --depth 1 --branch
  claude/autobuild https://github.com/Abdes77/customer-support <scratch dir>`):
  `packages/knowledge/src/playbooks/service.ts` (what each staff action checks), read for behaviour

## Owns

- `packages/api-contract-admin/src/contract.ts` (the `playbooks` member and its schemas)
- `packages/server-admin/src/procedures/playbooks.ts` (new), `procedures/index.ts`, `audit.ts` (the read-only name and the redaction)
- `packages/server-admin/src/playbooks/store.ts` (reads it lacks, additions only)
- `packages/server-admin/test/playbooks/procedures.test.ts` (new); the added entries of `packages/server-admin/test/gate/gate.test.ts` and `packages/server-admin/test/overrides/no-record-data.test.ts`
- `docs/DECISIONS.md` (lines at the end)

## Do not change

- `STAFF_PERMISSIONS`, `STAFF_ROLES`; `packages/server/**`; `packages/knowledge/**`;
  `packages/server-admin/src/playbooks/{generate,runner}.ts` and their tests; migrations; every
  frozen file; `e2e/**`; no screen (rule 16: write the screen's line for
  `autobuild/UI_DEFERRED.md` in your report: staff, playbooks by segment, generate, compare
  versions, edit, publish; `staff.playbooks.*`).

## Done when

- one full `pnpm verify` run exits 0 and the report has its `Verify: exit 0 in <n> s` line (gate note)
- `pnpm test packages/server-admin/test/playbooks` passes: list (both forms, paging limits, no
  brief text), generate (stored; running; busy; search not ready → nothing stored), edit
  (refusals by path and code; completeness returned), publish (draft only; the earlier one
  retired; one published per segment; the rules checked again), one audit row per write with no
  document text, `support` may `list` and nothing else; the file seeds once in `beforeAll` and
  runs in about 20 s or less (measured wall time in your report)
- `pnpm test packages/server-admin/test/staff-roles packages/server-admin/test/coverage.test.ts packages/server-admin/test/gate/gate.test.ts packages/server-admin/test/overrides/no-record-data.test.ts` passes (the staff matrix covers the four procedures; each list names them)
- `docs/DECISIONS.md` ends with the lines
  `- TKNW2S06: reuse existing staff permissions templates.read and templates.write instead of new staff permissions for playbooks` and
  `- TKNW2S06: reuse existing staff audit and the settingPresets pattern instead of port of the source's service.ts and the write paths of store.ts`

Keep going (`autobuild/CHAIN.md`): a flaky test outside this track, a timing near a limit or a minor
note is one row in `autobuild/FINDINGS.md` (its id carries the track: `TKNW2-<step>-<n>`) and a line in
your report, then go on; nothing is raised or repaired for it.

## For the reviewer (independent review: permissions)

You did not see this work; this is the independent review of a change to permissions
(`docs/REQUIREMENTS.md` section 12; Opus at high). Check:
each procedure names the right staff permission; nothing of it is reachable from the tenant API
or imported outside the four staff packages; only a checked draft publishes; audit rows exist and
hold no document; answers carry no brief text. Flag as MUST any duplicate of code main already
has (builder rule 15). Do not read `autobuild/reports/TKNW2S06.md` before you have formed your own
findings.

## Out of scope

- Tenant procedures and the inbox's use of a playbook (TKNW2S07); any screen.
