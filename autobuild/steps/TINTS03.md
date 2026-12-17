# TINTS03 · Mapping: JSON field mappings, transforms and the hidden-field check

## Outcome

`packages/server/src/integrations/mapping.ts` turns a record into the fields a vendor object
receives, and says which mappings a rule may hold (`autobuild/SPEC.md` Q37.72). Pure code: no
database, no network. A mapping is JSON, never code.

- `MappingEntry { source: string; target: string; transform?: Transform; country?: string }`.
  `source` is a custom field id of the rule's type or a system name of records.md §2.5 (`id`,
  `ownerId`, `createdBy`, `updatedBy`, `createdAt`, `updatedAt`, `version`); `target` a vendor
  field name (`^[A-Za-z_][A-Za-z0-9_.]{0,99}$`); `Transform` one of `text`, `email`,
  `phone_e164`, `number`, `boolean`, `money`, `date`, `dateTime`, `first_name`, `last_name`;
  `country` (ISO 3166 alpha-2) only with `phone_e164`.
- `parseMapping(json)` (zod): at most 50 entries, each target once, unknown members refused;
  throws a `MappingError` with issues `{ path, code }`.
- `mappingIssues({ type, adapter, object, mapping, hidden })` where `type` is the rule's
  `RecordTypeDef`, `adapter` and `object` from TINTS02, `hidden(typeId, fieldId)` the predicate
  of `hiddenFor` (`packages/server/src/workflows/publish-check.ts`): issues `unknown_field` (a
  source that is not a field or system name of the type, **or is hidden**: the same code, as
  `docs/contracts/permissions.md` §3.5 answers a hidden field), `unknown_target` (not a field of
  the object and not matching its `customTargets`; a target `<prefix>.<field>` of an object with
  a `parent` is checked against the parent object instead), `transform_mismatch` (a transform
  that does not fit the source's field type, for example `money` on a text field),
  `missing_required` (a required field of the object, or of its parent, that no entry maps).
- `applyMapping(type, row, mapping) → { fields: PushPayload, skipped: string[] }` over a
  `RecordRow` as the record store returns it (values keyed by field id, system values): a
  missing or empty value leaves the target out (a vendor field is never blanked by a value we do
  not know; a field the store left out as hidden is therefore never sent); the first entry for a
  target wins; text capped at 10,000 characters; transforms: `phone_e164` with
  `normalizePhoneKey` of `packages/server/src/address-keys.ts` (TINTS02), and for a number
  without `+` and a `country`, `parsePhoneNumberFromString(text, country)` of `libphonenumber-js`
  (already a dependency of `@erp/server`); `email` with `normalizeEmailKey`; `money` (`{ amount,
  currency }` in minor units, records.md §2.1) to a number in major units with `currencyDigits`
  of `@erp/records/formula` and `fromMinor` of `@erp/formula/eval` (as
  `packages/server/src/workflows/plans.ts` and `print/load.ts` use them; `@erp/money` is not a
  dependency of the server); `date` → `YYYY-MM-DD`, `dateTime` → ISO UTC; `number`, `boolean`,
  `text` as the source's `transformValue`; `first_name` / `last_name` from the source's
  `splitName`.
- `payloadHash(fields)` = `definitionHash(fields)` of `packages/server/src/workflows/runs.ts`
  (SHA-256 hex over `canonicalJson`, 64 characters, the journal's `payload_hash` length; imported,
  not re-written; TINTS09 skips a push that changes nothing).

Conditions are **not** checked here: TINTS10 validates them with the record store's own expression
checker (`evaluate` of `@erp/records/expr` over the visible type), so there is no second
condition checker (`publish-check.ts` already exports a different `conditionIssues`).

## Port (source: clone as in TINTS02, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`)

- Copy and adapt from `packages/integrations/src/mapping.ts`: `valueAt` (own properties only),
  `asText`, `transformValue`, `applyFieldMapping` (its rules above), `MAX_FIELD_LENGTH`; from
  `payload.ts`: `splitName`. `THIRD_PARTY.md` rows for both, in TINTS02's row format.
- Drop, because main has it or the ERP has no such data: `MAPPING_SOURCES` and
  `isMappingSource` (sources are the type's own fields), `toE164`, `sameEmail`, `samePhone`,
  `payload.ts`'s `stable` and `payloadFingerprint` (`definitionHash`), and `reportNote`, `transcriptNote`,
  `textToHtml`, `leadTitle`, `findPostalCode` (the lead report of customer-support).
- Write at the end of `docs/DECISIONS.md` (one line each):
  `- TINTS03: reuse existing libphonenumber-js and the moved normalizers instead of port of the source's toE164`,
  `- TINTS03: reuse existing definitionHash of workflows/runs.ts (sha256 over canonicalJson) instead of port of the source's payloadFingerprint`,
  `- TINTS03: reuse existing record store field ids and system names instead of port of the source's MAPPING_SOURCES catalogue`,
  `- TINTS03: reuse existing currencyDigits of @erp/records/formula and fromMinor of @erp/formula/eval instead of port of a money conversion`,
  and one plain line that the notes of `payload.ts` are not ported (no lead report in ERP records).

## Rules for this step

- Reuse before port (builder rule 15): import the helpers named above; never copy them. A
  duplicate of existing code is a MUST finding for the reviewer. Builder rule 14 (existing code
  first). No `eval`, no `new Function`; a mapping never names code. No UI (rule 16). Quote the
  wall time of your `pnpm verify` run in the report.

## Read

- `docs/contracts/records.md` §2.1, §2.5 (read only)
- `packages/server/src/workflows/publish-check.ts` lines 60–100 (`hiddenFor`)
- `packages/server/src/integrations/{adapter,common}.ts`, `packages/server/src/address-keys.ts` (TINTS02)
- `packages/server/src/workflows/plans.ts` lines 1–30 and around `currencyDigits` (line 424); `workflows/runs.ts` `definitionHash` (line ~199)
- the source's `packages/integrations/src/mapping.ts`, `payload.ts`

## Owns

- `packages/server/src/integrations/mapping.ts`; `packages/server/test/integrations/mapping.test.ts`
- `THIRD_PARTY.md`, `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; `packages/records/**`, `packages/formula/**`, `packages/workflow/**`,
  `packages/server/src/workflows/**`;
  `packages/server/src/integrations/{adapter,common,registry}.ts`; `e2e/**`.

## Interfaces

- Provides `MappingEntry`, `parseMapping`, `mappingIssues`, `applyMapping`, `payloadHash` to
  TINTS05 (adapter tests), TINTS08 (planning), TINTS09 (delivery), TINTS10 and TINTS11.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/integrations/mapping.test.ts` passes, with cases for: each
  transform (phone with and without `+`, with a `country`; an invalid phone left out; money in a
  currency with 0, 2 and 3 digits; date and dateTime in UTC; names split), empty values left
  out, first entry wins, text capped, every issue code, a hidden source refused exactly like an
  unknown one, prefixed targets checked against the parent object
- `pnpm check:no-eval` and `pnpm check:licences` exit 0

## Out of scope

- Conditions (TINTS10); who the hidden predicate is built for (the saver and the rule's role:
  TINTS10; the role at delivery: TINTS08, TINTS09). Vendor field lists (TINTS05 to TINTS07).

## For the reviewer

Check the transforms against records.md's stored forms, the hidden-equals-unknown rule, that no
helper is a copy of existing code (a MUST), no `eval`. Always write
`autobuild/reports/TINTS03.review.md`, even with no findings.
