# TWS7S09 · The browser script: loader, menu, and the check of its size

## Outcome

One small file of our own that a page loads with `defer`, starts only the modules the page names, and makes the menu more comfortable. Everything works without it. A check in `pnpm check` keeps it under 15 kB gzip with the modules of all later tracks, and forbids the ways in which a script turns text into markup.

## Read

- packages/site/src/render/frame.tsx (the menu's markup, `data-module="menu"`), src/part.ts (`script`)
- tools/build/functions.mjs lines 1 to 40 and one `build(` call (how esbuild is used here), tools/checks/lib.mjs lines 1 to 80, tools/checks/index.json, docs/HOWTO.md "Add a check"
- package.json, `scripts` (lines 10 to 60); tools/checks/egress-only.mjs lines 1 to 95 (`BROWSER_PACKAGES`, `inServerScope`); packages/site/client-packages.json

## Owns

- packages/site/src/client/{index,modules,menu}.ts, test/client/*.test.ts, tools/build/site-script.mjs, tools/build/test/site-script.test.ts
- tools/checks/egress-only.mjs (this file is outside the track's list): it counts every package that is not in its list of browser packages as server code and refuses `fetch`, but the browser code of a site must ask our own address (`/_s/ticket`, `/_s/v`; TWS18, TWS3, TWS8), and the headers let it reach nothing else.
  So `inServerScope` leaves out **exactly** these places and nothing else of `packages/site`: `packages/site/src/client/**`, `packages/site/src/parts/<key>/client.ts`, `packages/site/src/parts/chat/browser.ts`, `packages/site/src/parts/chat/browser/**`. Say it in the header comment. Fixtures that must fail, each with its `expect.txt`: `egress-only/site-fetch-in-part` (`fetch(` in
  `packages/site/src/parts/x/index.tsx`) and `egress-only/site-fetch-in-render` (in `packages/site/src/render/page.tsx`). A line in `docs/DECISIONS.md`. **For the reviewer:** judge this change by itself and write `Change in egress-only:` in the review report.
- tools/checks/site-script.mjs, tools/checks/fixtures/site-script/**, its line in tools/checks/index.json (the spec asks for a check that fails)
- package.json: the one line `"build:site-script": "node tools/build/site-script.mjs"` (named in the spec); test/parts/*.test only where a part names a script

## Do not change

- packages/site/test/support/**, packages/site/test/parts/conformance.test.ts, the frame's markup except an attribute the menu needs

## Interfaces

- `src/client/modules.ts`: `MODULES: ReadonlyMap<string, (element: HTMLElement) => void>`, one line a module, by name. A module of a part lies in `src/parts/<key>/client.ts`, a general one in `src/client/`; tracks TWS2, 3, 6, 8, 10 and 18 add theirs. A test: every `script` in `PARTS` and every `data-module` the frame writes is in `MODULES`.
- `src/client/index.ts`: after the document is read (the script has `defer`), for each `[data-module]` starts the module of that name, looked up in the `Map`; an unknown name does nothing; an error in one module does not stop the others; an element is started once.
- `src/client/menu.ts` for the `<details>` of the frame: Escape closes it and gives the focus back to its `summary`; a click outside or the focus leaving it closes it; a link to a place on the same page closes it. It never opens anything by itself and changes no layout before the visitor acts.
- Imports in the browser places: relative files of those places, and a package only where `packages/site/client-packages.json` (TWS7S01) names it for that path. No React, Zod or renderer.
- `tools/build/site-script.mjs` exports `buildSiteScripts({ root, write })` and `SITE_SCRIPTS`: `site` (entry `packages/site/src/client/index.ts`, at most 15,000 bytes gzip) and `chat` (entry `packages/site/src/parts/chat/browser.ts`, at most 25,000, `optional`: track TWS17 adds the file; until then it is skipped). A kB is 1,000 bytes; gzip level 9. esbuild 0.28 (MIT, installed):
  one file, `iife`, `es2020`, minified, no source map, `packages/site/dist/<name>.js`, and `dist/scripts.json` with name, bytes, gzip and SHA-256. The same source gives the same bytes. `pnpm build:site-script` builds and prints the sizes. `dist/` is ignored by git.
- The check `site-script` (first argument the root, like all checks; `finish` of `lib.mjs`): builds in memory and fails when a file is over its limit, when the metafile names an input outside `src/client/**`, `src/parts/*/client.ts`, `src/parts/chat/browser.ts` and `src/parts/chat/browser/**` that `client-packages.json` does not allow for the importing file (what such a package itself brings is allowed; the size limit holds for it too), or when a source of ours uses `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `DOMParser`,
  `createContextualFragment`, `eval`, `new Function`, `import(` or `setAttribute('on…`. Fixtures: a script over the limit (text that does not compress), a foreign import, an `innerHTML`, each with its `expect.txt`.

The menu is code of our own: 40 lines, and `<details>` does the rest; no library is needed.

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
- Decisions: `- TWS7S09: …` lines at the end of `docs/DECISIONS.md` under `## Final build, track TWS7` (add the heading if it is not there). Do not read the rest.
- Prove it: `pnpm --filter @erp/site typecheck`, `pnpm exec biome check --write packages/site`, the tests below, then `node tools/verify.mjs --only typecheck`,
  `--only lint`, `--only check` (first `pg_ctlcluster 16 main start`). Last, one full `pnpm verify` to its end, in the background (about 27 minutes; over 1,000 s
  is no failure when every test passed): `mkdir -p .tmp; (S=$(date +%s); pnpm verify > .tmp/TWS7S09.log 2>&1; echo "exit $? in $(($(date +%s)-S)) s" >> .tmp/TWS7S09.log) &`.
  Wait with this one command, repeated at most four times, with a shell time limit of 600,000 ms: `timeout 590 sh -c 'until grep -q "^exit " .tmp/TWS7S09.log; do sleep 5; done'; tail -n 3 .tmp/TWS7S09.log`.
  If only tests outside the files you changed fail: run each of them alone, then repeat the full run once. Report both runs, and write the test as a finding (`Finding for the keeper: …`). `Verify: exit 0` is written only from a run that ended so.
  The report has the line `Verify: exit 0 in <seconds> s`, at the start of a line. A reviewer runs everything but the full run, unless it changed files outside `packages/site`.

## Done when

- `pnpm test packages/site/test/client tools/build/test/site-script.test.ts` passes (happy-dom, the project's environment for these files): modules started once, an unknown name (`constructor`, `__proto__`), an error in one, a page without modules; the menu by keyboard, click outside, focus leaving, both directions
- `pnpm build:site-script` prints both limits and the size of `site`, and two builds give the same SHA-256
- `node tools/checks/site-script.mjs` and `node tools/checks/egress-only.mjs` exit 0, and `pnpm check:selftest` shows the three and the two new fixtures failing for their reason; a test case with `altcha-lib` in `client/ticket.ts` (made-up tree) is accepted, in `menu.ts` refused
- in Chromium (a short script with the server of `tools/kpi/sites/lib.mjs`, not committed; it now serves the built script), under the design's headers: the menu works with the script and without it, no message of the content policy, no shift of the layout
- `pnpm test packages/site` and `node tools/kpi/sites.mjs --only KWS2 --gate` still pass
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the `Verify:` line and the size in bytes

## Out of scope

- Consent, visits, forms, tickets, chat (other tracks); serving the file and its address (TWS1).
