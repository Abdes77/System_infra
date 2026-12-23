# TADCS06 · Which record means "won", and which role reads

- Mark: **free**: it uses only what `main` had on 23 December 2026, and leaves it green alone (section 2). It may be built
  beside one of TADCS04a, 04b, 05a, 09b, 10a; they own no file in common but `docs/DECISIONS.md` (from a worktree your lines
  stand in the report).
- Requirements: Q41.1703, Q41.1704. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1703 Q41.1704`

## Outcome

From a tenant's published configuration alone it can be said which record type is a sale, which option means good and which won,
how the person is found, and which role may read them; a store cut to exactly that comes out.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 2 3 5.binding` (of
  `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1703, Q41.1704
- `packages/server/src/binding/by-keys.ts` (`publishedSchema`, `restrictStore`)
- `packages/server/src/workflows/principal.ts` (`publishedConfig`, `principalOf`, `RunFailure`)
- `packages/permissions/src/service.ts` lines 95 to 112 (`buildServicePolicy`), `packages/permissions/src/policy.ts` lines 270
  to 292 (`grantsOf`), `packages/records/src/contract.ts` lines 190 to 263
- `templates/crm/objects/deal.json`, `contact.json`, `company.json`, `lead.json`, `roles.json`;
  `packages/server/test/schedule/support.ts`

## Owns

- `packages/server/src/advertising/results/binding.ts`
- `packages/server/src/advertising/results/role.ts`
- `templates/crm/ads/results.json`
- `packages/server/test/advertising/results/binding.test.ts`
- `packages/server/test/advertising/results/role.test.ts`
- `packages/server/test/advertising/results/support.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- The signatures of section 5. The lead type is an **input** (`LeadShape`); TADI's binding gives it later (TADCS09c). Pure on a
  loaded configuration, but for the store wrappers.
- `findSale`: the one live type with (1) a `choice` field that has an option with the id `won`, (2) a way to the person, the
  first that fits: `self` (it is the lead type), `lead` (a reference to it), `person` (a reference to a type with a field of
  type `email`), `own` (an e-mail field of its own), (3) at most one `money` field. **Two references of the way `person`**: the
  type that itself refers to the other one is taken. Every other tie (two types, two such choice fields, two money fields, two
  references without that sign, two e-mail fields of the person type): `ok: false` with a code, nothing is guessed. No name or
  key of a type stands in the code.
- `qualified`: from the same field, the option with the id `qualified` and those between it and `won` in the field's order,
  without `lost`; none of that id, or it stands after `won`: null.
- `bindingFits`: every stored id exists, is live and has its type; the reference still targets the bound type; the options
  exist. A renamed label or key changes nothing.
- `roleFits`: the role is live; `grantsOf` holds none, `customize` included (`role_too_wide`); `read` of the sale, person and
  lead types is allowed without `when` and without `via` in the policy of `buildServicePolicy([role])`; no bound field is
  hidden. `roleFor` takes the first fitting one in the order of the published configuration. Both are asked before every run.
- `resultReader`: over `restrictStore` with these types, an object with `get`, `getMany` and `history` only; `resultLister`
  gives `list` for the sale type alone. No write method is reachable, not even through a prototype.
- `templates/crm/ads/results.json` holds what the rule must find in the CRM template (type and field keys, options, way, role
  key); only the test reads it, never the server. TADI adds `leads.json` beside it.

## Done when

- on the CRM template: type, stage, `won`, `qualified` with `proposal` and `negotiation`, amount, the person by the reference
  that refers to the other type, and the role equal `results.json`; no file of `templates/crm/objects/` changed
- `binding.test.ts`: each way; each tie; a type without `won`; `qualified` after `won`; a reference loop; stale after a deleted
  field, a removed option, a changed target; a renamed key is not stale
- `role.test.ts`: with a grant; with `customize`; `read` with `when`, with `via`; a hidden bound field; a role that is gone; two
  that fit; none; the reader refuses a fourth type, and a wrapped store counts no other method
- these pass: `node autobuild/steps/tadc-checks.mjs free`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/binding.test.ts packages/server/test/advertising/results/role.test.ts`, `node
  autobuild/steps/tadc-checks.mjs attacks TADCS06`, `node autobuild/steps/tadc-checks.mjs scope TADCS06`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, **in the main checkout only** (section
  1; not below `/home/user/wt/`), `node autobuild/steps/tadc-checks.mjs save TADCS06` ends with exit 0 (the full `pnpm verify`)
  and the report has its line `Verify: exit 0 in <s> s`; the report also has `Rule 14:`, `Provides:`, `Deviations:`

## Out of scope

- Storing the binding, alarms, `setBinding` (TADCS09d, 14b).

## Review

By an agent that did not see the work, **on Fable at high effort** (section 6; on Opus with its line in
`autobuild/FABLE_OWED.md` when usage is short). You get the question, the files and the attack cases, not the whole diff. The
report starts with `Reviewed on: fable` (or `opus`).

The question: can this read a record or field that the tenant's own configuration gives to no role without grants, or a type it
was not bound to? Files: `binding.ts`, `role.ts`, and what they call. Build a role that passes `roleFits` and yet shows the
reader something no such role may see; and a configuration that makes the rule choose a type no owner would call a sale.

Do not run the full `pnpm verify` (section 1).
