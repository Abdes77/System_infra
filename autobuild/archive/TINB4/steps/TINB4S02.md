# TINB4S02 · The lead binding (`bindLeads`) and the qualification settings schema

## Outcome

The inbox knows where an assessment goes on the tenant's lead type, and what qualifies a lead,
as stored data with fixed shapes (`autobuild/SPEC.md` QINB.62, QINB.64; `docs/design/part-36.md` D15):

- `packages/server/src/inbox/leads/binding.ts`:
  - `LEAD_ASSESSMENT_KEYS`: assessment key → the field type its lead field must have: `name` text,
    `email` email, `phone` phone, `address` text, `service` text, `urgency` choice, `budget` money,
    `score` number, `qualified` boolean, `reasons` longText, `missing` longText, `assessedAt`
    dateTime, `mergedInto` reference to the bound lead type; and the status field: choice.
    Required in a map: `score`, `qualified`, `assessedAt`, `mergedInto` and `statusField`; every
    other key may be left out of a map (then it is never written). Record that rule as a
    `- TINB4S02:` line in `docs/DECISIONS.md`.
  - `leadMapSchema` (zod) for the map of `templates/crm/inbox/lead-map.json` (TINB4S01): `{ fields:
    { <assessment key>: <field key> }, statusField, qualifiedValue, notAFitValue, mergedValue,
    closedValues }`, unknown keys refused, every string bounded.
  - `resolveLeadBinding(map, schema, inbox)`: looks the field keys up on the inbox's bound lead type
    (`inbox.lead.typeId` of `readBinding`, never a type found by another key), checks each field's
    type (a reference must target that lead type) and that each status value is an option of the
    status field. Issues name the key: `inbox_not_bound`, `inbox_leads_field_missing`,
    `inbox_leads_field_type`, `inbox_leads_value_missing`, `inbox_leads_map_invalid`.
  - `bindLeads(db, actor, schema, map)`: refused with `ValidationError` (each issue `{ path: <key>,
    code }`, nothing written) when there are issues; otherwise one `commitChange` (audit action and
    topic `inbox.settings.bindLeads`, ids only, no values) that stores `{ typeId, fields: { <key>:
    <field id> }, statusFieldId, values: { qualified, notAFit, merged, closed: [...] } }` (option
    ids) in `tenant.inbox_settings.lead_binding` and bumps `tenant.inbox_settings.version`.
  - `readLeadBinding(db, schema?)`: `{ binding, stored, issues }` like `readBinding`: null when none
    is stored; stale (`inbox_leads_binding_stale` per key) when a stored id no longer fits the
    published schema or the lead type is no longer the inbox's bound one.
- `packages/server/src/inbox/leads/settings.ts`: one zod schema `inboxLeadSettingsSchema` / type
  `InboxLeadSettings` for `tenant.inbox_settings.leads`, ported from the source's
  `packages/settings/src/registry/qualification.ts` and `scoring.ts` (camelCase keys, the source's
  defaults, bounds and choices; labels and help text not ported), limited to the spec's facts:
  `requiredFacts` (subset of `name`, `phone`, `email`, `address`, `service`, `urgency`, `budget`;
  `phone` or `email` may be one requirement "a way to reach them" as the source's contact
  criterion does), `services` (offered services with labels as language maps, and the action for a
  service not offered: `lower_score`, `contact_later`, `disqualify`), `serviceArea` (`mode` `none`,
  `postal_codes` or `radius`; `postalCodes` at most 2,000; states and places as the source has them (the state
  codes from the US country pack, see "Reuse and port");
  `radius` `{ center, km }`; the out-of-area action; the source's `service-area.ts` reads these),
  `budgetFloor` (`{ amountMinor, currency }` or null, and its action), `currency` (the ISO code a
  budget the customer states is read in when no `budgetFloor` names one; default `USD`, the
  source's market; TINB4S05 drops a budget in any other currency), `weights` (per fact 0 to 100, the source's scoring weights),
  `qualifyingScore` (0 to 100, the source's band that books a meeting), and the source's urgency
  scale mapped to `low`, `normal`, `high`, `emergency`. No dead setting: each key is read by the
  rules of TINB4S05 (they read the source's `values["qualification.*"]` and `values["scoring.*"]`;
  `grep -n 'values\["' packages/leads/src/assess/*.ts` in the source lists them); a source key with
  no fact of the spec (decision role, property type, custom criteria, photos) is left out with one
  `docs/DECISIONS.md` line. Exports: `parseLeadSettings(value)` (defaults filled; `ValidationError`
  with paths; refuses more than `LEAD_SETTINGS_MAX_BYTES = 16_384` of canonical JSON),
  `readLeadSettings(db)` (never throws for a bad stored value: the defaults and the issues),
  `LEAD_SETTINGS_MAX_BYTES`. The version is `tenant.inbox_settings.version`, shared with the
  bindings and the AI settings (TINB3S08's rule). The zod parts `money`, `currency`, `text` and
  `stringList` of `packages/server/src/inbox/ai/settings.ts` are exported there (unchanged) and
  imported here, not written again. The file's header names its source (repository, branch,
  commit, paths), as TINB3's ported files do.
- Feature key `inbox.ai.leads` (starts off) in `packages/config/src/features.ts`, right after
  `inbox.ai.reply` (line 266), and the same place in the title and the list of the "feature keys"
  case of `packages/api-contract/test/contract.test.ts` (lines 200-270).

## Read

- `autobuild/steps/TINB4-common.md` (all of it: the gate, the full verify, ids)
- `autobuild/SPEC.md` QINB.62, QINB.64; `docs/design/part-36.md` D2, D15
- `packages/server/src/binding/by-keys.ts`, `packages/server/src/inbox/binding.ts`, `packages/server/test/inbox/binding.test.ts`
- `packages/server/src/inbox/ai/settings.ts` (the pattern: one zod schema, `parse`/`read`, size, version); `packages/server/test/inbox/ai/settings.test.ts`
- `templates/crm/inbox/lead-map.json`, `templates/crm/objects/lead.json`; `docs/HOWTO.md` "Add a feature key"
- Source: `packages/settings/src/registry/qualification.ts`, `scoring.ts`; `packages/leads/src/assess/criteria.ts`, `service-area.ts` (which keys they read)

## Owns

- `packages/server/src/inbox/leads/binding.ts`, `settings.ts` (new); `packages/server/test/inbox/leads/binding.test.ts`, `settings.test.ts` (new)
- `packages/server/src/binding/by-keys.ts` (a minimal extension only, such as the column the binding is stored in, if you reuse it); `packages/server/src/inbox/ai/settings.ts` (the four `export` words only)
- `packages/server/package.json` and `pnpm-lock.yaml` (the one dependency `@erp/country-packs`)
- `packages/config/src/features.ts`, `packages/api-contract/test/contract.test.ts` (the feature list); `THIRD_PARTY.md`, `docs/DECISIONS.md` (lines at the end)

## Do not change

- The tests of TINB4S01; `packages/server/test/inbox/binding.test.ts` and
  `packages/server/test/inbox/ai/**` keep passing as they are; every frozen file; `e2e/**`.

## Interfaces

- Consumes `readBinding`, `publishedSchema` (`inbox/binding.ts`), the columns of TINB4S01.
- Provides `LEAD_ASSESSMENT_KEYS`, `LeadBinding`, `resolveLeadBinding`, `bindLeads`,
  `readLeadBinding`, `InboxLeadSettings`, `parseLeadSettings`, `readLeadSettings` to TINB4S04 to
  TINB4S08, and `US_STATES` (code → English name) to TINB4S05. The procedures are TINB4S08's.

## Reuse and port (builder rules 14 and 15)

- Reuse before port (rule 15): extend `binding/by-keys.ts` (shared by the inbox and the schedule)
  where it fits instead of a second resolver, and follow `inbox/ai/settings.ts`; do not port the
  source's registry DSL (`defineCategory`, `setting`, `f.*`), and do not move the settings onto
  TSET's registry (`docs/design/part-37.md` M6: the inbox keeps its jsonb columns). Source,
  read-only: `/tmp/claude-0/s/147739543740/scratchpad/cs-src` at commit
  `5e75fe36b576617e6b0c1c77781239d5c18196c1`; if gone, `gh api 'repos/Abdes77/customer-support/contents/<path>?ref=5e75fe36b576617e6b0c1c77781239d5c18196c1' --jq .content | base64 -d`.
  `settings.ts` gets a `THIRD_PARTY.md` row (file, `https://github.com/Abdes77/customer-support`
  branch `claude/autobuild` and paths, that commit, licence "owner's own code", changes). Rename
  `contact` to `customer` (`pnpm check:no-crm-code`).
- The US states: main has them since T14U (merged 22 December 2026) in the country pack, checked
  equal to the source's `US_STATE_CODES` (`packages/settings/src/fields.ts`) and `STATE_NAMES`
  (`service-area.ts`) plus Puerto Rico. Port neither list: `US_STATES` in `leads/settings.ts` is
  built once from `packFor('US')` of `@erp/country-packs` (`pack.tax.regions`, each `{ code, name }`);
  the server may import that package (`.dependency-cruiser.cjs`), it is only missing from
  `packages/server/package.json` (`"workspace:*"`, then `pnpm install`).
- Lines at the end of `docs/DECISIONS.md`: `- TINB4 (22 December 2026), TINB4S02: reuse existing US
  state list of @erp/country-packs (packs/us/tax.json regions, T14U) instead of port of the source's
  US_STATE_CODES and STATE_NAMES: ...`, `- TINB4 (18 December 2026), TINB4S02: reuse existing
  binding by keys (packages/server/src/binding/by-keys.ts, inbox/binding.ts) instead of port of the
  source's lead mapping: ...` and `- TINB4 (18 December 2026), TINB4S02: reuse existing TINB3
  settings pattern and its zod parts (inbox/ai/settings.ts money, currency, text, stringList;
  inbox_settings.version) instead of port of the source's settings registry (defineCategory,
  setting, f.*): ...`.
- Rule 14 does not apply (platform code). The reviewer treats any duplicate of main's code as a MUST.

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line); in it
  `packages/server/test/inbox/leads/binding.test.ts` passes: the CRM
  template's lead map (read as a file by the test) binds on the published CRM schema; refused with
  the key for a missing field, a field of another type, a reference to another type, a status
  value that is no option, an invalid map, an unbound inbox; nothing written on a refusal; the
  version bumps once; the audit row holds ids only; a field removed after binding makes
  `readLeadBinding` stale
- in the same run `packages/server/test/inbox/leads/settings.test.ts` passes: defaults of `{}`,
  each section's bounds, a bad currency and an unknown state code refused, 16,385 bytes refused, `readLeadSettings` on a bad
  stored value answers the defaults with issues; and TINB's binding test, TINB3's AI settings test
  and `packages/api-contract/test/contract.test.ts` still pass
- the two new test files take at most 20 s together in that run
- `pnpm check:no-crm-code` passes

## Out of scope

- The procedures (TINB4S08); the rules that read the settings (TINB4S05); no screen (rule 16).

## For the reviewer

Check: the lead binding can only point at the inbox's bound lead type of the same tenant; no
second copy of `by-keys.ts`, of the AI settings pattern, of its zod parts or of the US states (a MUST); every string and list bounded;
no dead setting; the feature key starts off.
