# Spec of track TPREP4: links on which someone without an account does something

Part 50 (`docs/design/part-50.md`, sections 4, 5.1, 6.4, 8, 12, 13 and 14). One general, safe mechanism: a module defines an action, makes a link for one subject with an end date, and whoever holds the link sees what the action shows and can do what it offers, nothing else. Partners (TPREP7), estimates (TWRK7), appraisals (TSHO4) and rental photos (TRNT3) use it.

Step ids are `TPREP4S01` and so on; requirement ids `Q50.<n>`. Migrations 5030 to 5039. Feature key `action_links.core`, off. Branch `claude/final-build-tprep4`.
Needs: TPREP1 and TWS18 in `main` (`takeFiles` with the rule of records 6.8; `safePicture`, `countDoor`). Read besides this page `CLAUDE.md`, the named sections of the design (they hold the exact names) and the files a step names.

## Where the track starts

- The portal API (`packages/server/src/portal/app.ts`): shared stages, then route modules with `stage: 'open'`, then `portalHostStage`, then `portalStateStage` (needs the feature `portal` and an enabled portal), then the rest. `portalRoutes` in `portal/routes/index.ts`.
- `newPortalToken`, `portalTokenHash` in `portal/session.ts`: S03 moves the two to `portal/tokens.ts`, and `session.ts` hands them on; `routeLimiter`; `portalRuntimeReader` (features and limits after the billing state).
- `routes/inbox-widget.ts` with `completeUpload` and `CompleteScope { uploadedBy, guard, onFailed }`: how someone who is no member uploads today.
- `packages/server/test/network/harden.test.ts`, list `MODULES`: every route module says whether it takes a session.
- TWS18: `safePicture(bytes, { widths })` in `packages/server/src/images/safe.ts`; `countDoor(key, rule)`, the only counter for strangers (`countRequest` writes into the table of the sign-in). TPREP1: `takeFiles`.
- `packages/server/test/portal/app.test.ts` bundles the portal and fails on any file of better-auth, `auth/`, `billing/` or `procedures/`. `principalOf` imports `auth/members.ts`, so it cannot be used behind a link; `accessFor` of `context.ts` can.
- `apps/portal` has a server and no app. T20D (links that only read) has a spec and no code; nothing here depends on it.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; times in UTC; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`. Conditions are JSON.
- Order inside every procedure: feature on and not stopped; the subject is read with the **person's own** record store (`get`, else `not_found`); the right (design section 7); lock; look again; write; audit row and event in the same transaction. Nobody imports `@erp/records/system`: `system-importers.allow.json` stays as it is.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with what happens after a restore (design section 4), in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. Migrations are additive and use this track's numbers only.
- Every procedure names its feature key, has a K1 case (`tenant procedure <path>:`), a K2 case for each right it checks, and a row with its class (design 6.1) in `packages/server/src/assistant/rules/action-links.ts` if part 46 is in `main`; else the row waits in the branch notes and the closing step says so.
- This track calls nothing of parts 48, 49, 51 or 54. **Nothing of part 48 is made here**: no state, event, table or function of a unit, no pack, no layer format. A unit is written only in a job of ours, in the order of locks of design 5.2.
- Neutral words in code, checked by `neutral-words` once TIP1 is in `main`; words of one trade only in a pack. Built-in text from the catalog, "unit" as `$t(words:unit.one)` once TIP11 is in `main` and as the neutral word before; labels are language maps; logical directions; colours from tokens.
- **A screen is built with its feature**, as design section 8 describes it: the parts, every state (loading, empty, error, locked, no right), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen as named there, one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names, prices or tokens. A job may be killed at any point and may run twice.
- **This track is a new way into a company's data.** Every step but the screens is built and reviewed at high effort, and the last step is a review on the stronger model.
- A missing variable switches the feature off and says so; it never stops an app. Lists that several tracks add to get one line, in the order of the key.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with a migration, K4, with the current `main` merged in.

## Requirements

- **Q50.401 Tables.** Migrations 5030 to 5032 as design section 4. The token is stored as a SHA-256 only.
- **Q50.402 The registry.** `defineLinkAction` as design 5.1, `title` included: it names subjects for the company's list, also ones that are no record (`checklist`, `partner_task`). Keys are unique; `output` is strict and is applied to every answer of `view`; an action that throws answers one general error.
- **Q50.403 Making and ending.** `createActionLink(c, …)`, `revokeActionLinks(c, …)`: only for modules. Refused: feature off, end less than 1 hour or more than `maxDays` ahead, more than the limit key `action_links.open` (1,000), no portal domain (`links_not_configured`), a maker who is no active member. The address is returned once and stands in no log, audit row or event.
- **Q50.404 The route.** Module `action-links`, `stage: 'open'`, in `packages/server/src/portal/routes/action-links.ts`, with the five stages of design 6.4 in that order. It calls `portalHostStage` itself for its own paths only. It imports nothing of `session.ts`, `auth/`, `billing/`, `procedures/` or the member's middleware; the bundle test stays as it is and covers every action.
- **Q50.405 One answer for every miss.** Unknown, ended, expired, other company, feature off, subject gone, maker gone: the same status, body and headers; the time differs by less than 5 ms in the median.
- **Q50.406 Doing something.** `/run { commandId, input }`: lock on the link's row, checks again, then the uses table: the same command answers the stored answer. `run` gets a `LinkChange` whose actor is the link and whose `address` (`string | null`) is the network address of who uses it, for the action's own evidence only (part 52, A50-52-3); the audit row holds link, maker, action and subject. At most `maxUses` of the action; a repeated command does not count. A body holds at most 64 kB; a view sends more in parts.
- **Q50.407 The maker.** At every request the maker must still be an active member; otherwise the link is closed. `memberAccess(db, userId, requestId)` in `packages/server/src/member-access.ts` (design 6.4) answers it and gives the store; membership from `platform_api.auth_member_list(company, user, 1, 0)`, which the portal's role may call.
- **Q50.420 Locks.** The link's row first, then what the action takes; ending and renewing the same. Nobody holding a card, task or checklist ends a link in the same change (design 6.4). What the maker may see is the action's concern (TPREP7 uses it).
- **Q50.408 Files.** As design 6.4: `kinds: 'pictures'` JPEG, PNG and WebP to 10 MB, through `safePicture`; `'documents'` PDF to 25 MB. `most` counts every start, so unfinished ones count too, and is freed after 1 hour. `files(ids)` gives only ready files of this link that were not used. Until then the link holds them (`attached_at` set, no uploader), so the 24-hour sweep leaves them; `action_links.sweep` releases what is unused after 7 days. S06 registers the link as a holder with `registerFileHolder` of `packages/server/src/files/take.ts` (state `ready`, `used_at` empty, sets it in the same update).
- **Q50.409 Limits.** Per address 120 requests a minute and 30 misses in 10 minutes, per link 60 a minute; counted with `countDoor`, which several processes share.
- **Q50.410 The page.** `/a` as design 6.4 and 8.2, screen 8, registry of views `apps/portal/src/action/views/index.ts`; headers in `apps/portal/vercel.json`: `Content-Security-Policy` with own scripts only, `connect-src` and `img-src` for ourselves and the file store's host, `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, `noindex`. Text in the link's language, else the browser's, else the company's.
- **Q50.411 A list for the company.** `actionLinks.list` (own ones; all with `manageMembers`), `actionLinks.revoke`; `/settings/links` (design 8.2, screen 9) that shows action, the subject's name from `title` if the reader may see it, maker, end, last use.
- **Q50.412 Sweeping, and the key off.** Job `action_links.sweep`: links 180 days after their end, with uses and rows of files. Both jobs of this track are defined with the feature `core` (else the runner drops them) and follow design 14: `action_links.file` waits while the key is off (`putOff`) and has its line in `after-restore.ts`; the sweep runs all the same.
- **Q50.413 A test action.** `test.note` (shows a text, takes a note and two pictures), registered in tests only; every KPI and attack runs on it. A check refuses it in a build.

## Questions answered

- **Q50.414 Why not T20D's mechanism?** Its links show pages through a portal role, only read and need the portal. Ours show what one action names and write. They share the token functions; neither changes the other.
- **Q50.415 May a link be made again?** No: the address is not stored. `replaces: true` makes a new one and ends the old.
- **Q50.416 What does the company see of the outsider?** "By link", the time and what was done. The network address is in no table of the company; the request log has it as for every request.
- **Q50.417 Does the company's limit to its own networks hold for links?** No (design D17). The settings page for networks says so in one sentence, written by S08.
- **Q50.418 The page is open while the link ends.** The next request answers "This link has ended"; what was typed stays on the screen to be copied.
- **Q50.419 Does a restricted company's link work?** It shows, and doing something answers "not available at the moment".

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KPREP8 | 0 of 10,000 hostile requests succeed or tell two cases apart; an ended link is refused at the next request; 1 effect for 8 equal requests at once | `node tools/kpi/preparation.mjs --only KPREP8 --gate` |
| KPREP9 | page at most 90 kB compressed, shown within 2.5 s on a simulated slow phone; `open` p95 at most 250 ms; 0 serious accessibility findings | `node tools/kpi/preparation.mjs --only KPREP9 --gate` |
| KPREP12 | links answer 404 at most 30 s after the switch | `node tools/kpi/preparation.mjs --only KPREP12 --gate` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K4 | 0 requests failed during the upgrade | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing by itself: a link exists only when another feature makes one. Admins find the list of open links in the settings.

## Independent review

**Fable, high**, over the whole branch: every way to reach more than the action shows; tokens in logs, addresses, audit rows, errors and reports; races of ending and doing; uploads; what the open route module shares with the portal's gate. The reviewer writes own attacks, not only those of design section 13.

## Frozen clauses changed

None (design section 21). If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` and have it independently reviewed.

## Owns

`packages/server/src/action-links/`, `packages/server/src/portal/routes/action-links.ts`, `apps/portal/src/action/`, migrations 5030 to 5039, one line in `harden.test.ts`.

## Out of scope

Portal pages (TUI23), links that show records through a role (T20D), passwords and codes on links, any real action.

## Added by another track

`downloads`, `opened`, the route `POST /api/links/file` and the columns `first_opened_at`, `last_opened_at` (design 5.1; part 52, A50-52-1 and -2) are built by TSAL11 with its migration 5244 in this track's route module. This track builds nothing of them; the registry takes the two members later without a change for the actions that exist.

## Early starts

The whole track before TIP8 is in `main`. S01 and S02 at once. S03 to S05 need `countDoor` of TWS18, S06 `safePicture` and TPREP1S07. Nothing here knows a unit, a record type, a pack or a layer, so the reason of order 61 does not reach this track; TWRK7, TSHO4 and TRNT3 wait for it, so it should be released early.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPREP4S01 | Tables and registry | 5030 to 5032, `defineLinkAction`, `test.note` | K1 for three tables; a field not in `output` never leaves; two actions with one key | opus, high | opus, high | Q50.401, Q50.402, Q50.413 |
| TPREP4S02 | Making and ending | `createActionLink`, `revokeActionLinks` | limits; no domain; the token in no row, log or event | opus, high | fable, high | Q50.403, Q50.415 |
| TPREP4S03 | The member behind a link | `member-access.ts`, `portal/tokens.ts` | the same store and policy as `principalOf` for every role of the K2 matrix; a member removed a moment ago; the bundle test with it inside | opus, high | fable, high | Q50.407 |
| TPREP4S04 | The route: open | module `action-links`, its five stages | every kind of miss alike; other company's host; cookie ignored; portal off; no session function; line in `harden.test.ts` | opus, high | fable, high | Q50.404, Q50.405, Q50.407 |
| TPREP4S05 | The route: run | `/run`, uses, limits | 8 equal requests at once; ending during a run; one use more than `maxUses`; a repeat does not count; restricted billing | opus, high | fable, high | Q50.406, Q50.409, Q50.419, Q50.420 |
| TPREP4S06 | Files | `/upload-start`, `/upload-complete`, job `action_links.file` | hostile files of TWS18, wrong length, another link's file, more than `most`, virus; a file older than 24 hours that was not used yet; scanned while the key was off, then on; a restore while it waits | opus, high | fable, high | Q50.408 |
| TPREP4S07 | Screen: the page of a link | entry `/a`, registry of views, headers | `e2e/action-link.spec.ts` on a phone's size: read, note, two pictures; token gone from the address; ended while open; no request to any host but ours and the file store's, whose host the test's header names as production's does; right-to-left; its bundle | opus, high | opus, high | Q50.410, Q50.418 (screen 8) |
| TPREP4S08 | Screen: the list; the sweep | `actionLinks.*`, `/settings/links`, job, the sentence on the settings page for networks | someone else's link; subject one may not see; empty; phone | opus, high | opus, high | Q50.411, Q50.412, Q50.416, Q50.417 (screen 9) |
| TPREP4S09 | Attacks | KPREP8 as a program with a random generator | the program finds each of five planted holes | opus, high | fable, high | all |
| TPREP4S10 | Measuring | KPREP9, KPREP12, the stop `action_links`, K1 and K2 cases | each KPI finds a fault planted for it | opus, high | opus, high | all |
| TPREP4S11 | Acceptance and documents | THREAT_MODEL (a new way in), HOWTO "how a module offers a link", ARCHITECTURE; the "ready" message with its Deploy line | the acceptance below with `test.note` | sonnet, medium | opus, high | all |
| TPREP4S12 | Independent review on the stronger model | findings repaired and written in `docs/DECISIONS.md` | a test for each finding repaired | opus, high | fable, high | all |

## Acceptance of the track

1. A link shows exactly what the action names, takes a note and two pictures, and does so without an account and without a portal.
2. The same link on another company's host, after its end, after being ended, or changed by one letter gives one and the same answer.
3. A picture with a virus, a script named as a picture and a picture of 400 million points never reach a member; a good one arrives without its position.
4. Eight equal requests have one effect.
5. No token stands in a table, log, audit row, error report or address sent to a server.
6. The member's and the portal's API answer the token exactly as nothing.
7. All KPIs of this page pass; `pnpm verify` exits 0.

## Deploy

Deploy: migrations 5030 to 5032 run; `PORTAL_DOMAIN` as already set for the portal, nothing new (without it links are off with a reason); item 12.TPREP4-1 of `docs/HUMAN_TODO.md` before an action with files is used: the bucket's host in the security header of the portal; the portal project serves one more page, `/a`; nothing changes until `action_links.core` is on.
