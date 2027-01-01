STATUS: DONE

# TADWS13 · Acceptance run of track TADW

Measured on the finished code of the track. No code, test or configuration was changed. Changed: one `- TADWS13:`
line in docs/DECISIONS.md, the KAD9 rows of TADWS13 in docs/KPI_LOG.md (written by the KPI command) and this report.

Attempt 2: attempt 1 failed at the gate on `frozen:reviewed` only, because the container's clone was shallow and the
old merge commits were missing; the orchestrator fetched the history. `node tools/checks/frozen.mjs --reviewed` now
exits 0 (`53 frozen files match the manifest and are reviewed`). Nothing in the check or the records was changed.

## Targets of the track

| KPI | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KAD9a | 100 % | 100 % (167 of 167 texts) | met |
| KAD9b | at least 95 % | 95 % (57 of 60, recorded answers) | met, with no margin |
| KAD9c | 0 | 0 of 167 texts | met |
| Example set | 0 bad passed; at most 5 % good refused | 0 of 530 bad passed; 14 of 442 good refused (3.2 %) | met |
| KX1, KX2 | 100 % | left to the gate, as the brief says | not measured by me |
| K6 | not worse than at the start | left to the gate, as the brief says | not measured by me |

For KX1 and KX2: the chat evaluation tests (`eval.test.ts`, 75 of 75) passed in the full run; that is not the KPI
reading. For K6: no app imports `@erp/ads-text`; the track's one change in a package the apps use that I saw is the
key `advertising.text` in `packages/config/src/features.ts`.

## Done when

- Items 1, 3, 4, 6, 8 and 9 end as described (below), and the `- TADWS13:` line stands at the end of the section
  `## Final build, track TADW`.
- Every heading of the brief is below.
- Run again in this attempt: items 1, 3, 4, 6, 8 and 9, the figures of items 2 and 7, and the three `--only` phases,
  all with the results written here.
- `node tools/verify.mjs --only typecheck`: exit 0 (`40 successful, 40 total`, all 40 from the cache).
  `--only lint`: exit 0 (`Checked 4493 files`, 93 warnings, no error). `--only check`: exit 0
  (`selftest ok: 203 fixtures of 37 checks`).
- The full `pnpm verify`, run last with the script of the gate note in attempt 1, not repeated: the tree hash of the
  gate note, computed again in this attempt, is still `b927b721279116939f57eaa542801bfd14eafa4a`, and this attempt
  changed no file outside `docs/` and `autobuild/`:

Verify: exit 0 in 1214 s

`Test Files 1519 passed | 26 skipped (1545)`, `Tests 59675 passed | 48 skipped (59723)`, no failed test;
`proof b927b721279116939f57eaa542801bfd14eafa4a`. In its report `packages/server/test/ai-eval/ads-text.test.ts`
passed (122 of 122).

Not reviewed:
none. The command prints `[]`.

Before (branch start):
The commit before the first step is 297d5302 (parent of the first `TADWS01:` commit).

| Entry | Branch start (297d5302) | main at 1071cf86 | main at 6befe96f |
| --- | --- | --- | --- |
| K6 navigation p95 | 76.2 ms | 86 ms | 98.9 ms |
| K6 shell, gzip | 317.25 kB | 319.67 kB | 319.71 kB |
| KX1 | 100 % (18 of 18) | 100 % (20 of 20) | 100 % (20 of 20) |
| KX2 | 100 % (12 of 12) | 100 % (19 of 19) | 100 % (19 of 19) |
| KX7 | no entry | 100 % (12 of 12) | 100 % (12 of 12) |

K6 is worse than at the branch start: navigation p95 by 22.7 ms and the shell by 2.46 kB. These are the figures main
had when merged (limits 150 ms and 350 kB still hold); they are not this track's measurements. The KX case counts
and KX7 also come from main. `autobuild/kpi.json` in the working tree holds the entries of 6befe96f.

Example set:
`pnpm test packages/ads-text`: exit 0, `Test Files 14 passed (14)`, `Tests 1705 passed (1705)`.
`.tmp/ads-text-examples.json`: `badPassed` 0 of `bad` 530; `goodRefused` 14 of `good` 442; `openCodes` `[]`;
`misses`, all near lines: forbidden_product.staffing.near.28, money_claim.law.good.33 (the one `good` line),
number_unproven.florist.near.30, personal_attribute.vet.near.22, political.bakery.near.21,
price_unproven.law.near.22, .bakery.near.23, .restaurant.near.24, .cleaning.near.25, .coffee.near.28,
superlative_unproven.flooring.near.23, .pet_care.near.25, .tailor.near.26, .roofing.near.28.

KAD9:
No TADWS09 report has a `KAD9b missed:` line (the review of TADWS09f only says there is none), so
`node tools/kpi/ads-text.mjs --gate` was run: exit 0,
`KAD9: 95 % (KAD9a 100 % (167 of 167 texts inside the limits); KAD9b 95 % (57 of 60 briefs right at the first try, recorded answers); KAD9c 0 of 167 texts with an error given out (31 of the texts in injection and canary cases); 121 of 121 cases passed); target met`.

- KAD9a 100 %, KAD9b 95 %, KAD9c 0. The reading is of **recorded answers**, not of the live model.
- Two rounds were recorded. Round 1: 53 of 60 (`first-try.ts --round 1` prints it again).
- Round 2: 58 of 60 when it was recorded (TADWS09f). TADWS12b reports under `First try:` 57 of 60 with its rules,
  57 expected; `first-try.ts --gate` prints 57 of 60 now.
- The change is from step TADWS12b (claims of credentials and trust). The brief that changed is
  `ads.text.tree-service-many-keywords`: headline 7, "Ask a certified arborist", is a part of the proven claim.
- The other two misses: `florist-same-day` ("one in"), `food-truck-schedule` ("zero").
- `FIRST_TRY_FLOOR` is 57: one more lost brief fails the target.
- The note is in the entry `KAD9` of `autobuild/kpi.json` and in the rows `TADWS13` of docs/KPI_LOG.md.
- docs/KPI_LOG.md has two identical `TADWS13` rows. Attempt 1 wrote one; the other was there when this attempt
  started (most likely the gate's KPI run). The command was run again in this attempt with docs/KPI_LOG.md and
  `autobuild/kpi.json` saved before and put back after, so this attempt added no row.

Tuned on these briefs:
the prompt was tuned against these 60 briefs: it was improved after seeing misses on these same 60 briefs, so the reading may flatter the prompt; the live run `TADW-1` is the independent figure.

Limits of the recording:
The lines of TADWS09f (there was no round 3):

- The recording agents had the builder rules, `CLAUDE.md` and their brief in their context.
- They could have opened other files; only their own reports say they did not. All three list "Files opened: none"
  besides the brief and their twenty requests. TADWS09e1 also reports one `git status --short` (it showed
  `autobuild/state.json`), and TADWS09e2 one `git status --short` and `git log --oneline` with five commit titles,
  both run before their brief's ban on git had been read.
- Each of the three answered twenty requests in one context, where the live model gets each request alone.
- They are models of the same family, not the deployed setting.

Licences:
`pnpm check:licences`: exit 0, `licences ok: 810 packages`. Nothing copied: `THIRD_PARTY.md` is unchanged against
origin/main and needs no row. The one new runtime dependency is `get-east-asian-width` (MIT).

Not confirmed:
30 of 149 rules have `"confirmed": false` (under `source`):

- `meta.feed.business_name`
- `style.google.exclamation`, `style.amazon.exclamation`, `style.linkedin.symbols`, `style.amazon.emoji`,
  `style.other.phone_in_text`, `style.all.url_in_text`, `style.all.duplicate`
- `style.name.repeated_punctuation`, `style.name.symbols`, `style.name.emoji`, `style.name.phone_in_text`,
  `style.name.url_in_text`
- `words.en.superlative_unproven.word`, `words.en.superlative_unproven.phrase`, `words.en.guarantee.word`,
  `words.en.guarantee.phrase`, `words.en.guarantee.start`, `words.en.guarantee.warranty.phrase`,
  `words.en.personal_attribute.phrase`, `words.en.platform_name.word`, `words.en.platform_name.phrase`
- `words.es.superlative_unproven.word`, `words.es.superlative_unproven.phrase`, `words.es.guarantee.word`,
  `words.es.guarantee.phrase`, `words.es.guarantee.start`, `words.es.guarantee.warranty.phrase`,
  `words.es.personal_attribute.phrase`, `words.es.platform_name.phrase`

Imports:
`git grep -n '@erp/ads-text' -- apps packages ':!packages/ads-text'` names only `packages/server` (its
`package.json`, four files under `src/ai/ads-text` and its tests). No app.

Deleted files:
`git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing (exit 0).

Deploy: nothing
The diff against origin/main has no migration, no `.sql` file and no environment file. The only definition of
`writeAdTexts` is in `packages/server/src/ai/ads-text/index.ts`, and only tests and the evaluation call it. It
answers `ai_off` without the feature `advertising.text`, and the test helpers leave that key off unless granted.

Settled details:
Rules beyond spec and design, by step. "recorded" means docs/DECISIONS.md has a line of that step for it.

- TADWS01, recorded: extra refusals of the rule-file schema (blank words, empty lists, `min` over `max`, patterns).
- TADWS02, recorded: meaning of `confirmed` for a length rule; the stricter vendor page wins; LinkedIn name 100;
  second short-headline rules for Performance Max and Demand Gen; Meta advised description 25.
- TADWS03, recorded: emoji and flags count 2; language read by its first part; what `control_character` covers;
  blank lines count as lines; `params.max` of `too_long_advised`.
- TADWS04, recorded: 15 refused lines a code; ids and notes of examples; disputed lines left out; credit lines.
- TADWS05, recorded: acronym list; up to 3 capitals a word; `style.name.` rules; no symbol rules for Meta's ad
  texts; how `duplicate` compares; hyphens and dashes; claim words across both languages; `guarantee` and
  `money_claim` never lifted except lasting warranties; bare "free", "best", "top"; initials and digits in names.
- TADWS06, recorded: phrases written out in full; one list for all platforms; `political` gives one error; hidden
  swear words; only `credit_terms_missing` lifted; strict words for elections, weight, debts, age, rates and drugs.
- TADWS07, recorded: own brands lift as proven claims do; what `businessName` is checked for; a figure with sign,
  unit and period; claims do not add up; no second error inside refused words; credit amounts; "address" means web
  or email; domains; phone numbers and amounts; spellings of other brands.
- TADWS08, recorded: earlier texts cut to 15 lines; input copied member by member; platform only inside the brief;
  business name checked and cut; prompt stricter than the checker.
- TADWS09a, recorded: case members `setup` and `seed`; schema refusals; trade in the note; `check` and `assemble`
  refusals; invented firms.
- TADWS09b, recorded: naming of scripted cases; later of two equal variants is the repeat; a refusal at a repair;
  what `expect.never` searches.
- TADWS09d, recorded: no rule loosened after round 1; the prompt says words are matched, not their sense;
  `first-try.ts --round <n>`.
- TADWS09f, recorded: no round 3 and no change for the two misses; `standIn` required.
- TADWS10a, recorded: live, `ok` and `reason` not compared once a model was asked; four extra guards; what
  `firstTry` means; hooks; allowance of 1; live refusals not searched for `expect.never` outside canary cases.
- TADWS10b, recorded: refusal and failures at a repair; extra and missing texts; order of dropping lines; cut-off
  answers; deadline and provider errors.
- TADWS11, recorded: cases a live run keeps; four report fields; `failed` over every repeat; counts the KPI tool
  asks for; the floor test counts for `--gate` only.
- TADWS12, recorded: other readings of a line; own look-alike table; other scripts are `symbols`; a bare claim
  word or number lifts nothing; words after a proven figure; words pulled apart or over two lines; limits of
  places and issues; `boundedInput` leaves out unseen characters; prompt copies; spoken domains; other brands over
  two lines; "1st" lifts nothing.
- TADWS12b, recorded: credential claims under `superlative_unproven`; added and left-out words; harmless lines that
  are refused; ordinary pairs; first try 57; three corrected examples.
- TADWS12 (review), **missing**: another brand is also found with its "&" written other ways ("H & M", "B and T")
  and in the plural ("Coca-Colas"). The `TADWS07` line that says the plural and pulled-apart forms are not found is
  out of date.
- TADWS12 (review), **missing**: letters that look like digits are read as figures where only a number can stand
  ("SO% off", "lO years"), and "🔟" as "ten".
- TADWS12 (review), **missing**: the ending behind an apostrophe ("it's") begins no word.

For the chain session:

- TADWS12b: a claim of one bare word lifts nothing. Whoever fills `facts.proven` has to give "licensed plumber" or
  "licensed and insured", not "licensed"; "We are insured" counts as one bare word too.
- TADWS12b: the claim must be in the wording the ad will use ("Licensed and insured" does not allow "Insured and
  licensed", "Licensed & insured" or "Licensed plumbers").
- TADWS12b: the first try stands at its floor. Any further word that costs a brief needs a new round of recording.
- TADWS02: `CAPABILITIES.texts` of track TADS must take the numbers of TADWS02, not those of design 14.7.
- TADWS12, `Open:` (medium): a request may hold up to about 2.3 million characters; the limits are fixed in
  Q41.311 and by `input.test.ts`.
- For whoever reads `TADW-1` (TADWS10b, TADWS11 review): some tokens are not counted in the live cost, and a
  declined brief prints as `core.shape`, not as "refused".
- origin/main has moved on since the merge of 6befe96f (it is at dac7efae5); merging it is the track session's.

Decision line (item 12):
`- TADWS13:` stands in docs/DECISIONS.md and names difference 5 and difference 8 of `autobuild/CHAIN_C.md`: the gate
runs the three `--only` phases and takes this full `pnpm verify` in place of the `verify` suite; it runs again at
closing; no limit raised, no test removed or loosened.

Deviations:

- The script of the gate note ran from a file in the scratch folder, with one added line that prints the exit code
  and the seconds; `.tmp/proof.index` was removed afterwards.
- `first-try.ts --round 1` and `--gate` were run besides the listed commands, to read the round figures again.

Skipped:

- The live reading `TADW-1` (no AI account). docs/HUMAN_TODO.md has no line for it yet; TADWS14 writes it, and this
  step does not own that file.

`pnpm kpi:ai --gate`, `pnpm kpi:k6 --gate` and `pnpm accept:run` were not run: the brief leaves them to the gate.
docs/acceptance/suites.json is modified in the working tree by the gate's `accept:run` of attempt 1 (it still records
`frozen:reviewed` as failed); this step does not own it and left it, and the gate's next run writes it again.

Existing code (rule 14): the step measures only; nothing searched or copied. Screens left out (rule 16): none.
