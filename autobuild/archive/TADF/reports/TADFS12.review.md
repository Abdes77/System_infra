# TADFS12 review: Manager account; the entry complete

No fault in the code of the four operations or the registry. The notes had gaps and one wrong sentence; TADF2 builds from them.

## Problems found

1. **Medium, fixed.** `src/notes.ts`, `createAccount` and `identityState`: nothing said that the user of our token may still need a task at
   a new account or a granted Page. Meta's guides on both assign it with `assigned_users`, and the page on system users says that such a
   user reaches only what it has a right to. No wire operation does it. TADF2 would have taken `granted` for "ready".
2. **Medium, fixed.** `identityState`: after `list_truncated` the note sent the caller to `listIdentities` without saying that a Page not
   found there proves nothing (that list holds only Pages where the user has a task).
3. **Low, fixed.** `findTargets`: the note said that a place the wire cannot name makes the answer an error. The code leaves out places
   of another type; only one of the four known types with an unusable id is an error.
4. **Low, fixed.** Missing in the notes: a video needs a picture too (`createAd` throws without it); 3944 should mean that we have the Page
   (`requestIdentity`); how to see that every result was refused, and that `parse` then still gives the refusals (`sendResults`).

Tests, all in `test/entry.test.ts`: seven rows for the points above, and "with every result refused the body is empty and parse needs no
real answer", which runs the code behind the last one.

`Plan changes needed:` in `autobuild/reports/TADFS12.md` has two lines more for TADFS16: the task for our user (binding), and what the
live check must show about it and about 3944.

Fixture corrections: none
Shared ground changed: none

## Checked without a finding

- **Permanent values.** `end_advertiser`, `media_agency` and `partner` are one constant; no member of the input or context reaches them.
- **`none` said wrongly.** Not with a list that goes on, an entry without a readable `page.id`, a foreign or missing business id, a list of
  another shape, or a Page id with a 0 in front. A list that is `null` counts as absent, as everywhere in the package; the wire cannot tell
  a list Meta left out for want of a right from an empty one. The note therefore says that `none` alone is no reason to ask again.
- `accountOf` gives the business id for the four built requests; a Page id of 18 digits sent as a bare number is compared exactly.
- **Billing.** As Q41.727 says. Text such as `Group:8001` is "other text": credit line without a group.
- **Notes against code and research:** the 34 European codes, currencies without decimals, 44 and 19 switches, languages, limits of the cap,
  250 results, `confirmed` against the fixtures. `wire` has no cast, the registry no `Partial`.
- Scope, secrets, copied files (none), frozen contract files (none changed).

## Commands, after the changes

- `pnpm test packages/ads-wire-meta`: 28 files, 1,769 tests passed
- `tadf-checks.mjs` `cases s12`, `open s12`, `fixtures all`, `kad14`, `package`, `drift TADFS12`, `scope TADFS12`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0
- No full `pnpm verify`: the common file rules it out for reviewers, and no code outside the package changed.
