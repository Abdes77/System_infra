# Plan review, track TWS7

Written by the planning agent. `node autobuild/ab.mjs validate`: 16 steps, 0 errors, 0 warnings. Three critics (opus, high), one round.
Each finding was checked against the code first. A = architecture, D = step design, C = model, effort and cost.

| Finding | Weight | Applied | Where, or why not |
| --- | --- | --- | --- |
| A1, D1: `no-crm-code` refuses "contact" | MUST | yes | S01: only `contact`, `company`, `companies`, only under `packages/site/src`; `deal` stays refused; two failing fixtures; DECISIONS line; the reviewer judges the exemption |
| A2: version, page key, own addresses, chat script missing | MUST | yes | S01: `SiteBase.version`, `own`, `chatScript`, `PartRenderInput.page`; S04: `data-page`, `data-version`; S12a: a test part with a form; S13b: hand-over |
| A3: script rules refuse what TWS18 adds | MUST | yes | S01: one table `client-packages.json`; S09: `egress-only` leaves out the exact browser places, two failing fixtures; the reviewer judges it |
| A4: field set and conformance too narrow for later parts | SHOULD | yes | S01: `keyField`; S12a: 2 or 3 variants for the twelve parts, at least 1 for others; S06: options of the examples test come from `PARTS` |
| A5: order of `diffSites` | SHOULD | yes | S08: fixed order of nine kinds, `replaceText` only with equal languages, named cases |
| A6: picture width is a claim | SHOULD | yes | S01 (contract of `image`: nearest file for 1 to 1,920), S12b (the local server does it), S13b (hand-over) |
| A7: paths against languages and `/api` | SHOULD | yes | S03: `path_reserved`; S01: scheme of addresses in the comment of `page`; S13b |
| A8, D14: focus on a coloured band | SHOULD | yes | S02 (pairs count both ways; ring `onMain`, `onAccent`), S04 (CSS, `Action` for a band, test), S06 |
| A9: legal details unreachable | SHOULD | yes | S04: the footer always links them, with a test; S11 attacks it |
| A10: second half of Q45.704 unproven | SHOULD | yes | S03: 1,000 seeds through `checkSite`; S03 covers Q45.704 too |
| A11, D2, C1: the acceptance gate runs out of time | SHOULD, MUST, MUST | yes | `skip_verify` on every step; the full run is the builder's (S13a), again at closing; no limit raised |
| A12: what React does with a script's text | SHOULD | yes | S04, S07, S11 corrected; the escape is tested directly and with `<!--` and `<b>` |
| D3: the reader forbids the mark in JSON-LD | MUST | yes | S12a: allowed in string values, not in member names; good and bad planted pages |
| D4: reader refuses honest `tel:` and `mailto:`; no `data` | MUST | yes | S12a: signature with `data` and `twin`; phone and e-mail fields, `legal`, data; twin of broken documents; hostile `data` |
| D5: "every text is in the page" is false for some variants | MUST | yes | S12a: slots without data, `alt` of a picture not shown exempt, Markdown by its text |
| D6: rules across fields against generated content | SHOULD | yes | S05b: refinement in the schema; S12a: falls back to a sample with replaced texts |
| D7: S05 must change a test it does not own | SHOULD | yes | S03 names `test/check/examples.test.ts`; S05b owns it and turns it round |
| D8, C10: S12 is two steps | SHOULD | yes | S12a, S12b |
| D9, C9: S05 is too big | SHOULD | yes, cut as ruled | S05a (hero, text, services, contact, HOWTO), S05b (hours, legal, privacy, profile, valid examples). C9's other cut (`legal` in the pattern, S05b on sonnet) not taken: the legal text needs opus |
| D10: a unit test may not start a browser | SHOULD | yes | S10: the command plants the intrusion for both parsers; the test compares made-up trees |
| D11: browser code outside `src/client` | SHOULD | yes, narrower | the shared rules name four exact places; not all of `parts/chat/**`, because the chat's `index.tsx` is rendered on the server and must not call out |
| D12: `no-eval` reads tests | SHOULD | yes | shared rules |
| D13: a full verify that fails elsewhere | SHOULD | yes | shared rules, S13a: alone, once more, both runs reported, finding for the keeper |
| C2: fable reachable through the retry ladder | MUST | yes | `models`: haiku, sonnet, opus |
| C3: S13 told to edit protected files | MUST | yes | S13a and S13b do not carry the shared rules for code |
| C4: slowest suites run three times | SHOULD | yes, (a) | S13a: the gate runs them once, no review; S13b: documents. `test:e2e` through `accept:run`, so that its result lands in a file; K1 directly, because its suite limit (240 s) is close to its 219 s |
| C5: checks repeated in one gate | SHOULD | yes | removed where `--only check` or `pnpm test packages/site` holds them; `test -f` proves the named files; `frozen` and `e2e-gate` stay in S13a, which has no `--only check` |
| C6: no time budget for axe | SHOULD | yes | S12b: three pages at a time, at most 4 minutes for twelve parts, seconds in the detail |
| C7: speed first measured at the tenth step | SHOULD | yes | S12b: `lighthouse` and the ungated `quick.mjs`; S05b, S06 report `Early reading:`; S10: levers in order |
| C8: permanent time in every verify | SHOULD | yes | S08: 500 + 500 fast, 5,000 + 5,000 in a new `changes.slow.test.ts` run by the gates of S08 and S11; S12a: 15 s in all |
| C11: the attacker is anchored | SHOULD | yes | S11 reads earlier reports only after its own table |
| C12: verify wait understated, no wait command | SHOULD | yes | shared rules: about 27 minutes, one wait command |

Departures from the outline of the spec: S12 (instruments before the parts) and S13 (acceptance apart from the attack) are added, S05, S12 and S13 are cut in two. No cap, limit or test is loosened; the two changes to checks are the ones above.
Known risk: `pnpm test:e2e` was last measured at 2,116 s of its 2,400 s; nothing runs beside it.
