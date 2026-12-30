# TIP1S05 · The check of a pack, alone

## Outcome

`checkPack` answers every problem of a pack at once, each with its path and a stable code, and never throws, whatever it is given. (Q48.104)

## Read

- packages/industry-packs/src: types.ts, lists.ts, condition.ts, testing.ts (TIP1S01); words/define.ts (`wordFormFault`, S02; `hasControlSign`, S16); sections/issues.ts, helpers.ts,
  address.ts, define.ts, src/path.ts (S03) and the lines `- TIP1S03:` of docs/DECISIONS.md; pattern.ts (S04)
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
  compares the limits literally and counts the exported lists (17 today, 18 with `RESERVED_PREFIXES`); in src/path.ts (TIP1S03) only the cut of long names, in src/sections/issues.ts and
  src/sections/helpers.ts only what "What TIP1S03 already does" names and where the walk stops, with the cases in test/check.test.ts (the tests of TIP1S03 stay as they are); DECISIONS lines

## Do not change

- What the steps before exported, except by adding; any file outside the package.

## Interfaces

```ts
checkPack(input: unknown, before?: IndustryPack, refs?: { modules: readonly ModuleRef[] }): PackIssue[]     // [] is good
packRefs(pack: IndustryPack): PackRefs   // from the pack itself, retired ones too; languages: the keys of name; read with guards: an entry without a key that is a text is left out, an on or type that is no text is ''
checkPackWith(known: { words: Readonly<Record<string, WordDefinition>>; sections: Readonly<Record<string, Section>> }, input, before?, refs?)
                                         // from testing.ts only; known stands instead of WORDS and SECTIONS, it is not added to them
```

**What TIP1S03 already does: use it, write no second one.** Export from its file what is not exported there; nothing of it goes into src/index.ts, and no answer of a section changes but by
the two limits below.

- `looksLikeAddress` alone says what reads as an address, its exceptions and known gaps included (docs/DECISIONS.md). Neither the code nor a comment here says that rule a second time.
- `issues.ts`: `sectionIssues` (a known section whole: every code, its addresses, each issue once, `detail` for a code of another package, `format` at `''` when a schema throws);
  `translated` (an issue of zod in our codes, `missing_member` when nothing stands there); `addressIssues` (the walk over all texts and record keys; its question which member is left out is
  made general, so that the values of closed form can be named); `once`.
- `helpers.ts`: `refuse` and `laterTwins` (the later ones of equal entries); `LANGUAGE_TAG`; `linkName`, which is already a language map of names (the tag, a text that is not blank, 100 code
  points, no control sign, `missing_language` for `en` and `sv` at their own keys beside other faults). Make it one function that is told the length, the languages asked for and whether line
  breaks are allowed.

**Stage 1: a plain copy under a budget.** Each member is read once through its descriptor. While it copies it counts nodes (`PACK_LIMITS.nodes`) and a lower bound of the bytes of the JSON
(UTF-8 bytes of texts and keys, one for every other value), and **stops at the first excess with the single answer `too_large` at `''`**; at the end the exact bytes are compared with
`PACK_LIMITS.bytes`.

- What JSON cannot hold is `not_plain_data` at its path: a function, symbol, bigint, `undefined` (also as the value of a member), a number that is not finite, an accessor, a member that is
  not enumerable (but `length` of a list), a cycle, an object (no list) whose prototype is neither `Object.prototype` nor null; a member whose key is a symbol, or a member of a list that is
  no entry, or a list with holes, at the object or list itself, once (holes are found from its own keys, not by counting up to its length). An object or list on the 65th level
  (`PACK_LIMITS.nesting`; the pack is level 1) is `not_plain_data` at its path and is not entered.
- An object that cannot be read (a proxy that throws or is revoked) is `not_plain_data` at its own path, which is `''` only for the pack itself, beside what else is found.
- **An own member `__proto__` at any depth is `unknown_member` at its path** and is not copied (`z.record` would drop it without a word).
- The first 100 different pairs (`PACK_LIMITS.firstIssues`) in the order of the walk stay (depth first, own keys in their order); the walk goes on counting and can still end in `too_large`
  alone. When the pack's own copy has an issue, nothing else is judged, and `before` and `refs` are not looked at.
- **`before` and `refs` go through the same copy**; each counts as not given only when it is `undefined`. What is found there is said at `@before` or `@refs` alone, each code once, and the
  pack is then judged without it: an unreadable `before` never lets a pack pass as compared. A `before` that is plain data and no pack, `null` included, is `format` at `@before`
  (`versionIssues` says it, step TIP1S06). `refs` whose `modules` is no list of well-formed `ModuleRef`s, `null` included, is `format` at `@refs`, and then nothing about roles and types is
  judged (well formed: `key` a text, `types` an object of texts, `extensible` an object of objects with `class` a text or null, `roles` a list of texts; further members are passed over).

**Stage 2: form and rules together**, every issue at once: a broken part hides no issue of another part, and a rule that reads a broken part says nothing about it (`conditionTooLong` throws
for a class key without its form: it is asked only with good ones). **`checkPack` never throws, for any input.** The answer is frozen, each issue once (path, code and `detail`, as `once` of
`issues.ts` compares: two codes of another package at one place are both said), sorted by path, then code, then `detail`, none before any (plain comparison of texts).

**Paths** are written by `memberPath` and `joinPath` of `src/path.ts`: `unit.classes[2].fields[0]`, `words["a b"]`. There a member name longer than 64 characters (`length`) is cut to its
first 64 and `…` before it is written, so it always stands in brackets. Stage 2 and 3 together stop after 1,000 different issues (compared in the same way), those at `@before` and `@refs`
among them, and `sectionIssues` stops after the same number itself (today it gathers all and takes the doubles out at the end). Which 1,000 of more stay is not promised, only that the same
input gives the same answer; tests with more ask for the number and for twice the same answer. Both limits stand in `PACK_LIMITS` (`pathName: 64`, `issues: 1000`); a test gives a key of
500,000 characters over 50,000 addresses, once at the root and once in the section `suppliers`.

**Stage 3**, with `before` (anything but `undefined`): `versionIssues(pack, before)` of `src/check/versions.ts`. Make that file now with the signature, a comment and the answer `[]`; step
TIP1S06 writes it.

**The rules** (the paths stand below the table):

| Code | When |
| --- | --- |
| `unknown_member`, `missing_member`, `format` | a member that is not of the type; one that is missing; a value of another form: `format` not 1, `key` not `^[a-z][a-z0-9_]{0,29}$`, `prefix` not 2 to 5 letters a to z, or the first part of a column of the unit (`RESERVED_PREFIXES`, added to `src/lists.ts`: `legal, model, first, asked, state, days, in, for, sale, sold, usage, on, cost`), so that no key of a pack can be the key of a neutral field, a cost included; `playbook` not `^[a-z][a-z0-9-]{0,39}$` or null, `group` and option ids not `^[a-z][a-z0-9_]{0,39}$`; a field's `on` and the key of a role set not `^[a-z][a-z0-9_]{0,39}$`; a role not `<module>.<role>` with both parts of that form and `<module>` either `crm` or one of `MODULE_KEYS` (so `example.com` is no role); `id` no lower-case UUID, `order` no number, a text that is empty, only white space, or too long, counted by code points (names, labels, state words and `unitOf` 100, description 300, `ai.about` 600, a term 40 with at most 20 per language), or one with a control character, a direction mark or a lone surrogate in it (`hasControlSign`; for `ai.about` and `description` it is asked with U+000A and U+000D taken out, no other sign is allowed there), a language key not `^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$`, `measureUnit` not `km`/`mi` for distance, `h` for hours, 1 to 20 characters for count, null for null; `options` that do not fit the type; `unitOf` not null on a type other than `number`; `states.forbidden` not two different states |
| `missing_language` | no `en` or no `sv` in a name, description, label, state word or `unitOf`; no `en` or `sv` for a word the pack gives, or one of the five forms missing in them. Other languages may leave forms out. `ai.about` needs only `en` |
| `word_too_long`, `placeholder_in_word`, `format` | by `wordFormFault`, **which is asked only with a string** (it throws for `42`, null and `['a']`; such a form is `format` by our own guard): a form over 40 characters, or whose form with a capital first letter is (`ß` and 39 letters); one that holds `$t(` or `{{` (both would be read again as a placeholder; `$t(words:unit.one)` holds the dotted name `unit.one` and is `address_not_allowed` at the same place too: both are said); one that is empty or shows nothing (U+200B alone), has white space at an end, a line break, a control character, a direction mark or a lone surrogate |
| `address_not_allowed` | `looksLikeAddress` is true for **any text or record key anywhere in the pack**: words, names, descriptions, labels, `ai`, `measureUnit`, unknown members and sections too. Left out are only what `sectionIssues` leaves out inside a known section (the good `url` of an `outsideLink`; in an unknown section or member a link is an address) and values that have the closed form the format gives them (keys, ids, `playbook`, patterns, a role such as `crm.sales`). A value that breaks its form is not exempt and is looked at like any text (`example.com` as a role is `format` and `address_not_allowed`), and so is a text that stands where the format has no such value (`crm.sales` in `roles` of a field) |
| `unknown_word`, `unknown_section`, `unknown_module`, `unknown_icon`, `unknown_check` | a key nobody defined, `constructor` and `toString` among them (`Object.hasOwn`). **A module of `MODULE_KEYS` is never an issue**, given in `refs` or not. `check` absent or `null` is good: the identifier has no check digit |
| `key_prefix` | a key of a class, field, identifier or equipment that is not `<prefix>_` and at least one more character of `[a-z0-9_]`, 40 at most in all |
| `duplicate` | the same field id; the same key twice **within** the fields, within the classes, within the identifiers, within the equipment, within the role sets, or within the options of one field (a class and a field may share a key); a repeated entry in any list of keys, or the same pair twice in `forbidden` |
| `not_defined` | a class, field or identifier key that is named and not defined: `identifiers`, `fields`, `main` (must stand in the class's `identifiers`), `required` (must stand in its `fields`), a key with the pack's prefix in `publicFields` that is not in its `fields`; what a section's refs refuse. A key counts as defined when it stands as a text in the `key` of an entry of its list, whatever else is said about that entry (with `unit` null the lists of classes and identifiers are empty). When the list is no list, or one of its entries has no `key` that is a text, nothing is `not_defined` because of that list, and the `not_defined` of `sectionIssues` is left out too. `main` and `required` are compared only with the class's own list, and when that is no list of texts not at all. An entry of `publicFields` that stands in the class's `fields` but is defined nowhere is not said again (neither `not_defined` nor `not_public`). A class may list a field of another type in `fields`; that alone is no issue |
| `not_public` | an entry of `publicFields` that is neither in `PUBLIC_UNIT_COLUMNS` nor one of the class's fields **whose `on` is `unit`**: so no pack can make a cost or a holder public |
| `field_type` | a field type outside `PACK_FIELD_TYPES` (no reference, no user: a pack knows no data) |
| `state_not_hideable` | `hidden` names one of `FIXED_STATES` |
| `pattern` | `parsePattern` answers null |
| `too_large` | more than 200 classes, 400 fields, 60 fields in a class, 2,000 pieces of equipment; a field listed by so many classes that `conditionTooLong` |
| from a section | `sectionIssues` with `packRefs`, each path joined to `sections.<key>` by `joinPath` (`address_not_allowed`, `not_defined`, `unknown_member`, `missing_member`, `missing_language`, `duplicate`, `format`, this one also with a `detail`). The walk for addresses in a known section is `sectionIssues`' own; do not do it twice |

**Where an issue stands**: at the value that is judged, never at the object around it; for the key of a record at that member. A missing member at its own path. A missing language at its own
key (`name.sv`; `words.unit.sv`, one issue, its forms are not named besides), one issue for each of `en` and `sv`; a missing form at the form. `key_prefix` at the `key`; `duplicate` at the
second and each later `key`, `id` or list entry (`unit.classes[1].key`, `fields[1].id`, `modules[2]`), of a pair in `forbidden` at the later pair. Too many of something at the list,
`conditionTooLong` at `fields[i]`. A state nobody defined is `unknown_member` in `states.words` and `format` at the entry in `hidden` and `forbidden` (`unit.states.forbidden[0][1]`); two
equal states, or an entry that is no pair, is `format` at `unit.states.forbidden[0]`. Too many terms: `format` at `ai.avoid.en`. `options` missing for a choice is `missing_member`, empty or
given for another type `format`, each at `fields[i].options`. `unknown_role` at the role, `unknown_type` and `not_extensible` at `fields[i].on`.

**One value, one judgement** (`address_not_allowed` and `duplicate` may stand beside it). A value of the wrong JSON type is `format` alone, and no other rule reads it or what is below it. A
text outside a closed list has the code of that list alone, `format` where the list has none (a state, a measure); a key without its form is `key_prefix` alone. Below an unknown word,
section or member only addresses are judged. When `type` has an issue, `options` and `unitOf` are not judged; when `measure` has one, `measureUnit` is not. When `prefix` has an issue (a
reserved one too), no key is `key_prefix`, and no key counts as one "with the pack's prefix": such an entry of `publicFields` is `not_public` when it is neither a public column nor in the
class's `fields`.

**With `refs`** (without them nothing about roles and types is judged): `unknown_role`: a role `<module>.<role>` whose module is among the given ones and has no such role. `unknown_type`: an
`on` that no given module has as a type, **only when every module of the pack's `modules` is given** (a module that is in the list of keys and not given is not judged yet). `not_extensible`:
the first given module that has the type does not name it in `extensible` (as in TIP1S07). A given module may have the key `crm` (the base); its types and roles count like the others. A
field no class lists is no issue: it is shown with every unit.

`z.strictObject` serves stage 2 (zod is a dependency, its issues become our codes by `translated`), with the rules above in code of our own that reads the copy with small guards.

**Tests.** `check.test.ts`: `samplePack()` gives `[]`; **every code of `PACK_ISSUE_CODES` that this step raises has at least one case** made by one change of the sample, compared with the
whole answer (`toEqual`), and a case that fails when a code of the list has no case (the seven codes of versions are named as TIP1S06's); `where:` each sentence of "Where an issue stands"
and of the row `not_defined`, `once:` each of "One value, one judgement", among them the prefix `cost` (`format` at `prefix` alone) and **five faults at once** in the sample with the whole
answer (`name.sv` gone, `fields[0]` gone, `options` of the choice gone, the second class with the key of the first, `$t(words:unit.one)` as `words.unit.sv.many`); `check: null` (no issue); a
field on `work_order` in `publicFields`; `example.com` as a role, a role of a module nobody defined, `on` and a role set's key without their form; U+202E in a class's name and in `ai.about`,
a line break in a name (in `ai.about` it is allowed); a class and a field that share a key (no issue); `form:` a word's form of `ß` and 39 letters (`word_too_long`), one of U+200B alone and
one of U+3164 alone (`format`), one with a lone surrogate (`format`), the forms `42`, null and a list (`format` at the form each, never a throw), and a lone surrogate in a class's name, in
an option's label and in `ai.about` (`format` each); the order; each limit at the limit and one over. `lists.test.ts` gets a case: the first part of every key of `UNIT_FIELDS` with an
underscore, when it has 2 to 5 letters, and `cost` stand in `RESERVED_PREFIXES`. `check-refs.test.ts`: the three codes with `sampleModules()`, without refs, with a module missing, and
`@refs` for `null`, for `modules` that is no list and for a `ModuleRef` without its form. `check-any.test.ts`: fast-check `fc.anything()` with proxies that throw, revoked proxies, cycles,
getters that throw, `Object.create(null)`, nesting of 10,000, 2 MB of text; an object named twice on each of 60 levels; an array of length 4,000,000,000 with one entry; `plain:` each kind of
value stage 1 refuses (`__proto__` too), at its whole path, the 64th and 65th level, a proxy inside the pack beside another fault, 101 faults; a throwing and a revoked proxy as `before` and
as `refs`, a cycle in each; class keys without their form that list a field: an array comes back, never a throw; random single changes of the sample (a member removed, renamed, given another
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
  until green**; if it fails alone, or the second run fails too, report `STATUS: BLOCKED`. **No known cause excuses a red**: `main`, merged before TIP1S05, has repaired the clock of
  `packages/db/test/id/id.test.ts`, so a red in a test that compares ids is a finding like any other. In every case the test's name, its error and both results stand under `For the chain
  session:` in the report as a finding with an id `TIP1-F05-1`, `-2` … (a test that fails now and then is a finding for the keeper). Never a skip, a retry, a raised limit or timeout, a
  loosened test or check.
- Under `autobuild/` write only `autobuild/reports/TIP1S05.md`. A line `Rule 14:` in it says what was searched and used (or "nothing generic, no search").
- Decisions go into `docs/DECISIONS.md` under `## Final build, track TIP1` at the end of that section, one line each, starting `- TIP1S05:`; also every choice no brief settles.
- Test titles named here are the text of the `it`, not of its `describe`; counts are minimums. `await fc.assert(...)` (the lint refuses it without `await`).
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks.

## Done when

- the three test files pass, nothing skipped, titles starting `code:` (57), `form:` (5), `where:` (12), `once:` (8), `plain:` (12), `address anywhere:` (7), `refs:` (11), `never throws:`
  (14), `order:` (1), `limits:` (10), and `lists:` (5) in `lists.test.ts`
- `src/index.ts` exports `checkPack`, `packRefs` and `RESERVED_PREFIXES`; `src/testing.ts` exports `checkPackWith`; the browser bundle builds
- a test compares the counted work of the first stage for a pack and one four times as large, and never a time; the time of a pack at every limit stands in the report as `Check time:`
- docs/DECISIONS.md has a line for each choice the table leaves open and one for "never throws"
- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)

## Out of scope

- The comparison with the version before (TIP1S06); the 40 attempts (TIP1S11); messages for people: the codes are the interface.
