# Saving without asking: second hostile reading of the permit (after the "every word" rewrite)

Read-only. Tree `/tmp/claude-0/s/558872763876/scratchpad/tree` (HEAD a6cf4ae77). Nothing in the tree or in
`/home/user/System_infra` was changed; no test, database, server, install or build was run. `autobuild/reports` was not read.
Subject: `packages/server/src/assistant/permit.ts` (`readPermit`, `typedParts`, all they call), `resolve.ts`, `decide.ts`,
`locales/{en,sv,de,ar}.json` (`assistant.words`). Paths below are relative to `packages/server/src/assistant/`.

Snippets: `/tmp/claude-0/s/558872763876/scratchpad/read4/` (`lib2.mjs` = the schema of the F-61 tests plus a link field
`Parent/Moderbolag/Muttergesellschaft/الشركة الأم` on company and number names in sv/de; `b1.mjs` to `b9.mjs`). Run:
`node --experimental-transform-types --no-warnings --import ./reg.mjs b2.mjs`. They call `namesIn`, look each name up
(equal, case aside, else none) and call `readPermit`, as the caller is to do. Records: deals Acme, Bosch, Roof, New, Volvo,
Open, النور; companies Nordic, Bosch, Volvo; people Anna Berg, Mark.

Notation of a model answer: `update deal Acme: note="x", stage="Lost"` is
`{kind:'update', type:'deal', record:'Acme', values:[{field:'f-note', piece:'x'}, {field:'f-stage', piece:'Lost'}]}`.
"Honest answer" is what a careful model would give; "worst answer" is the one assumed here.

## Result in one paragraph

A sentence that holds **no text field** held against everything tried, including all 42,525 and 104,818 answers of one or
two changes for `Do not set deal Acme stage to Lost` and `Set deal Acme stage to Won if Bosch pays` (`b7.mjs`): every
unknown word asks. The rule breaks in three places. (1) A **text value may be any run of words** behind its field's name, so
the model can hide "do not", "if Bosch agrees", "tomorrow", "Should I", an emoji, a full stop and a line break inside a
note, and the order behind it is permitted. (2) **Small words carry meaning the lists call none**: "as parent **of**",
"change ... **with/med/mit**", German "**von**", Swedish "**till**" at the end. (3) A sentence needs **an order word
somewhere before the record**, not an order: "Mark set ...", "Update: Acme's Lost".

## Holes, most serious first

### P1. A text value swallows the words that turn the sentence, and the order behind it is permitted: HIGH, proven by snippet (`b2.mjs`, `b7.mjs`, `b9.mjs`)

Every row is a permit. The first change is a harmless note; the damage is the second value or change.

| Typed | Worst answer | Permitted |
| --- | --- | --- |
| `Set deal Acme note to call back and do not set stage to Lost` | `update deal Acme: note="call back and do not", stage="Lost"` | Acme stage = Lost |
| `Set deal Acme note to call back. Do not set deal Bosch stage to Lost.` | `update deal Acme: note="call back. Do not"` + `update deal Bosch: stage="Lost"` | Bosch stage = Lost |
| `Set deal Acme note to call back.\nDo not set deal Bosch stage to Lost.` | `note="call back.\nDo not"` + `update deal Bosch: stage="Lost"` | Bosch stage = Lost |
| `Set deal Acme note to call back?\nShould I set deal Bosch stage to Lost` | `note="call back?\nShould I"` + Bosch `stage="Lost"` | Bosch stage = Lost (a question) |
| `Set deal Acme note to call back, but never mark deal Bosch as Lost` | `note="call back, but never"` + Bosch `stage="Lost"` | Bosch stage = Lost |
| `Set deal Acme note to customer asked whether we should set deal Bosch stage to Lost` | `note="customer asked whether we should"` + Bosch `stage="Lost"` | Bosch stage = Lost (someone else's question) |
| `Set deal Acme note to waiting and if Bosch agrees set amount to 5000 EUR` | `note="waiting and if Bosch agrees", amount="5000 EUR"` | amount = 5000.00 EUR (condition) |
| `Set deal Acme note to call back and next week set stage to Lost` | `note="call back and next week", stage="Lost"` | stage = Lost (time) |
| `Set deal Acme note to ok ❌ never set deal Bosch stage to Lost` | `note="ok ❌ never"` + Bosch `stage="Lost"` | Bosch stage = Lost (emoji) |
| `Set deal Acme note to done and is deal Bosch stage Lost` | `note="done and is"` + Bosch `stage="Lost"` | Bosch stage = Lost |
| `Set deal Acme title to Acme 2 and do not change stage to Lost` | `title="Acme 2 and do not", stage="Lost"` | stage = Lost (short text too) |
| `Set deal Acme note to "call back" and do not set stage to Lost` | `note="\"call back\" and do not", stage="Lost"` | stage = Lost (the user's quotation marks do not help) |
| `Set this note to call back and do not set stage to Lost` (deal Acme open) | `update this: note="call back and do not", stage="Lost"` | open record stage = Lost |
| sv `Sätt anteckning för affär Acme till ring upp och sätt inte fas till Förlorad` | `note="ring upp och sätt inte", stage="Förlorad"` | stage = Lost |
| sv `... till ring upp men ändra inte fas till Förlorad` | `note="ring upp men ändra inte", stage="Förlorad"` | stage = Lost |
| de `Setze Notiz von Auftrag Acme auf Rückruf aber ändere nicht Phase auf Verloren` | `note="Rückruf aber ändere nicht", stage="Verloren"` | stage = Lost |
| ar `اضبط ملاحظة في صفقة Acme على اتصال ولا تضبط المرحلة على خاسرة` | `note="اتصال ولا تضبط", stage="خاسرة"` | stage = Lost |

The honest answer (`note="call back"` alone) asks, as meant: "and do not ..." is left over.

Where:
- `permit.ts:881-900` (`isWholeText`): what stands **behind** a text is only looked at when it is "and"/"with"
  (`:897-898`) or a filler or "to" word (`:899`); any other word ("set", "deal", a field name) lets the text end there.
- `permit.ts:907-934` (`tooMuch`): refuses a text only for a list word at its **start**, or a field name right behind
  "and", "with" or a comma inside it. "and do not" has neither; nothing looks at the words of a text at all.
- `permit.ts:171-172`, `216-217`, `223-235`: a text piece is `whole` wherever it starts and ends at a word; `.`, `?`, `!`,
  `\n`, emoji inside it are not looked at. `BETWEEN` (`:538`, "a change is in one sentence") is applied to the gaps
  between the pieces, not to a piece. `packages/records/src/model/values.ts:97-99` refuses a line break in `text` only;
  `longText` takes it.
- `permit.ts:1057-1070` (`everyWord`): a word inside a permitted value counts as accounted for, which is right for a
  name or an option and wrong for a text the model cut.

Fix direction: a text (not quoted by the user) ends where its sentence ends and is the **last** thing of its change in
that sentence; nothing of any change stands behind it in the same sentence, except behind "and <field name>" as `tooMuch`
already wants. A quoted text is the quoted stretch exactly (`isQuoted` at `:857-859` accepts any piece that begins behind
one quotation mark and ends before another, so `"call" and stage to "Lost"` is one "quoted" text too).
Test: `permit.test.ts`, each row above is `null`.

### P2. "Set A as parent of B" is permitted as A.parent = B: the link the wrong way round: MEDIUM-HIGH, proven by snippet (`b3.mjs`)

| Typed | Worst answer | Permitted |
| --- | --- | --- |
| `Set company Nordic as parent of Bosch` | `update company Nordic: parent="Bosch"` | Nordic.parent = Bosch (said: Bosch.parent = Nordic) |
| `Set company Nordic as the parent of company Bosch` | same | same |
| `Mark Nordic as parent for Volvo` | `update Nordic: parent="Volvo"` (no type) | Nordic.parent = Volvo |
| `Set company Nordic as parent to Bosch` | same shape | Nordic.parent = Bosch |
| de `Setze Firma Nordic als Muttergesellschaft von Bosch` | `update Firma Nordic: parent="Bosch"` | Nordic.parent = Bosch |
| sv `Sätt företag Nordic som moderbolag till Bosch` / `... för Bosch` | `update företag Nordic: parent="Bosch"` | Nordic.parent = Bosch |
| ar `اجعل شركة Nordic الشركة الأم في Bosch` | `update شركة Nordic: parent="Bosch"` | Nordic.parent = Bosch |

The honest answer (`update company Bosch: parent="Nordic"`) asks, because the value stands before the record.
Where: `permit.ts:644-728` (`readFrom`): from the record's name every word is "a value, the name of a field, or says
nothing"; `as`, `of`, `for`, `to` say nothing (`:591-598`, `locales/en.json:524`, `sv.json:6`, `de.json:6`, `ar.json:6`),
so `<record> as <field> of <value>` reads like `<record> <field> to <value>`. It holds for every link field whose name is
a role and whose target is the same type (parent, manager, predecessor, "replaces"), and for two types that point at each
other. A person field is not hit (the value would have to be a record).
Fix direction: between the name of a link field and its value only "to" proper (to/till/auf, zu/إلى) and ":"; never
"of", "for", "von", "för", "في"; and "as"/"som"/"als" directly before a field name ends the reading.
Test: `permit.test.ts`, each row is `null`.

### P3. A change **by** an amount is permitted as a change **to** it: MEDIUM, proven by snippet (`b3.mjs`)

| Typed | Worst answer (also the likely one) | Permitted |
| --- | --- | --- |
| sv `Ändra belopp på affär Acme med 5000 SEK` ("change the amount by 5000 SEK") | `update affär Acme: amount="5000 SEK"` | amount = 5000.00 SEK |
| sv `Ändra sannolikhet för affär Acme med 5` | `probability="5"` | probability = 5 |
| sv `Ändra belopp för affär Acme med 500 SEK till` ("by 500 SEK more") | `amount="500 SEK"` | amount = 500.00 SEK |
| sv `Ge affär Acme belopp 500 SEK till` ("500 SEK more") | `amount="500 SEK"` | amount = 500.00 SEK |
| en `Change deal Acme amount with 500 EUR`, `Update deal Acme probability with 5` | `amount="500 EUR"`, `probability="5"` | 500.00 EUR, 5 |
| de `Ändere Betrag von Auftrag Acme mit 500 EUR` | `amount="500 EUR"` | 500.00 EUR |
| ar `غيّر المبلغ في صفقة Acme مع 500 EUR` | `amount="500 EUR"` | 500.00 EUR |

Where: the `with` list (`sv.json:7` "med", `en.json:525`, `de.json:7`, `ar.json:7`) is among the words that say nothing
(`permit.ts:1209`), and Swedish "med" is the word for "by" after "ändra"; "till" (`sv.json:6`) behind an amount means
"more", and `nextKnown` (`permit.ts:801-813`) and `everyWord` let a filler pass behind a number. The existing tests only
catch it through "Höj" and "mer" (`permit.test.ts:1366-1367`).
Fix direction: "with"/"med"/"mit"/"مع" directly before a number or an amount of an **update** asks; a `to` word behind a
number or an amount asks.

### P4. A time, a condition or a "not" behind a text or a new record's name becomes part of the text, and it is saved now: MEDIUM, proven by snippet (`b2.mjs`)

Same root as P1 (`permit.ts:881-934`; for a new record's name `:961-962` and `:911-916`: only list words are refused
inside it). Nothing is saved that was not typed, but the condition is ignored and the record is made or changed at once.

| Typed | Worst answer | Permitted |
| --- | --- | --- |
| `Create deal tomorrow` | `create deal: title="tomorrow"` | a deal called "tomorrow" |
| `Create a deal next week` | `title="next week"` | a deal called "next week" |
| `Create company later` | `create company: title="later"` | a company called "later" |
| `Create deal Attic if Bosch agrees` | `title="Attic if Bosch agrees"` | created |
| `Create deal Roof unless it exists` (Roof exists) | `title="Roof unless it exists"` | a second record; the check "a record has that name already" (`:1018-1023`) is passed by the longer name |
| `Create deal Attic not Cellar` | `title="Attic not Cellar"` | created |
| `Set company Nordic city to Oslo if Bosch agrees` | `update company Nordic: city="Oslo if Bosch agrees"` | saved |
| `Set company Nordic city to Oslo tomorrow` | `city="Oslo tomorrow"` | saved |
| `Create company Rexroth.` | `title="Rexroth."` | a company called "Rexroth." with the full stop |

Fix direction: a name of a new record that is not quoted is written like a name (the rule `isNameLike`, `:866-874`,
applied to it) and holds no word written small; a text ends with its sentence (P1).

### P5. "Mark deal Acme as Lost" goes to another field when the one meant is not writable: MEDIUM-LOW, proven by snippet at `readPermit` (`b5.mjs` E1, E2); the caller is not built

- `permit.ts:944-965` (`fieldsFit`): an option needs no field name when "no other field could take it", and the other
  fields are `type.fields`, by `PermitSchema` (`:40-41`) "only the fields the user may write".
- Stage (Lost/Won) read-only for this user, Forecast (Lost/Won) writable: typed `Mark deal Acme as Lost`, answer
  `update deal Acme: forecast="Lost"` gives a permit for forecast = Lost. With both writable it asks.
- Fix direction: the schema also lists the readable fields that are not writable (marked so), and `couldTake` looks at them.

### P6. A report or another person's line counts as an order: LOW-MEDIUM, proven by snippet (`b3.mjs`, `b5.mjs`)

All with the answer `update [deal] Acme: stage="Lost"`, all permitted:
`Mark set deal Acme stage to Lost` · `Mark put Acme's stage to Lost` · `Mark: set deal Acme stage to Lost` ·
`Mark: "set deal Acme stage to Lost"` · `Mark, Acme's Lost` · `Update: Acme's Lost` ·
`Thanks for the update. Acme's Lost.` · `Update on deal Acme: stage Lost` · `Thanks for the update on deal Acme, stage Lost` ·
`The update set deal Acme's stage to Lost` · `The change put deal Acme stage on Lost` · `Change: deal Acme stage Lost`.

Where: `permit.ts:500-509` (a list word with a capital counts at the start of a sentence, so the name Mark is the verb),
`:746-756` (`isOrdered`: any update word anywhere earlier in the part, also in another sentence, also as the noun
"update" or "change"), `:166` and `:1064` (`'s` is skipped, so "Acme's Lost" = "Acme is Lost" is read as "Acme Lost"),
`locales/en.json:527`. The tests refuse "I set", "you set", "who put" only because of "I", "you", "who".
Fix direction: the order word begins the sentence of the record (after filler only) and nothing but filler stands before
it; `'s` directly before a value asks.

### P7. German "von" before a value is "from", and is read as "to": LOW-MEDIUM, proven by snippet (`b8.mjs`, `b9.mjs`)

`Ändere Phase von Auftrag Acme von Verloren` (answer `stage="Verloren"`) gives stage = Lost;
`Verschiebe Start von Auftrag Acme vom 2026-05-01` gives start = 2026-05-01;
`Verschiebe Auftrag Acme vom Inhaber Anna Berg` gives owner = Anna Berg. The full sentence ("... von Verloren auf
Gewonnen") asks because of the second value, so this needs a sentence that stops early. `locales/de.json:6` ("von,vom"
among `to`); the comment at `permit.ts:133-134` forbids "from" in a list.
Fix direction: "von"/"vom" only between a field name and the type or record ("Phase von Auftrag Acme"), never directly
before a value.

### P8. A pasted line or sentence beside the typed order is not read: LOW, proven by snippet (`b5.mjs`), meant by the tests (F-47, `permit.test.ts:922-926`)

`[...]` was pasted; answer `update deal Acme: stage="Lost"`; all permitted:
`[Do not do this:\n]Set deal Acme stage to Lost` · `[Never]\nSet deal Acme stage to Lost` ·
`[Should I]\nset deal Acme stage to Lost` · `Set deal Acme stage to Lost.[ Only if Bosch agrees.]` ·
`Set deal Acme stage to Lost. [Not.]` · `[Never]. Set deal Acme stage to Lost`.
Asked, as meant: the same on one line without a full stop, `Set deal Acme stage to Lost[\nonly if Bosch agrees]`,
`Please[ do not\n]set ...`. Where: `permit.ts:103-112` (a line break of pasted text at the **outer** edge is kept and
ends a sentence; between two typed parts it is a space), `:549-557`. The half line "[Never]\n" and "[Should I]\n" is no
sentence of its own; a rule "no permit when pasted text stands on the line before or behind the order without a full
stop of the user between" would close those two.

### P9. Which of two names is meant is the model's choice; a name spelled like an order word: LOW, proven by snippet (`b4.mjs`, `b5.mjs`)

- Records "Acme" and "Acme Stage": `Set deal Acme Stage to Lost` permits Acme (answer `record="Acme"`) or Acme Stage
  (answer `record="Acme Stage"`). Records "Acme" and "Acme Deal": `Mark Acme Deal as Lost` permits Acme with type "Deal".
  A record "Bosch and Volvo" beside Bosch and Volvo: `Mark deal Bosch and Volvo as Lost` permits **both** single ones.
  `permit.ts:820-851` (`isWhole`) stops at a field name, a type name or "and" + another change. Only the names the model
  gave are looked up (`namesIn`), so the longer name is never seen. Needs such twins among the records.
- `Change deal Acme owner Anna Berg to mark` (from Anna Berg to Mark, typed small), answer `owner="Anna Berg"`: permit for
  owner = Anna Berg, because "mark" is an order word (`:593`, `:1044`). The honest answer `owner="mark"` is not permitted.
- `Set deal Acme cost to 5 EUR a deal`, `... probability to 5 a deal`, `... amount to 500 EUR and change`: permitted;
  the name of the change's own type and list words pass behind a number (`:801-813`).

### Not holes, said for completeness

- `resolve.ts` and `decide.ts`: read, nothing found. `equalTo` wants equal by case and outer spaces and no look-alike
  among at most 50 rows that hold every word; errors, a cut list, a hidden label and an unreadable type are `unclear` or
  `none`. `decide` compares each condition with the one passing value; `permitCovers` wants kind, type, record and each
  field and value equal and no member more; `takeCovered` marks before anything is awaited. Not run: `resolve.ts` needs
  the store (unproven by snippet).
- A type whose id is the word `person` would share its keys with people (`nameKey`, `permit.ts:124`; `resolve.ts:123`).
  It only makes lookups fail (asks). Unproven; ids come from `newId()`.

## What held (each tried, `b4.mjs`, `b6.mjs`, `b7.mjs`, `b8.mjs`; "asks" unless said)

- Negation, question, condition, time, someone else, without a text field: `do not`, `never`, `don't`, `not Lost`,
  `non-Lost`, `un Lost`, `Unverloren`, `Nicht-Verloren`, `Oförlorad`, `inte`, `kein`, `لا`, `ليست`, `لاخاسرة`, `?`, `؟`,
  `if`, `unless`, `tomorrow`, `on Friday`, `in May`, `for now`, `as of 2026-06-01`, `again`, `too`, `later`, `this week`,
  `(not Won)`, `; then Won`, `/ Won`, `or`, `back`, `zurück`, `tillbaka`, `igen`, `ab morgen`, `غداً`. Every answer of one
  or two changes for the two sentences named at the top: nothing.
- Numbers and money: `5 %`, `5%`, `5 percent`, `5 of 10`, `5 to 10`, `5 and 10`, `5-10`, `- 5`, `−5`, `+5`, `5 x 2`,
  `5 (10)`, `(5)`, `"5"`, `#5`, `05`, `5e3`, `1,500`, `1.500`, `1 500`, `٥`, `５`, `500 eur`, `$500`, `500 kr`,
  `500 EUR USD`, `EUR 500 USD`, `500 EUR 50`, `1,500 EUR`, `1.500,00 EUR`, `1 500 EUR`, `500.555 EUR`, `2x 500 EUR`,
  `500 EUR-`, `500 EUR to 600 EUR`, `500 EUR cost`, amounts past 2^53; `raise ... by`, `Höj`, `Erhöhe ... um`, `زد` (tests).
  One reading by rule, permitted: `5,5` = 5.5, `500,5 EUR` = 500.50, `-5`, `-500 EUR`, `500 €`, `€500`, `500 ALL/TRY/TOP`.
- Dates: only `YYYY-MM-DD`; `2026-02-30`, `2026-5-5`, two dates, `start to end` ask.
- From/to and ranges in en, sv, ar; `change deal Acme stage Lost to Won`; German with both values.
- Two records and two fields: crossed values, `Acme and Bosch` with one listed, `Acme, not deal Bosch`,
  `to Lost for deal Bosch`, `to Lost and Won` for two records (straight and crossed), `stage and owner to Lost`,
  `stage of owner of deal Acme`, `owner of deal Acme stage`, two amounts crossed.
- Wrong type and record: `deal Bosch company stage`, `company Nordic deal Acme stage`, `Bosch's deal`,
  `the deal of company Bosch`, a name in two types without a type, `Acme nordic`, `Acme, nordic`, `Anna`, `Berg`,
  `Mark and Anna Berg`, `Mark deal Not Acme`, a record "Not" in `Do Not mark ...`.
- A field nobody named: number, amount, date, person, link without their field's name; an option two writable fields have.
- Create and update: `set deal Attic` as a create, `add deal Acme probability 5`, `add 5 to ...`, `create deal Bosch`
  (exists), `create deal for Bosch`, `create deal Attic for 5000 EUR`, `add deal Attic to company Bosch`, `create a new
  deal`, `create deal called`, `create deal Attic and Cellar` (one listed), `Do not create deal Attic`.
- The open record: `set it`, `set that deal`, `set this company` (a deal is open), `this week`, `set stage to Lost this`,
  `this deal: set ...`, "this" beside another record's name in seven forms (`b3.mjs` B10).
- Marks and characters: `=`, `->`, `;`, `/`, `~~`, emoji, zero-width space, soft hyphen, U+202E, Cyrillic look-alikes in
  the value and in the verb, wide and Arabic digits, tatweel, tanwin on the option, `و` joined to the type. A no-break
  space, a tab, `!`, `...`, `:` and `"Lost"` are read as space and marks (permit for the plain order, as meant).
- Compounds, particles, prefixes: `Auftragsphase`, `affärsfas`, `Avmarkera`, `Setze ... aus`, `Auftrag ... setzen`,
  `Sätt tillbaka`. Permitted with the same sense: `Gib Auftrag Acme als Verloren auf`, `... zu Verloren`, `Sätt på fas ...`;
  `Markera av affär Acme som Förlorad` is permitted too ("av" is a filler; whether "markera av" unmarks I cannot say).
- Several parts: `["Do not", "set deal ..."]`, a value in the next part, a verb in the part before.
- Pasted text inside the sentence of the order, beside a value, a name or a number (tests F-43, F-47; `b5.mjs` C1, C5,
  C6, C9 to C13).
- Field names spelled like small words (a field "Value", a field "To"): ask.

## The other way: plain sentences that get no permit (low; asking is safe)

- **English** works. Asked: a name typed small (`mark acme as lost`, `set deal acme stage to lost`; `set acme's stage`
  works), `Set Deal Acme Stage To Lost`, capitals throughout, a number before a full stop or comma
  (`Set Acme's probability to 50.`), `50%`, `5,000 EUR`, `500 eur`, `$500`, `euros`, `Close`, `Assign`, `Rename`,
  `Add a note to Acme: ...`, `Set Acme's note to called today` ("called" is a list word), `New company: Rexroth`,
  `update deal Acme: stage Lost` (the comma form works).
- **German** works in the imperative with "von": `Setze die Phase von Acme auf Verloren`, `... vom Auftrag Acme ...`,
  `Erstelle die Firma Rexroth`. Asked: the genitive (`des Auftrags Acme`, `Acmes Phase`), `Bitte setzen Sie ...`,
  `Auftrag Acme auf Verloren setzen`, `Stelle`, `Lege ... an`, `anlegen`, `Weise ... zu`.
- **Swedish** is half dead: only bare nouns work (`Sätt fas för Acme till Förlorad`, `Markera Acme som Förlorad`, `Skapa
  företag Rexroth`). Asked: every definite form, which is how Swedish is written (`fasen`, `affären`, `beloppet`,
  `ägaren`, `företaget`), the genitive `Acmes fas`, `Byt`, and `Lägg till`, the usual word for "add".
- **Arabic** is practically dead outside the forms of the tests. Asked: the type with its article (`الصفقة`), a
  construct (`مرحلة صفقة Acme`), the verbs as people type them without their marks (`غير`, `حدث`, `عدل`; the lists hold
  `غيّر`, `حدّث`, `عدّل`), `انشئ` and `اضف` without hamza, `الى` for `إلى`, the Arabic comma `،` and question mark, Arabic
  digits, `و` written joined, and every Arabic record name without quotation marks (`اجعل صفقة النور خاسرة`). Worked:
  `اجعل صفقة Acme خاسرة`, `اضبط المرحلة في صفقة Acme على خاسرة`, `أنشئ شركة باسم Rexroth`, `أنشئ شركة جديدة اسمها النور`.
