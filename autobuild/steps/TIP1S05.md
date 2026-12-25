# TIP1S05 · The check of a pack, alone

## Outcome

`checkPack` answers every problem of a pack at once, each with its path and a stable code, and never throws, whatever it is given. (Q48.104)

## Read

- packages/industry-packs/src: types.ts, lists.ts, condition.ts, testing.ts (TIP1S01); words/define.ts (`wordFormFault`, S02; `hasControlSign`, S03); sections/issues.ts (`sectionIssues`),
  define.ts, helpers.ts, address.ts (S03); pattern.ts (S04)
- packages/country-packs/src/validate.ts lines 215 to 340: `plainIssues`, the walk that makes a plain copy (the model for the first stage)
- autobuild/SPEC.md: Q48.104, Q48.109 and the appendix from `checkPack` to the end of "What it refuses"

**What every step of this track must know.** `packages/industry-packs` (`@erp/industry-packs`) holds industry packs: data that gives a company its industry's words, classes and fields.
Nothing uses it yet. It is **pure**: no Node built-in, no input or output, no clock, no randomness; it may import `zod` and nothing else (not even another package of the workspace). Its
source loads in plain `node` (type stripping): no `enum`, no `namespace`, no parameter properties, no decorators; relative imports name the `.ts` file; JSON is imported with `with { type:
'json' }`; no `export *` in an `index.ts`. **Neutral words**: an industry's word (car, boat, tyre, workshop, dealer, bil, båt …) only in `packages/industry-packs/packs/` and
`packages/industry-packs/fixtures/`; in `src/` and in names of files, keys and types never. The check `no-crm-code` also refuses `deal`, `contact`, `company`, `companies` in `src/` as
identifier or in a string. **Two greps of the gate** over `packages/industry-packs/src`, comments included: none of `RegExp(`, `new RegExp`, `eval(`, `new Function`, `from 'node:`, `from
'@erp/` may stand anywhere in it (a regular expression is a literal of our own code). Every lookup by a key that a pack or a text brings goes through `Object.hasOwn` or a `Map`:
`constructor`, `toString` and `__proto__` are unknown keys like any other. No unit test asserts a time on the clock; where work must stay linear, count it or compare n with 4n with a wide
margin. No text, name or list is copied from a product. Money is in minor units with a currency. No tax rate is typed or guessed.

## Owns

- packages/industry-packs/src/check/{index,plain,shape,rules,versions}.ts, test/check.test.ts, test/check-refs.test.ts, test/check-any.test.ts; one export line each in src/index.ts and
  src/testing.ts; added in src/lists.ts: `RESERVED_PREFIXES` (exported from `index.ts` like the other lists) and `pathName`, `issues` in `PACK_LIMITS`, with test/lists.test.ts, which
  compares the limits literally and counts the exported lists; in src/sections/issues.ts only how a path is written and where the walk stops, with its cases in test/check.test.ts; DECISIONS
  lines

## Do not change

- What the steps before exported, except by adding; any file outside the package.

## Interfaces

```ts
checkPack(input: unknown, before?: IndustryPack, refs?: { modules: readonly ModuleRef[] }): PackIssue[]     // [] is good
packRefs(pack: IndustryPack): PackRefs                                                                       // from the pack itself, retired ones too
checkPackWith(known: { words: …; sections: … }, input, before?, refs?)   // the same with other words and sections: from testing.ts only
```

**Stages.** (1) **A plain copy under a budget**, each member read once through its descriptor, nesting at most 64. While it copies it counts nodes (`PACK_LIMITS.nodes`) and a lower bound of
the bytes of the JSON (UTF-8 bytes of texts and keys, one for every other value), and **stops at the first excess with the single answer `too_large` at `''`**; at the end the exact bytes are
compared with `PACK_LIMITS.bytes`. So an object that is named twice on each of 60 levels ends in bounded work and a huge text is never walked further. A function, symbol, accessor, cycle,
class instance or `NaN` is `not_plain_data` at its path; **an own member `__proto__` at any depth is `unknown_member` at its path** and is not copied (`z.record` would drop it without a
word); an array with holes is one `not_plain_data` at the array, found from its own keys and not by counting up to its length. After `PACK_LIMITS.firstIssues` issues the stage stops adding.
When this stage has an issue nothing else is judged. A proxy that throws is caught: `not_plain_data` at `''`. **`before` and `refs` go through the same copy**; each counts as not given only
when it is `undefined`; what is found there is said once each, at the path `@before` or `@refs` with the code of the stage (`not_plain_data`, `too_large`, `unknown_member`), and the pack is
then judged without it: an unreadable `before` never lets a pack pass as compared (a `before` that is plain data and no pack, `null` included, is `format` at `@before`: `versionIssues` says
it, step TIP1S06). `refs` whose `modules` is no list of well-formed `ModuleRef`s, `null` included, is `format` at `@refs`, and then nothing about roles and types is judged.
`conditionTooLong` is asked only with class keys that have the right form (it throws for others). The spec's "throws for no input" means: **it never throws, for any input**. (2) Form and
rules together. **Every issue at once** (up to the number below): a broken part hides no issue of another part, and a rule that reads a broken part says nothing about it. The answer is
frozen, each pair of path and code once, sorted by path and then code (plain comparison of texts). Paths are written `unit.classes[2].fields[0]`; a member that is no plain name `words["a
b"]`. In a path a member name longer than 64 characters is cut to its first 64 and `…`. Stage 2 and 3 together stop adding after 1,000 issues, in the fixed order of the walk, so that the
answer stays the same. Both limits stand in `PACK_LIMITS` (`pathName: 64`, `issues: 1000`), and a test gives a key of 500,000 characters over 50,000 addresses, once at the root and once in
the section `suppliers`: without the limits each path repeats the key and the process runs out of memory. So `sectionIssues` writes its paths through the same function and stops after the
same number itself; a path is cut when it is made, never afterwards. (3) With `before` (anything but `undefined`): `versionIssues(pack, before)` of `src/check/versions.ts`. Make that file
now with the signature, a comment and the answer `[]`; step TIP1S06 writes it.

**The rules** (code: when, path):

| Code | When |
| --- | --- |
| `unknown_member`, `missing_member`, `format` | a member that is not of the type; one that is missing (at its own path); a value of another form: `format` not 1, `key` not `^[a-z][a-z0-9_]{0,29}$`, `prefix` not 2 to 5 letters a to z, or the first part of a column of the unit (`RESERVED_PREFIXES`, added to `src/lists.ts`: `legal, model, first, asked, state, days, in, for, sale, sold, usage, on, cost`), so that no key of a pack can be the key of a neutral field, a cost included; `playbook` not `^[a-z][a-z0-9-]{0,39}$` or null, `group` and option ids not `^[a-z][a-z0-9_]{0,39}$`; a field's `on` and the key of a role set not `^[a-z][a-z0-9_]{0,39}$`; a role not `<module>.<role>` with both parts of that form and `<module>` either `crm` or one of `MODULE_KEYS` (so `example.com` is no role); `id` no lower-case UUID, `order` not finite, a text empty or too long (names 100, description 300, `ai.about` 600, a term 40 with at most 20 per language), or one with a control character or a direction mark of `wordFormFault` in it (`hasControlSign`; only `ai.about` and `description` may have line breaks), a language key not `^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$`, `measureUnit` not `km`/`mi` for distance, `h` for hours, 1 to 20 characters for count, null for null; `options` missing or empty for a choice or given for another type; `unitOf` on a type that is no number; `states.forbidden` not two different states |
| `missing_language` | no `en` or no `sv` in a name, description, label, state word or `unitOf`; no `en` or `sv` for a word the pack gives, or one of the five forms missing in them (at the form). Other languages may leave forms out. `ai.about` needs only `en` |
| `word_too_long`, `placeholder_in_word`, `format` | by `wordFormFault`: a form over 40 characters; one that holds `$t(` or `{{` (both would be read again as a placeholder; `$t(words:unit.one)` holds the dotted name `unit.one` and is `address_not_allowed` at the same place too: both are said); one that is empty, has white space at an end, a line break, a control character or a direction mark |
| `address_not_allowed` | `looksLikeAddress` is true for **any text or record key anywhere in the pack**: words, names, descriptions, labels, `ai`, `measureUnit`, unknown members and sections too. Left out are only the `url` of an accepted `outsideLink` and values that have the closed form the format gives them (keys, ids, `playbook`, patterns, a role such as `crm.sales`). A value that breaks its form is not exempt and is looked at like any text (`example.com` as a role is `format` and `address_not_allowed`) |
| `unknown_word`, `unknown_section`, `unknown_module`, `unknown_icon`, `unknown_check` | a key nobody defined, `constructor` and `toString` among them (`Object.hasOwn`). **A module of `MODULE_KEYS` is never an issue**, given in `refs` or not |
| `key_prefix` | a key of a class, field, identifier or equipment that is not `<prefix>_` and at least one more character of `[a-z0-9_]`, 40 at most in all |
| `duplicate` | the same field id; the same key twice **within** the fields, within the classes, within the identifiers, within the equipment, within the role sets, or within the options of one field (a class and a field may share a key); a repeated entry in any list of keys; at the second place |
| `not_defined` | a class, field or identifier key that is named and not defined: `identifiers`, `fields`, `main` (must stand in the class's `identifiers`), `required` (must stand in its `fields`), a key with the pack's prefix in `publicFields` that is not in its `fields`; what a section's refs refuse |
| `not_public` | an entry of `publicFields` that is neither in `PUBLIC_UNIT_COLUMNS` nor one of the class's fields **whose `on` is `unit`**: so no pack can make a cost or a holder public. A key with the pack's prefix that is not in the class's `fields` is `not_defined` alone |
| `field_type` | a field type outside `PACK_FIELD_TYPES` (no reference, no user: a pack knows no data) |
| `state_not_hideable` | `hidden` names one of `FIXED_STATES` |
| `pattern` | `parsePattern` answers null |
| `too_large` | more than 200 classes, 400 fields, 60 fields in a class, 2,000 pieces of equipment (at the list); a field listed by so many classes that `conditionTooLong` (at the field) |
| from a section | `sectionIssues` with `packRefs`, path `sections.<key>` in front (`address_not_allowed`, `not_defined`, `unknown_member`, `format` …). The walk for addresses in a known section is `sectionIssues`' own; do not do it twice |

**With `refs`** (without them nothing about roles and types is judged): `unknown_role`: a role `<module>.<role>` whose module is among the given ones and has no such role. `unknown_type`: an
`on` that no given module has as a type, **only when every module of the pack's `modules` is given** (a module that is in the list of keys and not given is not judged yet). `not_extensible`:
a given module has the type and does not name it in `extensible`. A given module may have the key `crm` (the base); its types and roles count like the others. A field no class lists is no
issue: it is shown with every unit.

`z.strictObject` serves stage 2 (zod is a dependency, its issues map to the first three codes as in `sectionIssues`), with the rules above in code of our own that reads the copy with small
guards. Nothing here is a parser to search for.

**Tests.** `check.test.ts`: `samplePack()` gives `[]`; **every code of `PACK_ISSUE_CODES` that this step raises has at least one case** made by one change of the sample, compared with the
whole answer (`toEqual`), and a case that fails when a code of the list has no case (the seven codes of versions are named as TIP1S06's); two broken parts answer both; prefix `cost` with a
field `cost_total`; a field on `work_order` in `publicFields`; `example.com` as a role, a role of a module nobody defined, `on` and a role set's key without their form; U+202E in a class's
name and in `ai.about`, a line break in a name (in `ai.about` it is allowed); a class and a field that share a key (no issue); the order; limits at the limit and one over, the two of
`PACK_LIMITS` above among them. `lists.test.ts` gets a case: the first part of every key of `UNIT_FIELDS` with an underscore, when it has 2 to 5 letters, and `cost` stand in
`RESERVED_PREFIXES`. `check-refs.test.ts`: the three codes with `sampleModules()`, without refs, with a module missing, and `@refs` for `null`, for `modules` that is no list and for a
`ModuleRef` without its form. `check-any.test.ts`: fast-check `fc.anything()` with proxies that throw, revoked proxies, cycles, getters that throw, `Object.create(null)`, a `__proto__`
member, nesting of 10,000, 2 MB of text; an object named twice on each of 60 levels; an array of length 4,000,000,000 with one entry; a throwing and a revoked proxy as `before` and as
`refs`, a cycle in each; class keys without their form that list a field: an array comes back, never a throw; random single changes of the sample (a member removed, renamed, given another
JSON value) never throw; the input is never changed; twice the same answer.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- Print this step's own checks and repair until they pass; those that read your report or the log come last: `node -e "for(const c of
  require('./autobuild/plan.json').steps.find(s=>s.id==='TIP1S05').checks)console.log(c.cmd||c)"`
- **Full verify, last.** It takes 20 to 60 minutes in this container and the gate does not run it for this step; it reads your report line and the last line of this step's own log. In the
  background: `mkdir -p .tmp && rm -f .tmp/tip1s05-verify.log && nohup sh -c 'pnpm verify; echo "TIP1S05 verify exit $?"' > .tmp/tip1s05-verify.log 2>&1 &`, then wait with calls under ten
  minutes, repeated until the last line is there: `timeout 540 sh -c 'until tail -n 1 .tmp/tip1s05-verify.log | grep -q "^TIP1S05 verify exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when it is `TIP1S05 verify exit 0`, write `Verify: exit 0` on a line of its own in the report, and `Verify time: <seconds> s`. Never write that log by hand.
- **When it fails.** A failing test of this track: repair the code, then run it again. A failing test elsewhere: run its file alone. If it passes alone, **one second full run at most, never
  until green**; if it fails alone, or the second run fails too, report `STATUS: BLOCKED`. **One cause is known**: `packages/db/test/id/id.test.ts` sets the clock to the year 2103; a red
  only in a test that compares ids or their times, green alone, comes from it: record it with this cause and run once more (that is the second run). In every case the test's name, its error
  and both results stand under `For the chain session:` in the report as a finding with an id `TIP1-F05-1`, `-2` … (a test that fails now and then is a finding for the keeper). Never a skip,
  a retry, a raised limit or timeout, a loosened test or check.
- Under `autobuild/` write only `autobuild/reports/TIP1S05.md`. A line `Rule 14:` in it says what was searched and used (or "nothing generic, no search").
- Decisions go into `docs/DECISIONS.md` under `## Final build, track TIP1` at the end of that section, one line each, starting `- TIP1S05:`; also every choice no brief settles.
- Test titles named here are the text of the `it`, not of its `describe`; counts are minimums. `await fc.assert(...)` (the lint refuses it without `await`).
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks.

## Done when

- the three test files pass, nothing skipped, titles starting `code:` (57), `address anywhere:` (7), `refs:` (11), `never throws:` (14), `order:` (1), `limits:` (10), and `lists:` (5) in
  `lists.test.ts`
- `src/index.ts` exports `checkPack`, `packRefs` and `RESERVED_PREFIXES`; `src/testing.ts` exports `checkPackWith`; the browser bundle builds
- a test compares the counted work of the first stage for a pack and one four times as large, and never a time; the time of a pack at every limit stands in the report as `Check time:`
- docs/DECISIONS.md has a line for each choice the table leaves open and one for "never throws"
- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)

## Out of scope

- The comparison with the version before (TIP1S06); the 40 attempts (TIP1S11); messages for people: the codes are the interface.
