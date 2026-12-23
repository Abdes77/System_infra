Reviewed on: fable

# TADCS06 review: which record means "won", and which role reads

Read: the brief, `binding.ts`, `role.ts`, what they call (`restrictStore`, `rolesOf`, `toSchemaView`, `buildServicePolicy`,
`buildAccessPolicy`, `grantsOf`, `principalOf`, `effectivePolicy`, permissions.md §3), the 16 attack cases of the step, both test
files and `support.ts`. The work is uncommitted, as it was.

## Problems found

### 1. `roleFits` accepted a role that the record store does not show a bound field to (medium; fixed)

`roleFits` looked at `hidden` of `buildServicePolicy([role])`: the fields the role itself marks hidden. The record store does more
(permissions.md §3.10): it applies `effectivePolicy(policy, schema)` and also hides every computed field that reads something the
role does not see (a hidden input, a type it may not read, at any depth). So a role passed "sees every bound field" (Q41.1704)
while its store left the bound field out of every row.

Shown on the CRM template with what a tenant can add: a computed money field of the sale type
(`ROUND(amount * probability / 100)`) bound as the value, and a role without grants, listed first, that reads the three types
and hides `probability`. Before the fix `roleFits` answered `{ ok: true }` and `roleFor` took that role, although the template's
own role sees the value: every result of that tenant would have left without its value, and nothing would have said why.
The direction is "sees less", not a leak: the reader never got more than the role's store gives.

Changed: `roleFits` and `roleFor` judge `effectivePolicy(buildServicePolicy([role]), toSchemaView(config))`, the policy as the
run's store applies it. The signatures of section 5 are unchanged (the record types come from the same `config`); `roleFor` reads
them once for all its roles.

Tests added in `role.test.ts`:
- "refuses a role that does not see an input of the computed value, and takes the next": `role_cannot_read` for that role, the
  template's role fits, `roleFor` passes over the first one, and still takes it for a binding without that value.
- "judges a computed value as the store of that role shows it": a real tenant, a sale written by the system, read through
  `resultReader` over a store built as `principalOf` builds it; what `roleFits` says of each of the two roles is what its store
  does. Both fail without the fix (checked by taking it out once).

## What was tried and held

The question: a record or field the configuration gives to no role without grants, or a type that was not bound.

- **A grant that slips by.** `holdsGrant` refuses every key of `GRANT_KEYS`, `customize` and what it implies, and any own value
  of `grants` that is not `false` (an unknown key, `null`, a list). Nothing of a role body but `grants` and `rules` reaches a
  policy (`rolesOf`).
- **A condition that does not look like one.** A rule with `when` (also one on `user.id`, which the service policy turns into
  "never"), a `when` that does not parse, `when: null`, `via`, an empty or malformed `via`: none of them ends as
  `{ allow: true }` without `when` and `via`, which is the only form `roleFits` takes. A type without a rule, and an id that is
  only inherited (`Object.hasOwn`), read as not allowed.
- **Hidden fields.** Each bound field and both fields of the lead shape are looked up in the hidden fields of all three types;
  with the fix these are the store's own. A mark under the rule of another type refuses too.
- **Another type.** `restrictStore` checks the type id before the store is asked and passes the checked value on; the reader is
  a frozen object without a prototype holding `get`, `getMany`, `history` only, the lister `list` for the sale type alone. The
  refusal names neither type nor record.
- **The same role, a different judgment.** `principalOf` builds the role's store from `rolesOf` and `buildServicePolicy` of the
  published configuration, the same two calls `roleFits` makes.
- **A type no owner would call a sale.** Tried against `findSale`: a second type with `won` (also one whose own way is a tie), two
  choice fields, two money fields (a computed one counts), references in a loop (also through a field of many references), two
  references to one type, three references, a sale that refers to its own type, `multiChoice`, a type that is not live, a
  reference without a target. Each is a tie with a code, or is passed over as Q41.1703 and the frozen cases shape-2 and shape-5
  say. No type is known by key or name.
- **A stale binding.** `bindingFits` is false for each deleted or retyped field, each deleted type, a removed option, a changed
  target, a person type on a way that has none, other lead fields than the lead shape names.

Tests: they assert results, not calls; the attack cases are run as written (`resultAttack('<id>')`), none was changed. No frozen
file changed. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row. No screen.

## For later steps (nothing changed for these)

- `resultReader` trusts the binding it is given: with a stray `personTypeId` on a way other than `person` it would open that
  type. `bindingFits` refuses such a binding, so TADCS09c and 09d call `bindingFits` and `roleFits` on the same published
  configuration before they build a reader (the builder's report says the same).
- What the shape rule of Q41.1703 cannot know stays with staff (Q41.1726), by the spec and the frozen cases: a type with `won`
  whose persons hang on a field of many references is passed over, so another type with `won` and a way is taken alone; a
  reference to a type with an e-mail field counts before an e-mail field of the sale itself, whoever that type describes.

## Checks run (after the last change)

| Command | Result |
|---|---|
| `node autobuild/steps/tadc-checks.mjs free` | exit 0, `tadc-checks free: ok` |
| `node autobuild/steps/tadc-checks.mjs tests packages/server/test/advertising/results/binding.test.ts packages/server/test/advertising/results/role.test.ts` | exit 0, 86 tests passed |
| `node autobuild/steps/tadc-checks.mjs attacks TADCS06` | exit 0, 86 tests passed, `tadc-checks attacks: ok` |
| `node autobuild/steps/tadc-checks.mjs scope TADCS06` | exit 0, `tadc-checks scope: ok` |
| `node tools/verify.mjs --only typecheck` | exit 0 |
| `node tools/verify.mjs --only lint` | exit 0 |
| `node tools/verify.mjs --only check` | exit 0 |

The full `pnpm verify` was not run: it is the track session's (TADC-common section 1).

Changed after the full run:
- `packages/server/src/advertising/results/role.ts`
- `packages/server/test/advertising/results/role.test.ts`

Lines for docs/DECISIONS.md:

- TADCS06: `roleFits` and `roleFor` judge the role's policy as the record store applies it (`effectivePolicy` over the published record types, permissions.md §3.10), not the role's own list of hidden fields: a role that does not see an input of a computed bound field does not see that field, answers `role_cannot_read`, and the next role is taken.
