# TADF2S01b · [free] Cases first: attacks, errors, `fields`

## Outcome

Three frozen files: how somebody could reach another tenant's things through each request, what happens after each error of
Meta, and which `fields` each request may ask for. TADF2S02c, S04c, S13 and S15a run them.

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1509 Q41.1510 Q41.1544 Q41.1551 Q41.1552 Q41.1553 Q41.1554`
- `packages/ads-wire-meta/src/registry.ts`, `src/errors.ts` lines 1 to 120, `test/account-of.test.ts` lines 1 to 60
- every use of `fields` in the wire: `grep -n "fields" packages/ads-wire-meta/src/*.ts`
- `packages/server/test/advertising/platforms/meta/cases/order.ts`, if it exists (the style of the reader)

## Owns

- `PT/cases/attacks.json`, `PT/cases/errors.json`, `PT/fields.json`
- `PT/cases/attacks.ts`, `PT/cases/errors.ts`
- `PT/cases/attacks.test.ts`, `PT/cases/errors.test.ts`, `PT/cases/fields.test.ts`

## Interfaces

- `attacks.json`: `{ "cases": [{ id, requirement, operation, attack, given, wrong, expect }] }`. `operation`: one of the 27, the
  4 of the manager (`manager.<name>`), or the extras `readDsaDefaults`, `setDsaDefaults`, `readPageInstagram`,
  `createPageInstagram`, `createAdOnInstagram`. `attack`: `account_in_input`, `account_in_request`, `account_in_answer`,
  `foreign_object`, `foreign_page`, `foreign_place`, `foreign_picture`, `foreign_video`, `foreign_form`,
  `foreign_dataset`, `foreign_lead`, `list_with_foreign`, `id_left_out`, `wrong_page_token`, `no_page_token`,
  `foreign_names`. `wrong`: which id stands where, in words. `expect`: `nothing_sent` or `nothing_stored`. `under`:
  `one_manager` or `one_sign_in`.
- `errors.json`: `{ "cases": [{ code, class, operation, origin, given, leaves }] }`, one row at least for each number of the tables
  `NAMED`, `TRANSIENT` and `LAST` of `src/errors.ts` (ranges: first, last and one between), written as the wire writes it
  (`<code>/<subcode>`), and `person: { who, need, then } | null` by the table of Q41.1553, 4. `leaves`: the state the core
  leaves behind, in the words of Q41.1510 and Q41.1553.
- `fields.json`: `{ "<operation>": null | "<fields>" | { "<kind or level>": "<fields>" } }` for all 36, copied from the wire's
  code for the 31 and from Q41.1544 for the extras.

**Settled**

- The wire writes a refusal with its subcode: `10/2018...`, `200/1870...`. So "10, 200 to 299" in the table of Q41.1553, 4 is
  the number **before** the slash, and the long numbers (3858079 and so on) count wherever they stand, before or after it.
  There are rows for `10`, `10/<n>`, `200`, `299/<n>`, `100/3858079`, `3858079`, and a near miss of each (`100/200`,
  `2000`): these give null.
- The Page operations are the three of `PAGE_TOKEN_OPERATIONS` and `listLeads`.
- An own refusal (`dsa_name_missing` and the others of the table) has a row too, with `class` `invalid`.

## Done when

- `attacks.test.ts`: each of the 36 has the three `account_in_*` cases, or an entry in a list `NO_ACCOUNT` with the reason (it names
  only an object: then it has `foreign_object`); each kind of attack appears; ids are unique; each case of `expect`
  `nothing_stored` names what is not stored
- `errors.test.ts`: every number of the wire's tables appears. The test reads the numbers from the text of `src/errors.ts` by path, so
  that a new number there fails it
- `fields.test.ts`: the keys are the 36 names; no value names `access_token`, `appsecret_proof` or a list of accounts,
  businesses or users; braces only in `ad` of the object reads (`creative{object_story_spec}`) and in `identityState`
- `node autobuild/steps/tadf2-checks.mjs tests` with the three test files (full paths) passes
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S01b` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Not clear in the spec:`

## Out of scope

- Running an attack (S13) or an error (S15a); comparing `fields.json` with what the wire builds (S02c).

## Review

By an agent that did not see the work: name five attacks yourself first; is each there? Then compare the class and code of twenty
error rows with `src/errors.ts` by hand.
