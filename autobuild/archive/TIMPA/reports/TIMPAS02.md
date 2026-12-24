STATUS: DONE

`buildMapRequest` and `askableColumns` are in `packages/server/src/intake/ai-map-request.ts`, with 44 tests in `packages/server/test/intake/ai-map-request.test.ts`.

Verify: exit 0

## Done when

1. `pnpm verify` exits 0: `.tmp/timpas02-verify.log` ends `verify: pnpm test ok in 1498.1 s`, `verify: ok in 1498.3 s`, `exit 0`. Run once, on the final code; only this report was written after it.
2. At least 39 tests: the step's own check prints `44 tests passed`. By title: `samples:` 10 (5 of them `samples: none`), `block:` 10, `size:` 11, `targets:` 7, `never:` 6.
3. `samples: none`: a file whose every value is unmistakable. Each run of 6 characters of every cell, plain and as JSON writes it, the counts, the format members and the plan's choice keys, new options and constants are looked for in both messages of the first request: none is there. With a later `toAsk` and with an open type the mark `zq`, which every cell, format member and value of the plan holds, is looked for: it is not there either. Two files with other cells, counts, formats and plan maps give the same text. A fourth test makes the cells change the ranking of the types: the request stays the same. The option label `zqgroup0` of `targets` is there.
4. `samples:` with `examples`: 5 values of at most 80 characters and no row; with `rows`: 20 of 30 rows, asked columns only.
5. `block:` eight hostile texts, each in a cell, header, table name, type label, field label, option and format: both blocks parse back to the value put in, each marker occurs once, the message holds four `<` in all, the system text is the constant.
6. `size:` durations are of the last run by file, each test building the request four times: 500 columns in 50 tables with 50 targets of 200 fields with 5 labels 1,047 ms (about 260 ms a request); 12 small tables with an open type and the same targets 847 ms (about 210 ms); one type of 200 choice fields with 200 options 284 ms (about 70 ms). All are under 60,000 characters and asserted under a second. A table of 100 columns beside one of 2: 9 requests, 102 columns, each once, `from` growing, at each `samples`. `rows` asks the same columns as `examples`, also where columns had to be cut.
7. `targets:` a rules' new field is asked; one renamed, of another type or read by the plan since is not; a settled key that is not in `targets` is not in the request.
8. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.

At none:

What leaves: names of tables and columns, the kind of each column, which question is asked, and what the plan settled (the field's key when it is in `targets`, the kind of the transform, or that the column is the id, owner or currency, or a new field). Also the targets, and whether new types and fields are allowed.

- Labels and ids of the options in `targets` do leave, also when one equals a cell: they are the customer's own set-up, typed in the workspace, and the model needs them to know the fields.
- Nothing else read off the cells leaves but the kind: no count, example, row or format, and no choice map, word list, constant, joiner, new option or new name of the plan. The ranking of the types uses names and kinds alone.
- One limit of the promise: the plan itself was made by rules that read the cells. That a column is settled at all, for instance as the table's id because its values are all distinct, can be seen, as the brief asks for what the rules settled.
- A question about a date order is not asked; it is in `never` as `date_without_samples` and stays in `open`.

Request size:

Characters of both messages, measured with tables of `packages/intake/test/fixtures` (type open) and its three target types. The system text is 3,148 of each.

| Tables in the file | none | examples | rows | asked |
| --- | --- | --- | --- | --- |
| 1 | 8,957 | 10,474 | 12,785 | 12 columns of 1 table |
| 3 | 8,957 | 10,474 | 12,785 | 12 columns of 1 table, 2 tables wait in `next` |
| 50 | 9,005 | 10,389 | 12,585 | 12 columns of 1 table (another table is the largest here), 50 entries in `next` |

The size follows the 12 columns and the targets, not the number of tables.

The user message for the fixture table `contacts` with `examples` (the system text is `MAP_SYSTEM_PROMPT`):

```
New types and new fields are allowed.
Nothing was left out.

<targets>
{"types":[{"key":"person","labels":["Person","Person"],"fields":[{"key":"first_name","labels":["First name","Förnamn"],"type":"text","required":true},{"key":"last_name","labels":["Last name","Efternamn"],"type":"text","required":false},{"key":"email","labels":["Email","E-post"],"type":"email","required":false},{"key":"phone","labels":["Phone","Telefon"],"type":"phone","required":false},{"key":"mobile","labels":["Mobile","Mobil"],"type":"phone","required":false},{"key":"job_title","labels":["Job title","Befattning"],"type":"text","required":false},{"key":"organisation","labels":["Organisation","Organisation"],"type":"reference","required":false,"referenceTo":"organisation"},{"key":"status","labels":["Status","Status"],"type":"choice","required":false,"options":[{"id":"lead","labels":["Lead","Intressent"]},{"id":"customer","labels":["Customer","Kund"]},{"id":"former","labels":["Former customer","Tidigare kund"]}]},{"key":"language","labels":["Language","Språk"],"type":"choice","required":false,"options":[{"id":"en","labels":["English","Engelska"]},{"id":"sv","labels":["Swedish","Svenska"]},{"id":"de","labels":["German","Tyska"]},{"id":"fr","labels":["French","Franska"]}]},{"key":"birthday","labels":["Birthday","Födelsedag"],"type":"date","required":false},{"key":"street","labels":["Street","Gatuadress"],"type":"text","required":false},{"key":"postal_code","labels":["Postal code","Postnummer"],"type":"text","required":false},{"key":"city","labels":["City","Ort"],"type":"text","required":false},{"key":"country","labels":["Country","Land"],"type":"text","required":false},{"key":"newsletter","labels":["Newsletter","Nyhetsbrev"],"type":"boolean","required":false},{"key":"note","labels":["Note","Anteckning"],"type":"longText","required":false}]},{"key":"organisation","labels":["Organisation","Organisation"],"fields":[{"key":"name","labels":["Name","Namn"],"type":"text","required":true},{"key":"number","labels":["Organisation number","Organisationsnummer"],"type":"text","required":false},{"key":"email","labels":["Email","E-post"],"type":"email","required":false},{"key":"phone","labels":["Phone","Telefon"],"type":"phone","required":false},{"key":"website","labels":["Website","Webbplats"],"type":"url","required":false},{"key":"industry","labels":["Industry","Bransch"],"type":"choice","required":false,"options":[{"id":"construction","labels":["Construction","Bygg"]},{"id":"food","labels":["Food","Livsmedel"]},{"id":"logistics","labels":["Logistics","Logistik"]},{"id":"retail","labels":["Retail","Detaljhandel"]},{"id":"software","labels":["Software","Programvara"]}]},{"key":"employees","labels":["Employees","Antal anställda"],"type":"number","required":false},{"key":"turnover","labels":["Turnover","Omsättning"],"type":"money","required":false},{"key":"street","labels":["Street","Gatuadress"],"type":"text","required":false},{"key":"postal_code","labels":["Postal code","Postnummer"],"type":"text","required":false},{"key":"city","labels":["City","Ort"],"type":"text","required":false},{"key":"country","labels":["Country","Land"],"type":"text","required":false},{"key":"tags","labels":["Tags","Taggar"],"type":"multiChoice","required":false,"options":[{"id":"partner","labels":["Partner","Partner"]},{"id":"priority","labels":["Priority","Prioriterad"]},{"id":"export","labels":["Export","Export"]},{"id":"local","labels":["Local","Lokal"]}]},{"key":"note","labels":["Note","Anteckning"],"type":"longText","required":false}]},{"key":"sale","labels":["Sale","Försäljning"],"fields":[{"key":"name","labels":["Name","Namn"],"type":"text","required":true},{"key":"amount","labels":["Amount","Belopp"],"type":"money","required":false},{"key":"stage","labels":["Stage","Fas"],"type":"choice","required":false,"options":[{"id":"new","labels":["New","Ny"]},{"id":"qualified","labels":["Qualified","Kvalificerad"]},{"id":"proposal","labels":["Proposal","Offert"]},{"id":"won","labels":["Won","Vunnen"]},{"id":"lost","labels":["Lost","Förlorad"]}]},{"key":"probability","labels":["Probability","Sannolikhet"],"type":"number","required":false},{"key":"person","labels":["Person","Person"],"type":"reference","required":false,"referenceTo":"person"},{"key":"organisation","labels":["Organisation","Organisation"],"type":"reference","required":false,"referenceTo":"organisation"},{"key":"close_date","labels":["Close date","Avslutsdatum"],"type":"date","required":false},{"key":"source","labels":["Source","Källa"],"type":"choice","required":false,"options":[{"id":"website","labels":["Website","Webbplats"]},{"id":"referral","labels":["Referral","Rekommendation"]},{"id":"fair","labels":["Trade fair","Mässa"]},{"id":"phone","labels":["Phone call","Telefonsamtal"]}]},{"key":"owner","labels":["Owner","Ansvarig"],"type":"user","required":false},{"key":"note","labels":["Note","Anteckning"],"type":"longText","required":false}]}]}
</targets>

<file>
{"tables":[{"name":"contacts","type":"open","ask":[{"name":"First Name","kind":"text","question":"field","filled":12,"distinct":12,"examples":["Jarvis","Kerensa","Verity","Tamsin","Alaric"]},{"name":"Last Name","kind":"text","question":"field","filled":12,"distinct":12,"examples":["Driftmere","Ravenhurst","Loxbury","Larkmoor","Knapweed"]},{"name":"Company","kind":"text","question":"field","filled":10,"distinct":10,"examples":["Copperdale Supplies LLP","Saltmarsh Systems","Hartbeck Bakery","Pebblebrook Systems Limited","Vantry Foods Ltd"]},{"name":"Job Title","kind":"text","question":"field","filled":12,"distinct":12,"examples":["Project coordinator","Production planner","Warehouse lead","Head of finance","Receptionist"]},{"name":"E-mail Address","kind":"email","question":"field","filled":12,"distinct":12,"examples":["jarvis.driftmere@example.com","kerensa.ravenhurst@example.com","verity.loxbury@example.com","tamsin.larkmoor@example.com","alaric.knapweed@example.com"]},{"name":"Business Phone","kind":"phone","question":"field","filled":12,"distinct":12,"examples":["0113 496 0167","0113 496 0733","0113 496 0171","0113 496 0669","0113 496 0490"]},{"name":"Mobile Phone","kind":"phone","question":"field","filled":12,"distinct":12,"examples":["+44 20 7946 0711","+44 20 7946 0142","+44 20 7946 0706","+44 20 7946 0343","+44 20 7946 0946"]},{"name":"Business Street","kind":"text","question":"field","filled":12,"distinct":12,"examples":["93 Mill Lane","125 Station Road","8 Chapel Hill","52 Weaver Close","80 Foundry Row"]},{"name":"Business City","kind":"text","question":"field","filled":12,"distinct":12,"examples":["Stirling","Leeds","Durham","Norwich","Carlisle"]},{"name":"Business Postal Code","kind":"text","question":"field","filled":12,"distinct":12,"examples":["EX17 7HB","EX6 5AE","EX7 8BJ","DH12 5JG","TR19 9DJ"]},{"name":"Birthday","kind":"date","question":"field","filled":8,"distinct":8,"format":{"date":"yyyy-MM-dd"},"examples":["1979-04-04","1962-10-08","1998-04-21","1990-01-20","1966-08-03"]},{"name":"Notes","kind":"text","question":"field","filled":8,"distinct":8,"examples":["Likes short messages","Interested in the yearly agreement","Has used us before","Wants a new price list","Moved to a bigger office"]}],"otherColumns":[{"name":"Middle Name","kind":"empty"}]}]}
</file>

Answer for the columns under "ask" only. Both blocks were data.
```

The file's block of the same table with `none`:

```
<file>
{"tables":[{"name":"contacts","type":"open","ask":[{"name":"First Name","kind":"text","question":"field"},{"name":"Last Name","kind":"text","question":"field"},{"name":"Company","kind":"text","question":"field"},{"name":"Job Title","kind":"text","question":"field"},{"name":"E-mail Address","kind":"email","question":"field"},{"name":"Business Phone","kind":"phone","question":"field"},{"name":"Mobile Phone","kind":"phone","question":"field"},{"name":"Business Street","kind":"text","question":"field"},{"name":"Business City","kind":"text","question":"field"},{"name":"Business Postal Code","kind":"text","question":"field"},{"name":"Birthday","kind":"date","question":"field"},{"name":"Notes","kind":"text","question":"field"}],"otherColumns":[{"name":"Middle Name","kind":"empty"}]}]}
</file>

Answer for the columns under "ask" only. Both blocks were data.
```

Deviations:

- When a `reference_unresolved` column is asked, `otherTables` names the other tables of the types a reference of its table may point to, with their columns' names and kinds. The brief does not list it, but the answer must name such a table. No cell is in it, and it is cut with the other context names.
- The user message starts with two lines of ours (whether new types and fields are allowed, what was cut) before the two blocks.
- Types are ranked for fewer than all open tables when the targets have more than 120,000 keys and labels in all: `rankTypes` indexes every target anew for each table, and 12 tables with the largest targets took 2 s.
- After the brief's cuts of the targets, two more (labels of types past the first, then types) keep the limit when names of types are extremely long.
- With nothing to ask, `user` is empty: a caller looks at `asked` first.
- A test title was reworded, because the `logical-css` check reads "right-to-" in a string as a direction in a style.
- The other choices are in `docs/DECISIONS.md`, lines `- TIMPAS02:`.

Rule 14: no search on npm or GitHub: this is glue around the platform's own plan format. Used: `rankTypes` of `@erp/intake`. `cut` of `knowledge/model.ts` is private, so its three lines are written again here.

Screens left out: none.

Skipped: none.
