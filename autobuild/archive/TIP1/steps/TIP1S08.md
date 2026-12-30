# TIP1S08 · Registry

## Outcome

The packs of the repository are checked once, frozen and found by key; a set with a fault is refused with all its issues at once. (Q48.107)

## Read

- packages/country-packs/src/registry.ts: all (the model: stages, `PackRegistryError`, `deepFreeze`, `structuredClone`, the lazy shipped registry) and test/registry-run.ts, registry.test.ts,
  registry.node.test.ts (one set of cases run in both environments)
- packages/industry-packs/src/check/index.ts, src/types.ts, src/testing.ts (TIP1S01, TIP1S05)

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

- packages/industry-packs/src/registry.ts, src/packs.ts, packs/index.ts, test/registry-run.ts, test/registry.test.ts, test/registry.node.test.ts, test/shipped.test.ts; one export line in
  src/index.ts; in test/lists.test.ts only what counts or names the exported lists (19 after TIP1S06, 20 with `PACKS`); DECISIONS lines

## Do not change

- packages/country-packs (nothing is shared or moved: two small registries with different checks); `src/check/`, and of the rest of `src/` what "Faster" does not name.

## Interfaces

**Faster** (asked by track TIP8, which measured two cases of `checkPack` close to their time limit of 5 s; do this first, it is small). Files, for this only: src/sections/address.ts,
src/words/define.ts, test/check-any.test.ts, test/check.test.ts, test/sections.test.ts. There is no repeated work, but each of the 330 texts and keys of a small pack is normalised and searched
six times, and most can be no address:

- `looksLikeAddress` answers `false` at once for a text made only of printable ASCII, space, tab, line feed, vertical tab, form feed and carriage return, without `.`, `/`, `:`, `\`, that does
  not hold `localhost` in any case (each rule behind it needs one of the four signs or that word, and NFKC changes no ASCII). What stands there today becomes `readsAsAddress`, exported from the
  file for the test only, not from src/index.ts.
- `tooLong` of define.ts answers `false` at once for a form of at most `PACK_LIMITS.wordForm - 2` UTF-16 units: a capital first letter adds two at most.
- Tests in sections.test.ts titled `shortcut:`: `looksLikeAddress` equals `readsAsAddress` for random texts made of the signs and words that matter (`.`, `:`, `/`, `\`, `@`, `localhost`, `www`,
  tab, U+0085, U+3002, U+FF0E, U+00AD, U+212A, letters, digits); each of the 128 ASCII signs alone and between letters; `wordFormFault` for forms of 36 to 42 characters that begin with a letter whose
  capital is longer (`ß`, `ﬃ`, `ΐ`, `ij`).
- The case "never throws: for a member removed, renamed or given another JSON value" becomes three, one for each kind, 500 runs each or more; "limits: 1,000 different issues, however large the
  broken part is" becomes one case for each of its eleven broken parts and one for 999, 1,000 and 1,001. **Every input stays, no limit is raised, nothing is skipped.** Report under `Faster:` the
  time of each new case and of the good sample through `checkPack`, before and after; put the commit note `For TIP8:` with it.

```ts
export const PACKS: readonly unknown[]                           // src/packs.ts: the files as they were imported, in the order of the list
createPackRegistry(packs: readonly unknown[]): PackRegistry      // throws PackRegistryError with every issue
interface PackRegistry { keys(): readonly string[]; get(key: string): IndustryPack | null; all(): readonly IndustryPack[] }
class PackRegistryError extends Error { readonly issues: readonly (PackIssue & { pack: string })[] }
shippedPacks(): PackRegistry                                     // made at the first call, then kept
```

**Three stages as in the country packs.** (1) Every pack through `checkPack` alone. (2) Across the packs that passed: a `key` used twice is `duplicate` at `key`, a `prefix` used twice
`duplicate` at `prefix`, **a field id used twice** in two packs `duplicate` at that field's `id` (`fields[2].id`, written by `pathOf` of `src/sections/issues.ts`) (it is an object id of the
platform); each at the later pack. (3) A deep copy of each, frozen to the bottom; a pack that cannot be copied
(a proxy that lets everything through passes `checkPack`, `structuredClone` throws) is `not_plain_data` at `''`, the copy is checked once more, and only the copy is used in stages 2 and 3: so the copy is made before stage 2, and this issue
is given together with all others; answers are the same frozen objects at every call. Issues of stages 1 and 2 are given together, in the order
of the packs, and `pack` is the pack's key when it is a text of the form `^[a-z][a-z0-9_]{0,29}$` (read with a guard: a proxy never makes it throw another error), else `#<index>`. The message names the number of issues and the first
five, never a whole pack; a path in it is cut after 60 characters. `get` answers null for an unknown key, also for `__proto__` and `constructor`. The given array and packs are never changed or kept.
`keys()` and `all()` keep the order of the given list, the same frozen list at every call. Something other than an array is a `TypeError`, as in the country packs; a hole is judged like
`undefined`.

**`packs/index.ts`** imports the JSON files (`import first from './<key>.json' with { type: 'json' }`) and exports the list `FILES`, one import and one entry each; it has no entry yet, and
steps TIP1S09 and TIP1S10 add theirs. **No test asserts that `FILES`, `PACKS` or `shippedPacks()` is empty or has a fixed length**: the next steps add packs and may not change the tests of
this one. It stands beside the files and not in `src/`, because the names of the packs are an industry's words. `src/packs.ts` freezes each file and then the list as `PACKS`, whatever `FILES` is already
(test/lists.test.ts asks both of every exported list, and TIP1S09 may not change `src/`). The value of a JSON import is widened by TypeScript (`type: string`) and nobody has checked it, so
`PACKS` is `readonly unknown[]` and **`shippedPacks()` is where a checked, typed and frozen `IndustryPack` comes from**: no cast of unchecked data, nothing is checked or copied when `src/index.ts` is loaded, and
`"sideEffects": false` stays true.

**`shipped.test.ts`** is the test every later pack joins by itself, a loop over `FILES` as they stand, one `it` for each, titled by its place in the list (`shippedPacks()` is called only inside an `it`, or one broken
pack takes the whole file down): `checkPack` gives `[]`; the file is named `<key>.json` (its form is the formatter's
business, `pnpm lint` holds it); `wordsFor(pack, 'en')` and `wordsFor(pack, 'sv')` give all forms, none empty, for every word of `WORD_KEYS` (a pack may leave a word out, as
`services` does: the test never asks that `pack.words` holds it); every icon is known. One case stands whatever the list holds (`shipped: the list`): it compares the list
of `.json` files in `packs/` with the list of `packs/index.ts` (`// @vitest-environment node`), so a forgotten line fails.

Tests use `samplePack()` and copies of it with another key, prefix and ids. The `registry:` cases hold at least: a duplicate key, prefix and field id, each at the later pack; issues of
stages 1 and 2 together in the order of the packs; frozen answers, the same at every call; the unchanged input; the order of `keys()`; an unknown key, `__proto__` and `constructor`; a key
of 500,000 characters (a short message); no array, a hole; a proxy that throws and one that lets everything through; the first five issues in the message. Look at what of country-packs' registry can be written the same way (it throws after the first stage with issues and its `deepFreeze` stops at what is
already frozen: neither fits here); nothing is imported from it (this package
imports no workspace package).

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- Print this step's own checks and repair until they pass; those that read your report or the log come last: `node -e "for(const c of
  require('./autobuild/plan.json').steps.find(s=>s.id==='TIP1S08').checks)console.log(c.cmd||c)"`
- **Full verify, last.** It takes 20 to 60 minutes in this container and the gate does not run it for this step; it reads your report line and the last line of this step's own log. In the
  background: `mkdir -p .tmp && rm -f .tmp/tip1s08-verify.log && nohup sh -c 'pnpm verify; echo "TIP1S08 verify exit $?"' > .tmp/tip1s08-verify.log 2>&1 &`, then wait with calls under ten
  minutes, repeated until the last line is there: `timeout 540 sh -c 'until tail -n 1 .tmp/tip1s08-verify.log | grep -q "^TIP1S08 verify exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when it is `TIP1S08 verify exit 0`, write `Verify: exit 0` on a line of its own in the report, and `Verify time: <seconds> s`. Never write that log by hand.
- **When it fails.** A failing test of this track: repair the code, then run it again. A failing test elsewhere: run its file alone. If it passes alone, **one second full run at most, never
  until green**; if it fails alone, or the second run fails too, report `STATUS: BLOCKED`. **No known cause excuses a red**: `main`, merged before TIP1S05, has repaired the clock of
  `packages/db/test/id/id.test.ts`, so a red in a test that compares ids is a finding like any other. In every case the test's name, its error and both results stand under `For the chain
  session:` in the report as a finding with an id `TIP1-F08-1`, `-2` … (a test that fails now and then is a finding for the keeper). Never a skip, a retry, a raised limit or timeout, a
  loosened test or check.
- Under `autobuild/` write only `autobuild/reports/TIP1S08.md`. A line `Rule 14:` in it says what was searched and used (or "nothing generic, no search").
- Decisions go into `docs/DECISIONS.md` under `## Final build, track TIP1` at the end of that section, one line each, starting `- TIP1S08:`; also every choice no brief settles.
- Test titles named here are the text of the `it`, not of its `describe`; counts are minimums. `await fc.assert(...)` (the lint refuses it without `await`).
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks.

## Done when

- the tests pass in both environments, nothing skipped, titles starting `registry:` (12 in each of the two) and `shipped:` (1)
- `node -e "import('./packages/industry-packs/src/index.ts').then(m=>console.log(m.PACKS.length))"` prints a number (0 today; no test says so)
- `src/index.ts` exports `PACKS, createPackRegistry, shippedPacks, PackRegistryError` and the types; the browser bundle builds
- docs/DECISIONS.md has a line on ids across packs and one on how `PACKS` is made
- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)

## Out of scope

- The packs themselves (TIP1S09, TIP1S10); packs in the database (TIP8, TIP13).
