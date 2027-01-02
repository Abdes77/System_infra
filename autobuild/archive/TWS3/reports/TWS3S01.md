STATUS: DONE

What both sides of consent must know is there and tested: `packages/site/src/words.ts` (through `packages/site/src/client/words.ts` for the script and `@erp/site` for the server), `packages/server/src/sites/consent/laws.ts` and `country.ts`.

## Done when

1. **The step's tests.** `pnpm test packages/site/test/client packages/site/test/imports.test.ts packages/server/test/sites/consent`: exit 0, `Test Files 7 passed (7)`, `Tests 365 passed (365)`.
   - `laws.test.ts`: of all 676 two-letter codes only `US` is free; `null`, `''`, `us`, `XX`, `__proto__`, `constructor` and others ask; no code in both lists; every line names law and source; the 27 states are there; both lists are frozen; nothing in `NOT_ASKED` is unread.
   - `country.test.ts`: unset and not on Vercel gives null whatever is sent; a second header beside the network's never gives another country (sent twice it is a list, so null); each proxy header, also an empty one, and an unmarked own domain give null.
   - `words.test.ts`: the table of days -400, -2, -1, 0, 1, 182, 183, 364, 365, 399, for each basis, with and without `signal`, with an older and a newer wording.
   - Each border of `standing` was moved by one day by hand (365 to 364 and 366, 183 to 182 and 184, one day ahead to 0 and 2, a refusal's day 0 to -1 and 1): at least one case of `standing` turned red each of the eight times. The file was put back.
2. **The script.** `pnpm build:site-script`: exit 0, `site: 461 bytes gzip of at most 15000`. `node tools/checks/site-script.mjs`: exit 0, `site-script ok: ... 5 sources read`. The size is as before, because nothing in the script uses the words yet.
3. **Checks.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0 on the final code. The first `--only check` was red (`egress-only`); see Deviations 1.
4. **What the change can reach** (all of `packages/site`, `packages/server/test/sites`, the client address and network suites, every test that reads `.env.example`, `apps/site`, `tools/build`, `tools/checks`): exit 0, `Test Files 125 passed (125)`, `Tests 3450 passed (3450)`.

The whole `pnpm verify` and the commands under "After the review" were not run: the brief leaves them to the orchestrator.

## Used

| Need | What exists | Where |
| --- | --- | --- |
| Counting strangers | `countDoor(key, rule)`, `openDoor` (both in the database); in one process `createMemoryRateLimiter` | `packages/server/src/sites/door/table.ts`, `door/index.ts`; `middleware/route-limiter.ts` |
| Keeping by key | `ttlCache(ttl, now)`; `byteMemory(max)` where bytes are the limit | `packages/server/src/middleware/cache.ts`; `sites/pages.ts` |
| Lists of tracks | `keyedList(what)`; `inOrder()` throws when empty, so `onConsent` and `onVisitsFolded` ask `keys()` first | `packages/server/src/sites/keyed.ts` |
| Naming the seams | `siteSeamKeys()`, `registerSites()` | `packages/server/src/sites/register.ts` |
| Reading a form body | `readForm`, `isFormPost` | `packages/server/src/sites/door/request.ts` |
| The origin check | `isFromHost(request, host)` | `packages/server/src/sites/door/request.ts` |
| Address limits | `clientIp`, `trustedClientIp`; `senderOf` (address, /56, /48); `addressKey` | `packages/server/src/middleware/client-ip.ts`; `sites/door/sender.ts`; `middleware/route-limiter.ts` |
| A header named by the deployment | `edgeHeader`, exported by this step and used by `country.ts` | `packages/server/src/middleware/client-ip.ts` |
| Click ids | `parseLanding`; no package depends on `@erp/ads` yet (see below) | `packages/ads/src/landing.ts` |
| Landing cut | `cutLanding`, `LANDING_MAX` | `packages/server/src/sites/visitor.ts` |
| Visitor seams | `visitorOf`, `setVisitorReader`, `visitorNow`, `setVisitorNow`, `onConsentBack`, `consentTakenBack` | `packages/server/src/sites/visitor.ts` |
| Whether a name is an own domain | `resolveSiteHost(host).kind`: `subdomain` or `custom` | `packages/server/src/sites/host.ts` |
| Once by a command | `claimCommand(tx, claim)`, with `ticket.command` and `ticket.digest` | `packages/db/src/command-log.ts`; the head of `sites/door/index.ts` says how |
| Jobs and schedules | `defineJob`, `defineSchedule` (`mayWait`; `among` is not there), `onEvent`, `enqueueJob` | `packages/jobs/src/registry.ts`, `enqueue.ts` |
| The tenant lock | `pg_advisory_xact_lock(hashtextextended('<name>:' \|\| $1, 0))` | `packages/server/src/money/currencies.ts`, `entities.ts`; the same in `sites/store.ts` |
| Shell entry | `registerShellEntries(...)`, called in the module's own procedure file | `packages/server/src/shell/registry.ts` |
| Page frame | `PageStateView` and the frame of a settings page | `apps/client/src/views/settings/parts/PageFrame.tsx` |
| The script's build and size | `buildSiteScripts`, 15,000 bytes gzip; the check `site-script` | `tools/build/site-script.mjs`; `tools/checks/site-script.mjs` |
| KPI harness | one file `kws<n>.mjs` per KPI, found by its name | `tools/kpi/sites.mjs`, `tools/kpi/sites/` |
| Reading the answer's cookie | built new because the same function runs in the browser; `hono/cookie` (used in `portal/session.ts`) is for the server | `packages/site/src/words.ts` |
| Forms of an event, what an answer allows | built new because they are this product's own rules | `packages/site/src/words.ts` |
| Country and law | built new because nothing in the repository reads a request's country, and which country is free is the owner's decision | `packages/server/src/sites/consent/` |

Nothing generic turned up, so nothing was searched outside and no file was copied.

## What was read of the laws

Read on 31 December 2026 with the fetching tool. "PDF" means its text was extracted and read here; "page" means the tool quoted the passage from the page, in pieces, and I did not see the rest.

| Line | Result |
| --- | --- |
| EU | page: consolidated text of 2009, art. 5(3), the same words at two addresses of eur-lex |
| Norway | page: section 3-15 at lovdata.no |
| Liechtenstein | PDF: art. 61(4) KomG |
| Switzerland | PDF: the commissioner's guidelines 1.1; the act itself gave no text |
| United States | PDF: sections 1798.120 and 1798.135, copy of the California Privacy Protection Agency |
| United Kingdom | not read (503), `read: null` |
| Iceland | not read (403), `read: null`, the article is not named |

That no federal law of the United States asks before a website's own cookie, and what the other states say, rests on no text read here. The note in `NOT_ASKED` says so, and names the exceptions for children and health data. Australia, Canada, Japan and New Zealand were not looked at in this step; their line in `docs/DECISIONS.md` is the brief's.

## Deviations:

1. **The words stand in `packages/site/src/words.ts`; `src/client/words.ts` only passes them on.** As the brief has it, `pnpm check` fails: `egress-only` lets server code load no value from `src/client/`, and `site-script` lets the script import nothing outside it but what `client-packages.json` names. No check was changed. The table got one line (`src/client/words.ts` may import `@erp/site/words`), and `packages/site/package.json` the entry `./words`. TWS7S09 decided for such cases "written on both sides and compared by a test"; that fits a value, not this logic. Importers keep the paths of the plan. **The reviewer should judge this line of the table.**
2. **Iceland, Liechtenstein, Norway** are not cited "by the EEA Agreement". EFTA's page says that directive 2009/136, which brought consent, was not taken into it; the text of 2002 has only a right to refuse. Their own laws are named. They ask as before.
3. **eur-lex did give text**, unlike the brief says; its address without a date shows the text of 2002, so the line cites the consolidated one.
4. **The United States' source** is cppa.ca.gov, because leginfo.legislature.ca.gov answered 403.
5. **A newer wording** than the script's holds no more than an older one; the spec names only the older.
6. Outside "Owns": `edgeHeader` in `middleware/client-ip.ts` is exported instead of written again; `client-packages.json` and `package.json` of `packages/site` (point 1).
7. `SiteEvent` is a name the contract does not have: the type of what `eventOf` gives; `ref` is `''` for `view`.

## Skipped:

- Whether the hosting network overwrites a country header a visitor sends: `docs/HUMAN_TODO.md` 12.TWS3-2 (needs the hosting project and `/_s/where`).

## For the chain session:

- A step that changes the words (S07, S08, S09 read them) edits `packages/site/src/words.ts`; a new name also goes into `src/client/words.ts` and `src/index.ts`.
- `@erp/ads` is a dependency of no package. The step that first uses `parseLanding` on the server must add it to `packages/server/package.json` and the lockfile.
- `autobuild/SPEC.md` Q45.313 says "the same by the EEA Agreement"; see Deviations 2.
- By the commissioner's guidelines Switzerland wants information and a right to refuse, and in general no consent. Asking there is the stricter choice the spec made; the owner can change it.
- `autobuild/state.json` was changed before this step began and was not touched.
