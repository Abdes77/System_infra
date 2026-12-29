STATUS: DONE

Verify: exit 0 in 1059 s

One full `pnpm verify`, first run, in the background: typecheck, lint, check and test ok; 1,616 test files passed and 26 skipped, 63,527 tests passed and 48 skipped.

Size: `site.js` is 461 bytes gzip (775 bytes), limit 15,000; `chat` has no source yet, limit 25,000.

## Done when

1. `pnpm test packages/site/test/client tools/build/test/site-script.test.ts`: `Test Files 3 passed (3)`, `Tests 59 passed (59)`. Loader: each element once, `constructor`, `__proto__` and unknown names, a module that throws, a page without modules, and every `script` of `PARTS` and `data-module` of the frame in `MODULES`. Menu, in `ltr` and `rtl`: Escape and focus, click and `pointerup` outside, focus leaving forwards and backwards, focus going nowhere, a link to a place on the same page, links to other pages.
2. `pnpm build:site-script`, twice: `site: 461 bytes gzip of at most 15000 (775 bytes), sha256 dbb0af61083a98f3504cecc1bf6644faa83e4ee9f597d7f422dc9c0d91af35d4` both times, and `chat: no source yet, limit 25000 bytes gzip`.
3. `node tools/checks/site-script.mjs`: `site-script ok: site.js 461 of 15000 bytes gzip, 3 sources read`. `node tools/checks/egress-only.mjs`: `egress-only ok`. `pnpm check:selftest`: `site-script/over-limit`, `site-script/foreign-import`, `site-script/inner-html`, `egress-only/site-fetch-in-part`, `egress-only/site-fetch-in-render` fail as expected; `selftest ok: 212 fixtures of 38 checks`. `altcha-lib` accepted in `client/ticket.ts` and refused in `menu.ts`: `tools/build/test/site-script.test.ts`.
4. Chromium, a throwaway script (deleted) on `startServer` with the built script, craftsman front page at 390 px, mouse and touch, script on and JavaScript off, under the design's headers:
   - with the script: opens, summary closes, click and tap outside close, Escape closes and focuses the summary, Tab and Shift+Tab out close, a same-page link closes; script answered 200.
   - without it: opens and closes by its summary, Escape and outside leave it open.
   - no content-policy message and no page error; `main` has the same rectangle with and without the script, and opening the menu does not move it.
   - layout shift: the script causes none. The page itself shows one of 0.135 at first load, the same with an empty script; see the finding below. With the font files blocked there is no shift at all (the only console lines then are the blocked requests).
5. `pnpm test packages/site tools/build tools/kpi/test/sites.test.ts`: `Test Files 41 passed (41)`, `Tests 1285 passed (1285)`. `node tools/kpi/sites.mjs --only KWS2 --gate`: `0 violations on 144 pages; target met`.
6. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok` (typecheck failed once on a `?raw` import in my test, fixed).

Finding for the keeper: the public page shifts while its web fonts arrive (cumulative layout shift 0.135, craftsman front page, 390 px, Chromium; the picture moves up about 57 px). It is the font swap of the style sheet and frame of earlier steps, independent of the script; it matters for the speed reading (KWS1).

## Change in egress-only (for the reviewer)

`SITE_BROWSER` in `tools/checks/egress-only.mjs`: `inServerScope` returns false for `packages/site/src/client/**`, `src/parts/<key>/client.ts`, `src/parts/chat/browser.ts` and `src/parts/chat/browser/**`, and for nothing else. Said in the header comment; line in `docs/DECISIONS.md`; the two fixtures above, and near-miss paths in `tools/build/test/site-script.test.ts`. Mail clients and `@erp/egress/testing` are still refused there by the other two rules.

## Files

- New: `packages/site/src/client/{index,modules,menu}.ts`, `packages/site/test/client/{index,menu}.test.ts`, `tools/build/site-script.mjs`, `tools/build/test/site-script.test.ts`, `tools/checks/site-script.mjs`, the five fixtures.
- One line each in files other tracks edit: `package.json` (`build:site-script`), `tools/checks/index.json` (`site-script`, before `selftest`).
- `tools/checks/egress-only.mjs`, `docs/DECISIONS.md`.
- `tools/kpi/sites/{lib,kws2,quick}.mjs`: `builtScript`, so the readings serve the built script.
- `autobuild/kpi.json`, `docs/KPI_LOG.md`: written by the KWS2 measurement.
- The frame's markup is unchanged. No `test/parts` file changed: no part names a script yet. `autobuild/state.json` was already changed when I began.

Existing code (rule 14): none searched; esbuild (installed) builds, and the menu is 36 lines on `<details>`, as the brief says. Nothing copied.

Deviations:
- The menu also closes on `pointerup` outside (a phone sends no `click` to the document for a tap on plain text; not tried on an iPhone), and stays open when the focus goes nowhere. Escape is read on the document.
- `site-script` reads sinks from the code as esbuild prints it without comments, also in browser-place files nothing imports and in workspace files of a bundle. `pnpm build:site-script` exits 1 over a limit.
- `tools/kpi/sites/*.mjs` are outside the step's paths (wiring, item 4 of "Done when").

Skipped: none.
