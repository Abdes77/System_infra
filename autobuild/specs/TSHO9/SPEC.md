# Spec of track TSHO9: the showroom in a website built elsewhere

Part 56 (`docs/design/part-56.md`; read D11, section 3 (row 5618), 4.1, 4.10, 5 (case 15), 12 (A56-45-1) and 13 (P8, screen 6)). A company whose website was made elsewhere puts one line of script into it; the showroom stands there in a frame of our own address. Needs: TSHO1 (the parts `stock` and `unit`, `showroomList`, `showroomUnit`, the item source; with it TWS1 and its route list, headers and gate). Migrations 5618 and 5619. Feature key `showroom.embed`, limit `showroom.embeds` (5). Branch `claude/final-build-tsho9`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` in the acceptance step. Built-in texts come from the catalog, neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track.

## Where the track starts

- TWS1 (`packages/server/src/sites/`, in the building): every answer of a site has the same headers, word for word, with `frame-ancestors 'none'`. `PART_SOURCES` can add one source to one directive of a **page**; nothing can change the headers of a **route**. `SiteRoute` (`path: /_s/…`, `needs`, `feature`, `limit`, `handle`) gets into the app only through `aroundSite`, so host, state of the site and stops are judged first. `robots.txt` shuts `/_s/`.
- `apps/site/server/routes/index.ts` (TWS1): the list of routes, one line each.
- `packages/site/src/render/page.tsx`: `renderPage` always draws the site's head and foot, and links lead to the site's pages.
- `tools/build/site-script.mjs`: `SITE_SCRIPTS`, each with a limit of bytes, checked by `site-script`. `packages/site/src/client/modules.ts`: modules of the page's script.
- `packages/server/src/inbox/widget/origins.ts`: `normalizeOrigin` (exact, `https` only outside tests) and `MAX_ALLOWED_ORIGINS` (10), as the chat for other websites uses them.

## Reuse

The parts, functions and drawing of TSHO1; `normalizeOrigin`, moved to no other place, imported. Looked at: packages that fit a frame's height to its content (`@iframe-resizer/parent` is GPL-3.0, which we may not use); ours is about 80 lines. No new package.

## Requirements

- **Q56.901 Tables.** 5618 `tenant.showroom_embeds` as design section 3, with `name` (1 to 80 characters), `rev`, `created_at`, `updated_at`; `key`: 24 characters `[a-z0-9]`, random, unique, made by the server, never changed; `origins`: at most 10; `settings`: at most 2 kB; `on` default true; restore kind `restore`. 5619 `tenant.showroom_embed_seen`: `embed_id`, `origin`, `last_day` (UTC day); key embed and origin; restore kind `transient`. Neither holds anything about a visitor.
- **Q56.902 Procedures** `showroom.embeds.list` (read), `.save { id?, expectedRev?, name, siteId, origins, what, settings, on }`, `.remove { id, expectedRev }` (always), all with the grant `customize`, in `packages/api-contract/src/contract/showroom.ts`. Refusals: `limit_reached` (with the limit), `origin_invalid` (which one; a path, `http`, a wildcard, a name without a dot, our own hosts), `origin_twice`, `too_many_origins`, `site_unknown`, `version_changed`, `what_not_available`. The key is no secret: who has it can put the frame only where the company allowed it.
- **Q56.903 What a frame shows.** `what` is `list`; `campaign` and `offer_unit` are in the table's check but answered with `what_not_available` until TSHO2 or TSHO3 adds a line to `EMBED_KINDS` in `packages/server/src/showroom/embeds/kinds.ts` (`{ key, feature, render }`). `settings` for `list`: `filters` (the grammar of `readFilters`; always applied, not shown as a choice, not removable by the visitor), `filterBar` (true or false), `variant` (`grid`, `rows`), `language` (one of the site's, or null for the one of the line).
- **Q56.904 The addresses**, all `GET` and `HEAD`, all through `aroundSite` with `needs: 'live'` and `feature: 'showroom.embed'`:
  - `/_s/embed.js`: the script, the same for everybody, `Cache-Control: public, max-age=300`, `Cross-Origin-Resource-Policy: cross-origin`.
  - `/_s/embed/<key>`: the list, with the query of TSHO1's part; `/_s/embed/<key>/<slug>`: a unit, with the three states of `showroomUnit`.
  The site comes from the host, the row by key **inside that tenant and site**. Unknown key, key of another tenant or site, `on` false, feature off, site paused: the site's own plain 404, same bytes. Limit 120 a minute by address and host.
- **Q56.905 The one exception in the headers.** A route of the type `FramedRoute` answers `{ response, ancestors }`; its `path` can only begin with `/_s/embed/` (a type, and a test that lists all routes). `headers.ts` writes `frame-ancestors` from `ancestors`, each through `normalizeOrigin` again; an empty list or one bad entry gives `'none'`. Everything else stays word for word: the other directives, `nosniff`, `Referrer-Policy`, HSTS, `no-store`. Added: `X-Robots-Tag: noindex`. A 404, 410 or error of these addresses keeps `'none'`. **No other address of any site changes by a byte.** TWS1's tests stay as they are.
- **Q56.906 No cookie, no storage.** The routes read no cookie and set none; the frame's pages use no storage of the browser. The heart of TSHO2, the chat, the consent bar and the visit counter of part 45 are not drawn in a frame. A test looks at every answer and at the browser after a visit.
- **Q56.907 Drawing.** `RenderPageInput.frame?: { base; outside }` in `@erp/site`: no head, foot, menu, language switch or breadcrumbs; one `main` with one heading; the design of the site; `robots noindex`. Links from list to unit, filters, pages of the list and *Back to the list* stay inside (`base`). *Order this one*, *Ask about it* and *Open on our website* lead to the unit's own address (`showroomAddress`), `target="_blank" rel="noopener"`. A frame holds **no form that takes anything about a person**. Without a page of the unit on the site these buttons are absent.
- **Q56.908 The line to copy**: `<script async src="https://<main address>/_s/embed.js" data-showroom="<key>"></script>`, with `data-language` when chosen. The script finds its own element, makes one frame after it (`title` from the catalog, `loading="lazy"`, width 100 %, 800 points high at the start), once per element, also when it stands twice on a page. It reads nothing of the page but its own attributes, sends nothing, and makes no request but the frame. At most 3 kB (a line in `SITE_SCRIPTS`).
- **Q56.909 Height.** The module `frame-height` sends `{ showroom: <key>, height }` to the page around it when the height changes, once for each named origin as the target, so a page on another address hears nothing. The script takes a message only when its `source` is its own frame, its `origin` is the script's own, the key fits, and `height` is a whole number from 200 to 20,000. Going to another page of the frame scrolls the frame's top into view, not further. Without JavaScript in the frame it scrolls inside.
- **Q56.910 When it does not show.** Without a message within 10 seconds the script puts a plain link to the list on the company's own site in place of the frame (from `data-link`, which the line to copy holds only when there is such a page; only an address on the script's own origin is taken), else it removes the frame. It never throws into the foreign page: everything is caught, and names are inside a function.
- **Q56.911 "Seen today on …".** When a frame's list is answered and the `Referer` has a named origin, `last_day` of that origin becomes today, at most once per process, embed, origin and day, after the answer, through `commitChange`; a failure is only logged. An origin that is not named is never stored. Screen 6 shows each address with "seen today", "last seen on" or "not seen yet", and says that some websites do not tell their address.
- **Q56.912 Off** within 10 seconds for one embed, for the company (`showroom.embed`) and for all (its stop key). The script then shows its link.
- **Q56.913 Screen P8**: P1 and P2 without head and foot, every state of both, from 320 points of width (a foreign page has margins), both directions, keyboard and screen reader through the frame's border.
- **Q56.914 Screen 6** `/settings/showroom/embeds`: list; form with name, website, addresses (one a row, the form with and without `www` offered), what to show with a count of units, the line with *Copy*; "seen today on …"; *Turn off*; *Remove* with a warning that names the addresses. *No website yet*: how to make one. *Limit reached* in words. A help text says what the other site must allow when it has rules of its own (`script-src` and `frame-src` for our address).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Every address of a site asked with and without the feature: headers that differ from TWS1's outside `/_s/embed/` | 0 | `pnpm test packages/server/test/sites/embed-headers.test.ts` |
| In a browser: the frame on a named address, one not named, a name below it, another port, `http` | shown only on the first | `e2e/showroom-embed.spec.ts` |
| Cookies and stored bytes after a visit | 0; 0 | the same |
| Script on the foreign page; its errors there | at most 3 kB; 0 | `node tools/checks/site-script.mjs`, the same browser file |
| K1 isolation, K2 permission matrix, K4 upgrade | pass | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the key is off, and without it the addresses are 404.

## Independent review

S07, on **Fable at high effort** (a guard is opened): the exception in the headers, that it cannot reach another address, a key of another tenant, what a foreign page can learn or make a visitor press (a frame over which the foreign page lays its own things: nothing in it buys, sends or changes anything).

## Frozen clauses changed

None. `docs/THREAT_MODEL.md` gets the exception with its reasons.

## Owns and shared files

Owns `packages/server/src/showroom/embeds/`, `packages/site/src/client/embed.ts` and `frame-height.ts`, `apps/client/src/views/settings/showroom-embeds.tsx`, migrations 5618 and 5619. Shared, additions only: `packages/server/src/sites/headers.ts` and `serve.ts` (TWS1), `packages/site/src/render/`, `tools/build/site-script.mjs`, `apps/site/server/routes/index.ts`, the contract file of TSHO1, `packages/config/src/features.ts`, `packages/db/src/tenant-tables.ts`, the catalogs, the K1 and K2 lists.

## Browser time

At most 35 seconds: two files, one flow each. The foreign website is a small local server on another name and port, started by the test.

## Out of scope

Ordering, asking or booking inside the frame; stock as data (the public API with a key); a plug-in for a site builder; figures of the frame's visitors (TSHO10 counts pages of units it has sent; whether a frame counts is its decision).

## Decisions taken by default

- Addresses are exact: `https://example.com` does not allow `https://www.example.com`. No wildcards.
- The frame uses the website's design; there are no colours per frame.
- A company needs a website with us, which may be the free address with nothing but the showroom.
- *Turn off* leaves the line in the foreign page harmless.

## Screens

| Screen | Procedures | Step | Test |
| --- | --- | --- | --- |
| P8 The frame | `/_s/embed/<key>`, `/_s/embed/<key>/<slug>` | S03, S04 | `e2e/showroom-embed.spec.ts` |
| 6 In another website (`NavSettingsV2`) | `showroom.embeds.*` | S05 | `e2e/showroom-embeds-admin.spec.ts` |

## Step outline

Order: S01; S02 and S05 side by side; S03; S04; S06; S07; S08. Every review by an agent that did not see the work.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSHO9S01 | Tables and procedures | build | 5618, 5619, factories, restore kinds, key and limit, the three procedures. `pnpm db:migrate` twice, `pnpm test packages/server/test/showroom/embeds.test.ts` | opus, high | opus, high | Q56.901, Q56.902, Q56.903 |
| TSHO9S02 | The exception in the headers | build | `FramedRoute`, `headers.ts`, the two routes with a bare page, limit, 404s. `embed-headers.test.ts` | opus, high | opus, high | Q56.904, Q56.905, Q56.912 |
| TSHO9S03 | Screen P8: drawing in a frame | build | `frame` of `renderPage`, links inside and outside, states, no cookie. `pnpm test packages/site`, `pnpm test:a11y` | opus, high | opus, high | Q56.906, Q56.907, Q56.913 |
| TSHO9S04 | The line, the height, seen | build | Two scripts, messages, the way out, `last_day`. `e2e/showroom-embed.spec.ts`, `node tools/checks/site-script.mjs` | opus, high | opus, high | Q56.908, Q56.909, Q56.910, Q56.911, Q56.913 |
| TSHO9S05 | Screen 6: in another website | build | Route, hook, every state. `e2e/showroom-embeds-admin.spec.ts`, `pnpm test:a11y` | sonnet, medium | opus, high | Q56.914, Q56.911 |
| TSHO9S06 | Attack and failure cases | test | Case 15 of design section 5; false messages; a foreign page that hides the frame; an origin with a trick in it (user part, unicode, line break); an address taken away while the frame is open; two people saving at once. The commands of the KPI table | opus, high | opus, high | all |
| TSHO9S07 | Independent review | review | Findings repaired with a case each. `node tools/checks/findings.mjs --closed TSHO9S07` | opus, high | **fable, high** | all |
| TSHO9S08 | Acceptance and documents | accept | `pnpm verify`; `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md` ("Put something of a site into a frame"), `docs/RUNBOOK.md` (the frame does not show), `docs/THREAT_MODEL.md`, `docs/ARCHITECTURE.md` | sonnet, medium | sonnet, medium | all |
