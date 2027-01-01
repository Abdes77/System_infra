# TLFKS03 review

Four problems found and fixed. No frozen contract file and no frozen file of the track changed.

1. **Medium, correctness: `NaN` and `Infinity` became `null`.** The JSON copy turned them into `null`, which
   `radiusKm`, `region` and `postalPrefix` allow: a plan with `radiusKm: NaN` was valid and lost its radius. Now
   `shape` at the member's own path (`copyOf` in `src/plan.ts`). Tests: limits of `radius` and `line`, and "does not
   take a number that JSON lacks for null".
2. **Medium, brief: the word lists refused ordinary questions and missed the plainest forbidden ones**
   (`src/data/plan-words.json`).
   - Refused, now pass: "Do you have children's clothes?", "What is your age limit for guests?", "Do you offer engine
     diagnosis?", "Avez-vous une politique de vie privée ?", "un parking dans l'enceinte", "etnisk mat", "begge kjønn".
     Some single words became phrases; a small list `harmless` holds ordinary phrases that contain a refused one (the
     longest phrase wins in `findPhrases`).
   - Passed, now refused: "Are you disabled?", "Do you have debts?", "Har dere gjeld?", "Onko teillä velkoja?", "Är du
     man eller kvinna?"; "Jeux de hasard", "Nettikasino", "lotteri", "Asekauppa", "Armurerie", "Weapon sales", "Prêt à
     la consommation" and other singular forms.
   - Tests: 11 more harmless texts, 12 plain questions, 9 plain offers. No earlier case was removed.
3. **Low, security: `offer.url` still took forms that a URL reader mends:** `https:///own.se` and addresses with unseen
   characters (zero-width space, right-to-left override). Now `url_domain`, with three test cases.
4. **Low, tests: the 5,000-variant test could fail under load.** It hit the default limit of 5 s in one gate run at load
   16, because one test held all variants with an `expect` call for each. It is now ten tests of 500 variants, seeds
   3903 to 3912, each with one assertion over its wrong variants (still every variant is judged). A last test checks
   that 5,000 ran and that more than 3,000 and fewer than 5,000 were refused. No time limit is raised: my first repair
   set 60 s, which the track forbids, and is removed. The slowest of the ten took 0.36 s at load 14.

One line `- TLFKS03: (review) …` was added at the end of the track's section in `docs/DECISIONS.md`, for points 1 to 3.
The calling session copies it from there.

## Left as it is

- A word list stays a first guard. Known: "Har ni barn- och …kläder?" passes only for the three listed garments;
  "pistols" is not refused (spray and glue pistols); questions about customers ("classes for pregnant women",
  "religious books") are refused. The AI task's own rule is the second guard (design 9.1).
- Size: data, code and tests are now about 950 lines, above "about 770"; the growth is word-list cases.

## Checked without a finding

Order and uniqueness of problems, null plan exactly with an error, every count and length against the brief,
`__proto__` and unknown members, deep nesting, a revoked proxy, cycles, 64 KiB in bytes, user names, ports and foreign
hosts in the address, two shops on one host, `too_few_places`, the hash, purity, scope, `THIRD_PARTY.md` (nothing copied).

## Commands, on the final tree

- `node packages/finder/test/gate.mjs purity surface internal internal.node plan plan.node`: `gate ok`, exit 0, three
  times in a row at load 14 after the split of point 4. One run before it failed on the default limit.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok`, exit 0 each.
- `pnpm verify` and `pnpm test:e2e` were not run, as the brief says (TLFKS14).
