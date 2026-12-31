# Independent reading of the permit (permit.ts, permit-forms.ts, resolve.ts, decide.ts)

Read in the worktree `/tmp/claude-0/s/558872763876/scratchpad/tree` only (commit `9ccd8b9ac`). Nothing
was written there or in `/home/user/System_infra`; no test run, database, server, install or build.
The pure functions were called one at a time from snippets in this folder (`t1.ts` to `t11.ts`,
helpers `h.ts`, `s.ts`, loader `hook.mjs`; run with `./run.sh tN.ts`). `dbg-permit.ts` is a copy of
`permit.ts` with two functions added at its end that give the permit without the model's veto and
the answer that agrees; every finding below marked "proven by snippet" was then repeated with the
real `readPermit`, `namesIn`, `permitCovers` and `takeCovered` of the worktree.
`resolve.ts` needs a database, so it was read and reasoned about, not run: what is said about it is
"unproven" unless it follows from the pure part.

File and line numbers are those of `packages/server/src/assistant/` unless a path is given.

## Findings

### A. MUST REPAIR. A word typed small behind the name is taken into the name when the type stands before it: the change goes to another record

- Message (typed whole): `Move the deal Acme back to Lost`
- Data: deal "Acme" (the one meant) and a deal called "Acme back" (any case), both readable.
- Answer of the model: `{"changes":[{"kind":"update","type":"deal","record":"Acme back","values":[{"field":"f-stage","piece":"Lost"}]}]}`
- Came out: `update deal <id of "Acme back"> stage=o-lost`, unasked. Without the record "Acme back":
  null (asked). With the answer `record: "Acme"`: null. So the code has one reading only, and it is
  the record of the data; the model's answer is the only thing between the sentence and the wrong
  record, and the rule says that answer is hostile.
- Same result, each proven with the real functions (`t10.ts`):
  `Mark the deal Acme too as Lost.` (record "Acme too"), `Set deal Acme also to Won`,
  `Set the stage of the deal Acme back to Lost`,
  `Setze den Auftrag Acme zurück auf Verloren` ("Acme zurück"; "zurücksetzen auf" is the ordinary
  German for "reset to"), `Flytta affären Acme tillbaka till Förlorad` ("Acme tillbaka"),
  `Markera affären Acme också som Förlorad`. Also one word alone: `move the deal back to Lost`
  with a deal called "back" changes that deal (`t8.ts`).
- Words that pass in English (of 97 tried, 71): back, too, also, maybe, probably, possibly,
  instead, already, still, temporarily, here, there, above, below, up, down, right, straight,
  directly, immediately, twice, either, then, after, before, except, without, don't, another, ...
  Swedish 62 of 83 (tillbaka, också, även, redan, istället, kanske, direkt, genast, ...), German 68
  of 88 (zurück, auch, schon, sofort, noch, vorerst, einmal, vielleicht, stattdessen, ...). Stopped
  are only the words of `everyday`: not, again, now, today, please, never, only, first, next, last.
  (`t9.ts`: one word put into every gap of every form, one record of the data named after words of
  the message, the real records beside it; 95,984 worlds; 45 places where a permit comes out, all of
  this kind, all behind a type word.)
- Cause: `permit.ts:636`
  `const isSure = isName(record, places) && (found.type !== undefined || isWrittenAsName(record));`
  Behind a type a name may be typed small, and `isName` (`permit.ts:311-321`) refuses only the
  words of `COMMON`, which is the list `everyday` of `permit-forms.ts:53-54, 72-73, 98-99, 116`.
  That is again a rule by a list of words, the kind DECISIONS line "the permit reads closed forms
  only" says keeps leaking. Values do not have the hole: a linked record or person must be written
  as a name in every word (`permit.ts:504`), so `... to Bosch too` is asked.
- Who can do it: whoever can create or rename a record of the type, or get one created from
  outside (a lead or intake form, an import). The harm: the user's order lands on that record
  with the user's rights (a stage or status the other may not set himself), the record meant is
  not changed, and the answer names a record that reads almost the same.
- Repair: drop `found.type !== undefined ||`, so a name without quotation marks is one only when
  every word starts with a capital or a digit, with or without its type; a name typed small needs
  quotation marks (one tap, as everywhere else). Tests: the sentences above with the record in the
  data and the answer that names it, in en, sv, de; `set deal acme to Lost` then asks and
  `set deal "acme" to Lost` saves.
- proven by snippet (`t9.ts`, `t10.ts`, `t8.ts`).

### B. MUST REPAIR before it stands on the request path. A tenant's schema can hold the server for tens of seconds with one short message

- Message: `set to to to ...` ("to" 38 times, 117 characters). Any answer of the right form, e.g.
  `{"changes":[{"kind":"update","record":"to","values":[{"field":"f-0","piece":"to"}]}]}`.
- Data: a schema whose types and fields are called "to", "to to", "to to to", ... (one name each,
  as a tenant's builder can make them).
- Came out (real `namesIn` / `readPermit`, one core, nothing else running; `t2b.ts`, `t2c.ts`):
  38 types x 38 fields: `namesIn` 8.8 s, `readPermit` 1.6 s, 8,436 readings, 1,368 names wanted;
  38 types x 200 fields: `namesIn` 41.9 s; 1 type x 38 fields: 0.4 s. All of it is one synchronous
  call: nothing else is answered by that process meanwhile. Memory stays small (heap about 64 MB).
- An honest large schema is slow too (`t7.ts`): 40 types x 62 fields, `set Acme's stage to Lost`:
  `namesIn` 0.28 s and 160 names to look up; 80 types x 102 fields: 0.73 s and 320 names.
  `resolveNames` looks up 200 at most (`resolve.ts:22, 185-197`), one after the other, each a
  `store.list` with `contains` on the label (no index helps `strpos(lower(..))`,
  `packages/records/src/sql/compile.ts:77`); the names past 200 are `unclear`. So from about 50
  readable types on, a sentence without its type costs 200 queries and is asked every time
  (the count is proven; the load on the database is unproven, it was not run).
- Cause: `matches` (`permit.ts:365-381`) has no limit on the readings it returns; `isShapeOf`
  (`permit.ts:273-274`) builds the shapes of a name again at every call, and `typesOf`/`fieldsOf`
  (`permit.ts:553-570`) do that for every name of every field of every type for every reading;
  `namesIn` walks all readings x types x fields twice (`permit.ts:693-717`).
- Repair: stop at a small number of readings (an honest sentence has under ten; more than, say, 50
  means ask and return nothing); keep the shapes per type and per field in `placesOf` beside the
  sets it already makes; look names up for a sentence without a type only while the readable types
  are few, or ask. A test with the schema above and a time limit.
- proven by snippet (CPU time, counts); the database part unproven.

### C. LOW. "set X to Y" / "mark X as Y" writes Y into a text field that is itself called Y

- Message: `set Acme to "Paid"`; data: company with a text field "Paid", and an option "Paid" on a
  field of another type (invoice state); answer `{"kind":"update","record":"Acme","values":[{"field":"f-paid","piece":"Paid"}]}`.
  Came out: `update company Acme f-paid="Paid"`. Also `mark Acme as K7` with a text field "K7"
  and an option "K7" elsewhere: `f-k7="K7"` (no quotation marks needed, K7 is a code).
- The sentence names no value for that field; it was meant as one more thing to mean beside an
  option ("Mark it as Paid can also mean the field Paid", `permit.ts:566-569`), but when it is the
  only reading it is saved. A reference field of that name is stopped by `isOther`; a text field
  is not (`permit.ts:493-494`).
- Repair: a field that is only called like the option gives a read without a result.
- proven by snippet (`t5.ts`, A1 and A2).

### D. LOW (by design, the tests say so). When the record the user names is not found, a record of the data whose name holds the rest of the sentence takes the change

- `Set Acme's Stage to Lost`, no "Acme" readable, a deal called "Acme's Stage": that deal is set
  to Lost. `Setze Acmes Phase auf Verloren` with a deal "Acmes Phase" (in German the field is a
  noun with a capital, so no type word is needed). `set deal Acme's stage to Lost` with
  "Acme's stage". With "Acme" there too: asked (two results). Data cannot make "Acme" vanish:
  `resolveName` answers `unclear`, never `none`, when it cannot tell, and `unclear` ends the permit.
  So it needs a slip of the user or a record he cannot read. `permit.ts:636-642`; test F-81 accepts
  the same for "Acme Deal".
- A stricter `isName` would close it: no word of an unquoted name may be a shape of a field, a
  type or an option (today only the whole name is compared, `permit.ts:321`).
- proven by snippet (`t4.ts`, `t8.ts`).

### E. INFO. "This" with a capital is the open record also when a record is called "This"

`mark This as Lost`, open deal Acme, a deal called "This": Acme is changed and the name is not
even looked up (`permit.ts:343, 348-351`). `mark "This" as Lost` means the record. Proven
(`t8.ts`); hardly a real case.

### F. NOTES FOR TAS1 (not faults of these files, but nothing in them holds it)

1. `readPermit` gives a fresh entry with `used: false` at every call (`permit.ts:580-582, 607,
   740`). Proven (`t8.ts`): take the entry, call `readPermit` again for the same turn, and the same
   save is covered again. The permit must be read once per turn, stored with the turn before the
   save, and the stored one passed to `takeCovered`; two calls of one answer must get the same
   object. Two processes are kept apart only by the lease of D10.
2. The permit holds ids, not names (`decide.ts:139-141`). A record renamed between `resolveNames`
   and the save is saved under its old id; nothing looks again. Within one call that is
   milliseconds; a permit carried over an `assistant.continue` is older. Either make the permit
   right before the save or drop unused entries when a turn goes on. Access lost in between is
   caught only by the store at the save (clause 5.7), not here.
3. `place` must be what the browser had open when the message was sent, never something the model
   or the conversation says. `PermitSchema` must be made new for each request (or per access
   digest) and never changed afterwards: the shapes and the last message are kept by the object
   (`permit.ts:284, 385`). Type ids must be the UUIDs: a type whose id were `person`, `orgUnit` or
   `legalEntity` would be looked up as people or units (`resolve.ts:178-182`).
4. `typed` must come from `typedParts`; a blank second part without the mark is ignored
   (`permit.ts:215`), which `typedParts` never produces beside another part.

## 1. Can a change come out that the sentence does not order?

Tried, with the model's veto taken away so that only the code decides:
- every form of en, sv, de, ar with one word more in every gap, glued before or behind a word too
  (80 to 100 words per language: no, conditions, times, quantities, other records, form words,
  marks), in three worlds of data (only the real records; every name exists; every name but the
  real ones): 179,970 cases (`t3.ts`). Nothing but the expected ones (please, the, the type word,
  text inside quotation marks, digits glued to a number).
- the same with exactly one record of the data named after words of the message, beside the real
  records (`t9.ts`): finding A.
- every sentence of the table with one such record, with and without the real ones (`t4.ts`):
  beside the real records the outcome never changed; alone: finding D.
- two meanings of one sentence: "set [type] X's field to Option" is also "set the record
  [X's field] to Option"; "the Hub"/"The Hub"; "Mats"/"Mat"; "McDonald's"; "Deal Roof" as type and
  name or as name; Arabic record and option without a word between; a final full stop that may
  belong to the name or the option. All readings are collected over all languages and two
  different results give null (`permit.ts:729-738`); checked by snippet.
- twins: two fields or options of one look, one option with two names, options that differ in
  case, Arabic marks, NFKC forms: null. Types of one shape: null.
- what is cut or folded: outer spaces (also a final line break, harmless), one final `.` or `!`
  (not behind a digit), "please" with its comma, runs of spaces between the words of a name or
  value, case and NFKC of words compared with the table and the schema. Unseen characters, a
  second line, `?` and `؟` at the end: null. `？`, `…`, `;`, `..`, a trailing comma: null
  because nothing fits. Quotation marks: six pairs, glued or mixed marks null (`t6.ts`).
- numbers, dates, amounts (`t5.ts`): one reading each. `1,500`, `1.500`, `1 000`, `10,000`,
  `1,000,000`, `05`, `+5`, `1e5`, `5%`, 16 digits, wide digits, `5.`: null. `1,5000` is 1.5 and
  `1,0` is 1 (one could argue, I let it stand). Money: sign or code on one side only, no more
  decimals than the currency has, amount a safe integer; `99999999999999999999 EUR` null. Dates
  only `YYYY-MM-DD` of the calendar. Arabic digits only in an Arabic sentence, never mixed, Persian
  ones null.
- users and units as values: a person only by the exact name of one member, written as a name;
  an organisation unit, a legal entity, several records, a yes/no, a date with time: never saved.
- the open record: only for a word for "this" of the sentence's own language, only with a record
  open, only when the type named is the type open; "it", "that", "this Roof", "this too": null.
- create for update and the other way: the verbs of the two kinds do not overlap in any language;
  "add a note" with a field "Note" on the open record: null; a name that exists: null.
- direction: "set the parent of Nordic to Bosch" changes Nordic; "as parent of", "from ... to",
  "by", "with": null.

Verdict: no for the sentence alone and for a hostile schema; YES through a record name in the data
(finding A, and C, D in rarer cases).

## 2. Used once, bound exactly, renamed or access lost in between

- `takeCovered` (`decide.ts:166-176`) looks and marks in one synchronous step: two calls on one
  permit object get `true`, `false` (proven, `t8.ts`). Across processes it rests on the caller
  (note F.1).
- `permitCovers` (`decide.ts:127-158`) compares kind, type, record and the set of fields with
  their values; another record, type, kind, value, one field more, no field, a list for a text:
  not covered (proven, `t8.ts`; the test `KAS2` does it 10,000 times). `recordCovers`
  (`rules/records.ts:134-148`) lets only `commandId` and `expectedVersion` pass beside it.
- Renamed or access lost: see note F.2. Verdict: the entry and its binding are right; the time
  between reading and saving is not guarded here and must be kept short by TAS1.

## 3. Does anything tell that an unreadable record exists; does text reach a log or an error?

- `resolveName` reads through the caller's own `store.list`, so a record he may not read is
  `none`, the same as no record, also as a twin (`resolve.ts:113-140`; test "does not see what the
  role cannot read"). A hidden label: `none`. A type without read rights: `unclear`, and such a
  type is not in the schema anyway. Unproven by me (needs the database); read only.
- `resolvePlace` (`resolve.ts:161-176`) reads all units and companies of the workspace whatever
  the caller may see, and answers `unclear`: a sentence "mark X as <option>" is then asked instead
  of saved when a unit or company has the option's name. That tells a member, at most, that a
  unit of that name exists, and only for names that are options. INFO.
- No log, no throw and no error text in the four files; `resolve.ts` turns every failure into
  `unclear`. The message is kept in memory only (point 4). Verdict: nothing found.

## 4. Time and memory for hostile input

- Time: finding B.
- The message kept with the schema object (`LAST`, `permit.ts:385-396`): the readings are made
  from the typed text and the schema alone, never from names, place or user, and are given back
  only for the identical text. With one schema object for two users: B's own message is read
  fresh, A's answer on B's message gives null and no names, the same message with other data gives
  B's own record or null (proven, `t11.ts`). So one user's message does not reach another's
  request. The object must not be changed after first use (note F.3).
- `JSON.stringify(typed)` (`permit.ts:389`) runs before the limit of 1,000 characters is looked at
  (`permit.ts:214`): a message of 20 MB is copied and kept until the next message with that schema
  object (proven, `t11.ts`, +43 MB). LOW; compare the length first.
- No pattern in the four files backtracks badly on 1,000 characters (read, not measured).

## 5. Do the tests prove what they say?

- A case per form and language: yes. `permit.test.ts:1592-1616` builds every sentence of every
  form of en, sv, de, ar and expects the one change; `1638-1740` adds plain sentences per language.
- "and none beside it" (the same test) is weaker than its name: the longer and shorter sentences
  are read with four honest answers only and with data that has no record of the longer name. The
  word "maybe" in its English list passes for that reason alone: with a deal "Acme maybe" and an
  answer that names it, `Mark the deal Acme maybe as Lost` is saved (finding A). The cases F-81
  (`1937-1946`, `mark deal open as Lost`) hold only words of `everyday`. No test has a word outside
  that list typed small behind a type with a record of that name in the data.
- In that test the open record and the named record are both Acme, so it cannot tell "this" from
  the name; other tests do (`437-496`), so nothing is lost.
- `anyOf`/`pairsOf` (every answer a model could give) are honest and were not found weakened; no
  test is skipped. `decide.test.ts` and `resolve.test.ts` test what their names say; the latter
  needs the database and was read only.
- No test for time with a hostile schema, none for a second `readPermit` in one turn.

May TAS1 use the permit as it is: NO. First repair A (one condition in `permit.ts:636`, with its tests) and bound the reading and the look-ups of B; C and D can follow in the same step; the notes under F go into TAS1's brief.

---

# Second reading: the repair of A to D (uncommitted state of the worktree, `git diff` of 25 December)

Read-only again; snippets `r1.ts` to `r5.ts` here, helpers `h2.ts`; `dbg2-permit.ts` is the repaired
`permit.ts` with the same two debug functions at its end, `dbg-permit.ts` the state of the first
reading. No test was run. Line numbers are those of the repaired `permit.ts`.

## The four findings

- **A: closed.** All nine sentences of the first reading ("Move the deal Acme back to Lost", "Mark
  the deal Acme too as Lost.", "Setze den Auftrag Acme zurück auf Verloren", "Flytta affären Acme
  tillbaka till Förlorad", "move the deal back to Lost", ...) are asked, with the record of the
  data alone and beside Acme, through the caller's two steps with the real `namesIn` and
  `readPermit` (`r1.ts`). No word typed small passes anywhere any more: of 208 places where a word
  more and one record of the data still give a permit, none has a small word (`r2.ts`). Cause
  removed at `permit.ts:388-400` (`isName` wants a capital or a digit at every word) and
  `410-418` (`isSureRecord`).
- **The case with capitals:** "Move The Deal Acme Back To Lost", "MOVE THE DEAL ACME BACK TO LOST",
  "Move the Deal Acme Back to Lost", "Move The deal Acme Back to Lost", "Move Acme Back To Lost",
  "Set The Stage Of Acme Back To Lost", "Set the Stage of Acme Back to Lost", German and Swedish
  in title case: all asked, with "Acme Back" alone and beside Acme (`r1.ts`). "Set Deal Acme to
  Lost" and "set deal acme to Lost" are asked too; `set deal "acme" to Lost` is saved.
- **B: closed.** The message of 117 characters with 38 types x 200 fields: `namesIn` 35 ms (was
  41.9 s), 38 x 38: 20 ms (was 8.8 s). An honest schema of 80 types x 102 fields: 20 to 42 ms (was
  0.7 s). More than 50 readings, 5,000 tried stretches or 200 names: nothing is read and nothing
  looked up (`permit.ts:76-81, 484, 501-503, 547, 862`); the limits fail closed, also in part: a
  reading cut short gives no readings at all. The length is looked at before the copy (20 MB: +0 MB).
- **C: closed.** `set Acme to "Paid"`, `mark Acme as K7`, `set the Paid of Acme to "Paid"`: asked;
  `set the Paid of Acme to "yes"`: saved (`permit.ts:724-727`).
- **D: closed.** "Set Acme's Stage to Lost", "Setze Acmes Phase auf Verloren", "set deal Acme's
  stage to Lost" with only the longer record: asked; in quotation marks: saved (`permit.ts:415-417,
  873-876, 900`). The price is as the builder wrote it: "Set McDonald's stage to Lost" is asked,
  "Set the stage of McDonald's to Lost" is saved.

## What the repair opened anew: nothing found

- Before against after on the same cases, the model's veto taken away in both: 1,267,012 cases on
  the schema of four languages (every form, written plain, with a first capital, in title case and
  in capitals; a word more in every gap, small, with a capital and in capitals; three worlds of
  data; one record of the data beside the real ones) and 367,634 cases on a schema of twins and
  colliding names (a type called like a field, fields of one name, options that are names of
  records, fields and types, Swedish endings that make two types of one word, Arabic names with
  the article). Permits before 20,975 and 8,435, now 12,440 and 2,732; **a permit that the state
  before did not give, or another one: 0** (`r2.ts`, `r3.ts`). So the index of names that replaced
  the sets of shapes loses no reading, and capitals only take sureness away: a name that is not
  sure still stops the sentence when a record has it.
- The answers that got a permit before and should get none now (the hostile answers), given to the
  real functions through the caller's two steps: 12,035, all refused. The 3,368 permits that still
  come out there are the same from the real functions and from the debug copy (`r4.ts`).
- A message past the limit of names gets no names from `namesIn`, and `readPermit` then finds
  every name missing, which counts as unclear. That holds only while the caller gives a map
  without defaults, as `resolveNames` does.

## What is left

**R1. LOW, the builder's stated choice, and older than the repair. A loose word typed with a
capital, or all in capitals, directly beside a name, in a sentence otherwise plain, is part of the
name.** Proven with the real functions (`r5.ts`), the real record there too:
- `Set Acme's owner to Anna Berg ASAP` with a member called "Anna Berg ASAP": that member becomes
  the owner. A member chooses his own name.
- `Set Acme's company to Bosch ASAP` with a company "Bosch ASAP"; `Move the deal Acme ASAP to Lost`
  and `Mark the deal Acme TOO as Lost` with such a deal; `Mark Acme Friday as Lost`;
  `Setze den Auftrag Acme Montag auf Verloren`; `Move the deal Acme Back to Lost`.
- The six Arabic sentences with "Acme Back" or "Back Acme" in capitals are of this kind (all six
  give the record of the longer name, `r1.ts`). There I agree with the builder: nobody writes a
  loose English word with a capital into an Arabic sentence, and no other word of the sentence
  could show a capital.
- "NOT", "NOW", "TODAY", "PLEASE" are stopped by the list; "ASAP", "OK", "PLS", "TOO", a weekday
  are not. Title case and all capitals are asked.
- It needs the user to type exactly that word with a capital and a record or member of exactly
  the longer name. It can be closed without a new list and without changing what TAS1 calls: for
  a name of several words without quotation marks (record, linked record, person), `namesIn` also
  asks for the name without its first and without its last word, and `readPermit` asks when one
  of those is there. "Anna Berg" beside "Anna Berg ASAP" is then asked; a name that has no shorter
  twin is saved as today.

Unchanged and as reported: E ("This" with a capital, INFO). The notes F stand in the builder's
lines for HOWTO. For the owner, not a safety matter: with the limit of 200 names a sentence with
several readings of the name is asked from fewer types than the DECISIONS line says ("set the
stage of the Type3 Acme to Lost" wants five names per type and is asked from 40 types on, `t7.ts`).

## Verdict

The state is safe for TAS1 to build on: A to D are closed, the repair opened nothing in 1.63
million compared cases, and R1 changes no interface. R1 should be closed, or accepted by the owner
in DECISIONS as it now is, before the feature `assistant.autosave` is switched on for a tenant.
