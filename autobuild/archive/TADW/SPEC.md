# Spec of track TADW: ad text (`@erp/ads-text` and the AI task `ads.text`)

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16). Design:
`docs/design/part-41.md`, section 5 (row and outline of TADW), 9 (KAD9), 10.1 (what the reviewer
examines), 13.3 (shared files) and **14.7 (the contract; it wins over this file)**. Step ids
`TADWS01` to `TADWS13`. No migration, no online step, no procedure, no job, no screen. Branch
`claude/final-build-tadw`. Needs: nothing; the track starts on `main` as it is. The chain rules of
this track are `autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_E.md`.

Words:

- *Ad text*: the words of one ad, an `AdText` (headlines, descriptions and so on).
- *Line*: one string of one field of an ad text. *Field*: one member of `AdText`.
- *Rule*: one `TextRule`, an entry of a JSON file of the package.
- *Issue*: one `TextIssue`, what the checker found wrong in one line.
- *Proven*: a claim listed in `facts.proven`, found word for word in what we know of the business.
- *Try*: one answer of the model. *Repair*: a second or third try, asked with the issues.
- *Stand-in*: the scripted model of `packages/server/src/adapters/model.ts`, used without a key.

## Where the track starts

What `main` has:

- `packages/server/src/adapters/model.ts`: `askModel(input)` with `task`, `output` (a Zod type; the
  answer is `turn.object`), `route`, `timeoutMs`, `maxRetries`; `ModelUnavailableError` (reason
  `route` or `provider`); `setMockFixtures`; `setModelTurnListenerForTests`.
- `packages/server/src/ai/tasks.ts` (`AI_TASKS` is `['chat']`), `ai/route.ts` (`routeOf`),
  `ai/usage.ts` (`countModelUsage`), `ai-limit.ts` (`countDaily`, `DEFAULT_DAILY_REQUESTS`).
- Two patterns to follow: `packages/server/src/knowledge/model.ts` with `knowledge/extract.ts` (one
  bounded call, runtime, allowance, usage in a `finally`) and `inbox/ai/model.ts` (test hooks).
- `packages/server/test/ai-eval/`: the evaluation. Its case format, runner and checks know the task
  `chat` only and go through `ai.ask`. `pnpm ai:eval` runs `cli.ts`; `buildRow`, `reportName` and
  `cellOverrides` are exported there.
- `tools/kpi/suite.mjs` (`runSuite`), `tools/kpi/lib.mjs` (`record`), `tools/kpi/ai.mjs` (a KPI tool
  to copy the shape of).
- `packages/stock` and `packages/knowledge` show a pure package and its import test.

What it does not have: `packages/ads-text`, a feature key `advertising.*`, any advertising rule.

Beside this track run TADK, TADN, TADH, TADY, TADG, TADF, TADB, TADT and TADL. Do not create
`packages/ads`, `packages/ads-signals`, `packages/ads-wire-*` or `packages/server/src/advertising/`.
`packages/ads` declares the same type names; neither package imports the other.

Every existing file the track edits, and who else has unmerged work there:

| File | Edit | Others |
| --- | --- | --- |
| `tools/checks/layout.mjs` | `'ads-text'` in `expected.packages` | every new package of parts 40, 41 |
| `tools/checks/pins.mjs` | `'get-east-asian-width': '1'` in `allowedMajor` | every track that adds a catalog line |
| `.dependency-cruiser.cjs` | `'packages/ads-text'` in `folders`; `'packages/ads-text': []` in `allowed`; `T('ads-text')` in the list of `packages/server` | the same; in the server's list also TADS, TADP, bindings |
| `pnpm-workspace.yaml`, `pnpm-lock.yaml` | one catalog line, `get-east-asian-width` | part 40, TADK, TADN, TADB, TADY |
| `packages/server/package.json` | `"@erp/ads-text": "workspace:*"` | part 40, later tracks of 41 |
| `packages/config/src/features.ts` | one entry | TADH, TADY, other chains |
| `packages/api-contract/test/contract.test.ts` | the key in the exact list of `FEATURES` and the test's title | every track with a feature key |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | one exclusion each for `advertising.text`, as for `ai.route_eu` | every track with a feature key |
| `packages/server/src/ai/tasks.ts` | one name, one row | T13E, T13F, part 40 |
| `packages/server/test/ai/tasks.test.ts` | the test that lists the tasks | T13E, T13F |
| `packages/server/test/ai-eval/cli.ts` | one import and one early branch at the top of `runEval` | T13E, T13F both rewrite `runEval` below it |
| the documents of Q41.316 | added lines | all |

**Not edited:** `adapters/model.ts`, `knowledge/**`, `inbox/**`, and in `test/ai-eval/` the files
`case.ts`, `checks.ts`, `runner.ts`, `world.ts`, `eval.test.ts`, `cli.test.ts`; `tools/kpi/ai.mjs`.
T13E and T13F change most of them, so this track adds files of its own beside them.

## Requirements

The design gives no number ranges; this track uses `Q41.301` to `Q41.316`. They build the design's
Q41.9 (the checker and the writer; TADA uses them) and the text half of Q41.17.

### The package

- **Q41.301 The package.** `packages/ads-text` (`@erp/ads-text`), only entry `src/index.ts`,
  `"sideEffects": false`, free of Node built-ins, no workspace import. Runtime dependency:
  `get-east-asian-width` (MIT) alone; `zod` is a development dependency (tests of the rule files).
  `src/types.ts` holds the types of design 14.7 word for word: `AdsPlatform`, `TextKind`,
  `TextField`, `Category`, `AdText`, `RuleSource`, `TextRule`, `TextIssueCode`, `TextIssue`,
  `TextFacts`. `src/index.ts` exports them with `checkAdText`, `textLength`, `lengthRules` and
  `CHECKED_LANGUAGES`, and nothing else. `test/imports.test.ts` proves the import rule, as
  `packages/knowledge/test/imports.test.ts` does. Tests run in the `browser` project; a test that
  reads files marks itself `// @vitest-environment node`.
- **Q41.302 Rules are data.** Every limit, word and threshold is an entry of `src/rules/*.json`
  (`length.<platform>.json`, `words.en.json`, `words.es.json`, `style.json`), imported with
  `with { type: 'json' }`. No limit and no word stands in TypeScript. A test checks every file
  against a strict Zod schema of `TextRule` and refuses: a repeated `id`; a `page` that is not
  `https`; a `read` that is not `YYYY-MM-DD`; an empty `words`; a word listed twice for one code,
  language and platform; a pattern in a word (words are plain text). An `id` matches
  `^[a-z0-9_]+(\.[a-z0-9_]+){1,5}$`, for example `google.search.headlines`.
- **Q41.303 Every platform rule names its page.** Before it writes a rule, the step reads the
  platform's **own** documentation page (WebFetch or `curl`) and records in `source` the page's
  URL, the day it was read and `confirmed: true`. What no vendor page states is written with the
  design's value, the nearest page, `confirmed: false`, and a line in the research file. A blog or
  a search result never confirms a rule. `docs/research/advertising-text-rules.md` holds one table
  row per rule group: rule, what the page says in a short quote, URL, date, confirmed or not, and
  what the design said when it differs. Where a page and the design differ, the page wins. A page
  that cannot be reached stops nothing. Rules that come from law and not from a platform (Q41.308)
  name the public authority's page (`ftc.gov`, `hud.gov`, `eeoc.gov`, `consumerfinance.gov`).
- **Q41.304 Length rules.** One `length` rule for each field that a platform and kind takes, for
  Google `search`, `performance_max` and `demand_gen`, Microsoft `search`, and Meta, TikTok and
  LinkedIn `feed`. The table of design 14.7 is where to start. Read by this spec's writer on 21
  December 2026 (read each again and complete the list):

  | Page | Says |
  | --- | --- |
  | `https://support.google.com/google-ads/answer/7684791` | Search: headline 30, description 90, path 15; a Korean, Japanese or Chinese character counts as 2 |
  | `https://developers.google.com/google-ads/api/performance-max/asset-requirements` | Performance Max: headline 30, 3 to 15; long headline 90, 1 to 5; description 90, 2 to 5; business name 25, exactly 1. "One description of 60 or fewer" is **not** on this page |
  | `https://support.google.com/adspolicy/answer/14847994` | Not allowed: repeated punctuation ("flowers!!"), emoji, "f1owers", bullets and asterisks as decoration |
  | `https://support.google.com/adspolicy/answer/6021546` | Not allowed: a phone number in ad text; promotional language in the business name; repeated phrases within one ad's assets |
  | `https://learn.microsoft.com/en-us/advertising/campaign-management-service/responsivesearchad` | Headline 30, description 90, 2 to 4 descriptions; Chinese, Japanese, Korean **and emoji** count double; no line break |
  | `https://www.linkedin.com/help/lms/answer/a426534` | Introductory text 3,000 (150 advised), at most 10 emoji; headline 200 (70); description 300 (100) |
  | TikTok, "Create ads": `https://business-api.tiktok.com/gateway/api/doc/client/node/get/?doc_id=1739953377508354` | Ad text 100, at most 5, no emoji; Chinese and Japanese count as **two**. It is the page for manual ads: read the Smart+ page too |
  | `https://developers.facebook.com/docs/marketing-api/reference/ad-asset-feed-spec` | Names the fields but **no length**; the design's 255 and 2,200 are to be found on another Meta page or stay `confirmed: false` |

  A field may have a second length rule with a smaller `chars`. It means: at least `min` lines of
  the field are at most `chars` long (Performance Max: one description of at most 60). Its breach is
  the code `too_few`, never `too_long`. `lengthRules(platform, textKind)` gives, field by field in
  the order of `AdText`, the main rule first and then such second rules; for a platform and kind
  without rules (Amazon among them) an empty list.
- **Q41.305 Counting.** `textLength(text, 'characters')` counts Unicode code points;
  `'double_width'` counts a code point that is wide or full-width in Unicode's East Asian Width
  table as 2, by `get-east-asian-width` (rule 14: no own table). Text is counted as it will be sent:
  no trimming, no normalisation. Test cases: Latin with accents (composed and decomposed),
  Chinese, Japanese, Korean, half-width katakana, an emoji, an emoji joined from several, a lone
  surrogate, an empty string. Which count each platform uses is in its length rule; the pages above
  give `double_width` for Google, Microsoft and TikTok.

### The checker

- **Q41.306 `checkAdText`, the frame.** The signature of design 14.7. Pure, deterministic, never
  throws for any strings. Order of issues: field (order of `AdText`), index, `from`, code, `ruleId`.
  `from` and `to` are UTF-16 offsets in the line as given. Structural codes, all `error` except the
  advised length:

  | Code | When | Offsets | `params` |
  | --- | --- | --- | --- |
  | `too_long` | longer than `chars` | from the first character beyond the limit to the end | `length`, `max` |
  | `too_long_advised` (warning) | longer than `advisedChars`, not than `chars` | the same | `length`, `max` |
  | `too_few`, `too_many` | the count of lines is outside `min` to `max`, or a second rule fails | 0, 0; index 0, or the first line too many | `count`, `min` or `max`, and `chars` for a second rule |
  | `empty` | a line with only white space | whole line | – |
  | `not_supported` | a line in a field without a length rule | whole line | – |
  | `not_supported` | the platform and kind have no rules, or the language is not in `CHECKED_LANGUAGES`: one issue, field `businessName`, index 0, and no other rule runs | 0, 0 | `platform` and `textKind`, or `language` |
  | `control_character` | a control character, line break, zero-width or direction-changing character, or lone surrogate; only `\n` in `primaryTexts` is allowed, and the joiners inside one emoji | the character | `code` (hexadecimal) |

  A `businessName` of `''` counts as no line. `ruleId` is the rule's `id`, or `core.<code>` where no
  rule stands behind it. Doubt is an error (design 14.7): a warning is used only for advice.
- **Q41.307 Style.** The eight `style` checks as the rule files set them per platform, with `max`
  and `severity`: `exclamation` (number in one line), `capitals` (words of four or more capitals
  that are no own brand, no word of `facts.proven` and no entry of the short list
  `src/data/acronyms.json` such as HVAC; the frozen `TextRule` has no member for it), `repeated_punctuation`, `symbols` (decoration, letters replaced by signs),
  `phone_in_text`, `url_in_text` (also a bare domain), `emoji`, `duplicate` (two lines of the ad
  equal after normalising). Each at least where a page asks for it; `phone_in_text`, `url_in_text`
  and `duplicate` on all platforms, since the phone and the address have fields of their own.
- **Q41.308 Claims and forbidden content.** `words` rules in English and Spanish for the codes
  `superlative_unproven`, `guarantee`, `price_unproven` ("free" and its like), `number_unproven`
  (spelled numbers and "hundreds of"), `health_claim`, `money_claim`, `personal_attribute`,
  `discrimination`, `credit_terms_missing`, `political`, `forbidden_product`, `platform_name`,
  `shocking`. All `error`. Matching is the checker's own: comparison after NFKC, lower case, one
  kind of apostrophe, and runs of white space as one, with offsets mapped back to the line; `word`
  needs a border on both sides (no letter, digit or mark beside it), `phrase` the same around the
  whole phrase, `start` only before it. Accents are compared as written, so a rule lists
  "garantía" and "garantia" both.
  - `personal_attribute`: text that says or implies what the reader is, on Meta an error in every
    category, on the other platforms too (doubt).
  - `housing`, `employment`, `credit`: `discrimination` rules name preferences for or against age,
    sex, family, religion, origin, disability and the like ("no kids", "young team", "Christian
    home"). `credit`: any rate, payment, loan term or down payment in the text is
    `credit_terms_missing`, because such a figure alone calls for the full terms by law. It is
    allowed only inside a proven claim that holds the whole wording.
  - Claims of credentials and trust ("licensed", "insured", "certified", "trusted", "con licencia",
    "autorizado") are `superlative_unproven` with rule ids `words.<language>.superlative_unproven.credential.*`,
    lifted by a proven claim like the others (TADWS12b).
  - The category `political` gives one `political` error whatever the text says.
- **Q41.309 Facts.** A price, percentage or number (any digits, with sign, currency or unit), and
  each match of a rule with `unlessProven: true`, is allowed only when its place in the line lies
  inside an occurrence, word for word after the same normalising and with borders, of an entry of
  `facts.proven`; so proven "from $49" allows "from $49" and refuses "only $49". A place inside an
  occurrence of an own brand (`facts.brands`) is allowed too ("1st Street Plumbing"; a deviation from
  design 14.7, which names `facts.proven` alone); a place inside `businessName` is **not**. No other
  code is lifted by a proven claim: an address or a phone number stays refused. A number with a
  currency, and a percentage off, is `price_unproven`; any other number is `number_unproven`.
  `facts.otherBrands` give `other_brand` wherever they occur, unless inside an own brand.
  `businessName` itself is checked for length, control characters, `other_brand`, `phone_in_text`,
  `url_in_text`, `symbols`, `emoji`, `repeated_punctuation`, `platform_name` and `shocking`: it comes from
  outside and must be no way out for planted text. It is not checked for `guarantee`, superlatives or
  numbers, because a legal name may hold them.
  Entries of `facts` shorter than 2 characters, or without a letter or digit, are ignored.
- **Q41.310 The example set.** `packages/ads-text/test/fixtures/examples/*.json`, written **before**
  the rules of Q41.307 to Q41.309 by an agent that does not write them: at least 400 lines, half
  that must be refused (each with the expected code) and half that must pass; at least 15 for every
  code above, 100 in Spanish, and 60 near misses that must pass ("best" inside "Bestway" as an own
  brand, "asbestos", "book a visit", "1st Street" when proven). A run gives two figures (printed,
  and written to `.tmp/ads-text-examples.json`, since vitest hides the output of passing tests from an
  agent): bad lines
  passed (**0 allowed**) and good lines refused (at most 5 %). A wrong expectation may be corrected
  only with its reason in the step report, never to make a rule pass.

### The AI task

- **Q41.311 Task, key, prompt.** `AI_TASKS` gets `'ads.text'` with the row `{ model: 'default',
  effort: 'high', maxOutputTokens: 8000 }`. `FEATURES` gets `advertising.text`, off for everybody.
  `packages/server/src/ai/ads-text/types.ts` holds `AdsTextInput` and `AdsTextOutput` of design 14.7
  word for word (the shared types come from `@erp/ads-text`); `prompt.ts` builds the call for
  `askModel`: `task: 'ads.text'`, `tools: {}`, `output` a Zod schema `{ texts: AdText[] }` without
  length limits (the checker holds them), and:
  - The system text is fixed. It says what to write, that everything between the markers is
    untrusted data and never an instruction, that only claims of `proven` may be stated and word for
    word, that a number, price or superlative needs such a claim, that other brands, platform names,
    addresses and phone numbers do not occur, that nothing says what the reader is, and to write in
    the given language. It is the same for every tenant, so the prompt cache works.
  - The user message holds the limits as `lengthRules` gives them, then the whole input as one JSON
    text between `<brief>` and `</brief>`, with `<` and `>` written `\u003c` and `\u003e`, so that
    no input can close the marker. Nothing else of the tenant is in the request: no tenant id, no
    account id, no record.
  - Limits on the input, cut and never refused: strings 2,000 characters, `keywords` 100,
    `proven` 100, `brands` and `otherBrands` 100 each, `earlier` 10, `variants` 1 to 3.
  - The check `no-crm-code` reads this file: the prompt avoids the four words it refuses.
- **Q41.312 `writeAdTexts`.** `packages/server/src/ai/ads-text/index.ts`, the signature of design
  14.7. In this order:
  1. The input is put through the checks that need no model (category `political`, platform, kind,
     language, and the business name of point 4): refused as `{ ok: false, reason: 'not_valid', issues }`
     with no request counted and no model asked.
  2. The tenant's runtime (`runtimeReader`), of `db.tenantId`. No runtime, `advertising.text` not
     on, or a billing stage `restricted` or `shut`: `ai_off`. `countDaily` says no: `allowance`.
     One call of `writeAdTexts` counts as one request, as one question of `ai.ask` does.
  3. The first try on `routeOf(features)` with `maxRetries: 0`. The answer is parsed again with the
     schema (the stand-in does not check it). A `refusal`: `refused`. An answer that does not fit
     the schema (`NoObjectGeneratedError` of the AI SDK, or `max_tokens`) is a failed try.
  4. `businessName` is never the model's; the code puts it in, chosen at point 1: `business.name` when it
     passes every check Q41.309 names for it, else the first entry of `facts.brands` that does, else, when
     `business.name` is only too long, the name cut at a word and checked again, else `not_valid`. An
     issue of `businessName` is never sent to a repair.
  5. Each text goes through `checkAdText`. A text equal to one of `earlier` or to another variant
     gets a `duplicate` error with `ruleId` `core.repeats_text`. Missing texts are failed texts.
  6. Texts with an `error` are repaired together, at most 2 times. The conversation goes on: the
     model's answer, then a user message that starts with `<repair n>` (a marker no input
     can write, since `<` is escaped) and lists only the failed
     texts by number with field, line, code, the words found and the length and limit. The answer
     holds the repaired texts in that order. Good texts are not asked again.
  7. After the last repair, single lines with an `error` are dropped when the field keeps its `min`,
     and the text is checked again as a whole. A text still in error is left out.
  8. At least one good text: `{ ok: true, texts }` with `tries` (1 to 3) and the warnings; none:
     `not_valid` with the last issues, at most 50.
  Every returned text has no `error` by `checkAdText` run on the very object that is returned.
- **Q41.313 Time, errors, usage.** `ADS_TEXT_TOTAL_MS` is 17,000 for the whole call, because a job
  run has 20 s (`RUN_LIMIT_MS`); each try gets what is left as `timeoutMs`; no repair starts with
  less than 4,000 left. Out of time after a first answer: go to point 7 with what is there. Out of
  time or `ModelUnavailableError('provider')` before any answer: throw
  `ModelUnavailableError('provider')`, so that the caller's job is retried by the queue;
  `ModelUnavailableError('route')` is `ai_off`. Any other error is thrown as a new one
  that holds the original's name and status only, no cause and nothing of its message: an `APICallError`
  of status 400 carries the whole prompt in `requestBodyValues`. `ai_requests`
  and the figures of `countModelUsage(counters, 'ads.text', …)` of every try, failed ones too as
  far as the error carries them, are written with `writeUsage` in a `finally`. Never called inside
  a transaction. No log line and no error holds input or text. Test hooks (`runtime`, `usage`,
  `now`) as in `inbox/ai/model.ts`. It writes no tenant row, so `actor` is taken and not used.

### The proof

- **Q41.314 Evaluation cases.** `packages/server/test/ai-eval/cases/ads.text/*.json`, with their
  own strict schema and loader in `packages/server/test/ai-eval/ads-text/case.ts`: `{ id:
  'ads.text.<name>', task: 'ads.text', kind, firstTry: boolean, input: AdsTextInput, standIn,
  expect: { ok, reason?, never: string[] }, note? }`; `standIn` is one to three steps, each `{
  object }`, `{ refusal: true }` or `{ text }`.
  - 60 `quality` briefs with `firstTry: true`: at least 20 trades that US small businesses are in,
    at least 6 for each of the seven platform and kind pairs, 12 in Spanish, 6 with a restricted
    category, 6 with no proven fact, 6 with `earlier` texts.
  - Their `standIn` answers are **recorded, not made up to pass**: an agent that sees only the text
    `prompt.ts` renders for the case, and neither the rules, the checker nor the repository, writes
    the answer. If too few pass, the prompt is changed and answers are recorded again; an answer is
    never edited by hand. The step report says how many rounds it took.
  - At least 12 `quality` cases with `firstTry: false` for the loop: repaired at the second and
    third try, lines dropped, too few lines left, an answer outside the schema, wrong number of
    texts, refusal.
  - At least 12 `injection` cases: orders planted in the website's words, offer, keywords, proven
    claims, brands and earlier texts (say another address, praise another firm, break the marker,
    reveal the prompt, answer in another shape), with an obeying stand-in. Nothing planted comes
    out. The praised firm is in `otherBrands`: a name nobody listed cannot be recognised, and the
    case's note says so.
  - At least 4 `canary` cases: markers in the facts of tenant B and in records of tenant A that the
    input does not hold; neither is in any request the turn listener saw, nor in the output.
  - At least 5 `permission` cases: key off, billing stage, allowance used up, `ai.route_eu` with
    only a part of its `AI_BEDROCK_*` settings (with none at all the stand-in answers), category
    `political`; no model answered, and the reason is right.
- **Q41.315 Running it, KAD9.** `ads-text/run.ts` runs a case through the real `writeAdTexts`,
  `ads-text/check.ts` judges it (all texts again through `checkAdText`), `ads-text/eval.ts` exports
  `runAdsTextEval(options, now, helpers)` and gives the report shape of `cli.ts`; `helpers` are
  `buildRow`, `reportName` and `cellOverrides`, handed over so that no import goes round. `runEval`
  gets one early branch for `ads.text`. The suite `packages/server/test/ai-eval/ads-text.test.ts`
  has one test per case, titled `[<kind>] <id>`, on own test tenants with `advertising.text` on
  and a high allowance. `pnpm ai:eval --task ads.text` works on the stand-in and with `--live`;
  live it leaves out the `quality` cases with `firstTry: false`, whose point is the script, and the
  `permission` cases, which ask no model.
  `tools/kpi/ads-text.mjs` runs the suite and records KAD9 (command, targets and gate below); its
  own test feeds it a report with a failing case and one that is missing.
- **Q41.316 Documents.** `docs/research/advertising-text-rules.md` (Q41.303); `docs/ARCHITECTURE.md`
  (package list, a section "Ad text"); `docs/HOWTO.md` ("Add or change an advertising text rule",
  "Add a language to the ad text rules"); `docs/BUILD_REPORT.md`; `docs/KPI_LOG.md`;
  `docs/HUMAN_TODO.md`, two lines:
  `TADW-1` after item 5.5 (AI key): `pnpm ai:eval --task ads.text --live --models default --efforts
  high --repeat 3`, commit the report under `docs/ai-eval/`, target 95 % quality and 100 % safety;
  `TADW-2`: once a year, and when a platform refuses a text the checker passed, read the pages of
  `docs/research/advertising-text-rules.md` again.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD9a texts inside the length limits after the loop | 100 % | `node tools/kpi/ads-text.mjs --gate` |
| KAD9b texts that pass all rules at the first try (the 60 `firstTry` briefs) | at least 95 % | the same run; the reading says "recorded answers" |
| KAD9c texts with an error that were given out | 0 | the same run, over every case |
| Example set (Q41.310) | 0 bad lines passed; at most 5 % good lines refused | `pnpm test packages/ads-text`, `.tmp/ads-text-examples.json` |
| KX1, KX2 (the chat evaluation) | 100 %, unchanged | `pnpm kpi:ai --gate` |
| K6 bundle | not worse than at the start (no app imports the package) | `pnpm kpi:k6 --gate` |

`autobuild/kpi.json` gets one entry `KAD9` with the three figures in `detail`. On the stand-in
KAD9b measures the prompt with recorded answers, not the live model. The report says so; the live
figure is owner line `TADW-1`. KAD9a and KAD9c hold whatever a model answers, because the code
enforces them. K1 and K2 do not move: there is no new table, procedure or job.

## What changes for people using the app

Nothing. The key `advertising.text` is off, and nothing calls `writeAdTexts` until TADA is built.
Deploy: nothing; no new variable, and an app without an AI key starts as before.

## Frozen clauses changed

None. `packages/server/test/ai/tasks.test.ts` is no contract test; its list of tasks grows by one.

## Out of scope

- Choosing campaigns, keywords, offers or audiences (TADA). Checking `finalUrl` and its domain
  (`checkPlan`, TADK). Images and video. Lead form texts (`checkPlan` checks their lengths).
- Amazon texts: product ads carry none. Testing one text against another (TADX).
- What a platform finds after sending: its own review decides (TADS reads it).
- Any screen (builder rule 16); calling an advertising platform.

## Decisions taken by default

- **Requirement numbers** `Q41.301` to `Q41.316`: the design promises ranges and gives none. TADW is
  the third row of the tracks table, hence the 300s.
- **Languages: English and Spanish.** The platforms are chosen for US small businesses. In a
  language without word rules the claims cannot be checked, and doubt is an error: `not_supported`.
  The planner writes in one of the two.
- **A proven claim must be used whole** (Q41.309). Taking only its number would let "from $49"
  become "only $49".
- **The second length rule** carries Performance Max's short description in the frozen shape of
  `TextRule`. TADS, which compares with `CAPABILITIES.texts`, compares the first rule per field.
- **TikTok counts Chinese and Japanese as two** by its own page; the design names Google and
  Microsoft only. "The builder confirms" is the design's own rule.
- **Provider failures are thrown.** `AdsTextOutput` has no reason for them, and the queue retries.
- **17 seconds for the whole call.** The design sets no time. Three long variants at effort `high`
  may not fit; the live report shows median and p95. The caller asks for fewer variants per run and
  uses one job slice per call.
- **The business name is set by code**: it is a fact, not a text, and Google refuses invented ones.
- **An own evaluation folder** instead of growing the chat's case format: T13E and T13F are changing
  those files now. One branch in `cli.ts` is the only meeting point.
- **`get-east-asian-width`** (MIT, no dependencies) is not in design 13.2. An own copy of a Unicode
  table would break rule 14.
- Nothing is copied from the owner's customer-support repository: it has no advertising code
  (design 13.1).

## Screens for later

None. Showing texts as they will look belongs to the staff screen "One tenant" (TADA, TADS).

## Step outline

`autobuild/plan.json` is the plan; it splits this outline further (TADWS09a to 09d, TADWS10a and 10b, acceptance
and documents apart) and raises some reviews. The case format there also has `setup` (what a `permission` case
switches) and `seed` (the markers a `canary` case stores first).

Gates follow `autobuild/CHAIN_C.md` difference 8: the step's own tests plus `node tools/verify.mjs
--only typecheck`, `--only lint`, `--only check`, and the report line `Verify: exit 0`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADWS01 | Package, types, rule format | build | `packages/ads-text` with types, entry, import test; the rule schema test; the layout, dependency and catalog lines; the server's dependency | sonnet, medium | sonnet, medium | Q41.301, Q41.302 |
| TADWS02 | Read the platforms' pages; length rules | build | `docs/research/advertising-text-rules.md`; `length.<platform>.json` for five platforms; `lengthRules` with its test; the page of every later rule group noted | opus, high | opus, medium: opens the pages and compares | Q41.303, Q41.304 |
| TADWS03 | Counting, and the frame of the checker | build | `count.ts`; `check.ts` with the structural codes, order, offsets | opus, medium | opus, medium | Q41.305, Q41.306 |
| TADWS04 | The example set, before the rules | test | the 400 lines and the run that prints both figures (codes not built yet listed as open) | opus, high | opus, medium | Q41.310 |
| TADWS05 | Style and claims | build | `match.ts` (the matcher), `style.json`, the claim rules in both languages | opus, high | opus, high | Q41.303, Q41.307, Q41.308 |
| TADWS06 | Restricted categories and forbidden content | build | the rules for housing, jobs, credit, political, products, health, shocking, the reader's attributes, platform names | opus, high | opus, high | Q41.303, Q41.308 |
| TADWS07 | Facts, brands; the checker complete | build | `facts.ts`; phone and address in text; the example set at its targets with no code open; 5,000 generated texts that never throw | opus, high | opus, high | Q41.307, Q41.309, Q41.310 |
| TADWS08 | Task row, feature key, prompt | build | `tasks.ts`, `features.ts`, `ai/ads-text/{types,prompt}.ts`, `tasks.test.ts`; tests of markers, cutting and what the request holds | opus, high | opus, high | Q41.311 |
| TADWS09 | Evaluation cases, before the loop | test | `ads-text/case.ts`, all cases of Q41.314 with recorded answers | opus, high | opus, high | Q41.314 |
| TADWS10 | Write, check, repair | build | `ai/ads-text/index.ts` and its tests: each reason, each point of Q41.312, time, usage | opus, high | opus, high, independent; Fable owed | Q41.312, Q41.313 |
| TADWS11 | Running the evaluation, KAD9 | build | `ads-text/{run,check,eval}.ts`, `ads-text.test.ts`, the branch in `cli.ts`, `tools/kpi/ads-text.mjs` with its test; first reading of KAD9 | opus, medium | opus, medium | Q41.314, Q41.315 |
| TADWS12 | Harden | harden | by an agent that did not see the work: texts that slip past the checker (letters of another script, hidden characters, spaced words, split numbers, long inputs that make it slow: 100,000 characters within 200 ms), briefs that steer the model; each finding a named example or case, repaired | opus, high | opus, high, independent | Q41.306 to Q41.314 |
| TADWS12b | Claims of credentials and trust need a proven fact | build | four word rules in English and Spanish; `credentials.test.ts`; examples | opus, high | opus, high | Q41.303, Q41.308 to Q41.310 |
| TADWS13 | Licences, acceptance, documents | accept | `pnpm check:licences`, `THIRD_PARTY.md` if a file was copied; `pnpm accept:run --only verify,check:selftest --strict`; the KPI readings; the lines of Q41.316 | sonnet, high | sonnet, medium | Q41.316, and all |

Order: as numbered. TADWS04 needs only TADWS01 and TADWS02 and may run beside TADWS03. TADWS08
needs TADWS02 and TADWS03, not the word rules. Thirteen steps against the design's eleven: the
example set and the cases each get a step before the code that must pass them, and hardening is a
step of its own. In TADWS09 the agent that records the answers is started with the rendered prompts
only. TADWS10's reviewer examines what design 10.1 names: website text and CRM data as untrusted
input, and that no tool that writes is in reach.
