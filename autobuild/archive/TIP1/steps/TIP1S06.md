# TIP1S06 · The check against the version before

## Outcome

A new version of a pack may retire and add, never take away or change what companies already use. (Q48.104, second part) The list of modules has the three that parts 52 and 56 brought, and no
pack can switch on the one that needs a person's consent.

## Read

- packages/industry-packs/src/check/versions.ts and index.ts (TIP1S05), src/types.ts, src/testing.ts
- docs/design/part-48.md: D14 ("Nothing a pack ever published is taken away")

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

- packages/industry-packs/src/check/versions.ts, test/versions.test.ts; in test/check.test.ts only the list that names the codes of versions as this step's (its name or comment now
  says that versions.test.ts covers them; that file has a case that fails when one of the seven has no case there); DECISIONS lines
- for the modules: src/lists.ts (`MODULE_RANKS`, `MODULES_BY_CONSENT`, `PACK_ISSUE_CODES`), its export in src/index.ts, src/check/shape.ts only where a module's key is judged, with
  test/lists.test.ts and the cases in test/check.test.ts that name `market` as a module nobody defined (they take another unknown key)
- for texts that show nothing: `shownText` in src/sections/helpers.ts, with cases in test/check.test.ts

## Do not change

- The rest of `src/check/`, `src/sections/` and of `src/lists.ts`, unless a test here proves a fault there (say so in the report).

## Interfaces

**A text that shows nothing.** `shownText` accepts a name, description or label made only of signs nobody sees (U+200B alone, found by an independent reading of TIP1S05). It asks for at
least one character that is neither white space nor `\p{Default_Ignorable_Code_Point}`; without one the text is `format`, as an empty one is. A sign such as `%` stays good. Tests with
titles starting `shown:`: U+200B alone and U+3164 alone as the name of the pack and of a class; `%` and a name that only holds such a sign beside letters stay accepted.

**Modules** (needs A48-52-1 and A56-48-1 of docs/design/part-52.md 5.4 and part-56.md 12, D40; those two files come with the next merge of `main` and are not in this tree). `MODULE_RANKS`
gets `agreements` 48, `campaigns` 85 and `market` 87, so 17 keys. `MODULES_BY_CONSENT` (frozen, `['market']`, exported like the other lists; test/lists.test.ts then counts 19) names what only
a person's own consent installs. A pack that names such a module, in `modules` or in a role of a role set (`market.<role>`, by `roleParts`), gets `module_needs_consent` at that value and
no other code there (new in `PACK_ISSUE_CODES`,
right after `unknown_module`); every other module of `MODULE_KEYS` stays without an issue. Say it in the comment of the list and under `For TIP8:` in the report: signup links and the staff's
installing refuse the same list. Tests with titles starting `consent:`: in `modules`, in a role set, and the other sixteen keys accepted.


`versionIssues(pack, before): PackIssue[]` is called by `checkPack(input, before)` after the pack's own rules. `before` has passed the guarded copy of the first stage, but not the rules:
read **both** with guards: neither a broken `before` nor a broken new pack ever makes it throw. **A `before` that cannot be compared is one issue, `format` at `@before`**, and nothing else
is compared: it is no object (`null` included), its `key` or `prefix` is no text, `fields` is no list, `unit` is neither null nor an object with the lists `classes`, `identifiers`,
`equipment`, an entry has no readable `id` or `key` (a text; `id` only for fields), or a field's `options` are there and no list of entries with such an `id`. A part of the **new** pack that
has not its form (`key` or `prefix` no text, `unit` neither null nor an object, a list that is no list) is not compared: its own issue is already said. **The same holds for a single value**: a
`key`, `type` or `on` of a field that is no text, a `measure` or `measureUnit` that is neither a text nor null, a missing one too. Two texts that differ are compared even when the new one
has a fault of its own: `type: 'reference'` is `field_type` and `type_changed`, both at `fields[0].type`. **An entry of the new pack** that is no object, or whose `id` (field, option) or `key`
(class, identifier, equipment) is no text, counts as not there: what it held before is said as gone, beside its own issue; only a field whose `id` is no text but whose old key still stands
there is `key_changed` at that `id`. Paths point into the **new** pack
where the thing stands; for something that is gone, the path of the list followed by the old key: `fields.veh_fuel` (`unit.classes.veh_van`, also when `unit` became null), written by
`pathOf` of
`src/sections/issues.ts` (it cuts long names; `memberPath` alone does not). Faults of the pack itself are said by the rules of TIP1S05 ("Where an issue stands", "One value, one judgement" in
autobuild/steps/TIP1S05.md): a field that is gone and still listed by a class is also `not_defined` there. `checkPack` ends at `PACK_LIMITS.issues` issues in all.

| Code | When |
| --- | --- |
| `key_changed` | the pack's `key` or `prefix` differs (at `key`, `prefix`); a field with the same `id` has another `key` (at `fields[i].key`) |
| `type_changed` | a field with the same `id` has another `type` or another `on`; **a class has another `measure` or `measureUnit`** (its readings would change their meaning) (at that member) |
| `removed_field` | a field of `before` whose `id` is gone. When its key stands there at a field whose `id` no field of `before` has, only `key_changed` at that field's `id` is said and nothing else of the two is compared; when the key now stands at another field of `before`, `removed_field` is said (and `key_changed` at that other field's `key`) |
| `removed_class`, `removed_identifier`, `removed_equipment` | a key of `before` is gone. `unit` that became `null` says it for each |
| `removed_option` | an option id of a choice is gone (records hold it), at `fields[i].options.<id>`; not said for a field whose `type_changed` in `type` is said, nor for a field that is gone |

- Fields are matched by `id`, everything else by `key`.
- **Retiring is the way**: `retired: true` on a field, class, identifier, piece of equipment or option is never an issue, nor is taking it back.
- Never an issue, each with a test of its own: another `main` of a class, another `pattern` or `check` of an identifier (they judge new values, stored ones stay).
- Never an issue: added things, new names, words, icons, order, group, `indexed`, a class that lists other fields, a word, module, role set, section or state word that is gone (a module of a
  company is not taken away by its pack; D14 speaks of fields and classes).
- Never an issue: every member this table does not name, `unitOf` of a field and `identifiers`, `required`, `publicFields`, `storable` of a class among them (`unitOf` is a text people read;
  nobody can judge here whether another text means another unit).
- When the pack's `key` differs, `key_changed` at `key` is the only answer of this function: it is another pack.
- A class that lists fewer fields than before is no issue here: the values stay in the record.

Nothing generic is built; no search.

**Tests** (`versions.test.ts`, from `samplePack()` with one change each and the whole answer compared): every code; every "never an issue"; a retired and an un-retired thing; `unit: null`
before and after; two changes at once; both checks together (an own fault and a removed field in one sorted answer); random: from the sample, any set of removals of fields, classes,
identifiers, equipment and options gives exactly one issue for each and nothing else from this function (an option taken out of a field that is itself taken out is not counted); a `before` from `fc.jsonValue()`, without values that hold an own member `__proto__` at any depth (TIP1S05 answers those with `unknown_member` at `@before`), never makes `checkPack` throw and, when it has
not the form above, gives `format` at `@before`; each way of not having it, with the whole answer (`null`, `{}`, `fields: "x"` among them); the sample as `before` of a new pack without
`fields`, with `unit: 3` and with a list that is a text: no throw, its own issues only; a choice that becomes `text` is `type_changed` alone.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- Print this step's own checks and repair until they pass; those that read your report or the log come last: `node -e "for(const c of
  require('./autobuild/plan.json').steps.find(s=>s.id==='TIP1S06').checks)console.log(c.cmd||c)"`
- **Full verify, last.** It takes 20 to 60 minutes in this container and the gate does not run it for this step; it reads your report line and the last line of this step's own log. In the
  background: `mkdir -p .tmp && rm -f .tmp/tip1s06-verify.log && nohup sh -c 'pnpm verify; echo "TIP1S06 verify exit $?"' > .tmp/tip1s06-verify.log 2>&1 &`, then wait with calls under ten
  minutes, repeated until the last line is there: `timeout 540 sh -c 'until tail -n 1 .tmp/tip1s06-verify.log | grep -q "^TIP1S06 verify exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when it is `TIP1S06 verify exit 0`, write `Verify: exit 0` on a line of its own in the report, and `Verify time: <seconds> s`. Never write that log by hand.
- **When it fails.** A failing test of this track: repair the code, then run it again. A failing test elsewhere: run its file alone. If it passes alone, **one second full run at most, never
  until green**; if it fails alone, or the second run fails too, report `STATUS: BLOCKED`. **No known cause excuses a red**: `main`, merged before TIP1S05, has repaired the clock of
  `packages/db/test/id/id.test.ts`, so a red in a test that compares ids is a finding like any other. In every case the test's name, its error and both results stand under `For the chain
  session:` in the report as a finding with an id `TIP1-F06-1`, `-2` … (a test that fails now and then is a finding for the keeper). Never a skip, a retry, a raised limit or timeout, a
  loosened test or check.
- Under `autobuild/` write only `autobuild/reports/TIP1S06.md`. A line `Rule 14:` in it says what was searched and used (or "nothing generic, no search").
- Decisions go into `docs/DECISIONS.md` under `## Final build, track TIP1` at the end of that section, one line each, starting `- TIP1S06:`; also every choice no brief settles.
- Test titles named here are the text of the `it`, not of its `describe`; counts are minimums. `await fc.assert(...)` (the lint refuses it without `await`).
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks.

## Done when

- `versions.test.ts` passes, nothing skipped, titles starting `gone:` (6), `changed:` (9), `allowed:` (13), `both:` (2), `unreadable:` (9), `broken:` (3), `random version:` (2)
- the case in `check.test.ts` that names the version codes as this step's now finds each of them covered (move the seven codes into its list of covered ones)
- the tests of the package pass as a whole
- docs/DECISIONS.md has a line on what may go away and what may not
- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)

## Out of scope

- How a retired thing is shown (TIP12, TIP13); versions of layers and modules (TIP8).
