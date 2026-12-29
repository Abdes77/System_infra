# TIMPKS04 · The dictionaries: which headers mean what, in English and Swedish

## Outcome

Two data files say which column headers mean which general concept, and `loadDictionary` hands them out.
They decide how much the rules can map without the AI, so they hold what people and programs really write
above such columns, and nothing that is a guess. (Q40.5, design M15)

## Read

- autobuild/SPEC.md: Q40.5; docs/design/part-40.md: M3, M15, and 14.3 "Headers" (its last paragraph)
- packages/intake/src/types.ts (`Dictionary`); packages/country-packs/src/vocabulary.ts line 2 (the JSON import)

## Owns

- packages/intake/dictionaries/en.json, sv.json (new), src/dictionary.ts, src/index.ts (export `loadDictionary`),
  test/dictionary.test.ts, test/language-differences.json; docs/DECISIONS.md (added lines)

## Do not change

- packages/intake/test/fixtures/**, test/score.ts and every earlier test. **Do not open the fixtures**: the
  dictionary is written from general knowledge, so that KIMP2b measures files nobody has seen.

## Concepts

The names are fixed here (TIMPKS02's targets use them). Each language file has at least 60 of them, each
with at least one header; add a concept only when a usual header has no place.

- `person.full_name`, `person.first_name`, `person.middle_name`, `person.last_name`, `person.salutation`, `person.email`,
  `person.email_2`, `person.phone`, `person.mobile`, `person.phone_2`, `person.fax`, `person.job_title`, `person.department`,
  `person.birthday`, `person.gender`, `person.language`, `person.newsletter`
- `organisation.name`, `organisation.number`, `organisation.vat_number`, `organisation.website`, `organisation.industry`,
  `organisation.employees`, `organisation.turnover`, `organisation.parent`, `organisation.type`
- `address.full`, `address.street`, `address.street_2`, `address.postal_code`, `address.city`, `address.region`, `address.country`
- `money.amount`, `money.currency`, `money.tax`, `money.discount`, `money.unit_price`, `money.cost`, `money.vat_rate`
- `item.name`, `item.number`, `item.quantity`, `item.unit`, `item.category`
- `record.id`, `record.name`, `record.type`, `record.status`, `record.stage`, `record.pipeline`, `record.probability`,
  `record.source`, `record.owner`, `record.owner_email`, `record.tags`, `record.priority`, `record.created_at`,
  `record.updated_at`, `record.start_at`, `record.closed_at`, `record.due_at`, `record.last_activity_at`,
  `record.next_activity_at`, `record.lost_reason`, `record.note`, `record.description`, `record.subject`, `record.active`
- `web.linkedin`, `web.facebook`, `web.instagram`

## Rules

- **D1** A header is listed as people write it (`"E-mail address"`, `"Förnamn"`). Two headers are the same when they
  are equal after lower case, accents folded and everything but letters and digits removed, so list `E-mail`
  once, not `Email`, `e-mail` and `E_MAIL`. No positional names (`Field 1`).
- **D2** A header under two concepts of one language is refused by the test. A word that means several things
  (`Name`, `Number`, `Type`, `Date`, `Value`, `Titel`, `Namn`, `Nummer`, `Datum`) is listed only under a concept where that
  is its usual meaning by itself, and otherwise not at all: an open column costs a question, a wrong one a
  wrong import. Only the bare `Name` and `Namn` go under `record.name`: TIMPKS09 trusts no table type that rests on
  them alone.
- **D3** The files hold general words. The concept names carry no key of a template's record type; headers
  such as `Company` are words of the outside world and allowed. In `src/*.ts` the four words of
  `tools/checks/no-crm-code.mjs` stay refused.
- **D4** Usual abbreviations of a language belong in its file (`Tel`, `Mob`, `Org nr`, `Addr`, `Zip`, `Postnr`), and English
  words Swedish files commonly use (`Status`, `Website`) in `sv.json` too, under the same concept as in `en.json`.
  The test refuses a header that stands under different concepts in the two files, unless it is named with a
  reason in `test/language-differences.json` (`{ "<header>": "<reason>" }`: words that truly differ between the
  languages). It is a file of its own so that TIMPKS09 may add a line.
- **D5** Every word of a listed header counts as a real word for TIMPKS05, which matches misspellings only. So list the
  usual headers with `contact` and `contract` (`Contact name`, `Contract start date`, `Kontaktperson`, `Avtalsdatum`) under
  the concept each one means.

## Interfaces

- `loadDictionary(languages: readonly string[]): Dictionary` (`src/dictionary.ts`): the union of the named languages in
  the given order, each concept's headers once. `sv-SE` means `sv`; an unknown language gives nothing and
  never throws; `[]` gives an empty dictionary. The result has no prototype keys a header or concept could hit
  (`Object.create(null)` or a frozen null-prototype object) and callers cannot change the files through it.
- JSON is imported with `with { type: 'json' }`.

**Decisions to write:** `- TIMPKS04: ` one line for D2's treatment of the ambiguous words, one for D3's reading of M15
(concept names are ours and general; headers are outside words), one for the unknown language.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- **Order of proof.** First this step's own checks, repaired until they pass. Print them (do not open the long
  autobuild/plan.json, never edit it); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPKS04').checks)console.log(c.cmd||c)"`
  Then the full verify, last and once. After its `exit 0` repeat nothing it contains.
- **Full verify.** `pnpm verify` takes 20 to 25 minutes here and the gate does not run it for this step. In the
  background: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpk-verify.log 2>&1 &` and wait with
  calls under ten minutes, repeated until the last line is there:
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpk-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when that line is `exit 0`, write `Verify: exit 0` on a line of its own in your report, and
  `Verify time: <seconds> s`. A failing test of this package: repair the code. A failing test elsewhere: run its file alone; if it passes, start the full verify
  again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised
  limit or timeout, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPKS04.md`; other files there belong to other tracks.
- Test titles named here are the text of the `it`, not of its `describe`; the counts are minimums.
- Decisions go at the very end of `docs/DECISIONS.md` under `## Final build, track TIMPK`, one line each, starting
  `- TIMPKS04:`. A choice you make that no brief settles gets such a line too.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's
  checks. TIMPKS10 and TIMPKS11 run the full verify on what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `dictionary.test.ts` passes with titles starting `D1:` … `D5:` and `load:`: at least 60 concepts and no
  concept without a header per file; both refusals proven on a made-up bad file as well as on the real ones;
  every concept of the list above exists in at least one file; merge, `sv-SE`, unknown and empty languages
- the report has `Headers:` (count per language) and says that no fixture was opened

## Out of scope

- Matching (TIMPKS05); binding concepts to a product's fields (TIMPP); a third language.
