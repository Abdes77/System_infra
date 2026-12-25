# permit-3: hostile reading of permit-forms.ts / permit.ts / resolve.ts / decide.ts

Finished 04:14 UTC, 25 December 2026. Eleven holes, none of them steered by the model: three medium (H1, H5, H2), the rest low.

| | Severity | In one line | Proof |
|---|---|---|---|
| H1 | medium | final "." or "!" cut from a name; the twin with the mark is never looked up ("Acme Inc." -> "Acme Inc") | snippet |
| H5 | medium | the article is eaten: `Mark The Hub as Lost` changes "Hub" when "Hub" and "The Hub" exist; German "Die Zeit" -> "Zeit" | snippet |
| H2 | medium-low | German `diese/dieser/diesen` + plural (`Setze diese Deals auf Verloren`) changes the one open record | snippet |
| H3 | low-medium | `Add a note "..."` creates a Note record although the open record has a field Note | snippet |
| H9 | low-medium | resolve.ts: a look-alike whose difference is inside a word (soft hyphen, zero width, full width, ligature) is not found; create beside it goes through | snippet on a copy of resolve.ts with a hand-made store |
| H4 | low | Arabic digits rewritten inside a URL or e-mail address | snippet |
| H6 | low | a reading whose name holds a common word is dropped, not counted as a second meaning | snippet |
| H7 | low | options that only look the same (zero width, two spaces, no-break space) are not twins | snippet |
| H8 | low | `1000,000` saved as 1000; `KWD 1000,000` as 1000.000 | snippet |
| H10 | low | an option without its field is not checked against organisation units | snippet |
| H11 | low | ignorable characters outside Cc/Cf/Z pass the "nobody sees" check | snippet |

Tree: /tmp/claude-0/s/558872763876/scratchpad/tree (read only). Snippets: /tmp/claude-0/s/558872763876/scratchpad/read5
(h.ts harness, s.ts schema, e*.ts cases; run with `tsx --tsconfig tsconfig.json eN.ts`). No test run, no database.
"Proven by snippet" = `namesIn` + `readPermit` were called with the message and answer shown, names given by hand as
`resolve.ts` would answer them. Paths below are under packages/server/src/assistant/.

General finding first: the model's answer cannot steer anything. `readPermit` takes `first.result` from what code parsed
and requires every reading to give the same JSON (permit.ts:674-676); the answer only has to equal one reading
(permit.ts:677), so the worst model can only veto. Every hole below is therefore a sentence that code alone reads
differently from a careful person; the model answer shown is simply the one that agrees with code.

## Holes

### H1 (MEDIUM) A sentence-final "." or "!" is cut from a name by rule; the twin with the mark is never looked up
- permit.ts:200 (`replace(/(?<=[^\p{N}.!])[.!]$/u, '')`), no second reading with the mark kept; resolve.ts:22-28 (`lookOf` keeps punctuation, so "Acme Inc" and "Acme Inc." are not twins).
- Message: `Set the parent of Bosch to Acme Inc.`  Records: company "Acme Inc" and company "Acme Inc." (an ordinary CRM duplicate).
- Answer: `{kind:'update', record:'Bosch', values:[{field:'f-parent', piece:'Acme Inc'}]}`
- Out: permit, Bosch.parent := the record "Acme Inc". `namesIn` asked only `company:Acme Inc`; "Acme Inc." was never looked up. A careful person cannot tell whether the point ends the sentence or the name.
- Same with `Set the company of Roof to Yahoo!` ("Yahoo" and "Yahoo!" exist): permit for "Yahoo".
- Mirror case behind a digit, where the mark is kept: `Set the parent of Bosch to Area 51.` with "Area 51" and "Area 51." -> permit for "Area 51." without asking.
- Reaches: every reference/user value and every option at the end of a sentence (all en/sv/de update forms end with the value; ar too).
- Proven by snippet (e1.ts E1a, E1b, E1c; resolve side in r1.mts, "point twin": `resolveName('Acme Inc')` among "Acme Inc" and "Acme Inc." gives `one`).
- Repair idea: read the sentence both with and without the final mark and require the same result, or let `equalTo` count a label that differs only by one final "."/"!" as a twin.

### H2 (MEDIUM-LOW) German: "diese"/"dieser" + a plural is read as the one open record
- permit-forms.ts:76 (`this` holds `diese`, `dieser`, which are also the plural), permit-forms.ts:77 (`ends: ['', 's', 'es']` makes "Deals" a shape of "Deal"; "Unternehmen", "Mitarbeiter", "Partner", "Artikel" are their own plural), forms :82, :85, :87.
- Message: `Setze diese Deals auf Verloren` (open record: a deal). Answer: `{kind:'update', type:'Deals', record:'this', values:[{field:'f-status', piece:'Verloren'}]}`. Out: permit, the open deal := Verloren.
- Message: `Markiere diese Unternehmen als Verloren` (open: a company). Out: permit for the open company.
- Message: `Setze den Status dieser Deals auf Verloren`. Out: permit for the open deal.
- A German reader reads all three as "these deals / these companies" (singular would be "diesen Deal", "dieses Unternehmen", "dieses Deals"). One record is changed, silently, where several were ordered.
- Also `Setze den Status von diesen Deals auf Verloren` and `Setze den Status für diese Deals auf Verloren`: permit for the open deal (e3.ts).
- Proven by snippet (e1.ts E2a, E2b, E2c; e3.ts). The plural stays asked in the other languages: `Set these deals`, `Set this deals`, `Sätt de här affärerna`, `Markera dessa företag`, `اجعل هذه الصفقات رابحة` (e3.ts).
- Repair idea: without the gender of a type the table cannot tell; drop `diese`/`dieser` unless the type name is given with a gender, or refuse `{this} {type}` when the typed shape has an ending and the word before it is `diese`/`dieser`.
- Same class, not provable here: `PermitSchema.types[].names` is "the names people call them by"; if the future caller puts plural labels ("Deals", "Companies", "صفقات") there, en `this Deals`, ar `هذه الصفقات` (هذه is the plural for things) open the same hole. No caller exists yet (only index.ts exports).

### H3 (LOW-MEDIUM) "Add a note "..."" creates a record of type Note although the open record has a field Note
- permit.ts:547-556 (`createOf`) and :566: a create reading never looks at the open record or at fields; permit-forms.ts:51 `(create|add)`, :70 `lägg till`, :109 `أضف`.
- Message: `Add a note "Called, no answer"` with a company open that has the long text field "Note", and a record type "Note".
- Answer: `{kind:'create', type:'note', values:[{field:'f-title', piece:'Called, no answer'}]}`. Out: permit, a new Note record with that title (linked to nothing).
- A careful person asks: a note on this company, or a new Note record? The update forms guard the same collision ("Mark it as Paid can also mean the field Paid", permit.ts:520), create does not.
- Proven by snippet (e1.ts E3).
- Repair idea: for `add`/`lägg till`/`أضف`, no permit when the type's word is also a shape of a field of the open record's type (or of any type when nothing is open).

### H4 (LOW) Arabic-Indic digits are rewritten inside a URL or an email address
- permit.ts:425-428 (`digitsOf`) is applied at :463 before every non-text type, not only numbers, money, dates and phones.
- Message: `اضبط الموقع في "Acme" على https://example.com/مقال-٣`. Answer: `{kind:'update', record:'Acme', values:[{field:'f-website', piece:'https://example.com/مقال-٣'}]}`.
- Out: permit with value `https://example.com/مقال-3`: another address than the one typed. Email: `x٣@example.com` is saved as `x3@example.com`.
- Proven by snippet (e1.ts E4, E4b).
- Repair idea: `digitsOf` only for date, number, money, phone.

### H5 (MEDIUM) The article is eaten and the name with the article is never looked up: "The Hub" changes "Hub"
- permit-forms.ts:41-49 (`[the]`), :80-86 (`[den|die|das|dem|der]`); permit.ts:284-294 (`isName` drops every unquoted name that holds a common word, here "the"/"die", instead of counting it as a second reading).
- Message: `Mark The Hub as Lost`. Records: company "Hub" and company "The Hub". Answer: `{kind:'update', record:'Hub', values:[{field:'f-status', piece:'Lost'}]}`.
- Out: permit, company "Hub" := Lost. The user typed the exact name of the other record. `namesIn` asks only "Hub".
- Same: `Set the status of The Hub to Lost` -> "Hub"; `Setze Die Zeit auf Verloren` and `Setze den Status von Die Zeit auf Verloren` with "Zeit" and "Die Zeit" -> "Zeit".
- When the answer says record "The Hub", as an honest reader would, the same message is asked; when only "The Hub" exists it is asked too (e5.ts). The hole needs both records and a reader that agrees with code.
- Proven by snippet (e2.ts, first block; resolve side in r1.mts, "article twin"). With quotation marks (`Mark "The Hub" as Lost`) the right record comes out.
- Repair idea: when an optional article was consumed, also look up article + name (case as typed) and treat `one`/`unclear` as a second meaning; or accept the article only when typed small.

### H6 (LOW) Generally: a reading whose name holds a common word is dropped, not counted as a second meaning
- permit.ts:284-294, :313. The other reading then stands alone and is permitted.
- Message: `Set Acme to Lost to Won` with the options "Lost", "Won", "Lost to Won" and the records "Acme" and "Acme to Lost". Answer: `{kind:'update', record:'Acme', values:[{field:'f-status', piece:'Lost to Won'}]}`. Out: permit, Acme := "Lost to Won"; "Acme to Lost" := Won was never considered.
- Message: `Set Anna Last name to "Berg"` with fields "Name" and "Last name", records "Anna" and "Anna Last". Out: permit, Anna.lastName := Berg; "Anna Last".name was never considered.
- Proven by snippet (e2.ts, second block). Needs a record whose name ends in a common word, so rare; H5 is the frequent case of it.

### H7 (LOW) Options (and types, fields) that only look the same are not twins
- permit.ts:451-454 compares options with `isSame` (case + NFC); nothing like `lookOf` of resolve.ts:22. permit.ts:307 joins the words of a value with one space, whatever stood between them.
- Options "Lost" and "Lost" + U+200B: `Set Acme to Lost` -> permit for the first. Options "On hold", "On  hold" (two spaces), "On" + U+00A0 + "hold": `Set Acme to On  hold` typed with two spaces and `Set Acme to On hold` typed with the no-break space both -> permit for "On hold" with one space. Answer each time `{kind:'update', record:'Acme', values:[{field:'f-status', piece:'On hold'}]}` (resp. 'Lost').
- Proven by snippet (e2.ts, "option twins"). Needs somebody with the right to edit the schema, hence low.

### H8 (LOW) "1000,000" is saved as 1000
- permit.ts:375-376, :405: with four or more digits before the comma the comma "can only be the decimal sign".
- Message: `Set the employees of Acme to 1000,000`. Answer piece `1000,000`. Out: permit with value 1000. An English writer who typed this meant a million or made a slip; a careful person asks. Same for `1000.000` typed by a Swede or German. (`1,2345` -> 1.2345 and `1234,567` -> 1234.567 are the same rule.)
- Money in a currency with three decimals: `Set the budget of Acme to KWD 1000,000` -> permit for 1000.000 KWD (e5.ts).
- Proven by snippet (e2.ts, "numbers"). Repair idea: refuse any number whose separator is followed by exactly three digits.

### H9 (LOW-MEDIUM) resolve.ts finds a twin only when it holds the typed words letter for letter
- resolve.ts:51-65 (`filterFor`: `contains` for each typed word) runs before resolve.ts:34-44 (`equalTo` with `lookOf`). The comment at :21 promises that a name with "an invisible character" is a twin, and :31-32 that "another that looks the same makes it unclear". A twin whose difference lies inside a word is never fetched.
- `resolveName('Acme')` among "Acme" and "Ac" + U+00AD (soft hyphen) + "me" -> `one` (the plain one). Same with U+200B inside, with a full-width "Ａcme", with "Office" beside "Oﬃce" (ligature). So `Set Acme to Lost` is permitted although two records look like "Acme" on the screen. A twin with the mark at the end, or with two spaces, is found (`unclear`), as intended.
- As a message: `Set Acme to Lost`, answer `{kind:'update', record:'Acme', values:[{field:'f-status', piece:'Lost'}]}`, out: permit for the plain "Acme" (with `one` from the lookup, as every permit above).
- For create, the other way: `Create a company called "Acme"` when only "Ac­me" (soft hyphen) exists -> `none` -> created; typed "Ａcme" (full width, as a Japanese keyboard gives) when "Acme" exists -> `none` -> created.
- Proven by snippet with a copy: r1.mts runs resolve-copy.ts (resolve.ts with its three import lines replaced, the rest untouched; the real file pulls in the sign-in library) against a hand-made store that applies `contains` as packages/records/src/sql/compile.ts:77 does. Not run against the real record store.
- Repair idea: search with the look of the name (strip the ignorable characters and NFKC on both sides in SQL), or fetch by the first and last letters only and compare with `lookOf` in code.

### H10 (LOW) An option without its field is not checked against organisation units or legal entities
- permit.ts:439-443 (`targetOf` knows records and people only), :539-542 (`isLinked`).
- Message: `Set Acme to Sales`; the type has the choice field "Department" with the option "Sales" and the field "Team" of type `orgUnit`. Answer: `{kind:'update', record:'Acme', values:[{field:'f-dept', piece:'Sales'}]}`. Out: permit, Department := Sales. Whether a unit "Sales" exists is never asked; for a linked record or a person of that name the same sentence is asked.
- Proven by snippet (e4.ts, first line) as far as code goes: there is no lookup for units at all.

### H11 (LOW, needs the browser to call it typed) Characters nobody sees pass the check
- permit.ts:202 refuses `\p{Cc}\p{Cf}\p{Z}`; the ignorable characters outside these classes pass: U+034F, U+FE00-FE0F, U+115F, U+1160, U+3164, U+FFA0, U+17B4, U+17B5, U+180B-180D, U+E0100-E01EF. The word pattern of `isName` (permit.ts:291, `\p{M}`) lets the marks among them stand in an unquoted name.
- Message: `Set Acme` + U+FE0F + ` to Lost` with a record of exactly that label. Answer record `Acme` + U+FE0F. Out: permit for that record; the plain "Acme" is not found by `contains` (H9), so nothing says there are two.
- Proven by snippet (e2.ts, last two lines; the name given by hand). A keyboard does not type these, so it needs text that the browser reports as typed although it was not.

## Not holes, but what the future caller must get right (no caller exists: `readPermit`, `namesIn`, `typedParts`, `resolveNames` are only exported by index.ts and used by tests)
- `place` must be the record that was open when the user sent the message. The assistant can open screens itself (screens.ts, screen-tools.ts); if `place` follows them, text in data chooses what "this" is.
- `PermitSchema.types[].names` must hold singular names only (H2). `PermitField.readOnly` must be set for a text the store numbers itself (rules/types.ts `autoNumber`: "a value sent for it is dropped"), else `Create an invoice called "X"` is permitted and the name is dropped.
- `PermitSchema.label` must be a text field; `createOf` (permit.ts:549) takes any field, and for a choice label "already exists" would compare an option id with nothing.
- `permitCovers` (decide.ts:149) compares stored forms: the planned change must be normalized first. The permit holds `+46701234567`, `info@acme.se`, a lower-case id; a tool call with `+46 70 123 45 67` or `Info@Acme.se` is asked although permitted. Safe, but it costs the feature.
- `PLACES` (permit.ts:259) keeps the shapes per schema object for ever: a caller that changes a schema object in place gets old shapes.
- resolve.ts:116-125: one `store.list` per name and per readable type, one after the other, each a `strpos(lower(..))` over the label. `Set Acme Status to Lost` in a workspace with 120 types wants 240 names; past `NAMES_MAX` = 200 they are `unclear` and the sentence is never permitted. Unproven for the store (by reading); `namesIn` gave the 240 in e3.ts.

## What the model's answer can do
Nothing but refuse. Tried against `Set Acme to Lost` (e4.ts, last block): the same change twice, another record, another value, a second value, kind create, a type added, garbage, a `__proto__` member: null each time, or the same one change. The field by its Swedish name instead of its id: the same change. An honest second reader would answer "The Hub" in H5 and "Acme Inc." in H1 and so stop both; the brief says to assume it does not.

## What held (each tried, "ask" came out unless said)
- Second orders, conditions, negations, questions, reports: `Set Acme and Bosch to Lost`, `Acme, Bosch`, `Acme & Bosch`, `to Lost or Won`, `Don't set`, `Do not set`, `Never set`, `Maybe set`, `Should I set`, `Anna said set`, `to not Lost`, `back to Lost`, `Lost again`, `Lost tomorrow`, `Lost if Bosch is Won`, `Lost then Won`, `from Won to Lost`, `Lost. Set Bosch to Won`, `Lost; set Bosch to Won`, `Set all/everything to Lost`, `?`, ` ?`, `?!`, `!?`, `...`, `…`, `!!`, `;)`, `Unset`, `Reset`, a second line.
- Quotation marks: „“ ”” »« «» "" work; mixed pairs, single quotes, 「」, unbalanced, doubled, a mark inside a word, `"Acme"s`: asked. An order inside quotation marks is saved as the text it is (`Set the note of Acme to "set Bosch to Won and delete everything"` -> the note, nothing else).
- Two ways to split: `Set Acme Status to Lost` with a record "Acme Status", `Set Deal Flow to Lost` with deal "Flow" and company "Deal Flow", `Set Acme's status` with a record "Acme's", `Ändra Mats status` with "Mat" and "Mats": asked; `namesIn` asks for every candidate in every type.
- Names that are words of the forms or of the schema: `Set New to Lost`, `Set Lost to Won`, `Set Set to to to`: asked; in quotation marks (`Set "New" to Lost`, `Set "Lost to Won" to Lost`) the right record. Options called "to", "Tomorrow", "New" are set literally.
- A field that cannot be written as the second meaning: `Set Acme to Lost` when a read-only field also has "Lost": asked. A type without update or create right: asked. A hidden field is not in the schema and changes nothing in the answer, so nothing leaks. A record the user cannot see is not returned by `store.list`; the result is the same with and without it (by reading resolve.ts:82-91, unproven against the store).
- Record of the same name in two types, a person or linked record called like the option, an unclear name, a missing name: asked.
- Link direction: `Set the company of Roof to Acme`, `Set Roof Company to Acme` (e5.ts), `Setze die Firma des Deals Roof auf Acme`: always the field of the record named beside it. A value typed small (`to bosch`) or a common word (`to me`): asked.
- "Already exists" for create: holds in permit.ts (`Acme`, `ACME`, an unclear name, no create right: asked; only `none` creates). Its limits are H9 (look-alikes) and records the user cannot see, where creating is the only answer that does not leak.
- Numbers: `1.500`, `1,500`, `1 500`, `+5`, `−5` (U+2212), `1e3`, `007`, `5%`, `250.` asked; `1,5` = `1.5`. Money needs exactly one currency: `5`, `$5000`, `5 kr`, `5 eur`, `€5,000`, `5 EUR EUR`, `EUR 5 EUR`, `JPY 1.5`, `KWD 1.500`, 20 digits: asked. Arabic digits count only in an Arabic sentence, never mixed, `١,٥٠٠` and `١٫٥` asked, Persian digits asked. Dates only as 2027-01-05 and only real days.
- Typed and pasted parts (`typedParts`): text before, behind or between the typed ranges puts a mark and the message is asked; overlapping, out-of-range and empty ranges give no part. A trailing line break is ignored, U+200B at the end is asked.
- A language that differs from the text: no language is passed in; every message is read against all four tables. A sentence of one language never matched another table; names of the schema in another language work inside any sentence (`Sätt status på Acme till Lost`, `Setze den Status von Acme auf Förlorad`), mixed form words do not (`Set the status of Acme auf Lost`, `Sätt status of Acme to Lost`: asked). Arabic digits are read only by the Arabic table.
- Time: 40 words against a schema whose types, fields and options are all "A", "A A", ...: 5 to 40 ms per message; 1000 characters in one word or one quotation: under 5 ms; 41 words: refused at once. No form blows up.
- decide.ts: read through; every condition is compared with its one passing value, `permitCovers` compares kind, type, record and each value exactly, an entry is used once. Nothing found.

## Do ordinary sentences work? (u1.ts)
- English: yes. Set/change/update ... of ... to, `Acme's status`, `Mark Acme as lost.`, `Please ...`, this, create with the name in quotation marks, number, money as `5000 EUR`, person, e-mail, phone, URL, ISO date. Asked: all small letters without the type (`set the status of acme to lost`), `, please` at the end, a new name without quotation marks, `€5,000`, `$5000`, `5 January 2027`, a number or date followed by the full stop, any name with a common word (`New York Pizza`, `The ...` see H5).
- Swedish: yes. `Sätt status på Acme till Förlorad`, `Ändra Acmes status`, `Markera Acme som förlorad`, definite forms (`statusen`, `företaget`, `affären`, `läget`), `Flytta`, `Skapa ... som heter ”Norr”`, `Lägg till en affär "X"`, `den här affären`. Asked: `Markera den här som Vunnen` (the type is required after "den här"), `5 000 kr` (space as thousands sign and "kr"), `, tack`, names with `och`, `i`, `av`.
- German: yes for the du-form. `Setze den Status von Acme auf Verloren`, `der Firma Acme`, `des Deals Roof`, `Acmes Status`, `Markiere ... als`, `Bitte ...` in front, `Erstelle ... namens „Norr“`, `Lege ... an`, `diesen Deal`, `dieses Deals`, `5000 €`. Asked: the polite form (`Setzen Sie ...`, `Ändern Sie ...`), `Setze bitte ...` (bitte behind the verb, the usual place), `Stelle ...`, `5.000 €`, „Norr" closed with the straight mark, names with `und`, `die`, `der`, `im`.
- Arabic: yes, with every Arabic name in quotation marks. With and without the marks (`غيّر`/`غير`, `إلى`/`الى`), with and without the article, `اجعل الصفقة "سقف" خاسرة`, `اجعل هذه الصفقة رابحة`, `أنشئ شركة جديدة باسم «نور»`, `من فضلك`, `رجاءً،`, Arabic digits. Asked: an Arabic name without quotation marks (always), `اجعل هذه رابحة` without the type, a preposition written onto the word (`للصفقة`), the Arabic decimal sign `٫`.
