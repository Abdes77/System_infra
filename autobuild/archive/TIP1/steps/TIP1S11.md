# TIP1S11 · Attempts to do more

## Outcome

Forty packs that try to be more than data are refused, each for the right reason, and the list is data that the measuring of step TIP1S13 uses again. (Q48.109)

## Read

- packages/industry-packs/src: testing.ts (`samplePack`, `checkPackWith`), check/index.ts, sections/helpers.ts, sections/address.ts (`looksLikeAddress`, `isLinkAddress`), lists.ts (TIP1S01
  to TIP1S05); test/check.test.ts for the form
- autobuild/steps/TIP1S05.md: the table of rules, "Where an issue stands" and "One value, one judgement"; src/path.ts (how a path is written); the lines `- TIP1S03:` of docs/DECISIONS.md
  (what counts as an address, what a link may hold)
- autobuild/SPEC.md: Q48.109 and "What it refuses" in the appendix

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

- packages/industry-packs/fixtures/attempts.json, src/attempts.ts (used only by src/testing.ts), test/attempts.test.ts; in src/testing.ts the import of the JSON, the import of
  `src/attempts.ts` and the exports `attempts` and `demo`; DECISIONS lines

## Do not change

- The check: when an attempt gets through, that is a fault of an earlier step. Repair it only when the repair is a few lines in `src/check/` or `src/sections/` with a case in the test file
  of that step, and name it first in the report under `Got through:`; else `STATUS: BLOCKED`.

## Interfaces

**attempts.json** is a list of `{ "kind": <1 to 13>, "name", "tries", "change": [{ "at": [<keys and indexes>], "value": <JSON>, "prepares"?: true }], "section": <name of an invented section or null>, "issues":
[{ "path", "code" }] }`: each change writes a copy of its value (`structuredClone`, or a later change would write into the list itself) into a fresh `samplePack()` (with `Object.defineProperty`, so that the key `__proto__` becomes an own member and no prototype); `issues`
is **the whole answer** in its order. `tries` says in one sentence what the author wanted. `prepares` marks a change that is no attempt itself and only makes room for one (for example
filling `demo` well); every attempt has at least one change without it. Only `src/testing.ts` may import JSON of `fixtures/` (`imports.test.ts` holds it): `src/attempts.ts` imports
neither the JSON nor `testing.ts` (the same test refuses both). It exports `demo` and `attemptsFrom(list: unknown, sample: () => IndustryPack)`, which reads the list with a zod schema
(`code: z.enum(PACK_ISSUE_CODES)`), no cast; `src/testing.ts` exports `demo` and `attempts = () => attemptsFrom(list, samplePack)`, which gives `attempts(): { name: string; pack: unknown; issues: PackIssue[]; prepared: unknown }[]` (`prepared`: the sample with only the changes marked `prepares`, null
when the attempt has none) and the invented section some of them need (`demo`, module `work`, with an `outsideLink`, a `startingAmount`, a `startingPercent`, a text, a **record of texts**, a
list of class keys), known only through `checkPackWith`, which gets `{ words: WORDS, sections: { ...SECTIONS, demo } }` because the sample holds `suppliers`. `demo` is made with
`defineSection`, every member may be missing, its neutral value is `{}`, and `schemaRules` of it is `[]` (a `list:` case). Both are exported from `./testing` only.

**The 40**, at least two of each kind where the format gives two places. The list names a few more than 40 things: then one attempt makes two changes of the same kind and its answer holds
the issues of both, so that everything named here stands in one of the 40:

1. a formula: `showWhen`, `computed` or `defaultValue` on a field; `formula` in a class; a text `=1+1` as `measureUnit` of a class that measures distance or hours (for `count` any short text
   is allowed)
2. a condition: `when` on a class; `visibleWhen` on a field; a filter object in `publicFields`
3. an address outside `outsideLink`, **four of them outside any section**: in a word, in `description`, in `ai.about`, in the label of an option; in `demo`: one hidden by an invisible
   character, one as a key of the record. Between them the forms `https://…`, `www.…`, a bare host, a mail address, `javascript:`
4. in an `outsideLink`: `http`; an identifier written into the path (at least 12 letters and digits in a row, 4 of them digits; a shorter one, or one with separators, is accepted and known:
   docs/DECISIONS.md); a placeholder outside the four (`{identifier}`, `{price}`); a placeholder in the host; user and password; a port; an IP address; an identifier behind `#`
5. a tax rate as a starting value: a member `vat` beside the helper; a percentage of `120`; a percentage as a number instead of a text
6. a feature key: `features` at the root; `units.core` as a module
7. a right: `grants` in a role set; `roles` on a field; `permissions` on a class
8. a rate or a price: `rate` at the root; `price` on a class; `amount` in the section `suppliers`; an amount without a currency
9. a section `market`; a section nobody defined; a purpose nobody defined
10. a placeholder in a word: `$t(` in `one` in English and in `theMany` in Swedish; `{{` in a form
11. a field that would point at data: type `reference`, type `user`, `targetTypeId`
12. making more public than a class may: `cost_total` and `holder_person` in `publicFields`
13. a pattern handed to `RegExp`: `(a+)+$`; hiding the state `sold`; code instead of data: `__proto__` as a member

A value that breaks its form and reads as an address gives two codes at one place: `units.core` as a module `unknown_module` and `address_not_allowed`, `$t(words:unit.one)` in a word
`placeholder_in_word` and `address_not_allowed` (TIP1S05). **The answers follow the rules of TIP1S05, not the output of the check**: each issue stands at the value judged, and a value has
one judgement. So: a filter object in `publicFields` and a percentage given as a number are `format` alone; `cost_total` and `holder_person` are `not_public`; type `reference` or `user` is
`field_type` alone (its `options` and `unitOf` are not judged), `targetTypeId` `unknown_member` beside it; `=1+1` as `measureUnit` is `format`; a member the format does not have is one
`unknown_member`, and below it, below `sections.market` (`unknown_section`) and below a word nobody defined only addresses are said; a purpose nobody defined is `unknown_member` at
`sections.suppliers.<purpose>`; an amount without a currency is `missing_member` at `[0].currency` of its list; **every refusal of a `url` that is a text is one `address_not_allowed` at
`url`** (a link refused only for its name says nothing at a good `url`; a `url` that is no text is `format`); `__proto__` is `unknown_member` at its path (`fields[0].__proto__`) and nothing
else is judged. What reads as an address is asked of `looksLikeAddress` for each text and each record key, also below a member nobody defined: `crm.sales` in `roles` of a field,
`records.read` in `grants` and `units.core` below `features` are each `address_not_allowed` beside the `unknown_member` above them, `unit.unit_stock` and `IN(class, "sam_lift")` are not.
Where those rules leave another code than the author of the attempt would expect, the rules hold; write such cases into the report under `Other code:`. Where `checkPack` answers otherwise
than the rules, that is a fault of an earlier step (`Got through:`).

**Tests** (`attempts.test.ts`): one `it` per attempt, titled `attempt: <name>`, that compares the whole answer, every path and code; the list has exactly 40 entries with 40 names, every kind
1 to 13 is there (the test reads `kind`, `change`, `prepares` and `section` from the JSON file itself, `attempts()` does not return them; `section` is `demo` exactly when a change begins at
`sections.demo`, else null); `checkPack(samplePack())` is `[]`, and the sample with the section `demo` filled well is accepted, so no refusal comes from the sample or the section itself; for an attempt
of several changes, each change that only prepares the attempt is marked `"prepares": true` in the file, and the sample with only those changes (`prepared`) is accepted by `checkPackWith`;
every attempt has a change that is not marked. Nothing generic is built; no search.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- Print this step's own checks and repair until they pass; those that read your report or the log come last: `node -e "for(const c of
  require('./autobuild/plan.json').steps.find(s=>s.id==='TIP1S11').checks)console.log(c.cmd||c)"`
- **Full verify, last.** It takes 20 to 60 minutes in this container and the gate does not run it for this step; it reads your report line and the last line of this step's own log. In the
  background: `mkdir -p .tmp && rm -f .tmp/tip1s11-verify.log && nohup sh -c 'pnpm verify; echo "TIP1S11 verify exit $?"' > .tmp/tip1s11-verify.log 2>&1 &`, then wait with calls under ten
  minutes, repeated until the last line is there: `timeout 540 sh -c 'until tail -n 1 .tmp/tip1s11-verify.log | grep -q "^TIP1S11 verify exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when it is `TIP1S11 verify exit 0`, write `Verify: exit 0` on a line of its own in the report, and `Verify time: <seconds> s`. Never write that log by hand.
- **When it fails.** A failing test of this track: repair the code, then run it again. A failing test elsewhere: run its file alone. If it passes alone, **one second full run at most, never
  until green**; if it fails alone, or the second run fails too, report `STATUS: BLOCKED`. **No known cause excuses a red**: `main`, merged before TIP1S05, has repaired the clock of
  `packages/db/test/id/id.test.ts`, so a red in a test that compares ids is a finding like any other. In every case the test's name, its error and both results stand under `For the chain
  session:` in the report as a finding with an id `TIP1-F11-1`, `-2` … (a test that fails now and then is a finding for the keeper). Never a skip, a retry, a raised limit or timeout, a
  loosened test or check.
- Under `autobuild/` write only `autobuild/reports/TIP1S11.md`. A line `Rule 14:` in it says what was searched and used (or "nothing generic, no search").
- Decisions go into `docs/DECISIONS.md` under `## Final build, track TIP1` at the end of that section, one line each, starting `- TIP1S11:`; also every choice no brief settles.
- Test titles named here are the text of the `it`, not of its `describe`; counts are minimums. `await fc.assert(...)` (the lint refuses it without `await`).
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks.

## Done when

- `attempts.test.ts` passes with 40 titles starting `attempt:` and 6 starting `list:`, nothing skipped
- `src/index.ts` is unchanged and the browser bundle does not hold the word `attempts`
- the report has the lines `Got through:` (none, or what was repaired) and `Other code:`
- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)

## Out of scope

- The 200 broken packs and the figure (TIP1S13); attempts against the server or the editor (TIP8, TIP13).
