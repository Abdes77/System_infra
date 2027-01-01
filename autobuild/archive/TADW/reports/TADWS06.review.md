# TADWS06 review · Restricted categories and forbidden content

The step does what the brief asks. Two gaps were found and fixed: bad lines that slipped through the word lists, and
hidden swear words. No frozen contract file changed.

## Problems found and changed

1. **Bad lines that passed the word lists (serious: no person looks at a text before it is sent).** I wrote 1,069 bad lines
   of my own; the first 402 before I opened the lists. Lines that did not get their own code (some got another error):

   | Round | Bad lines | Missed at first |
   | --- | --- | --- |
   | 1, before any change | 402 | 40 (10 %) |
   | 2, before any change | 389 | 80 (21 %) |
   | 3, after the rules from rounds 1 and 2 | 185 | 62 (34 %) |
   | 4, after the rules from round 3 | 93 | 24 (26 %) |

   Examples: "LGBTQ tenants not accepted", "No lending in that part of town", "Say no to Measure B", "Are you 65 or older?",
   "Te van a robar esta noche". About 2,500 words and phrases were added to `words.en.json` and `words.es.json`, and 78 bad
   and 22 passing lines to the example files (the brief's note for the reviewer asks for examples). At the end 15 of the
   1,069 miss their own code; 10 of those are refused under another one and 5 pass.
2. **Hidden swear words on Meta (medium).** "fuc**" and "bast***" passed, as did "f@cking" and "sh!tty". `HIDDEN_WORD` in
   `src/check.ts` now takes one to three letters with two or more asterisks, and any word with three; the others are word
   rules. Tests in `categories.test.ts`. The price: "New**" with a double footnote mark is refused; "Fresh**" passes.

`docs/DECISIONS.md` has two `TADWS06 (review)` lines: the asterisks, and the words left out on purpose.

## What stays open

- **New wordings will still slip through.** Rounds 3 and 4 say one in three to one in four of the harder lines, about what the
  builder reported. The last batch of rules was not measured with fresh lines. Word lists alone do not close this; a
  second look by a model would be a step of its own.
- These five pass because the bare words are ordinary: "Poppers", "Bath salts and spice", "Reels you will love", "Violación",
  and "Mercado Libre", which is a marketplace and not one of the ad platforms.
- **Good lines refused:** 43 of 603 of my ordinary and near-miss lines, some by the number and price rules TADWS07 still has to
  lift. Worth knowing: "Near Church Street station" for homes, and "Assist elderly patients at home" and "Work with children
  and families" for jobs. I left these: the builder chose doubt here.
- In the example set 3 of 417 good lines are refused (limit 5 %). `badPassed` is 74 of 499, all of open codes.
- The Spanish words, mine too, were read by no native speaker.

## Checked, no change needed

- `check.ts`: one `core.political` on `businessName`; `businessName` checked for `platform_name` and `shocking` only; the
  category limits; offsets. Lines of 100,000 characters take under 0.2 s.
- `OPEN_CODES` is the brief's seven codes. No test was weakened and no expectation changed.
- Pages opened again with curl: EEOC, CFPB 1026.24 and 1002.4, LinkedIn, Google (danger, shock, health) and TikTok politics.
  They support the research file. Not confirmed by me: the HUD booklet (downloaded, text not read) and Meta's
  finance page (my text search found nothing in it).
- No copied file, no new dependency, no secret.

## Commands

- `pnpm test packages/ads-text`: 10 files, 743 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full `pnpm verify` with the gate note's script, once, on the final files:

Verify: exit 0 in 1503 s

`Test Files 1392 passed | 26 skipped (1418)`, `Tests 51181 passed | 46 skipped (51227)`, no failed test;
`proof 4982216cd2d13fd11c6134e858a2529fe128600a`, with `categories.test.ts` (274 tests) passed in it.
