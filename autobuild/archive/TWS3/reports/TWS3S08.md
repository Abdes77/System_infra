STATUS: DONE

The script asks and tells: `packages/site/src/client/consent.ts` (module `visits`), `packages/site/src/client/visit.ts`, one line in `modules.ts`.

## Done when

1. `pnpm test packages/site/test/client packages/site/test/imports.test.ts`: `Test Files 8 passed (8)`, `Tests 638 passed (638)`.
   - **consent.test.ts**
     - Table signal × 15 cookies (each standing and basis) × 7 answers of `where`, with the exact requests (method, address, body, credentials, keepalive), what is visible, and the cookie afterwards.
     - The answers of the post stand in tables of their own, not multiplied with every cookie: 8 for `unasked`, and 8 × signal × `all`/`chosen`/`none` for an answer by hand.
     - From `track` to the sent `unasked`: one ticket, and the clock did not move.
     - With the signal: nothing by itself; footer link and "Accept": tracked, also on the next page. A yes from before the signal: taken back once and not again.
     - Where the law asks: one `where` before the first touch, one ticket after it, a no sends only itself.
   - **tabs.test.ts**, two pages and one jar, with and without `navigator.locks`
     - A no while messages wait in the other tab; both answer at once, in each order.
     - A yes the door asks for again after a no elsewhere; a yes whose reply was lost.
     - A slow `where` after a refusal; `unasked` in a country that asks; a page from the browser's memory after a no.
   - **visit.test.ts**: the exact bytes of each kind; a marked word typed into a form is in no request; an e-mail address in a link; hidden and shown three times; 100 clicks; no `sendBeacon`, no `IntersectionObserver`.
   - Do the tests notice a fault? I broke the code in 14 places, one at a time: 13 were noticed. For the 14th (a late `where` of the view before) I added a case, which fails with that fault. The code was restored each time.
2. `pnpm build:site-script`: exit 0, `site: 6839 bytes gzip of at most 15000`. **Before: 461, after: 6,839** (`doorClient` is now in it).
   `node tools/checks/site-script.mjs`: `site-script ok: site.js 6839 of 15000 bytes gzip, 8 sources read`.
   `KWS_STEP=TWS3S08 node tools/kpi/sites.mjs --only KWS1 --gate`: exit 0, 100 points, largest content 1.65 s (as before), heaviest page 14,656 bytes.
   Also `--only KWS2 --gate`, because its server changed: exit 0, 0 violations on 150 pages.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`. After them only one case in `tabs.test.ts` was added; `tsc` for `packages/site` and `biome check` of the client folders were run again and pass.

Also run: `pnpm test … tools/kpi/test/sites.test.ts` passes. `pnpm verify` was not started (brief).

**Tried in Chromium** with the built script against the real site app and database, over https, by a temporary test file that is deleted again. Seen there: question and "Accept"; refusal in a second tab; `unasked` from the US, then the same browser from Sweden; the signal before and after a yes; a blocked answer ("could not be saved", visible at 360 × 480); the ordinary way without `crypto.subtle`. Between the first and the second half of this trial I only added the scrolling to the status sentence and put one repeated condition into a function; the first half was not run again. A real return from the browser's memory was not seen there (Chromium loaded the page anew); only the tests cover it.

## Used:

`doorClient` (client/ticket.ts, unchanged), `words.ts`, the markup of `render/consent.tsx`, `BEACON`, `renderPage` and `testBase` for the tests, happy-dom. Everything is this product's own; nothing was searched outside.

## Deviations:

- **The refusal for the browser's signal is `what=none` by `consent-back`, not `unasked`.** `unasked` is a refusal only while `Sec-GPC` comes with it, and an extension can set the script's signal without the header. Cost: it leaves after about two seconds, and the server's own protection of a yes "over" (`stands`) is not used. Instead the cookie is read directly before sending, inside the lock. DECISIONS.
- **With statistics alone `ref` is sent as scheme and host.** Item 7 says path and `utm_*` only; "Contracts" has `ref` cut by the server. Without the host a visit from a search would count as direct. DECISIONS.
- `depth` of a page shorter than the window sends all four quarters at once, so that every quarter means the same on every page.
- A view from the browser's memory has no source and asks `where` again. A page made ready in advance (`document.prerendering`) does nothing until it is shown. DECISIONS.
- The sentence "Your answer is saved" is in the markup but never seen: item 4 closes the section with the answer.
- A browser that does not name the pressed button (`event.submitter`) sends the form itself.
- "Page" in `click` is this host alone. On a second name of a site the links lead to its main name and count as `web`.
- Without locks, a refusal overrun by a yes of another tab at the same moment says "could not be saved"; it is not called done.
- When no ticket can be fetched, `doorClient` says `plain` and the form goes the ordinary way; with no network at all that shows the browser's own error page.
- Outside "Owns": `tools/kpi/sites/lib.mjs` (the one answer the brief names) with an assertion in `tools/kpi/test/sites.test.ts`; `packages/site/test/client/tab.ts`, the browser the three test files share. The measurements wrote `autobuild/kpi.json` and `docs/KPI_LOG.md`.
- The privacy text needed no change.

## Skipped:

None.

## For the chain session:

- S09: a reload, and a way back that loads the page anew, tell the source again, because `document.referrer` stays. The fold should not count that as a second arrival of the same visit.
- TWS8: `form:` and `sent:` need nothing from the form; its fields may have any name. `doorClient` is in the script already, so TWS8 adds only its own code.
