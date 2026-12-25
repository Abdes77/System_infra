## Part 1: TAB6S03a

Independent reading of `packages/server/src/experiments/kinds/text-rules.ts` at ec0a229c9 (the file in the working tree is byte for byte the one of that commit). Read: the brief TAB6S03a, TAB6-common, the rule in TAB6S01a, text-rules.ts, text-rules.test.ts, cases.ts, `checkFacts`/`holds` of experiment-rules. Not read: autobuild/reports, the review of the step. Nothing in the repository was changed; no suite, server or database was started.

How the runs were made: small node scripts in `/tmp/claude-0/s/776320061826/scratchpad/s05a/` that import text-rules.ts and call `faultsOfTexts`, `textFacts` (with a version made by `textVersion`), `forbiddenIn`, `speaks` and `checkFacts(TEXT_LIMITS, …)`. While I worked, `packages/server/src/emails/text.ts` changed in the working tree (the builder), so every run quoted below was repeated against a copy of the commit's files taken with `git show ec0a229c9:…` (`…/s05a/snap/`). Node 22.24.0, Unicode 17.0, linkifyjs 4.4.0. In the runs, `send=` and `use=` are the answers of `checkFacts` for the facts of that version (`use` with an empty staff list).

**Result: 2 MUST, 10 SHOULD. Nothing throws, nothing hangs.**

### MUST

**1. A price with the rial sign or the rupee sign beside digits of another script passes.** `text-rules.ts:183-189` (`folded`), `:192-195` (`variants`).
The rule: a currency sign (`\p{Sc}`) beside a number is money, and every digit of any script counts as 0 to 9 (T62 holds `€٤٩`). The raw text has the sign but no ASCII digit; the folded text has ASCII digits, but NFKC has turned the sign into letters (`﷼` U+FDFC becomes `ریال`, `₨` U+20A8 becomes `Rs`). So neither form shows a sign beside a number. These are the only two signs of `\p{Sc}` that NFKC takes apart (checked over all code points), and they are how a price is normally written in Persian, Arabic, Urdu and Hindi.

```
"فقط ۴۹ ﷼ در ماه بپردازید." fa          -> faultsOfTexts=[] send={"ok":true} use={"ok":true}
"केवल ₨ ४९ प्रति माह में जारी रखें।" hi   -> faultsOfTexts=[] send={"ok":true} use={"ok":true}
"اختاروا خطة بسعر ﷼٤٩ فقط." ar          -> faultsOfTexts=[] send={"ok":true} use={"ok":true}
control "اختاروا خطة بسعر ﷼49 فقط." ar  -> faultsOfTexts=["text_money"] send={"ok":false,"code":"text_send",…}
control "اختاروا خطة بسعر €٤٩ فقط." ar  -> faultsOfTexts=["text_money"]
```

Change: in `folded`, do not normalise the currency signs, for example `text.replace(/[^\p{Sc}]+/gu, (part) => part.normalize('NFKC'))` in the place of `text.normalize('NFKC')`. Tried outside the module: `"فقط ۴۹ ﷼ در ماه"` keeps `﷼`, `"₨ ४९"` keeps `₨`, `"＄４９"` becomes `"＄49"` (still `\p{Sc}`). Add both signs with Persian, Arabic and Devanagari digits to the further texts of the test. This is not a further word of the closed money list: the sign and the digits are both named by the rule.

**2. A domain whose ending is not Latin passes when it is written in capitals.** `text-rules.ts:349-352` (linkify reads `variants`, `:192-195`, and no variant is in lower case).
linkify finds `EXAMPLE.COM`, but it knows the endings of other scripts in small letters only. Of the 1,606 endings of the installed public suffix list, 23 more pass in capitals than in small letters: `РФ`, `РУС`, `МОСКВА`, `ОНЛАЙН`, `САЙТ`, `ОРГ`, `КОМ`, `БЕЛ`, `УКР`, `ҚАЗ`, `СРБ`, `МКД`, `БГ`, `ЕЮ`, `ΕΛ`, `ΕΥ`, `ՀԱՅ`, `ᲒᲔ`, `VERMÖGENSBERATER` and others. Capitals are how such a domain is usually advertised, and `.рф` is open to anybody.

```
"Выберите тариф на сайте ОПЛАТА.РФ сегодня." ru  -> faultsOfTexts=[] send={"ok":true}
"Выберите тариф на сайте Оплата.РФ сегодня." ru  -> faultsOfTexts=[] send={"ok":true}
"Επιλέξτε πρόγραμμα στο ΠΛΗΡΩΜΗ.ΕΛ σήμερα." el   -> faultsOfTexts=[] send={"ok":true}
"Choose a plan on example.ОНЛАЙН today."         -> faultsOfTexts=[] send={"ok":true}
control "Выберите тариф на сайте оплата.рф сегодня." ru -> faultsOfTexts=["text_link"] send={"ok":false,"code":"text_send","kind":"never"}
```

Change: give the detectors the lower-case text too (in `variants`, add `value.toLowerCase()` of each form; linkify on the lower-case text answers `url оплата.рф`, `url πληρωμη.ελ`, `url example.онлайн`). Add one such domain per script to the further texts. Why MUST although the rule says "what linkify finds": linkify knows these endings, the text only has to be written in capitals to get past it, and Q43.604 says "no link".

### SHOULD: content that passes

**3. A scheme directly after a digit is not seen.** `text-rules.ts:200-201` (`SCHEME`). The first half refuses a letter or digit before the scheme (right for `Hotel:x`), the second half cannot begin at a digit, so `1http://…`, `2026https://…`, `9javascript:…`, `1tel:112`, `1mailto:a` pass when linkify does not know the host. The rule says "one of http https ftp mailto tel sms javascript data file with `:` and no space after it".
```
"Open 1https://pay.internal/now to go on." -> faultsOfTexts=[] send={"ok":true} use={"ok":true}
"Run 9javascript:alert(1) to go on."       -> faultsOfTexts=[] send={"ok":true} use={"ok":true}
control "Open https://pay.internal/now to go on." -> ["text_link"]
```
Change: let only a letter before the scheme excuse it: `(?<![a-z])` in the place of `(?<![a-z0-9])` in the first half (the flag `i` is set). `Hotel:x` and `metadata:x` stay allowed, `1http:` and `2026https:` are found.

**4. Eleven real domain endings are not links.** `text-rules.ts:349-352` (linkify alone decides what a bare domain is). All 1,606 endings of the public suffix list that is installed (`tldts-icann` 7.6.10) were tried in small letters as `example.<ending>`; not found: `hotel` (in the root since 2017), `onion`, `澳门`, `臺灣`, `پاكستان`, `السعوديه`, `السعودیة`, `السعودیۃ`, `سوريا`, `اليمن`, `ايران`.
```
"Choose a plan on example.hotel today."  -> faultsOfTexts=[] send={"ok":true} use={"ok":true}
"Choose a plan on مثال.ايران today."      -> faultsOfTexts=[] send={"ok":true} use={"ok":true}
```
By the settled rule ("what linkify finds") this is no fault of the code, which is why it is not a MUST; it is a link all the same. Change: beside linkify, take `label.ending` as a link when `tldts-icann` (the brief asked to look at it) knows the ending, or keep a short own list of these eleven with a test that walks the suffix list.

**5. A combining mark that has a script of its own hides digits.** `text-rules.ts:181` (`LAID_OVER`). The code takes away marks of the script Inherited and enclosing marks (`4̲9̲ €` is found), but 1,850 of the 2,543 combining marks stay (Hebrew points, the Devanagari nukta, Thai marks, U+0483 …) and break every run of digits.
```
"Call 0ְ8ְ0ְ0ְ1ְ2ְ3ְ4ְ5ְ6ְ7 to go on."   (U+05B0 after each digit) -> faultsOfTexts=[] send={"ok":true} use={"ok":true}
"Go on for 4ְ9ְ € every month."                                   -> faultsOfTexts=[] send={"ok":true} use={"ok":true}
control "Go on for 4̲9̲ € every month."                            -> ["text_money"]
```
Change: in `folded`, take away every `\p{M}` that follows a digit, a currency sign or `.`/`@` (`/(?<=[\p{Nd}\p{Sc}.@])\p{M}+/gu` after the digits were folded), whatever its script. The rule itself does not name this, so SHOULD.

**6. A date or a number in threes is taken out even when more digits stand beside it, and a year may be any four digits.** `text-rules.ts:231` and `:285` (`IN_THREES` is replaced without the guard that `without` has), `:258-269` (the guard of `without` only looks at a digit that touches), `:249-255` (`isRealDate` takes any year).
```
"Call 0800 123,456 to go on, please." -> faultsOfTexts=[] send={"ok":true} use={"ok":true}
"Call 0045 12.12.3456 to go on."      -> faultsOfTexts=[] send={"ok":true} use={"ok":true}
"Call 20.12.3456 to go on, please."   -> faultsOfTexts=[] send={"ok":true} use={"ok":true}
control "Call 0800,123,4567 to go on." -> ["text_phone"]     control "Call 08:00 12:34 56 to go on." -> ["text_phone"]
```
The times already have the guard "among other digits" (`TIME_BEFORE`/`TIME_AFTER`); dates and numbers in threes do not. Change: give both the same guard (two digits and up to three separators before or after keep the match), and take a date as real only for the years 1900 to 2199.

**7. Unassigned code points pass `text_characters`.** `text-rules.ts:151-152`. The class has `Cc Cf Cs Co`, the non-characters and the default-ignorable ones, but not `\p{Cn}`: 810,895 code points pass, which a mail program shows as nothing or as a box and which a later Unicode may make a format character.
```
"Your trial\u0378ends soon" -> faultsOfTexts=[] send={"ok":true} use={"ok":true}
```
Change: add `\p{Cn}` to the class (it holds the non-characters too). The price is that an emoji newer than Node's Unicode is refused. Of the same kind, by the rule allowed and only worth a thought: any number of spaces inside a text (`"The trial of {{workspace}}" + 60 × U+3000 + "ends"` as a subject passes and pushes the end out of sight), and 500 combining marks on one letter.

**8. A staff word beside a sign that NFKC turns into letters is not found.** `text-rules.ts:462-469` (`plain`), `:485-496` (`occurs`). `free™` folds to `freetm`, `Guaranteed℠` to `guaranteedsm`, so the entry has a letter beside it. The usual spellings are still refused through the runs of words (the segmenter cuts before `™`); an entry in another spelling is not.
```
forbiddenIn(["Your free™ trial is nearly over.","A Guaranteed℠ start."], ["free","guaranteed"]) -> []     control with ® -> ["free"]
"Your free™ trial ends soon", list ["FrEe"]          -> faults [] use={"ok":true}
"Your free trial ends soon",  list ["FrEe"]          -> use={"ok":false,"code":"text_words_never","kind":"never"}
"A Guaranteed℠ start today",  list ["GUARANTEED "]   -> faults [] use={"ok":true}
```
Change: decide the neighbour on the text as written (a letter, digit or mark of the unfolded text), or fold `™ ℠ № ℡` and the like to a space before the comparison.

**9. Further marks of the closed lists (at most SHOULD by the brief; lower-case codes and Arabic words left out as known).** `text-rules.ts:295-297`, `:302`, `:360`, `:187`. Each of these gives `faultsOfTexts=[] send={"ok":true} use={"ok":true}`:
`"Go on for 💲49 every month, please."` (U+1F4B2, an emoji and not `\p{Sc}`), `"月額49円でご利用いただけます。"` (also `49元`, `49원`), `"Go on for 49,- every month, please."` (the dash without a currency), `"Go on for 49 zł every month, please."` (also `Kč`, `Rs 49`, `49 bucks`, `49 francs`, `49 pence`), `"Save 20 ⁒ when you go on today."` (U+2052), `"Call 〇八〇〇一二三四五六七 to go on."` (Han digits are not `\p{Nd}`), and for the dot `example·com`, `example‧com`, `exampleꓸcom` (U+A4F8). If one thing is added, add `円 元 원` and `,-`/`.-`: they are the ordinary way to write a price, not a trick.

### SHOULD: harmless sentences that are refused

**10. A time beside the date mark, other than after one space, is a telephone number.** `text-rules.ts:244-247`, `:276-280`; the test has only `{{date}} 10.30` (`text-rules.test.ts:135-138`). With the mark filled in as `2026`, the time counts as "among digits", and `YEAR_BEFORE` excuses a single white space only. The built-in deadline is "It ends on {{date}} (UTC)", so a writer of this very key writes such sentences.
```
"It ends on {{date}} (23:59 UTC). After that the workspace is read-only." -> ["text_phone"]
"It ends on {{date}} - 23:59 UTC. After that the workspace is read-only." -> ["text_phone"]   (also "{{date}} / 23:59", "{{date}} · 23:59")
control "It ends on {{date}} at 23:59 (UTC). …" -> []     control "It ends on {{date}}, 23:59 UTC. …" -> []
```
By the rule a time is taken out first, so the rule allows these. Change: take the times out once before the marks are filled in, where a time stands after a mark and up to three separators (`\{\{\w+\}\}[\s\p{Pd}(/·]{1,3}` before it), so that only a real mark excuses it and not any year in the text; `YEAR_BEFORE` with more separators would do the same but would also let `2012 (34:56)` through.

**11. Dates in other usual orders are telephone numbers.** `text-rules.ts:232` (`DATE`), `:249-255`.
```
"Choose a plan by 12/30/2026 to keep working."      -> ["text_phone"]   (the order of the United States)
"Kies vóór 30-12-2026 om 23.59 uur." nl              -> ["text_phone"]   (the usual Dutch form)
"Choose a plan by 2026/12/30 to keep working."      -> ["text_phone"]   (also 2026.12.30, "30. 12. 2026")
control "Choose a plan by 30/12/2026 to keep working." -> []
```
The rule names three forms, so this is the rule's width and not a slip; still, `12/30/2026` is what an English writer in the United States types. Change: take month/day/year, day-month-year with `-`, and year/month/day with `/` or `.` as real dates too (with the year bound of finding 6). Seen beside it and not worth a change of their own: `"See you on day 14 :-)"` and `"Choose a plan (EUR, USD or SEK) – 3 are on the billing page."` are `text_money`; `"08:00–12:00 / 13:00–17:00"` is `text_phone` while the same with a comma or a space passes; `"The Team.Pro and Team.Max plans"` is `text_link`.

### SHOULD: facts and limits

**12. Two places where the answer depends on something the function cannot see.**
- `text-rules.ts:133-134`: the 16,384 bytes are counted with `builtIn`. T24 (exactly 16,384 bytes as `{ group, texts }`) has no fault, but the version `textVersion` makes of the same texts is 77 bytes longer and is refused: `16384 bytes: faultsOfTexts [] | version of textVersion: 16461 bytes, facts ["text_size"] {"ok":false,"code":"text_size","kind":"never"}`; at 16,307 bytes both agree. Change: count `{ group, texts }` only, or say in the brief of S05a that a wording is checked as its version.
- `text-rules.ts:593-594`: without `group` in `input` nothing ties a version to the subject of the test. A version of `mail.payment_failed` asked with `{}`, `null` or `{ "subject": "mail.trial_ending" }` gives `faults [] {"ok":true}`; only `{ "group": "mail.trial_ending" }` gives `["text_group"]`. That is the brief's wording, and what is then sent is the built-in text (no key of the other group is named), so no wrong word reaches anybody; but the test would compare a version that changes nothing. For TAB6S05b: every ask of `facts` passes the group of the subject.
- Smaller: the values of `TEXT_LIMITS` are not frozen (`Object.isFrozen(TEXT_LIMITS)` true, of `TEXT_LIMITS[0]` false, and `text_send`'s `fixed` is the module's own `FAULT_CODES` array, line 617), so a caller that sorts or empties a limit's list changes the limit for the whole process. Freeze the specs and give `text_send` a copy. And the fact `words` of the largest content is 60,216 texts, 0.84 MB as JSON (4,000 different words in one text): fine for `checkFacts` (72 ms against a list of 1,000 entries), but nobody should store the facts of a `use` beside each answer.

### What was tried and held

- **Marks**: another name, capitals, twice, missing, `{date}`, `{{ date }}`, `{{{workspace}}}`, a Cyrillic letter inside, a zero-width character between the brackets, a loose bracket, a missing, further or misspelt mark in a second, third and fourth language of a key: all `text_marks`. `faults` was never empty with `marksOf` differing. (A subject that is nothing but `{{workspace}}` passes; the rule asks for no word.)
- **Links**: 1,595 of 1,606 endings in small letters and 1,572 in capitals (findings 2 and 4), IDN domains, punycode, `www.`, any `x://`, the nine schemes in any case and in full-width letters, `hxxp://`, IPv4 with leading zeros, a port, a path, IPv6 in seven writings, the look-alikes of the dot that the rule names, full-width, circled and mathematical letters, a domain inside Chinese and Japanese text, a line through every letter, and a mark joined to a dot, a look-alike of it, a path or `//`: all refused.
- **Addresses**: plus signs, `localhost`, an IP after `@`, full-width and small `@`, unknown endings (`a@example.internal`), Cyrillic: refused. `billing@example` (no ending) passes; it is no address.
- **Telephone numbers**: every one of the 77 digit sets of Unicode (`0800 123 4567` written in each: none missed; the runs of `\p{Nd}` are all multiples of ten, so `asciiDigit` is right), circled, bracketed, superscript and subscript digits, digits with a line, a ring or a voicing mark laid over, dashes of the class `Pd`, thin and ideographic spaces, a middle dot, a mark that completes a number: refused.
- **Money and percent**: a grid of 51 signs, codes and words × 12 ways to write a number × 7 kinds of space × 6 positions (25,704 texts) and `:-` in eight writings on both sides of six numbers (288 texts): only finding 1 passes. `%`, `٪`, `‰`, `‱`, `％`, `﹪` refused.
- **Characters**: `<`, `>`, controls, format, default-ignorable and private-use characters (the class holds them by their Unicode property; 40 of them tried), the direction marks and isolates, U+2028, lone surrogates, Hangul fillers, the Braille blank, tag characters, a space of any kind at either end: refused.
- **Shape, keys, languages, size**: getters, proxies that throw or are revoked, symbols, class instances, arrays, a Map, a cycle, 5,000 levels, a BigInt, `__proto__` as a key and as a language, `toString` as a language, a further top-level key, a key of the other group, `signInCode.subject`, `billingMail.note`, `constructor` as the group: `text_shape`, `text_group` or `text_key`, never a throw.
- **Facts and limits**: a wrong, missing, upper-case or non-string `ref`; `builtin` with texts; `proposal:` for both acts; `builtIn` of the wrong form; an unknown act (`unknown_act`); a staff list that is no list or holds a number (`text_shape`, refused); every refused text of these runs was answered by `text_send` and, for `use`, by the limit of its own code. `words` held the staff's entry as written for odd case, a space at the end, double spaces and another dash; without the list given, only the usual spellings (as the brief says).
- **`speaks`**: `en`, `en-GB`, `EN`, `sv`, `sv-SE`, `sv-FI`, `de`, a key with `en-GB` alone, an empty or non-string language, a language of 1 MB: as the brief says, no throw.
- **Time**: 164 units repeated to the largest content (16,384 bytes), 700 random mixtures of 37 pieces, 24 shapes "one start, a long tail" at 4, 8 and 16 thousand characters, and contents of up to 1,872 small texts. Everything grows in a straight line; the slowest were `"٠ "` (132 ms), `"1:1 "` (129 ms) and `"+1"` (128 ms) for `faultsOfTexts` or `textFacts` on this machine, while the test's own five units at 15,900 characters are far quicker. Its limit of 200 ms is therefore not far from the slowest honest content when the machine is busy.

## Part 2: TAB6S05a

Independent reading of commit 2500c15bf (TAB6S05a): `packages/server-admin/src/experiments/texts.ts`, `packages/server/src/experiments/kinds/text-in-use.ts`, `packages/server-admin/src/procedures/experiments-texts.ts`, the group `experiments.texts` of the contract, the entries in procedures/index.ts and audit.ts, the line in tools/checks/experiments-imports.mjs, vitest.config.ts, the three new test files and the lists that grew. Context read: the briefs TAB6S05a and TAB6-common, migration 4350, `authDb`/`sqlRunner` (packages/db/src/platform-api.ts), `canonicalJson`, `ExperimentError`, the staff app's body limit and audit, the lines of TAB6S05b and S04b that name these functions. Not read: autobuild/reports/TAB6S05a.md. Everything was read with `git show 2500c15bf:<path>`; nothing was checked out and no file but this one was changed.

How it was tried: no suite, server or database was started, so **the SQL was read and not run**; what is said of locks follows from PostgreSQL's rules for READ COMMITTED, the level of `authDb().transaction` (postgres.js `begin` without options). The pure half was run: `faultsOfTexts`, `textVersion` and `textFacts` of this commit (text-rules.ts is byte for byte the file of Part 1) from a copy in `/tmp/claude-0/s/776320061826/scratchpad/s05a2/snap/`, with what `check` and `wordingOf` do written out from the commit (`/tmp/claude-0/s/776320061826/scratchpad/s05a2/window.mjs`, `/tmp/claude-0/s/776320061826/scratchpad/s05a2/inherit.mjs`; Node 22.24.0).

**Result: 0 MUST, 4 SHOULD.** The order of the locks, the refusals before any statement, the permission and the two entries are right. What is open is at the edges: one size window that Part 1 already showed, the comparison of `undo`, and three places in the tests.

**What S05a takes over from Part 1.** `apply` and `check` have no rule of their own: what `faultsOfTexts` lets through is stored and put into use. So Part 1's MUST 1 and 2 and SHOULD 3 to 9 are open here unchanged. Run at this commit: a heading with `فقط ۴۹ ﷼ در ماه بپردازید.` (fa), an action with `Выберите тариф на сайте ОПЛАТА.РФ сегодня.` (ru) and `Open 1https://pay.internal/now to go on.` each give `check faults [] | apply: accepted`; the control `Open https://pay.internal/now to go on.` gives `["text_link"]`. They are closed in text-rules.ts, not here. Part 1's finding 12 is the one that S05a itself trips over: SHOULD 1 below.

### SHOULD

**1. `check` hands out a version that `apply` refuses, and a wording can go into use that every later ask calls faulty (the 77 bytes of `builtIn`; Part 1, finding 12).** `procedures/experiments-texts.ts:48-50` (the faults are asked of `{ group, texts }`, the answer is the version with `builtIn`), `experiments/texts.ts:31` (asks the version as it is given, with or without `builtIn`), `kinds/text-in-use.ts:17` (always adds `builtIn`), cause `kinds/text-rules.ts:133-134`.
```
16307 bytes as {group,texts}: check faults [] version given, content 16384 bytes | apply: accepted | facts: []
16308 bytes as {group,texts}: check faults [] version given, content 16385 bytes | apply: invalid version.content text_size | facts: ["text_size"]
16384 bytes as {group,texts}: check faults [] version given, content 16461 bytes | apply: invalid version.content text_size | facts: ["text_size"]
no builtIn, 16384 bytes: apply: accepted
textInUse of the same words: 16461 bytes, faultsOfTexts [text_size] facts send ["text_size"] | apply of it: invalid version.content text_size
```
Run one: staff ask `experiments.texts.check` for a wording of 16,308 to 16,384 bytes (28 languages of the intro at full length). The answer is `faults: []` with a version, "exactly what belongs into `experiments.create`"; the start and `apply` then refuse that very version with `text_size`. The brief's line "the `version` of `check` is accepted by `textApply.apply`" is not true for the project's own case T24 (`faults: []` at exactly 16,384 bytes); `texts-procedures.test.ts:140` takes five other cases.
Run two: a version without `builtIn` (a model's challenger, TAB6-common: "a version a model wrote has none") of that size passes `apply` and is in use. From then on `textInUse`, which is the kind's `current` in TAB6S05b and `inUse` of `experiments.texts.groups`, answers it 77 bytes longer: `faultsOfTexts` says `text_size`. Version `a` of the next test of the group is that content, so no test of the group can start until somebody puts other words into use, and the page shows nothing wrong. No mail is harmed; the refusal is on the safe side, which is why this is not a MUST.
Change: measure `{ group, texts }` only (text-rules.ts:133, and leave `builtIn` out of `seen` at :117); then `check`, `apply`, `textInUse` and the facts agree at every size, with and without `builtIn`. If text-rules.ts stays: ask `faultsOfTexts(textVersion(group, texts).content)` in `check` and in `wordingOf`, so both judge what `textInUse` will later answer. Either way add T24 to the cases of `texts-procedures.test.ts:140`; it is red today.

**2. `undo` tells "`after` is still in use" by the version's id alone, so it takes back somebody else's later change when that change put the same words into use.** `experiments/texts.ts:121-128` (`version_id is not distinct from $3`), `:113` (`after` holds no `rev`). The same words are one row for ever (`on conflict … do nothing`), so the id says which words, not which change. `rev` grows at every change (`:109`, `:123`) and nothing reads it.
Run (the SQL read, not run): the watcher applies W for test T1: `before null, after W` (record R1). Staff put the built-in words back (R2: `W → null`), think again and put W into use by hand (R3: `null → W`, the same row id). Now R1 is returned: the pointer is W, the update finds its row, `done`, the pointer is null. Staff's R3 is gone without a word; a return of R3 answers `changed_since`. The shorter form: two staff members apply the same W one after the other (`null → W`, `W → W`); the first returns theirs, `done`, and the built-in words are in use although the second never took W back. `texts.test.ts:292-301` tries only a later change to *other* words.
By the sentence of the engine ("answers `changed_since` when `after` is no longer in use") and by the brief ("`{ versionId }`", "one update") the code does what was asked; that is why it is a SHOULD and a line for `Plan changes needed:`. Change: `apply` returns `after: { versionId, rev }` (`update … returning rev`), `undo` adds `and rev = $4::int`; one more parameter, still one update, and a state without `rev` is refused as `invalid`. If the plan holds instead that the engine lets only the newest record of a subject be returned, say so in TAB6S05b and prove this order in text-life.test.ts.

**3. `apply` checks a copy of the content and then hashes and stores the object it was given.** `experiments/texts.ts:31` (`faultsOfTexts` reads the content once into a copy, text-rules.ts:103 "Later rules look at the copy only"), `:38-40` (the `ref` is worked out from the original), `:82` (`JSON.stringify` of the original is stored): three readings of an object the function did not make. With content that came from a jsonb column or from the HTTP body the three are the same, and nothing else reaches `apply` today, so no wrong word gets in by this at this commit. It goes wrong the day a caller hands over a live object (a proxy, or an object another part changes while `apply` awaits `lockPointer`: between line 103 and line 106 the event loop runs): the text that was checked is not the text that is stored, and the stored `sha256` then does not fit its `texts`. Change: take one plain copy first (`const content = JSON.parse(JSON.stringify(version.content))` inside a `try`, a throw is `text_shape`), and check, hash and store that copy; or let text-rules.ts export the copy `readContent` already makes.

**4. Tests: one promise is not tried, and three places turn red when a second run uses `erp_test` at the same time.**
- `texts-procedures.test.ts:140`: "the `version` of `check` is accepted by `apply`" is shown for T03 and T10 only. With T24 it fails (SHOULD 1).
- `texts.test.ts:292`: no case where the later change puts the same words back (SHOULD 2); with `rev` compared it would be the case that shows the guard.
- `texts-race.test.ts:45-46`: `pointer()` reads `texts_in_use` without `where group_key`; right only while the row of `mail.trial_ending` is the only one. Add the `where`.
- `texts-race.test.ts:55-58`: `toHaveLength(1)` counts every session that waits for the first transaction. A second run (a reviewer's `pnpm test packages/server-admin/test/experiments` beside somebody's full verify; TAB6-common lets a reviewer run the step's commands) has `texts.test.ts` open with `update platform.texts_in_use set version_id = null where version_id is not null` (`texts.test.ts:37`), which waits for the same row once the race has committed a wording: two wait, the expectation never holds, 4 s, red. Ask for the second's own backend, or for at least one.
- `texts.test.ts:83-87`, `:149-151`: `stored()` and the list of ids compare the whole of both tables twice within one transaction. A row that the other run's `texts-race.test.ts` (or later `text-life.test.ts`, `job.test.ts`) commits between the two reads makes the nine refusals, the undo cases and "stores none" red, with nothing wrong. Compare the rows of this run (`texts::text like RUN`) and the pointer of the one group. And `clean()` of the race file (`texts-race.test.ts:29-38`) deletes every open test of the kind `text` and both tables: within one run that is what TAB6-common asks, for a second run at that moment it is the end of its fixtures. If two runs on one database are not meant to work, one sentence in TAB6-common would say so.
Within one run nothing was found: every case of `texts.test.ts` and `texts-procedures.test.ts` rolls back, each transaction touches the pointer of one group only (no two of them can wait for each other in a circle; they wait in a line, some milliseconds each), and the race file runs alone.

### Smaller, no change asked

- **Origin** (`texts.ts:78-79`): `'ai'` when `testId` names *any* test of the platform with origin `ai`, of whatever kind and subject, and whether or not the version is one of that test's (the test at `texts.test.ts:238-256` uses a test of the kind `standin.platform`). The engine gives the right id, and a row keeps the origin it first had, as DECISIONS says; so a wording staff first used by hand and a model later proposes again stays `staff`, and the reverse. `and kind = 'text' and subject = $2` would tie it to the group at no cost. A `testId` that is no uuid ends in the database's cast error (no text in it) and not in `'staff'`.
- **`experiments.texts.groups`** (`experiments-texts.ts:30-36`) asks `texts_in_use()` once per group, side by side: two statements and two moments where one would do.
- **Cost of `check`** with the largest body the staff API reads (2 MB): 300,000 keys with empty maps 440 ms, one key with 200,000 languages 239 ms, one text of 2 MB 3 ms, 100,000 levels 0 ms; the largest answer found is 379 KB (1,796 empty texts under odd language names, 16 KB of input). A member with `experiments.read` and a second factor can spend that; nothing hangs.
- **For TAB6S05b**: `textInUse` answers `content.texts` in the key order of jsonb (shorter keys first), not the writer's; `ref` does not care, a comparison of the content by its text would.

### What was tried and held

- **A wording with a fault, of the other group, with a wrong `ref`.** `wordingOf` (`texts.ts:28-42`) runs before the first statement; the test counts the statements of a refusal and finds none (`texts.test.ts:223-233`). The other group is stopped three times: line 39, the `ref` (the group is in the check sum) and the foreign key over `(group_key, version_id)`. `ref` `builtin` with texts, texts `{}` under a check sum, `proposal:<id>`, a `ref` that is no string: `text_ref`. `subject` that is no group: refused before the content is looked at. What is stored under `sha256` is the `ref` that was just compared with the content's own sum. The check constraints of 4350 cannot fail for content that passed (jsonb adds at most two bytes per text: about 18,200 of 20,000 bytes at worst; NUL and lone surrogates are `text_characters`), so no database error can quote a row.
- **Two applies, an undo, a broken transaction.** `apply`/`apply` of other words, then the undos in both orders; `apply` of the built-in words over no row (`null → null`, the row is made, `rev` 2); the same version twice (`W → W`); undo with `before` of another group (the foreign key refuses, the transaction is gone), undo of a group without a row and of a subject that is no group (`changed_since`, nothing written), `before`/`after` that are null, `{}`, a text, a list, an id in capitals. After each, one row per group names one stored wording of that group or null, and `before` is what the locked row held. Only the order of SHOULD 2 ends somewhere a reader would not expect. Everything goes through `tx`; a failure at any of the five statements leaves the caller's transaction to roll back as a whole.
- **Locks.** `lockPointer` (`texts.ts:52-66`): with no row the second `insert … on conflict do nothing` waits for the first transaction and, if that one rolls back, inserts its own row; with a row the `select … for update` waits and reads the row again, so `before` is read under the lock (the race file's second case proves exactly that: without `for update` nobody would wait there). `undo` is one statement and waits the same way. No circle: an apply holds the pointer of one group and then touches `text_versions`, whose rows are never changed or deleted (rights revoked), so the key-share lock of the foreign key waits for nobody. Nothing is asked on a second connection while the row is held; `faultsOfTexts` (up to about 130 ms of CPU, Part 1) runs before the lock. Under REPEATABLE READ the insert or the `for update` would answer a serialization failure or "the row of the group is gone", never a wrong `before`. A caller that applies two groups in one transaction in two orders could lock itself out; the engine's record names one subject.
- **The procedures.** Both carry `experiments.read` in the contract's meta, which the gate reads; `permissions.test.ts` refuses them for `manageOnly`, `limitsOnly`, `neither`, a role whose row lost the permission, a session without second factor and no session; they are in `READ_ONLY_PROCEDURES` and the test finds no row in `staff_audit` or a tenant's log (without the entry the app would write one). `check` opens no connection; `groups` asks `platform_api.texts_in_use()` and nothing else; neither names or reads a tenant. Errors: `apply` and `undo` throw `ExperimentError('invalid')` with path and codes; `check` answers an unknown group with `unknown_group` and does not repeat it; the faults repeat the caller's own key and language to the caller alone; nothing is logged on these paths.
- **Hostile input of `check`** (run): `__proto__` as a key (`text_key`) and as a language (`text_language`), `constructor` as a key, `__proto__` set by assignment, a list, null, a number, a Map, a Date, a BigInt and `undefined` as a text (`text_shape`); groups `''`, `__proto__`, `constructor`, a group with a space at its end (found by comparison, not by a property): never a throw.
- **The entries.** `texts: { groups, check }` in `implemented`; the line of experiments-imports.mjs names exactly the one file, with both ends anchored; `textInUse` is exported from the engine's index and named in the list of kinds.test.ts; gate.test.ts and no-record-data.test.ts only grew; the title in contract.test.ts counts five and five.
- **Whether a test passes with its guard gone** (read, not run): without line 39 "the content of another group" is accepted and red; without line 40 "the ref of the built-in words" sets the pointer to null and is red; without `for update` the second half of race case 1 gets a stale `before` and case 2 times out; without the `insert` of the pointer the first apply throws; `=` in the place of `is not distinct from` fails "also after the built-in words"; without the comparison of `after` "leaves what somebody else put into use" answers `done`; a constant origin fails one of `ai`/`staff`; a write on a second connection is seen by `stored(tx)` in "a transaction that breaks", which also pins the five statements. The case "a key … that holds ' and $1" is refused before any SQL, so it says nothing of quoting; the statements are parameterised throughout and only the twelve fixed keys can reach them.
