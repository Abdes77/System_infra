# TWS7S11 · Independent review as an attacker, and hardening

## Outcome

You did not build this package. You are the person who writes the document: a tenant who wants to run a script in a visitor's browser, send the visitor somewhere else, show a false page, or bring the site's server down. Answer the question **"can any text, colour, path, picture id or language code become markup, a script, a style or an address that is not allowed?"**
by trying, not by reading alone. Repair what you find by its cause, with a case each that failed before.

## Read

- all of packages/site/src and packages/site/locales/en.json; packages/site/test/support/{hostile,read-page}.ts; packages/blocks/src/blocks/text/markdown.ts
- tools/build/site-script.mjs, tools/checks/site-script.mjs, tools/kpi/sites/kws3.mjs
- no earlier report before your own table of attacks is filled: you are independent only as long as you have not read what the builders thought

## Owns

- packages/site/** (repairs and cases; `test/attack.test.ts` holds yours), tools/kpi/sites/** and tools/checks/site-script.mjs when an instrument is blind, docs/DECISIONS.md

## Interfaces

The signatures of `packages/site/src/index.ts` stay: tracks beside this one rely on them. A finding that needs another signature is written in the report under `For the chain session:`, with the smallest safe repair made inside.

Try at least these, each with its result in the report (held, or repaired in <file>, with the name of the case):

1. **Text**: every context a text reaches (element, `alt`, `content`, `title`, JSON-LD, `aria-label`), two values that are harmless alone and join to markup, entities decoded twice, characters that change when Unicode is normalised, direction marks that turn a phone number or an address round.
2. **Addresses**: `readAddress` against the browser's own reading (`URL`, white space, tabs, full-width letters, punycode, `https:/host`, `https:host`, ports, `@`), Markdown links that nest, `mailto:` with more recipients, page keys like `constructor`; `base.page` with a path that begins with two slashes.
3. **Style**: anything in `design` that reaches `siteCss`, also from a document that was never checked; class names from data; ids from data that hide a global name of our script (DOM clobbering: `name`, `id`).
4. **Prototype and type tricks**: `__proto__`, `constructor`, `toString`, `length` as language, page key, section id, picture id, variant, loader key and path of a change; arrays where objects are expected; `data` that is hostile.
5. **Two readings of one thing**: a document whose first reading passes and second differs; the check and the renderer disagreeing about a language, a duplicate id, an empty text; a section left out that the check had counted as the legal page.
6. **Time and memory**: the slowest accepted document at 400,000 bytes through `checkSite`, `renderPage`, `siteCss`, `diffSites`, `structuredData`: each under 3 s; every regular expression on 100,000 repeated characters; deep nesting.
7. **A false page**: can a document look like a sign-in or payment page with what the parts give (there is no field for input; is there any way to make one), or hide the legal details or `base.footerSlot` ("report this site") by content, CSS classes, size, or an empty `footer`.
8. **The instruments**: change the renderer by hand in five ways an attacker would like (an unescaped text, an address without `readAddress`, an id without its prefix, JSON-LD without its escape (tried with `<!--` and `<b>`, since React changes `</script` by itself), a colour without its check) and see that a test fails each time; put it back. A change nobody notices is a finding.
9. **The script**: what it does with hostile attribute values and with two elements of one id; that nothing it reads becomes markup or an address.

10. **The two changed checks**: `no-crm-code` and `egress-only` let in only what their headers say, for `packages/site` only.

Also look, as a user with a screen reader and as one without script, at one page of each example, and read the privacy text in `packages/site/locales/*.json` against what the page really does.

When the table is full, and only then, read `grep -nE -A4 '^[-*# ]*(Deviations|Open points|Not confirmed|Exemption|Change in)' autobuild/reports/TWS7S*.md` and try what you missed.

The report has, besides the usual: a table `Attack | Result | Case`; `Findings:` with number, weight (high, medium, low), file and repair; `Left open:` (or "none"). A finding of weight high that stays open is `STATUS: BLOCKED`.

## Rules of this track

- `packages/site/src` is pure: no database, network, clock (`Date.now`, `new Date`), randomness, `process` or `node:` module. The one
  exception is browser code, which has exactly these places: `src/client/**`, `src/parts/<key>/client.ts`, `src/parts/chat/browser.ts` and `src/parts/chat/browser/**`. Never, not even there, `dangerouslySetInnerHTML`, `innerHTML`, a `style` attribute, an `on…=` attribute, `eval`,
  `new Function` or `import()`: the pages are served under `script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'`.
  The check `no-eval` reads tests too, as plain text: write such strings in tests in pieces (`'ev' + 'al('`).
- **The writer of a document is an attacker.** The check (`checkSite`) and the renderer each hold alone; neither trusts the other. Look a
  value up by a key from the data only in a `Map` or after `Object.hasOwn`. Every regular expression runs in linear time on hostile input.
- Builder rule 16 (no new UI before the mock-ups) does not hold this track back: the public pages are the product itself and are built (design of part 45, section 16). It adds no screen of the app and no browser test in `e2e/`.
- Existing code first (builder rule 14): the packages a brief names were looked up, with their licences; take no other. Nothing is copied from another project; if a file ever is, it gets its row in `THIRD_PARTY.md`.
- Text for people comes from `packages/site/locales/*.json`, never from code. Logical directions only (`start`, `end`, `inline`, `block`). Colours only as
  the site's CSS variables. `export *` is not used; `src/index.ts` exports by name.
- Do not create a folder `test/contract` (it would be frozen). Files other tracks also edit get one line, in the order of the key; name each in the report.
- No check, test or limit is weakened. The two narrow changes to checks that this track makes (`no-crm-code` in TWS7S01, `egress-only` in TWS7S09) are described there word for word; nothing beyond them.
- Decisions: `- TWS7S11: …` lines at the end of `docs/DECISIONS.md` under `## Final build, track TWS7` (add the heading if it is not there). Do not read the rest.
- Prove it: `pnpm --filter @erp/site typecheck`, `pnpm exec biome check --write packages/site`, the tests below, then `node tools/verify.mjs --only typecheck`,
  `--only lint`, `--only check` (first `pg_ctlcluster 16 main start`). Last, one full `pnpm verify` to its end, in the background (about 27 minutes; over 1,000 s
  is no failure when every test passed): `mkdir -p .tmp; (S=$(date +%s); pnpm verify > .tmp/TWS7S11.log 2>&1; echo "exit $? in $(($(date +%s)-S)) s" >> .tmp/TWS7S11.log) &`.
  Wait with this one command, repeated at most four times, with a shell time limit of 600,000 ms: `timeout 590 sh -c 'until grep -q "^exit " .tmp/TWS7S11.log; do sleep 5; done'; tail -n 3 .tmp/TWS7S11.log`.
  If only tests outside the files you changed fail: run each of them alone, then repeat the full run once. Report both runs, and write the test as a finding (`Finding for the keeper: …`). `Verify: exit 0` is written only from a run that ended so.
  The report has the line `Verify: exit 0 in <seconds> s`, at the start of a line. A reviewer runs everything but the full run, unless it changed files outside `packages/site`.

## Done when

- every attack of the list has its row, and each repaired one a case in `packages/site/test/` that fails without the repair
- the five hand-made faults of point 8 were each found by a named test, and `git diff` shows none of them left
- `pnpm test packages/site` and `ERP_SLOW_TESTS=1 pnpm test packages/site/test/changes.slow.test.ts` pass, and no existing case was removed or loosened
- `node tools/kpi/sites.mjs --only KWS3 --gate` and `--only KWS2 --gate` exit 0 after the repairs; KWS1 too when `src/render`, `src/css.ts` or a part changed
- no finding of weight high is open
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the `Verify:` line

## Out of scope

- New features and taste; the server that will serve the pages (TWS1); documents (TWS7S13b).
