STATUS: DONE

## Done when

1. `pnpm test packages/server/test/experiments/text-cases` passes: `Test Files 2 passed (2)`, `Tests 95 passed (95)`. 72 texts (T01 to T72), 14 lists (W01 to W14), both golden sets.
2. A changed byte in golden-mails.json fails: "Your payment failed" became "Your payment failee" once (`cmp`: "differ: char 3568, line 5"); golden.test.ts then answered `Tests 2 failed | 1 passed (3)` (the mails, and the file byte for byte). Put back; the sha256 is `d24af3f6c464c185fe0b22f39eda7a4bac630f8d02653676e51dbf8bdea178cf` as before and the tests pass again.
3. `git status --short -- packages/*/src` prints nothing.
4. `node autobuild/steps/tab6-checks.mjs phases`: lint exit 0 after 38 s, typecheck exit 0 after 46 s, check exit 0 after 101 s; exit 0.
5. The three lines below.

A full `pnpm verify` was not run: the brief does not ask for the line `Verify:` (TAB6-common.md), and only tests and docs/DECISIONS.md were added.

Golden: 20 mails (five kinds, each with link and date, without link, without date, and with the name `A&B <b>{{date}}</b> شركة النور`) and 66 texts (the 33 keys of `billingMail`, each as it is and filled in). Written three times, once with `NODE_ENV=production`: the same bytes each time, so nothing that differs between two runs had to be left out. `to` is not stored (the caller gives it). `packages/server/src/emails` has no difference to origin/main. The command that wrote the file is in the head of golden.ts and runs in no test.

Cases: 24 allowed, 48 refused. Cases with each code: text_shape 3, text_group 3, text_size 3, text_key 3, text_english 3, text_language 3, text_marks 5, text_length 4, text_link 10, text_address 3, text_phone 5, text_money 5, text_percent 4, text_characters 4.

The answers were also compared with a throwaway check written from the rule (linkifyjs 4.4.0 and libphonenumber-js of the lock file, in the scratch folder, not in the repository): no difference in the 72 texts and the 14 lists, and the built-in words of both groups have no detector fault. It has the same author as the answers, so it shows that the set can be met and does not contradict itself; it does not show that the rule was read rightly.

Settled details: (also in docs/DECISIONS.md, "Final build, track TAB6")
- Each fault once per key, language and code; sorted as plain strings (`EN` before `en`), an absent key or language first.
- `text_shape`, `text_group`, `text_size`: key and language null, alone; also when one single text is no string.
- `text_key`: the key, language null; the texts under it are not looked at. `text_english`: language `en`. A text under a wrong tag is still judged (T41).
- A stored `builtIn` is no fault of the texts (T05). No case says what another unknown property of the content answers.
- `192.168.1.1` is `text_link` and `text_phone`: eight digits with separators, and the rule takes out dates and times only (T54). `{{workspace}}@example.com` is `text_address` and `text_link` (T57), `mailto:` with an address too (T50; linkifyjs calls it a url only, so TAB6S03a has to look for the address itself).
- `45.67.8901` is no real date, so it is a telephone number (T60).
- Emoji with U+FE0F or U+200D are refused as invisible characters (T69 has U+FE0F).

Deviations:
- "Both ends of each length" among the allowed ones: every subject that can be tested has the mark `{{workspace}}` (13 characters), so a subject of 5 characters cannot be allowed. T46 shows that end: 5 characters answer `text_marks` alone, 4 answer `text_length` too.
- "Marks in another order": no text of the two groups has two marks, so T12 has the mark at another place of the sentence.
- To stay at 72, several refused examples of the brief share a case, each under a key or language of its own with its own fault.
- "The seven differences of TAB6-common.md": the page lists nine; all nine have a line.
- Added beyond the brief's list: full-width and Cyrillic letters in a domain (T53), an IPv6 address (T54), a mark before a path and after a dot (T56), a line break, half an emoji and a space at the ends (T70, T71), several faults in one text (T72).

For the reviewer:
- T23 fixes that "20 percent" and "ten euros" may be sent, because the brief settles it. "example dot com" is not looked for either and has no case.
- By the letter of the rule, a mark filled with `2026` next to other digits can make a harmless sentence a telephone number (`It ends on {{date}}. 100 teams` reads as `2026. 100`). No case fixes this either way.

Rule 14: nothing to search for: fixed cases and stored output, no parser or format written. No package added, nothing copied.

Skipped: none.
