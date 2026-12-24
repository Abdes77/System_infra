# TIP1S10 · Packs for boats and services

## Outcome

Two packs that prove the format is not made for cars: `boats`, with another measure and two identifiers of equal weight, and `services`, an industry without units. (Q48.108)

## Read

- packages/industry-packs/packs/vehicles.json, packs/index.ts, test/packs/vehicles.test.ts (TIP1S08, TIP1S09: follow their form); src/types.ts, src/lists.ts
- docs/research/dealership/pack-facts.md (its head; add your table below); autobuild/SPEC.md: "The three packs"

**What every step of this track must know.** `packages/industry-packs` (`@erp/industry-packs`) holds industry packs: data that gives a company its industry's words, classes and fields.
Nothing uses it yet. It is **pure**: no Node built-in, no input or output, no clock, no randomness; it may import `zod` and nothing else (not even another package of the workspace). Its
source loads in plain `node` (type stripping): no `enum`, no `namespace`, no parameter properties, no decorators; relative imports name the `.ts` file; JSON is imported with `with { type:
'json' }`; no `export *` in an `index.ts`. **Neutral words**: an industry's word (car, boat, tyre, workshop, dealer, bil, båt …) only in `packages/industry-packs/packs/` and
`packages/industry-packs/fixtures/`; in `src/` and in names of files, keys and types never. The check `no-crm-code` also refuses `deal`, `contact`, `company`, `companies` in `src/` as
identifier or in a string. **Two greps of the gate** over `packages/industry-packs/src`, comments included: none of `new RegExp`, `eval(`, `new Function`, `from 'node:`, `from '@erp/` may
stand anywhere in it (a regular expression is a literal of our own code). Every lookup by a key that a pack or a text brings goes through `Object.hasOwn` or a `Map`: `constructor`,
`toString` and `__proto__` are unknown keys like any other. No unit test asserts a time on the clock; where work must stay linear, count it or compare n with 4n with a wide margin. No text,
name or list is copied from a product. Money is in minor units with a currency. No tax rate is typed or guessed.

## Owns

- packages/industry-packs/packs/boats.json, packs/services.json, their imports and entries in packs/index.ts, test/packs/boats.test.ts, test/packs/services.test.ts; the table for boats in
  docs/research/dealership/pack-facts.md; DECISIONS lines

## Do not change

- packages/industry-packs/src as a whole and test/shipped.test.ts; packs/vehicles.json; other rows of pack-facts.md. What the format cannot say goes under `Format gaps:` in the report.

## Interfaces

**What the packs of this track hold**: the ten words of this part (`unit, seller, buyer, owner, branch, identifier, intake, usage, price, equipment`; five forms each, `en` and `sv`), modules
from `MODULE_KEYS`, **no role set** (`"roleSets": []`), **no section but `suppliers`**, with empty lists (no supplier exists yet, TIP7 adds the keys). Parts 49 to 58 add their words,
sections, role sets and lines later. All of it is written by us: no text, name or list taken from a product, a competitor's page or the projects `docs/SPEC.md` section 4 names. Plain, short
words a person of the trade would use; Swedish as a native speaker writes it (definite forms are one word: `båten`), with the note that a Swedish speaker reads them once later. No amount,
rate, tax, address or supplier's name anywhere. Fields: what a buyer asks about first, ten to twenty in all, types only of `PACK_FIELD_TYPES`, `order` in tens from 210, option ids in
English, at most 10 `indexed`. Ids are made once with `node -e "import('./packages/db/src/id.ts').then(m=>console.log(m.newId()))"` and never by hand.

**`boats`**: a boat yard and dealer. `prefix` `bt`, names "Boats" / "Båtar", `playbook` `boat-dealer`, modules `unit, buying, preparation, pictures, listings, work, billing, sales, storage,
figures, suppliers`, `sections: { "suppliers": {} }`. `unit` is boat, boats, a boat, the boat, the boats and båt, båtar, en båt, båten, båtarna; "price", "owner" and others neutral where
that is right. Classes `bt_motor_boat` (icon `boat`), `bt_sailing_boat` (`sailboat`), `bt_outboard_engine` (`engine`), `bt_trailer` (`trailer`): `measure` `hours` with `h` for the first
three, `null` for the trailer; `storable` true for all but the engine. Identifiers `bt_hull` (a pattern wide enough for `BT-1` and `BT-3`, `check` `iso10087`, `scan` true) and
`bt_engine_number` (free letters and digits); a motor boat has both and they are of equal weight, `main` is the hull number only because one must be; the engine has only the engine number;
the trailer a serial number of its own, `bt_trailer_number`. Fields such as length, beam, draught, weight (numbers with `unitOf`: `m`, `kg`, `kW`), fuel, engine make. State words of a yard;
15 to 30 pieces of equipment.

**`services`**: a cleaning or installation company. `prefix` `srv`, names "Services" / "Tjänster", `playbook` `null` (no playbook fits both trades), modules `work, billing, figures`,
**`unit: null`**, `fields: []`, `sections: {}`. Words: the ten with what such a company says (`seller`: contact for the customer or sales person, `buyer`: customer / kund, `branch`: team or
office …); `unit` and other words that this trade never needs stay out and fall back to the neutral ones. The words "visit", "site" and "team" come with part 54, they are not of the ten. The
pack proves: nothing about units appears anywhere (`packObjects` is `[]`, `publicUnitFields` is `[]`, no class, no identifier).

**Facts have a source that you read yourself, on the day you read it.** `docs/research/dealership/pack-facts.md`: one table per pack, a row per fact with the columns `id`, fact (one
sentence), source (title and address), read on (`YYYY-MM-DD`), `confirmed: true` or `confirmed: false`, used at (**a path of the pack that exists**, such as `unit.identifiers[0].pattern`).
`true` only when you opened the source in this step and it says so; a search result's snippet, your own memory and this brief are no sources. What could not be read stays with `confirmed:
false` and the sentence "not read: <why>"; it is no reason to stop. Prefer the text of a law or an authority over an encyclopedia; a standard behind a payment is not bought: a law that
repeats its rule serves. Use the web tools of your session (WebSearch, WebFetch); direct downloads from this machine reach only package registries and GitHub. Send nothing about the owner or
the project to any service. **The reviewer opens every source marked `confirmed: true`** and lists in the review report, under `Sources opened:`, each fact id with the address and what it
says; what does not hold becomes `confirmed: false`. Never quote more than a sentence; no PDF is added to the repository. **The three facts these packs must have**, with these ids: `BT-1`
the form of a hull number (ISO 10087; Directive 2013/53/EU, annex I, 2.1, and its implementing regulation: country, maker, serial number, month and year of making, model year; 14 characters
without the hyphen), at `unit.identifiers[0].pattern`; `BT-2` its check digit or the lack of one, **and where**: the name `iso10087` is in the design, the arithmetic is TIP9's, so write
clearly what the source says, at `unit.identifiers[0].check`; `BT-3` the form in the United States (33 CFR part 181: 12 characters, which a pattern of 14 would refuse: choose one that admits
both, `^[A-Z0-9]{12,14}$` or wider, and say so), at `unit.identifiers[0].pattern`. `services` rests on no fact.

**Tests**: `boats.test.ts` as `vehicles.test.ts` does it (`theCap` of `unit` in Swedish is `Båten`; five invented hull numbers that fit, five that do not; a trailer has no measure; a class
with two identifiers; the ids `BT-…` of pack-facts.md as the vehicles' test does it), `services.test.ts` for the proof above, and that every word answers in `en` and `sv`. One case over all
three: `createPackRegistry` with the three raw files makes a registry; no key, prefix or id twice.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- Print this step's own checks and repair until they pass; those that read your report or the log come last: `node -e "for(const c of
  require('./autobuild/plan.json').steps.find(s=>s.id==='TIP1S10').checks)console.log(c.cmd||c)"`
- **Full verify, last.** It takes 20 to 30 minutes and the gate does not run it for this step; it reads your report line and the last line of this step's own log. In the background: `mkdir
  -p .tmp && rm -f .tmp/tip1s10-verify.log && nohup sh -c 'pnpm verify; echo "TIP1S10 verify exit $?"' > .tmp/tip1s10-verify.log 2>&1 &`, then wait with calls under ten minutes, repeated
  until the last line is there: `timeout 540 sh -c 'until tail -n 1 .tmp/tip1s10-verify.log | grep -q "^TIP1S10 verify exit "; do sleep 10; done'`. Change nothing meanwhile. Only when it is
  `TIP1S10 verify exit 0`, write `Verify: exit 0` on a line of its own in the report, and `Verify time: <seconds> s`. Never write that log by hand.
- **When it fails.** A failing test of this track: repair the code, then run it again. A failing test elsewhere: run its file alone. If it passes alone, **one second full run at most, never
  until green**; if it fails alone, or the second run fails too, report `STATUS: BLOCKED`. In every case the test's name, its error and both results stand under `For the chain session:` in
  the report as a finding with an id `TIP1-F10-1`, `-2` … (a test that fails now and then is a finding for the keeper). Never a skip, a retry, a raised limit or timeout, a loosened test or
  check.
- Under `autobuild/` write only `autobuild/reports/TIP1S10.md`. A line `Rule 14:` in it says what was searched and used (or "nothing generic, no search").
- Decisions go into `docs/DECISIONS.md` under `## Final build, track TIP1` at the end of that section, one line each, starting `- TIP1S10:`; also every choice no brief settles.
- Test titles named here are the text of the `it`, not of its `describe`; counts are minimums. `await fc.assert(...)` (the lint refuses it without `await`).
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks.

## Done when

- `shipped.test.ts` finds both packs by itself; the two test files pass with titles starting `boats:` (8), `services:` (6), `three:` (1), nothing skipped
- `checkPack` answers `[]` for the three files (the step's own check runs it in plain Node); `PACKS.length` is 3
- docs/research/dealership/pack-facts.md has a row for each fact id above, complete, and the test compares the lists
- the report has the lines `Format gaps:`, `Not confirmed:` and `Copied text: none`
- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)

## Out of scope

- Role sets, sections and words of later parts; storage itself (part 56); the arithmetic of a check digit (TIP9).
