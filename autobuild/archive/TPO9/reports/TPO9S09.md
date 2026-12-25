STATUS: DONE

# TPO9S09: Measuring

`node tools/kpi/posts.mjs --only KPO3 --gate` passes: 0 of 5,000 accepted documents refused, 0 exceptions, 18.9 s. On the package as it was before this step the same command with the same seed finds 1,837 accepted and refused pairs. Seven disagreements stand below, each repaired with a test. Two definitions had to be widened; the reviewer should look at definition 6 first.

## Done when

1. **The commands of the gate exit 0.**

`node tools/kpi/posts.mjs --only KPO3 --gate`, exit 0:

```
KPO3: seed 5803, 5,000 documents
group: documents | accepted on some channel | accepted whole
  good: 2000 | 2000 | 1999
  limit: 1250 | 952 | 952
  files: 750 | 480 | 251
  hostile: 1000 | 607 | 134
network and form: accepted pairs (good, limit, files, hostile) | refused by the check, most frequent codes
  facebook none: 0 (0, 0, 0, 0) | 65: malformed 56, kind 9
  facebook picture: 399 (283, 41, 41, 34) | 69: malformed 27, link_missing 16, too_long 10, hidden_character 8
  facebook pictures: 376 (279, 25, 41, 31) | 63: malformed 15, too_many 11, contact_not_ours 11, ai_mark_missing 10
  facebook text: 362 (294, 13, 0, 55) | 49: malformed 27, too_long 6, hidden_character 5, contact_not_ours 5
  facebook video: 447 (301, 81, 23, 42) | 170: ratio 34, format 31, too_small 29, malformed 23
  google_business none: 0 (0, 0, 0, 0) | 67: malformed 51, kind 16
  google_business picture: 737 (517, 95, 17, 108) | 170: malformed 52, too_small 46, hidden_character 19, not_supported 14
  google_business pictures: 0 (0, 0, 0, 0) | 61: too_many 61, too_small 38
  google_business text: 705 (592, 36, 0, 77) | 101: malformed 45, empty 10, contact_not_ours 10, too_long 9
  google_business video: 0 (0, 0, 0, 0) | 77: kind 77, too_long 3
  instagram none: 0 (0, 0, 0, 0) | 56: malformed 48, kind 8
  instagram picture: 590 (408, 93, 30, 59) | 92: malformed 32, too_small 29, too_long 8, contact_not_ours 7
  instagram pictures: 471 (390, 36, 8, 37) | 119: too_small 47, malformed 27, hidden_character 14, link_not_allowed 10
  instagram video: 552 (356, 55, 64, 77) | 122: malformed 41, too_long 26, format 13, too_large 9
  linkedin none: 0 (0, 0, 0, 0) | 76: malformed 65, kind 11
  linkedin picture: 450 (285, 65, 41, 59) | 54: malformed 27, too_long 11, hidden_character 7, choice_missing 5
  linkedin pictures: 386 (274, 20, 53, 39) | 72: malformed 20, too_many 14, link_missing 12, ai_mark_missing 9
  linkedin text: 353 (300, 12, 0, 41) | 39: malformed 21, too_long 5, choice_missing 4, hidden_character 4
  linkedin video: 430 (280, 58, 53, 39) | 94: format 30, malformed 18, link_missing 14, too_long 10
  tiktok none: 0 (0, 0, 0, 0) | 65: malformed 53, kind 12
  tiktok picture: 0 (0, 0, 0, 0) | 26: kind 26
  tiktok pictures: 0 (0, 0, 0, 0) | 38: kind 38
  tiktok video: 1481 (1156, 90, 75, 160) | 317: malformed 96, format 38, choice_missing 36, link_not_allowed 32
  unknown any: 0 (0, 0, 0, 0) | 172133: malformed 172083, not_supported 50
  x none: 0 (0, 0, 0, 0) | 83: malformed 70, kind 13
  x picture: 419 (281, 44, 50, 44) | 39: link_missing 11, malformed 11, hidden_character 7, contact_not_ours 7
  x pictures: 406 (306, 22, 31, 47) | 69: malformed 21, link_missing 15, too_many 15, contact_not_ours 11
  x text: 327 (273, 14, 0, 40) | 31: link_missing 13, malformed 12, too_long 4, empty 3
  x video: 406 (264, 32, 60, 50) | 88: format 27, malformed 23, too_long 9, link_missing 9
  youtube none: 0 (0, 0, 0, 0) | 56: malformed 44, kind 12, too_long 1
  youtube picture: 0 (0, 0, 0, 0) | 24: kind 24
  youtube pictures: 0 (0, 0, 0, 0) | 16: kind 16
  youtube video: 1499 (1151, 120, 101, 127) | 300: malformed 98, link_missing 61, format 47, hidden_character 29
numbers of the rule files with an accepted document at them: 44 of 44
KPO3: accepted and refused 0, exceptions 0, 18.9 s
```

The same with `--seed 7`, exit 0:

```
numbers of the rule files with an accepted document at them: 44 of 44
KPO3: accepted and refused 0, exceptions 0, 18.3 s
```

`node tools/kpi/posts.mjs --only KPO3 --plant all --gate`, exit 0:

```
  facebook:text.max: document 1, text_too_long
  facebook:pictures.max: document 1, files_too_many
  facebook:pictures.bytes: document 1, file_too_large
  facebook:video.secondsFrom: document 1, file_too_short
  facebook:video.secondsTo: document 1, file_too_long
  facebook:video.minWidth: document 1, file_side_too_short
  facebook:video.minHeight: document 1, file_side_too_short
  facebook:video.ratioFrom: document 1, file_ratio
  facebook:video.ratioTo: document 1, file_ratio
  instagram:text.max: document 1, text_too_long
  instagram:text.hashtags: document 1, hashtags
  instagram:text.mentions: document 1, mentions
  instagram:pictures.max: document 1, files_too_many
  instagram:pictures.bytes: document 1, file_too_large
  instagram:pictures.minWidth: document 1, file_side_too_short
  instagram:pictures.maxWidth: document 1, file_side_too_long
  instagram:pictures.ratioFrom: document 1, file_ratio
  instagram:pictures.ratioTo: document 1, file_ratio
  instagram:pictures.altMax: document 1, alt_too_long
  instagram:video.bytes: document 1, file_too_large
  instagram:video.secondsFrom: document 1, file_too_short
  instagram:video.secondsTo: document 1, file_too_long
  linkedin:text.max: document 1, text_too_long
  linkedin:pictures.max: document 1, files_too_many
  linkedin:pictures.maxPixels: document 1, file_pixels
  linkedin:pictures.altMax: document 1, alt_too_long
  linkedin:video.secondsFrom: document 1, file_too_short
  linkedin:video.secondsTo: document 1, file_too_long
  linkedin:video.parts.most: document 1, part
  google_business:text.max: document 1, text_too_long
  google_business:pictures.max: document 1, files_too_many
  google_business:pictures.minBytes: document 1, file_too_small
  google_business:pictures.minWidth: document 1, file_side_too_short
  google_business:pictures.minHeight: document 1, file_side_too_short
  tiktok:text.max: document 1, text_too_long
  tiktok:video.parts.least: document 1, file_parts
  tiktok:video.parts.most: document 1, file_parts
  x:text.max: document 1, text_too_long
  x:pictures.max: document 1, files_too_many
  x:video.parts.most: document 1, part
  youtube:text.max: document 1, text_too_long
  youtube:title.max: document 1, title_too_long
  youtube:video.parts.most: document 1, part
  youtube:video.parts.step: document 4, part
  facebook:text.refused: document 1, text_sign
  facebook:choices: document 1, choice_missing
  instagram:text.refused: document 1, text_sign
  instagram:choices: document 1, choice_missing
  linkedin:text.refused: document 1, text_sign
  linkedin:choices: document 1, choice_missing
  google_business:text.refused: document 1, text_sign
  google_business:choices: document 1, choice_missing
  tiktok:text.refused: document 1, text_sign
  tiktok:choices: document 1, choice_missing
  x:text.refused: document 1, text_sign
  x:choices: document 1, choice_missing
  x:text.count: document 1, text_too_long
  youtube:text.refused: document 1, text_sign
  youtube:choices: document 1, choice_missing
  check: document 97, file_too_short
planted faults of KPO3: seed 5803, 1.1 s
plants: 60 of 60 found
```

- `node autobuild/steps/tpo9-checks.mjs plants`: `tpo9 plants : ok` (the rule files give at least 49; 60 are planted).
- `node autobuild/steps/tpo9-checks.mjs repairs`: `tpo9 repairs : ok` (run with this report in place).
- `pnpm test tools/kpi/test/posts.test.ts`: 1 file, 94 passed.
- `node autobuild/steps/tpo9-checks.mjs step TPO9S08b`: `tpo9 step TPO9S08b: ok` (whole package, 3,371 tests).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. No full `pnpm verify`, as the brief says.

2. **`test/posts.test.ts`** has the arguments, each condition of the gate missed by one (also each form and each of the 44 numbers), 200 documents, a planted fault and the same search with nothing planted, the same numbers for the same seed, and `--record` into a temporary folder, met and missed.

3. **The section `Disagreements:`** follows.

Disagreements:

"Before" is the package at the start of the step, measured with the final generator, seed 5803. Paths are under `packages/posts/`.

1. `pictures.minBytes` (null at Facebook, Instagram, LinkedIn, X), `file_numbers`, about 1,200 pairs. Document: any with a picture, `{ text: 'Hello', mediaIds: ['p0'] }`, whose finished file has the least bytes `shapesFor` names, 0. **The check was wrong**: no file has 0 bytes. `src/files.ts`: `minBytes` is 1 where no page names a number. Two assertions of `test/files.test.ts` said 0 and are corrected.
2. `video.secondsFrom` (null at TikTok, X, YouTube), `file_numbers`, 7 pairs. Document: `{ text: 'Hello', mediaIds: ['v0'] }` with a video of `seconds: 0`. **The check was wrong**: that is no video. `src/files.ts`: `too_short` at every network. The property test in `test/files.test.ts` took 0 seconds as right and is corrected.
3. `phoneInText` (Google), `text_phone`, 618 pairs. Documents: `'Open 08.00-17.00.'`, `'1 050 000 kr'`, `'10 000-12 000 kr'`, `'0.000125 kg'`. **The definition was wrong, and with it the network**: definition 6 read by the letter makes opening hours and prices phone numbers. The check had these exceptions since TPO9S06a; `src/stand-in/words.ts` has them now in code of its own. This does make the pretended network take more. It is a repair of definition 6, with its line in `docs/DECISIONS.md`.
4. `phoneInText`, the other way round. Documents: `'Tel(08) 123 456 78'`, `'Tel+46 8 123 456 78'`, `'555-123-4567-3'`, `'0812345-678abc'`, `'+46 8 123 456 78 114 55 Stockholm'`, `'https://a.example.com/(555) 123-4567'`. **The check was wrong**: it missed numbers that definition 6 names, so somebody else's number could also go out unnoticed at every network. `src/check/signs.ts`. Found by comparing both sides on random texts in a scratch script, not by the 5,000 documents; several are in the hostile group now.
5. `text.hashtags` and `text.mentions` (Instagram), `hashtags` 4 and `mentions` 4 pairs. Document: 31 hashtags, some written `'\u00bd#boats'`; 21 mentions, some `'\u00bd@ours'`. **The check was wrong**: a half sign is no digit (definitions 4 and 5), so the hashtag counts. `src/finders.ts`.
6. `text.max` (X), `text_too_long`, 2 pairs. Document: a text one above 280 that holds `'ours.example.com.Then'`. **The check was wrong, and definition 1 with it**: X's library reads `ours.example.com` there and counts 23. `src/finders.ts` follows; the network read it so already. In the same file, a mail address that begins inside a certain address no longer hides an address behind it (`'https://a.example.com/a@\u2167b.example.com'`), found by the scratch script.
7. `choices.terms`, `choices.code` (Google, `required: false`), `choice_answer`, 1 pair. Document: `options: { topic: 'offer', heading: 'Sale', from: '2027-02-01', to: '2027-02-02', terms: '' }`. **The check was wrong**: an answer that is there is sent, and a blank one is none (definition 7). `src/check/choices.ts`: `choice_missing`.

One more repair is no disagreement: the check refused `'(Harbour) 1 050 000 kr'` as somebody's phone number at every network. `src/check/signs.ts`.

No value of `src/rules/` looked wrong. Each repair has tests in `test/files.test.ts`, `finders.test.ts`, `signs.test.ts`, `check.test.ts` or `stand-in/judge.test.ts`.

After the last repair of `packages/posts/src`, 260,000 further documents (seeds 31 to 33 with 60,000 each, 41 and 42 with 40,000 each) gave 0 and 0 exceptions.

## For the reviewer

- **Independence.** I read both sides to repair them, and the judge's phone rule was fitted against the check until random texts agreed. The code is separate, but for phone numbers the agreement of the two sides proves less than elsewhere.
- **Known rest.** In 2.4 million random texts glued together from number pieces, one still differs: `'114 55 Stockholm08-123 456 781. 4567. '` (a phone number for the judge only). Not repaired.
- **What the generator does not make.** An account that is at its `perDay`: `checkPost` has no code for it, and the sender of TPO2 counts posts. In the good group two numbers next to each other are parted by a comma or a new line, because both sides read `'1,000.00 2027'` or `'070-123 45 67 2027'` as one number; the hostile group sets them side by side.
- **A side effect.** Our own number directly before a post code, without a comma, is now read as a longer number and refused as `contact_not_ours`, as it already was where both have at most 15 digits.
- 59 of the 60 planted faults are found within four documents, the thrown-away check at document 97.

Deviations:

- More faults are planted than the brief needs: a further refused sign and a further required choice at all seven networks, not only where the rule file has some.
- A proportion is made stricter by one part in 10^12, and YouTube's step by its next multiple that our parts do not fit: "one stricter" has no other meaning there.
- "Every number of every rule file" is every number `checkPost` judges by, 44. `text.advised`, `perDay`, `price` and `figureDays` are left out, with the reason in `docs/DECISIONS.md`. A new number in `text`, `title`, `linkTitle`, `pictures`, `video` or a choice's `max` that the tool does not know ends it with an error.
- `--record` refuses `--seed`, `--documents` and `--plant`: a trial is not a reading.
- Existing code (rule 14): nothing generic was written, so no search was made. Used from the repository: the seeded chance of `automations-kernel/random.mjs`, `record` of `lib.mjs`, `logRow` of `k3.mjs`.

Skipped: none. Nothing was recorded in `autobuild/kpi.json` or `docs/KPI_LOG.md`; TPO9S10 does that.
