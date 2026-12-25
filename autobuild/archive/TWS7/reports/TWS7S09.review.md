# Review of TWS7S09 · The browser script: loader, menu, and the check of its size

Two gaps found in the checks and closed, with tests. The browser script itself (`packages/site/src/client/**`) and its build are unchanged.

Verify: exit 0 in 1105 s

## Change in egress-only:

Judged by itself:

- **The exemption is right.** `SITE_BROWSER` leaves out `packages/site/src/client/**`, `src/parts/<key>/client.ts`, `src/parts/chat/browser.ts` and `src/parts/chat/browser/**`, and nothing else. It is anchored at both ends, and near-miss paths are tested. The rules on mail clients and `@erp/egress/testing` still read these files.
- **It opened a way around the gate (medium, fixed).** The exempt files are not read, but nothing stopped server code from importing them. `src/render/page.tsx` could import a helper from `src/client/` that calls `fetch`, and the call would run on the server. With the step's version of the check, such a made-up tree passed. `packages/site/test/imports.test.ts` allows every relative import inside `src`, so it does not see this either. No code in the repository does it today.
  - `tools/checks/egress-only.mjs`: a server file that imports from a browser place by a relative path is now refused; a type import is allowed. The exemption did not change. The header comment says so.
  - `tools/build/test/site-script.test.ts`: six refused imports (with `.ts`, with `.js`, a folder, a re-export, without ending, from another package) and one tree that must pass.
  - `docs/DECISIONS.md`: one line.

## Other problem found and fixed

**Low: `site-script` missed some forms of what it forbids.** With the step's version, `el.ownerDocument.write(x)`, `window['document']['write'](x)` and `el['setAttribute']('onclick', x)` passed. By reading, `new window.Function(x)` and an import of `src/parts/chat/browser.<anything>.ts`, which is not one of the exact places, passed too.

- `tools/checks/site-script.mjs`: the check reads the code with esbuild's shortened syntax, where `a['b']` is `a.b`; two patterns are wider; the chat place is exact.
- `tools/build/test/site-script.test.ts`: a case for each. One existing case held two sinks on one line, so it did not prove the joined string `'inner' + 'HTML'`; it is now two cases, and both are refused.

## For the keeper

- Browser code may import only browser places, and server code now may not import from them. A later track that needs one value on both sides writes it on both sides and compares them in a test.
- `site-script` holds the brief's list of sinks. Newer browser calls that do the same as `innerHTML` (`setHTMLUnsafe`, `parseHTMLUnsafe`) are not on it, and I did not add them. TWS7S11 could.
- The layout shift of 0.135 from the web fonts, named in the step's report, was not measured again.

## Checked and found right

- Loader: names are looked up in a `Map`, each element is started once, and an error in one module does not stop the others.
- Menu: it never opens by itself. The list lies over the page (`position:absolute`), so closing it on `pointerup` moves nothing under the finger.
- Build: both limits, gzip level 9, the same SHA-256 in repeated builds, no source map, and an old `chat.js` is removed. `dist/` is ignored by git.
- The three edits in `tools/kpi/sites/` are outside the step's paths, but they are needed to serve the built script.
- No frozen contract file changed, nothing was copied from elsewhere, no dependency was added.

## Commands run after the change

- Full `pnpm verify`: the line above; 1,616 test files passed and 26 skipped, 63,540 tests passed and 48 skipped. After it only the KWS2 reading was written (`autobuild/kpi.json`, `docs/KPI_LOG.md`).
- `pnpm test packages/site/test/client tools/build/test/site-script.test.ts`: 3 files, 72 tests passed.
- `pnpm test packages/site tools/build tools/kpi/test/sites.test.ts`: 41 files, 1,298 tests passed.
- `pnpm build:site-script`: `site` 461 bytes gzip of 15,000 (775 bytes), sha256 `dbb0af61…af35d4`, as in the step's report; `chat` has no source yet, limit 25,000.
- `node tools/checks/site-script.mjs`, `node tools/checks/egress-only.mjs`: ok. `pnpm check:selftest`: 212 fixtures of 38 checks, the five of this step among them.
- Chromium, a throwaway script outside the repository, built script under the design's headers: the restaurant front page in Arabic and English, 390 px, touch, with JavaScript on and off. With the script, Escape and a tap outside close the menu; without it the menu opens and stays open. A link in the menu leads to its page both ways, opening does not move `main`, and the console stayed empty. Focus leaving the menu and same-page links I left to the unit tests.
- `node tools/kpi/sites.mjs --only KWS2 --gate`: 0 violations on 144 pages, target met.
- `pnpm --filter @erp/site typecheck`: no error. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok, run after everything else.
