# TIP1S03 · Sections and purposes

## Outcome

Other modules can define their own section of a pack with one file and one line, and the package can prove that a section carries only data: no amount, no rate and no address outside three
helpers. The first section, `suppliers`, exists. (Q48.103)

## Read

- packages/industry-packs/src/types.ts, src/lists.ts, src/testing.ts, src/index.ts (made by TIP1S01)
- autobuild/SPEC.md: Q48.103 and, in the appendix, "This binds a module's section too" down to `address_not_allowed`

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

- packages/industry-packs/src/path.ts; packages/industry-packs/src/sections/{define,helpers,refs,issues,address,schema-rules,index,suppliers}.ts, test/sections.test.ts, test/helpers.test.ts,
  test/address.test.ts; one export line in src/index.ts; one export line in src/testing.ts; in test/lists.test.ts only what counts or names the exported lists (this step exports more);
  DECISIONS lines

## Do not change

- The types and lists of TIP1S01, except by adding; `src/words/` and its tests (TIP1S02, TIP1S16); any file outside the package.

## Interfaces

```ts
defineSection<T>(key: string, module: string, schema: (refs: PackRefs) => z.ZodType<T>, neutral: T): Section<T>   // src/sections/define.ts
export const suppliers = defineSection('suppliers', 'suppliers', …, {});     // src/sections/suppliers.ts
export const SECTIONS = sectionTable([suppliers]);                            // src/sections/index.ts: one line each; SECTION_KEYS are its keys
startingAmount(): z.ZodType<{ amount: number; currency: string }[]>
startingPercent(): z.ZodType<string>
outsideLink(): z.ZodType<{ name: LanguageMap; url: string }>
classRef(refs, { any?: true }?) / fieldRef(refs, on?) / identifierRef(refs): z.ZodType<string>   // src/sections/refs.ts: a key the pack defines, else the code not_defined
checkedBy<T>(name: string, check: (value: unknown) => readonly { path: string; code: string }[]): z.ZodType<T>   // a part whose form another package checks
sectionIssues(section: Section, value: unknown, refs: PackRefs): PackIssue[]   // src/sections/issues.ts; paths begin inside the section
memberPath(path: string, member: string | number): string                      // src/path.ts, not exported from index.ts
joinPath(path: string, inner: string): string                                  // the same file
looksLikeAddress(text: string): boolean                                        // src/sections/address.ts
schemaRules(section: Section, refs: PackRefs): string[]                        // src/sections/schema-rules.ts, exported from testing.ts: one line per broken rule
```

- `defineSection` throws a `TypeError` for a key that is not `^[a-z][a-z0-9_]{0,29}$`, the key `market` (countries and prices do not belong in a pack), a module outside `MODULE_KEYS`, and a
  neutral value its own schema (with empty refs) refuses. **It keeps a deep copy of the neutral value, frozen to the bottom.**
- **`suppliers`**: purpose of `PURPOSES` → list of supplier keys (`^[a-z][a-z0-9_]{0,39}$`, at most 10, none twice); every purpose may be missing; a purpose nobody defined is
  `unknown_member`. Which suppliers exist is TIP7's; a key is not judged here.
- **`startingAmount`**: one entry per currency (three capital letters, none twice), amounts as whole numbers of minor units from 0 to `Number.MAX_SAFE_INTEGER`, 1 to 20 entries.
  **`startingPercent`**: a decimal text from `0` to `100` with at most four decimals and a dot (`"5.25"`; no sign, exponent, comma or leading zero). Both are proposals a person accepts
  later, never figures in force. A tax rate is never a starting value.
- **`outsideLink`**: a name in `en` and `sv` and one `https://` address, at most 500 characters, which only a person's browser opens. The host is a plain dotted name in lower-case letters,
  digits and hyphens (no user, port, IP address, `localhost`, or name without a dot), read by our own code and equal to what `new URL` reads. The address has only printable ASCII (U+0021 to
  U+007E) without `\`, `"`, `<`, `>`; it has no `#`; no label of the host begins `xn--`; a `%` that is not followed by two hexadecimal digits, or a text that does not decode, is refused and
  never throws. In the path or query, never the host, at most the placeholders `{maker}`, `{model}`, `{variant}`, `{year}`; any other brace is refused. **No identifier, price, customer or
  company goes into it**: refused are placeholders outside the four, and any run in path or query that looks like an identifier filled in (12 or more letters and digits with at least four
  digits, after percent-decoding).
- **What a section may name.** `fieldRef(refs, 'unit')` accepts the pack's fields on `unit` **and the neutral ones of `UNIT_FIELDS`**; without `on` every field of the pack and the neutral
  ones; for another type only the pack's. `classRef(refs, { any: true })` also accepts `'*'` ("every class", also those a company added itself).
- **`checkedBy`** is a registered helper for what another package checks (part 58's `checkPostKind`, part 50's forms of `@erp/preparation`), whose function the section's file hands in. Its
  issues become issues of the pack: `path` joined to the place of the part; `code` stays when it is one of `PACK_ISSUE_CODES`, else it is `format` with the foreign code as `detail`. A check
  that throws or answers no list gives `format`. Build it as `z.unknown()` with `.superRefine()`, not `z.custom()`, which `z.toJSONSchema` refuses. `schemaRules` accepts it by its
  registration and does not look inside; the walk for addresses still covers its value.
- **Everywhere else in a section a text that looks like an address is `address_not_allowed`**, keys of a record included. `looksLikeAddress` follows the rule below.
- **What `looksLikeAddress` says.** It reads the text after NFKC, in lower case, without `\p{Cf}` and `\p{Default_Ignorable_Code_Point}`, and with U+3002 as a dot. A word is what stands
  between white space, without leading quotes, brackets and other punctuation (`/`, `\`, `@`, `:` stay). Linear in the length of the text. It is true for:
  - `://` anywhere;
  - a word that begins with two of `/` and `\`, with `www.`, or with http, https, ftp, ws, wss, blob, mailto, javascript or vbscript and a colon;
  - a word that begins with file, tel, sms or data and a colon **directly followed by another character** ("Technical data: engine" is none);
  - the same schemes once more in the text with tabs and line breaks taken out (browsers drop them too);
  - `x@y.z`; an IPv4 address; `localhost`; each anywhere in a word;
  - a **dotted name**, anywhere in a word (`Adress:example.com`): labels of letters of any script, marks, digits, `-`, `_`, whose last label is two or more letters or begins `xn--` (so
    `3.5:1` and `1.6/2.0` are none). It counts when `/`, `\`, `?` or `#` and a further character, or `:` and a digit, follows; or when only punctuation follows to the end of the word and
    either all labels have two characters or more, or the last has three or more, or there are three labels or more and no dot follows. `t.co` and `g.co` count too.
  None are `t.ex.`, `m.fl.`, `a.m.`, `fr.o.m.`, `1.5`, `4.2 l`, `etc.`, and a short list of our own (`o.dyl`, `o.likn`). `example.com`, `x.com`, `example.com.`, `(example.com)` and
  `example。com` are each a case.
- **`sectionIssues`** never throws for plain data. It parses with the section's schema; zod's `unrecognized_keys` gives one `unknown_member` per key at its path, a member that is absent in
  the value at the issue's place `missing_member` (look at the value: zod says it only in its message); a refinement with `params: { code }` that code, also inside the `issues` of an
  `invalid_key` (a record key refused by `classRef` is `not_defined` at that key); everything else `format`; **the code of a refinement goes before the look at an absent member**; of a union
  the branch with the fewest issues speaks. Then it walks the **parsed** value for addresses and leaves out only the member `url` of an object `outsideLink` accepted; its `name` is walked
  like any text. **When parsing fails, it walks the raw value**, so that both faults are told at once; there an object that `outsideLink` itself accepts counts as accepted. An own member
  `__proto__` never reaches it (TIP1S05 refuses it first), and `z.record` would drop it silently: say so in a comment. A way tried on zod 4.6.7: the helper's object schema has a `.refine()`
  that puts the object into a module-level `WeakSet`; the same object stands in the parsed result, also inside arrays, records, unions and optionals, and `z.toJSONSchema` still works (TIP13
  draws forms from it). No `.transform()` in a helper.
- **Codes of our own schemas.** The same supplier key twice in one purpose, or the same currency twice, is `duplicate` at the later entry (`register[1]`, `[1].currency`); too many or too few
  entries is `format` at the list. A name of an `outsideLink` without `en` or `sv` is `missing_language` at that key (`name.sv`), a name that is empty or longer than 100 characters `format`.
  A `url` that is no text is `format`, an absent one `missing_member`; every other refusal of it is one `address_not_allowed` at `url`.
- **Paths.** `memberPath`: a number gives `path[n]`; a name of the form `^[A-Za-z_][A-Za-z0-9_]{0,63}$` gives `path.name`, without the dot when `path` is `''`; every other name gives
  `path[<JSON.stringify(name)>]` (`name["sv-FI"]`, `["a b"]`). `joinPath` puts a dot between two paths, but none before `[` or when one of them is `''`. `sectionIssues` and `checkedBy` write
  every path with these two, and TIP1S05 and TIP1S06 theirs.
- **`schemaRules`** walks a zod schema through object, array, tuple, record, union, optional, nullable, default, readonly, pipe and lazy, and names each place where: an object is not strict;
  the schema is `any`, `unknown` or a kind it does not know (closed by default); a number, or a text that is no enum or literal and no `classRef`, `fieldRef`, `identifierRef`, has a name
  that says rate, price, amount, fee, cost, percent or interest (cut at capitals and underscores, plural too) and is no helper; a `startingPercent` or `startingAmount` has a name that says
  tax or vat. Helpers register their schema in a module-level `WeakMap`; a schema changed after the helper is no helper any more.

**Tests.** `sections.test.ts`: a loop over `SECTIONS` that every later section joins by itself: neutral value passes and is frozen to the bottom, `schemaRules` is empty, a JSON schema can be
made; `suppliers` accepted and refused; `frozen neutral:` a member written into the neutral value of an entry of `SECTIONS` throws a `TypeError`, a **nested** value of a section defined in
the test does too, and the object given in stays unfrozen and apart; invented sections in the test with a class, a field and an identifier that do not exist; the same schema with an amount,
a rate, a loose object, an `any` that `schemaRules` names; `path:` each case of the bullet on paths, `own code:` each refusal of the bullet on codes, with its whole answer; an address in a
text, in a key of a record, in the name of an `outsideLink`, beside a good link, and in a section that also breaks its form (both told); `checkedBy` with a check that answers, throws, and
lets an address through, and a JSON schema of a section that uses it; a record key that `classRef` refuses (`not_defined` at that key); an absent enum and an absent literal
(`missing_member`). **Three sections of later parts, built in the test as they are designed, each with empty refs and with the sample's**: `buying.profile` = record of `classRef(refs, { any:
true })` → three `fieldRef(refs, 'unit')`, neutral `{ '*': ['maker', 'model', 'variant'] }` (part 49); `figures.stockGroupField` = `fieldRef(refs, 'unit')`, neutral `class` (part 57);
`storage.fits` = list of `{ unitField: fieldRef(refs, 'unit'), pieceField: fieldRef(refs, 'storage_piece'), how: 'same' | 'at_most' | 'at_least' | 'within', by? }` per class or `'*'`,
neutral without a `fits` (part 55). A field `cost_total` or `holder_person` is `not_defined` in each. `helpers.test.ts` and `address.test.ts`: accepted and refused lists, each entry its own
case, among them for `link refused:` an identifier of 17 characters behind `#`, a direction mark in the path, a letter outside ASCII, `\`, `"`, `<`, a host label `xn--…`, `%zz`, `%ff`.
`address:` holds at least `example.com`, `Visit example.com, now`, `(example.com)`, `example.com.`, `x.com`, `m.example.com`, `t.co`, `example。com`, `exam<U+FE0F>ple.com`,
`ex<U+00AD>ample.com`, `java<TAB>script:alert(1)`, `(javascript:alert(1))`, `Adress:example.com`, `https:example.com`, `example.com:80`, `www.x.se`, `//example.com`, `\\example.com`,
`user@example.com`, `mailto:x`, `data:text/html,x`, `127.0.0.1`, `localhost:80`, `пример.рф`, `example.xn--p1ai`, `https://example.com`; `no address:` at least `t.ex.`, `a.m.`, `m.fl.`,
`fr.o.m.`, `bl.a.`, `o.dyl.`, `1.5`, `4.2 l`, `etc.`, `Technical data: engine`, `Tel: 070`, `File: x`, `3.5:1`, `1.6/2.0 l`, `l/100 km`, `km/h`, `kl. 9:30`, `version 2.0.`. `postKinds` is
not built: `@erp/posts` (track TPO9) does not exist in this checkout; look once (`ls packages/posts`) and write a line `postKinds:` in the report. If it is there, still build nothing and say
so.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- Print this step's own checks and repair until they pass; those that read your report or the log come last: `node -e "for(const c of
  require('./autobuild/plan.json').steps.find(s=>s.id==='TIP1S03').checks)console.log(c.cmd||c)"`
- **Full verify, last.** It takes 20 to 60 minutes in this container and the gate does not run it for this step; it reads your report line and the last line of this step's own log. In the
  background: `mkdir -p .tmp && rm -f .tmp/tip1s03-verify.log && nohup sh -c 'pnpm verify; echo "TIP1S03 verify exit $?"' > .tmp/tip1s03-verify.log 2>&1 &`, then wait with calls under ten
  minutes, repeated until the last line is there: `timeout 540 sh -c 'until tail -n 1 .tmp/tip1s03-verify.log | grep -q "^TIP1S03 verify exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when it is `TIP1S03 verify exit 0`, write `Verify: exit 0` on a line of its own in the report, and `Verify time: <seconds> s`. Never write that log by hand.
- **When it fails.** A failing test of this track: repair the code, then run it again. A failing test elsewhere: run its file alone. If it passes alone, **one second full run at most, never
  until green**; if it fails alone, or the second run fails too, report `STATUS: BLOCKED`. **One cause is known**: `packages/db/test/id/id.test.ts` sets the clock to the year 2103; a red
  only in a test that compares ids or their times, green alone, comes from it: record it with this cause and run once more (that is the second run). In every case the test's name, its error
  and both results stand under `For the chain session:` in the report as a finding with an id `TIP1-F03-1`, `-2` … (a test that fails now and then is a finding for the keeper). Never a skip,
  a retry, a raised limit or timeout, a loosened test or check.
- Under `autobuild/` write only `autobuild/reports/TIP1S03.md`. A line `Rule 14:` in it says what was searched and used (or "nothing generic, no search").
- Decisions go into `docs/DECISIONS.md` under `## Final build, track TIP1` at the end of that section, one line each, starting `- TIP1S03:`; also every choice no brief settles.
- Test titles named here are the text of the `it`, not of its `describe`; counts are minimums. `await fc.assert(...)` (the lint refuses it without `await`).
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks.

## Done when

- the three test files pass, nothing skipped, titles starting `section:` (14), `frozen neutral:` (3), `path:` (8), `own code:` (9), `later parts:` (6), `checked by:` (5), `rules:` (9),
  `amount:` (8), `percent:` (8), `link ok:` (6), `link refused:` (27), `address:` (26), `no address:` (18)
- `src/index.ts` exports `defineSection, SECTIONS, SECTION_KEYS, startingAmount, startingPercent, outsideLink, classRef, fieldRef, identifierRef, checkedBy, looksLikeAddress`; the browser
  bundle builds
- the report has the line `postKinds:`; docs/DECISIONS.md has a line on what counts as an address and one on what `schemaRules` refuses
- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)

## Out of scope

- The check of a whole pack (TIP1S05); sections of other parts; reading a section on the server (TIP11); suppliers themselves (TIP7).
