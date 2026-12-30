# Spec of track TUI23: the portal for a company's own customers

Part 59, priority 1, branch `claude/final-build-tui23-a`, on main 287ac68c80 with track T20D merged. Written 30 December 2026, corrected the same day after three critics (`autobuild/PLAN_REVIEW.md`),
from `docs/design/part-59-screens-first-cut.md` (section TUI23), the rows T20A to T20E of `autobuild/UI_DEFERRED.md`,
`docs/design/part-20.md` (its section 11 wins over the rest), `docs/ARCHITECTURE.md` (portal sections) and the code. Where they
differ the code wins; section 9 says what was decided. Step ids `TUI23S01` onwards, requirements `QU23.n`. No migration, no
online step, no new feature key (`portal`, `portal.links`, `portal.domains` exist and are off), no change of the API contract.

**For whom.** (a) A customer of a company that uses the platform: opens the company's portal on a computer or a phone, signs in
with an e-mailed code, and sees and changes only what the company shares with them. (b) Somebody who got a public link: sees
one record without signing in. (c) The company's admin: switches the portal on, invites people, gives them roles, makes and
ends links, puts the portal on its own address, and builds the portal's pages in the builder.

## 1. What stands in main and is used as it is

- **The portal's own API** (`packages/server/src/portal/`, `apps/portal/server/`): host, gate, sign-in routes, `portal.me`,
  `.profileSet`, `.config`, `.records.*`, `.files.*`, `.linkOpen`; contract `packages/api-contract/src/portal/contract.ts`.
  Members' procedures `portalSettings.*`, `portalUsers.*` (`contract/portal-users.ts`), `portalLinks.*`, `portalDomains.*`.
- **The page runtime** (`@erp/runtime`): `AppRuntime`, `RuntimeShell` (menu, `layout="topbar"`, which folds into a sheet on a
  phone), `PageView`, `loadPage`, `landingPageOf`, `openablePages`. It takes a `RuntimeApi`; what a client leaves out is not offered.
- **The blocks** whose `audiences` hold `portal`: `text`, `list`, `detail`, `form`, `board`, `tabs`, `figure`, `chart`, `button`.
- **The client's screens by file** (`apps/client/src/screens/<address>.tsx`) and entries of Settings from the server
  (`registerShellEntries`), whose texts may stand in a namespace the start does not load. So a settings page needs no change of
  the shell. `views/settings/parts/` (`PageFrame`, `FormDrawer`, `usePhone`, `issuesOf`, `useReturnFocus`).
- **The builder**: `RolesEditor`, `RolePicker`, `NavEditor`, `PageMeta`, `BlockRoles`, `ViewForm`, `FieldForm`; its condition
  model knows `user.portalRecord` (track TUI05).
- **A suite of its own as a pattern**: `playwright.second-factor.config.ts` with the job `second-factor` of `ci.yml`.

No track of part 60 (`TBLK*`) is in `autobuild/archive/`, so rule R-B holds: what needs its pieces is built as this spec says and
carries a `NOT FROM BLOCKS` line for `TBLK12`. There is no `tools/checks/blocks-first-allow.json` yet; the step that finds one after
a merge of main adds the lines there.

## 2. Facts of the API every screen here must respect

1. **The gate.** Unknown host, portal off, feature off, closed company: `404` on every route, `GET /api/portal/bootstrap` too. Shut
   for non-payment: `402 TENANT_LOCKED` everywhere but bootstrap, which answers `locked: true`. Read-only stage: only writes
   answer `TENANT_READ_ONLY`; nothing says so beforehand.
2. **Bootstrap** answers `name`, `title` (language map or null), `logoUrl` (`/api/portal/logo` or null), `colors`, `remember`,
   `locked`. It does **not** answer the design pack: the platform's default pack is `vanyre`, the stylesheet's own is "Standard",
   so a portal drawn without it does not look like the app. QU23.4 adds it.
3. **Sign-in.** `POST /api/portal/signin/start {email}` answers `200 {challengeId}` for every address, never before 800 ms;
   `400 BAD_REQUEST` only for a malformed body. `POST /api/portal/signin/verify {challengeId, code, remember}` answers `200 {ok:true}`
   with the cookie `erp_portal` (HttpOnly: no script can read or delete it) or `400 {code:'CODE_INVALID'}` for every failure, also when
   the code could not be checked just now (it then works again). A code lives 10 minutes, 5 tries, 5 an hour for a person.
   `429 RATE_LIMITED`, `503 TENANT_MOVING` and `503 SERVICE_UNAVAILABLE` can come from any route. `POST /api/portal/signout` always answers `200`.
4. **The invitation** leads to `/signin#email=<address>`.
5. **`portal.me`** has another shape than `me.get` (no roles, grants, subdomain, support). `features` holds `core` and the `portal*`
   keys only, never `files.attachments`. `permissionsVersion` changes with roles, linked record and every publish.
6. **`portal.config`** gives only pages, menu items and views that name a held portal role; a computed field has `computed` with an
   empty `formula` and `stored`; defaults, rules and tags are absent; `showWhen` holds a formula text the browser has no parser for.
7. **`portal.records.*`** take and answer what `records.*` do. A type the roles allow nothing on is `NOT_FOUND`. `402 QUOTA_EXCEEDED`
   has no data here. Reads may be refused `429 RATE_LIMITED` or `TENANT_BUSY` with `data.retryAfterSeconds`. `computed` takes ids of
   stored records, never a draft. There is no upload, no `people`, no `money`, no change feed.
8. **`portal.files.info`** answers `NOT_FOUND` without the feature `files.attachments`; a file is `clean`, `scanning`, `uploading`,
   `infected` or `failed` (`uncheckable`). `portal.files.download` gives an address for 60 s, for a clean file only. The local stand-in's
   address is served by the member app alone: a browser test answers it itself.
9. **A link request** is one with the header `x-portal-link`, whatever its value; the cookie then counts for nothing. It reaches
   the read procedures only. Every reason a link does not open is the same `404 NOT_FOUND`; `429`, `402` and `503` are not that.
   All viewers of one link share 120 requests a minute. Its configuration holds one page, no menu, and the one action `setVariable`.
10. **`portalSettings.get`** answers defaults with `version` 0 when nothing is stored; `set` takes the whole and the version (`CONFLICT`).
    Shorter hours cut open sessions; off deletes every session. `portalUrl` is '' without an address.
11. **`portalUsers.*`**: refusals by path and code: `email` `invalid_email`, `taken`; `name` `required`, `too_long`; `record` `unknown_record`;
    `roleIds` `not_portal_role`, `out_of_range`; `roleIds.<id>` `exceeds_own_rights`; `id` `not_invited`, `rate_limited`;
    `QUOTA_EXCEEDED` `{key:'portal.users'}`; `CONFLICT` on a stale version. **`rate_limited` has two meanings**: from `resendInvitation` five invitations in 24 hours, from `resetSignIn` three times in 60 minutes. Another address or linked record needs the caller to cover
    every role kept. `record.label` is null when the caller may not read the record.
12. **`portalLinks.*`**: `create` answers `url` once. `list` without `manageMembers` gives one's own. `suspended` opens again by itself and
    is no end: the member's list tells `suspended` from ended, the page behind the link cannot (fact 9). `options` and `create` need the right to `export` the record. A link goes for good when its maker is removed from the
    company. `NOT_FOUND` while `portal` is off for the company as a feature; `portalOn: false` when it is not switched on.
13. **`portalDomains.*`** have the shapes and refusals of `domains.*`. While the hosting of portal names is not set up, `request` and `verify` answer `NOT_FOUND`; `list` and `remove` still answer. `verify` answers `NOT_FOUND` for an unknown name too, and nothing tells the two apart.
14. **Writing a role** (`builder.draftApply`): `portal_role_grant` for a portal role with a permission, `audience_changed` when a published
    role's audience differs. With the feature `portal` a portal role may use `user.portalRecord` and `via` without `access.rules`.
    An action on a view, page or menu item without a portal role shows nobody of the portal anything.
15. `members.setRoles` refuses a portal role (`portal_role`); a member may hold one through an old row.
16. **How many codes there are.** In 60 minutes: 5 for a person, 3 of them from one network; 30 from one network for a company, 200 for the company. They are counted by events, so deleting code rows gives none back, and past the limit `signin/start` still answers `200` and sends nothing.
17. **Two reads of the runtime bring their own clock**, whatever the client's defaults say: `me` (`packages/runtime/src/data/RuntimeDataProvider.tsx`, `refetchInterval` by `pollEvery`) and the computed values (`packages/runtime/src/data/formulas.ts`). `pollEvery` stops only for a device without a connection.
18. **`FieldValue` draws an id** for a reference whose name the reader does not get (`labels[id] ?? id`) and always for a `legalEntity`.

## 3. Requirements

### The portal app

- **QU23.1 One app.** `apps/portal` is a Vite and React app beside its server: `src/main.tsx`, router, one root view, the pages of
  section 4. `pnpm dev:stack` serves it at `http://<company>.portal.localhost:3002`. It has no service worker, no manifest, stores nothing
  on the device but the link's token (QU23.21), and its page says `noindex`.
- **QU23.2 It starts hosted without any new variable.** `vercel.json` builds app and function; `deploy-config`, `deploy-build` and
  `functions.mjs` treat it as an app with screens. A project without them stays API-only for the tests.
- **QU23.3 What the build may hold.** The build **fails** when a module of `@erp/builder`, a staff package, `@erp/server`, `apps/client`, `apps/admin`
  or a block without the audience `portal` is in it. Its catalog file is cut down to the namespaces and groups the portal shows
  (`apps/portal/catalog.ts`), in English and the test language; a test compares that list with what the built code asks for. `check:markers` looks
  into `apps/portal/dist` too, and no description of a feature key is in any file of it.
- **QU23.4 It looks like the company.** Logo, name, title, colours, and design pack with its fixed mode from bootstrap, which answers
  `design` and `mode` in addition, by the rule the member app uses (`designChoiceOf`, moved to a file of its own, because `design.ts` loads `billing/`, which the portal's function may not hold). The window's title is the portal's title, else the company's name.
- **QU23.5 Unavailable.** Bootstrap `404`: "There is no portal at this address". `locked`: "The portal is not available at the moment", with
  the company's name. No answer, `429` or `503`: "could not be loaded", with "Try again". An unknown address: a not-found page with the way home. **The same while a page is open**: when `portal.me` or `portal.config` answers `NOT_FOUND` or `TENANT_LOCKED`, every cache is emptied, bootstrap is read again and the page
  it asks for is shown in place of frame, menu and name; when bootstrap still answers a portal, "could not be loaded" with "Try again".
- **QU23.6 Refused reads and writes.** A read refused with `RATE_LIMITED` or `TENANT_BUSY` is tried again after `retryAfterSeconds` (1 s without, 60 s
  at most), twice at most, in the one place every read passes; a write never. One toast each, however many are refused at once: too many
  requests, nothing can be changed at the moment (`TENANT_READ_ONLY`), nothing more can be added (`QUOTA_EXCEEDED`, no number), not reachable for a
  moment (`SERVICE_UNAVAILABLE`, `TENANT_MOVING`). While a read waits for its next try for more than 4 s, one quiet line says "This takes a moment, trying again"; it goes with the answer. `REFRESH_REQUIRED` and a missing chunk raise the line "a new version is there" with a button. The server's English `message` is never shown.

### Signing in

- **QU23.7 Two steps** (board 16): address, then code. The first step always goes on with "If {{email}} may sign in here, a code is on its way.
  It works for 10 minutes." The code field takes the phone's suggestion (`one-time-code`), digits only, pasted spaces taken out. "Stay signed in" stands there
  when `remember`. "Send a new code" (usable again after 30 s) and "Use another email". An address from `#email=` is put into the field and leaves the address bar.
- **QU23.8 Its refusals.** `CODE_INVALID`: the code is wrong or could not be checked just now: try it again or ask for a new one; the code stays typed. `429`: too many
  tries, wait a moment. `503` and no answer: their own sentences. A press while one is under way does nothing.
- **QU23.9 Afterwards** everything read before is dropped, `portal.me` is read anew, and the person lands on the page they asked for: `next` is taken only when it is `/`,
  `/profile` or `/p/<uuid>` with a query on this very address, and is dropped otherwise. Who is signed in already goes to `/`; an invitation for another address offers
  "Sign out and go on as {{email}}".
- **QU23.10 Sign-out** empties every cache and goes to `/signin?left=1` in every case, before the server has answered; with the answer `left` leaves the address. As long as `left` stands there (the answer is not known, none came, the page was loaded anew) the page asks no `portal.me` and never goes on by itself: the cookie, which no script can read or delete,
  may still be valid, and the next person must not land in the first one's pages. Without an answer, and after a reload, it says "This device may still be signed in" with "Sign out again"; somebody may sign in there all the same, which replaces the session. Nobody is signed out by an address alone. A refused session (`UNAUTHENTICATED`) empties everything and leads to `/signin?next=…`. A page the browser brings back from its memory is loaded anew.
- **QU23.11 Another person.** When `portal.me` names another person than before (another tab), nothing of the first is drawn beside the second: every client and view is keyed by company and person.
- **QU23.12 Profile**: name (1 to 100, kept by `portal.profileSet`), the e-mail and the linked record's name to read, sign out.

### Pages and records

- **QU23.13 Frame.** The company's logo and title, the menu of `portal.config` as a bar at the top that folds into a sheet on a phone, the person's menu (Profile, Sign out), the language
  switch where the app shows one. It is `RuntimeShell`; the portal writes no menu of its own.
- **QU23.14 Drawn from the configuration.** `/` goes to the landing page (`landingPageOf`), else says "Nothing has been shared with you yet" with the person's name. `/p/<id>` waits for the page's code
  and data while the last page stays on screen. Exactly the blocks with the audience `portal` are registered, from one list in `@erp/blocks` that a test compares with the audiences.
- **QU23.15 The adapter** `apps/portal/src/runtime-api.ts` gives the runtime `me.get` from `portal.me`, `records.*` and `files.*` from `portal.*`, and refuses every other call with `NOT_FOUND`. It answers `formulas.plans`
  from the configuration: each computed field `job` when `stored`, else `read`, never `save`, so that values come from `portal.records.computed` and a form says "Calculated after saving". A later group of the runtime (offers, requests) is one line there.
- **QU23.16 Creating, changing, removing** by the blocks `form` and `detail`: refusals at the field or above the form, a conflict with "Reload" and the input kept, the delete question. A `user`, `orgUnit` or `attachment` field is read-only in a
  portal's form. No name and no id of a member is shown where a field holds one, and **no id of anything**: a reference whose name the reader does not get reads "A record you cannot see", a `legalEntity` a dash; nothing is said before the names have answered. The same for members, since it is the block's own display.
- **QU23.17 Files** (block `detail`, rung 2: it draws `attachment` fields, for members too): each file with name and size; "Download" for a clean one; "Being checked", "Blocked: harmful", "Could not be checked" for the others; nothing
  asked when the field is empty; loading, refused with "Try again", and the file gone. The address is asked at the press and opened without the page's address (`noopener`, `noreferrer`).
- **QU23.18 Fresh without waste.** A signed-in page follows the runtime's 30 s; in a hidden tab nothing is asked. Session and runtime share one answer of `portal.me`: one call per period, never two that name different people. A changed `permissionsVersion` reads configuration and records anew, so a role taken away is gone from the screen within a poll.
- **QU23.19 A place for later screens** (A56-59-1: *Offers*, *Requests*). A page and a menu item that name a portal role, with a block whose audiences hold `portal`, whose feature stands in `PORTAL_BLOCK_FEATURES` and whose data comes through a runtime group mapped in the adapter,
  appear without another change of `apps/portal`. A test proves it with a made-up block; `docs/HOWTO.md` has the recipe.

### The public link

- **QU23.20 `/l`.** `portal.linkOpen` names page, parameter and record; the page is drawn by the runtime with that parameter, without menu, person's menu or sign-in, with logo, title and "Can be opened until {{date}}". The address stays `/l`.
- **QU23.21 The token** is read from the fragment before the router and anything else runs, checked for its form (43 characters of base64url), kept in `sessionStorage` under one key (in memory where that is refused), removed from the address with
  `history.replaceState`, and sent only as `x-portal-link` by the link page's own client to the page's own origin. It stands in no address, no log, no error text, no cache key, no other storage. Another link opened in the same tab (`hashchange`) takes the first one's place: nothing of the first is drawn or kept. The token stays in the tab until another link takes its place or its own end (`expiresAt`, kept beside it) has passed; nothing else throws it away.
- **QU23.22 When it does not open.** `NOT_FOUND` of `portal.linkOpen`: "This link does not open. It may have ended, or the company has closed it for now. Ask whoever sent it for a new one, or try again later", with "Try again". The page cannot tell a link that ended from one that is suspended and opens again by itself (fact 9), so the sentence is true for both. Once `expiresAt` has passed: "This link ended on {{date}}",
  and the token is forgotten. `429`, `402`, `503`, no answer: their own sentences with "Try again", never those two. A `NOT_FOUND` of records or files asks `portal.linkOpen` again before anything is said about the link. Opened without a token: "Open the link you were sent again."
- **QU23.23 Quiet.** An open link page asks again only when the window comes back to the front after more than a minute, and once at its end; nothing in between. The runtime's own clocks (fact 17) are switched off for this client by a general option of `createRuntimeQueryClient`.

### The company's settings, in the client

All three pages: their own chunk, `PageFrame`, loading, empty, error with "Try again", no permission (the not-found page), phone cards, keyboard, screen reader. Texts in the new namespace `portalSettings`, loaded with the pages.

- **QU23.24 Entries.** `portal` (`/settings/portal`, feature `portal`, right `manageMembers`, sold apart with a sentence on what it is), `portal-links` (`/settings/portal/links`, feature `portal.links`, every member), `portal-domain`
  (`/settings/portal/domain`, feature `portal.domains`, right `customize`), registered by the handler files of the procedures.
- **QU23.25 Portal on.** The address with "Copy" and "Open", the switch, the title, hours a session lasts, "Stay signed in" with its days. Switching off asks first and says that everybody is signed out. A stale version shows what is stored now and keeps what was typed. No address: a sentence that says so.
- **QU23.26 People.** The list (e-mail, name, linked record, roles, state, last sign-in), search, state filter, "Load more". A null label reads "A record you cannot see"; a role id that is gone reads "A role that no longer exists".
- **QU23.27 Invite and change** in a drawer: e-mail, name, linked record (a type the member reads, then a search in it by the reference field's own search box, which becomes `RecordPicker` of `@erp/blocks` because the control itself only works inside an open page), portal roles as choices. Every refusal of fact 11 has its sentence at its field; `portal.users` and `out_of_range` too. Nothing typed is lost.
- **QU23.28 For one person:** disable (asks, says that they are signed out), enable, end sessions (says how many), send the invitation again (only `invited`), **let them ask for a code again** (`resetSignIn`), remove (asks). When one is used up, the sentence is that of the action: "An invitation can be sent five times a day", "This can be done three times an hour". A row action never waits for another row's.
- **QU23.29 The members page** leaves a portal role out of a member's choices and out of what it sends, also when an old row holds one; `portal_role` has a text.
- **QU23.30 Portal address**: the page of `/settings/domain` with another source, not a copy: the DNS record, state, failing since, day it ends, verify, remove (says that sessions on that name end). `NOT_FOUND` of `request` says that own addresses are not set up on this platform yet; that of `verify`: "This name is not there any more, or own addresses are not set up on this platform yet". Names that exist stay listed and removable in both cases.
- **QU23.31 Public links**: the list with record, role, page, who made it, note, end and state in words (`suspended`: "Does not open now" with the reason, never "ended"), "Show ended ones", "Load more", revoke (asks; says that it cannot be undone).
- **QU23.32 A new link** in a drawer: type and record, then from `options` the role, the page (its home page chosen), its parameter when there is more than one, the end as day and time within the bounds (stored in UTC, shown in the reader's zone with the zone named), a note. It says which other record types anybody with the address sees and which the
  role would show and the link does not; and why no role can be used. **The address is shown once**, with "Copy", in the drawer only; it is in no cache, no storage and no state that outlives the drawer, and the page says so.
- **QU23.33 Said before a member is removed** (members page): the public links they made end with them (with `portal.links` on).

### The builder

With the feature `portal`; without it nothing changes, except that a stored portal role is always marked.

- **QU23.34 A role for the portal.** "Who holds it: members, or customers in the portal" when a role is made, read-only once made. For a portal role the permissions section is not there, the choice "The portal user's own record" stands first on each action (`id` equals `user.portalRecord`), "Linked through …" writes `via` one step, and "Own records only" reads
  "Records they made themselves". A copy keeps the audience.
- **QU23.35 Marks.** A role picker (page, menu item, block, view, data source, preview) marks each portal role with the word "Portal" for eyes and screen readers.
- **QU23.36 Notes.** Page and menu item: when the portal has roles and none is named, "Customers see this only when a portal role is named"; when one is named, "Members without one of these roles no longer see it". The view editor the same, since a view with a portal role leaves members whose role is not named. A block that is not for the portal on a page that names a portal role: "Customers do not see this block".
- **QU23.37 Warnings.** Field editor: when a portal role reads the type, "Customers see this field unless the role hides it", with the roles' names. Role editor: when a portal role may write a field with unique values, "A customer can find out by trying whether a value exists".
- **QU23.38 Refusals** `portal_role_grant` and `audience_changed`, at the draft and at publishing, say in words what to do.

## 4. Every screen and what it is made of

Rungs: 1 existing block on a configured page; 2 a setting or ability added to an existing block; 3 a new general block; 4 coded, with the line of the report.

| Screen | Made of | Rung |
| --- | --- | --- |
| A customer's data pages `/p/<id>` | the company's own pages: `list`, `detail`, `form`, `board`, `tabs`, `text`, `figure`, `chart`, `button`, drawn by `AppRuntime` | 1 |
| Files of a record, in the portal and in the app | block `detail`, which now draws `attachment` fields | 2 |
| The page behind a link `/l` | the page of the company that the link names, drawn by `AppRuntime`; around it logo, title and end | 1; the frame 4 |
| Frame, menu | `RuntimeShell` with `layout="topbar"` | as the client's shell |
| Sign-in | `AuthLayout`, `Input`, `Checkbox`, `Button` | 4. `NOT FROM BLOCKS: portal sign-in: before sign-in there is no configuration to draw from; stays` |
| Home without pages, unavailable, not found, link ended | `PageHeader` and one sentence each | 4. `NOT FROM BLOCKS: portal notices: shown when there is no page or no configuration; stay` |
| Profile | `PageFrame`-like section with one field | 4. `NOT FROM BLOCKS: portal profile: the portal user is no record; stays` |
| `/settings/portal`, values | form on `portalSettings.*` | 4. `NOT FROM BLOCKS: portal settings: a security setting in its own table, read by the portal's gate in another process and joined to the end of sessions; the registry cannot do that; TBLK12 may show it as a bound module` |
| `/settings/portal`, people | list and drawer on `portalUsers.*` | 4. `NOT FROM BLOCKS: portal people: no view of module data exists before TBLK2; TBLK12` |
| `/settings/portal/domain` | the domain page with a second source | 4. `NOT FROM BLOCKS: portal address: as the domain page; TBLK12` |
| `/settings/portal/links` | list and drawer on `portalLinks.*` | 4. `NOT FROM BLOCKS: public links: no view of module data and no operation that answers a secret before TBLK3 and TBLK5; TBLK12` |
| Builder's editors | the existing editors | 4. `NOT FROM BLOCKS: builder editors: the builder itself; stay` |

Look: board 16 (sign-in), 13 and 19 (list on desktop and phone, through the block), 24 (detail, through the block), 28 and 21 v2 (settings). The portal's frame has no board: it is the shell's bar with the company's logo, shown to the owner as pictures.

## 5. Security

**Is a review on Fable needed? Once.** No rule of tenant isolation, sign-in or permissions changes on the server: the one server change is two presentation values of a public answer, and the entries of Settings. But this is the first screen of a sign-in, it holds a secret that opens a record without one, and the builder's part writes the roles outsiders get
(`docs/REQUIREMENTS.md` section 12, `COORDINATION.md` section 13 no. 1). The track session starts it itself, after the gate of `TUI23S19` and before the merge, from a brief of its own: `autobuild/steps/TUI23-fable-review.md` (section 10). Inside `ab.mjs` nothing runs on Fable: builds are on opus or sonnet, reviews on opus. A step that finds it must change a rule in
`packages/server/src/portal`, `packages/permissions` or `packages/config/src/server` stops at the smallest change, names it in its report and adds its isolation and matrix case; the Fable review reads it.

Each point has a test (steps in brackets):

1. Token: QU23.21 (S09 unit, S10 browser: every request's address, referer and the console of the whole run are searched for it).
2. No open redirect: a table of at least 30 hostile `next` values, none leaves the address (S05).
3. Nothing of one person or link beside another's (S05, S08, S09).
4. The build's contents (S02), the catalog's contents (S01, S02).
5. A link's address is shown once: after closing the drawer it is in no DOM, cache, storage or address (S14).
6. Text a customer or a member typed is drawn as text; the block `text` keeps its own rules. Files open with `noopener noreferrer`.
7. The screens decide no right: every page's procedures refuse again; the browser suite calls them past the screen (S10, S17).
8. A member's name, id or a member-only page never reaches the portal (S10: the seeded page for members is asked by its address).
9. A sign-out whose answer is not known never lets the next person into the first one's pages (QU23.10; S05).
10. A portal that is switched off or shut takes an open page with it (QU23.5; S05, S08, S17).

Attack cases of K1 and K2 are unchanged and run at the end.

## 6. Measured

| Id | Figure | Target | How, and by which step |
| --- | --- | --- | --- |
| KU23.1 | The portal's first load (sign-in), gzip | at most 250 kB (KP5); a trial build measured 183 kB, so above 215 kB the step explains itself | `pnpm bundle:report --app portal` (S02, S08, S09, S10, S21) |
| KU23.2 | First load plus the page runtime, before a page's own blocks, gzip | at most 330 kB (trial build 310 kB; the client needs 348 kB) | the same report, second line |
| KU23.3 | The client's first load | at least 0.8 kB **under** main's own at the merged commit, never over 350 kB: the relief step takes out at least 1 kB, all other steps add at most 0.2 kB (three screens measured +0.10 kB) | `pnpm bundle:report`, `TUI23S-gate.mjs client` (S06 to S09, S11 to S14, S17, S18, S21) |
| KU23.4 | Browser suite `pnpm test:portal` | 100 % passed, none skipped or retried, at most 300 s with its database made (200 s when the portal's half stands); aim at 230 s, so that the 350 s of the acceptance entry are 1.5 times the reading | `TUI23S-gate.mjs suite` (S08, S09, S10, S17) and `recorded` on what `accept:run` measured (S18, S19, S21) |
| KU23.5 | Added to `pnpm test:e2e` and `pnpm test:a11y` | 0 tests; their stack does not start the portal app, so its start stays within 2 s of today's | `TUI23S-gate.mjs apart` (no spec file outside `e2e/portal/` added or changed); S03 measures the start before and after |
| KU23.6 | Accessibility findings, serious or critical, English and `ar-XB` | 0 on at least 28 states (16 of the portal, 12 of the company's side) | `e2e/portal/a11y.spec.ts`, `e2e/portal/company/a11y.spec.ts` |
| KU23.7 | The link's token outside its header and its one storage key | 0 in the whole run | `e2e/portal/links.spec.ts` |
| KU23.8 | Requests of an open link page in five quiet minutes | 0 | fake-clock test (S09), with a page that holds a computed field |
| KU23.9 | Going from one portal page to another | the last page stays on screen, never an empty content area: 0 blank frames in 20 changes | `e2e/portal/data.spec.ts` |
| K1, K2 | Isolation, permission matrix | 0 leaks, 100 % | `TUI23S-gate.mjs kpis TUI23S21` runs both with `--gate` and writes their rows |
| K6 | Client navigation and first load | p95 at most 150 ms, at most 350 kB | the same command, `pnpm kpi:k6 --gate` |

**Browser time.** `test:e2e` has 2,400 s and its last whole run here was stopped by that limit; `test:a11y` has 566 s and took 541 s. There is no room, and no limit is raised. So the track's browser tests are a suite of their own, `pnpm test:portal` (`playwright.portal.config.ts`, `e2e/portal/`), as the second-factor page's: its own stack, database and job on GitHub, which the gate `e2e` waits for. In the
acceptance list it is an extra of at most 350 s: 351 s are free under the cap of 16,200 s, and no other limit is touched. `test:e2e` never starts the portal app.

**Why the suite can be that fast** (planned from the seed step on, enforced by the gates). One scan takes 6 to 7 s (`test:a11y`: 541 s for 59 tests), so 28 states are about 190 s of work: two workers, by file, share it. A person signs in once in each worker and the state is used again; a test that needs a real sign-in, signs somebody out or changes their rights makes a customer
of its own (`newCustomer`), so that nobody meets the limits of fact 16, which are never changed for a test. What waits for a poll moves the page's clock (`page.clock`) instead of waiting 30 s. What switches the portal, publishes or gives roles does it in the second seeded company, `globex`, in the files of `e2e/portal/company/`, which run one after another beside the others.

**At 5,000 companies.** The app is static files and one page load asks `bootstrap`, `portal.me`, `portal.config` and the page's records; nothing works across companies, nothing runs in the background, the member app's pages pay nothing. Switched off for one company by the switch or the feature `portal`, for all by the plan and overrides, without a deployment.

## 7. Out of scope, and why

- **"Pay" on an invoice** (`docs/design/part-53.md`, line 1076). `invoicePayments.linkCreate` does not exist, and a member procedure could never be called from a portal: that host has no member API. It needs a portal procedure (`portal.invoices.pay` or the like, access `session`, judged by the portal user's own read of the invoice), which belongs to `TFIN10`, the track that builds payment by link, with a Fable review for money. The button is then an operation on the block or
  a block with the audience `portal` (QU23.19). `docs/DECISIONS.md` and the closing report say so to the chain.
- *Offers* and *Requests* themselves (`TSHO4`, `TSHO12`), uploads and public forms, a record's PDF through a link, passkeys, a portal user's own language, portal content in the CRM template (`docs/design/part-20.md` section 11, "Later").
- Values calculated while a customer types, and fields shown or hidden by a formula: the portal has no plans and the server computes stored records only. A form shows every field; a calculated one says "Calculated after saving".
- Other pages of the role editor (units, tags, named actions, the condition editor): `TUI02`.
- A link made from a record's own page, and the hosting project itself. **Until the owner has made the project `portal` (`docs/HUMAN_TODO.md`, "Portals", item 1) and it is deployed, the portal's screens reach nobody**: `apps/portal/vercel.json` keeps `main` from deploying itself and `ci.yml` has no step for it. This track adds none: a step for a project that is not there proves nothing. S20 names in that item what is needed, and S20 and S21 say it in their `Deploy:` line. The settings pages and the builder's part reach companies with the client's normal deployment.

## 8. Beside other tracks

- **TUI02** rewrites `RolesEditor.tsx` and brings `ReachPicker.tsx`, which already has the choice "portal user's record" and takes a flag `portal`. S15 keeps its own code in new files; whoever merges second keeps `ReachPicker` for the choices and this track's audience choice, missing permissions section and texts.
- **TUI01** owns the client's shell: this track changes no file of it. **TF14** adds languages: the portal keeps `initI18n`, one `locales` plug-in and `text(label, language)` as part 20 section 10 expects. **TUI09** owns the look of `detail` and `form`: S07 adds a value's display and no restyling.
- **ci.yml** and its reviewed copy: another track may add a job; both jobs stay.

## 9. Decided by default

1. The browser tests of the portal stand in `e2e/portal/`, also `builder-roles.spec.ts` and `a11y.spec.ts`, against the names in part 20 section 9.1: anything else would run in the two full suites.
2. The demonstration portal comes from `tools/seed/portal.mjs` on the workspaces `nordic` (portal on, two customers) and `globex` (portal off, for what tests change), each with a type "Ticket", portal roles and pages: run by `pnpm dev:stack` for the target `dev` and by the portal suite, never by `pnpm seed`, so no other suite sees it.
3. The token is sent by the link page's client only, not "whenever a token is held" (part 20, 4.7): otherwise a signed-in person's pages in the same tab would turn into link requests.
4. The portal's title is edited in English only, as part 20 section 10 says; TF14 adds the other languages.
5. `portal` is shown with a lock when a public plan holds it and the company lacks it; links and address are not, so that one thing does not show three locks.
6. The page "Public links" stands for every member with the feature, as `portalLinks.list` does; who can share nothing finds that said, with the reason.
7. The frame uses the bar at the top on a desktop whatever the design pack's layout is.
8. A code can be asked for again after 30 s on the page; the server's own limits stay the ones that count.
9. Requests of a link page are not repeated on a clock (QU23.23), because all viewers of a link share one allowance.
10. The files of a record are drawn for members as well: a block shows the same thing to both. So is the word in place of an id (QU23.16).
11. **The owner's open question 7** (`docs/design/part-59-screens-first-cut.md`, "What does a customer's own customer see first in the portal"): its default, "a welcome text and the pages the company shared", is met by the company's own home page for the portal, which begins with a block `text`. The demonstration company has one, `docs/HOWTO.md` and `docs/RUNBOOK.md` say how to make it, and nothing is written into the app: a sentence the company did not write would stand on its page.
12. The change of bootstrap stays in S01: two fields and one moved function, whose only reader is the root view of the same step.
13. The page behind a link says one sentence for "ended" and "closed for now" (QU23.22), because the server gives one answer for both on purpose.

## 10. Whole verify, and how the track session runs this plan

**Whole verify.** No agent of this plan runs or waits for a whole `pnpm verify`; each gate runs the step's own tests and `tools/verify.mjs --only typecheck`, `lint` and `check`. The rule that no step is reported without one whole green verify stays, and the track session keeps it on GitHub (board order 1031: a track's whole verify is the green run of GitHub on its own draft pull request, or one
local run):

- After S01 it opens a draft pull request. After each code step it pushes, and the run on that head is the step's whole verify; meanwhile it starts the next step. Small steps of one package may share a run: S06 with S07, S11 with S12, S15 with S16. S20 (documents) shares the last one.
- The run is read once, when it is finished. A red one is repaired before the next integrate step (S10, S17) begins, by the cause.
- One last run on the final head, after S21 and after main was merged, comes before the pull request leaves the draft.
- Each run is one line in `autobuild/reports/TUI23-verify.md`: steps, head, address of the run, result. That file is the session's; no agent writes it and no gate asks for it.

**Models.** `models` holds haiku, sonnet and opus, so `ab.mjs` can send nothing to Fable: not a retry, not a third review. `max_attempts` is 2, and the script's second attempt of a Sonnet step only raises the effort (`sonnet/high`). `COORDINATION.md` section 13 gives work that failed once to opus at high. So when `ab.mjs` prints attempt 2 of a step planned on Sonnet (S04, S06, S11, S13, S16, S20, S21), the session starts that agent
with `model: opus`, `effort: high` and the prompt as printed; the script checks neither. After a report "BLOCKED", `ab.mjs retry` already gives opus at high.

**The Fable review** (section 5). The session starts one agent on `fable` at `high` with `autobuild/steps/TUI23-fable-review.md` as its whole task, once S19 is through its gate; its must findings are repaired on opus, with a test each, and a fresh agent of the same model looks at the repairs. S20 may run meanwhile; S21 begins when no must finding is open. Above 70 % of the account's weekly Fable usage, or when the usage cannot be read, the review runs on opus at high instead, so that the merge
does not wait, and gets a row in `autobuild/FABLE_OWED.md`.

**Merges of main.** Main is merged right before S06 (pull request 232, TUI08, first in the lane, brings the client's first load to about 349.98 of 350 kB; when it is not in main by then, S06 is built on the main that is there and the later merge is measured anew), and before S09 the repaired T20D: the keeper took it out of the lane because a link's page ignores the view a block names since TUI05 is in main (board, message 1063). After each merge the session measures main alone (`pnpm bundle:report` on a checkout of it) and writes
`autobuild/steps/TUI23S-base.json`; the relief step's gate refuses a figure of another main.

## 11. Steps

| Step | What | Built | Reviewed |
| --- | --- | --- | --- |
| S01 | Portal app: ground, look, unavailable, retries, catalog; bootstrap's `design` and `mode`; its hosted build | opus high | opus high |
| S02 | What its build weighs and holds, as checks; the portal's list of blocks | opus high | opus high |
| S03 | A stack with the portal, the suite `test:portal`, its job on GitHub | opus high | opus high |
| S04 | The demonstration companies, and the helpers that sign in once | sonnet medium | opus high |
| S05 | Sign-in, session, profile | opus high | opus high |
| S06 | Room in the client's first load | sonnet medium | opus high |
| S07 | Files in the block `detail` | opus high | opus high |
| S08 | Pages, menu, records | opus high | opus high |
| S09 | The page behind a public link | opus high | opus high |
| S10 | Integrate the portal app: journeys, accessibility | opus high | opus high |
| S11 | `RecordPicker`: the reference field's search without a page around it | sonnet medium | opus high |
| S12 | Settings, Portal: values and the list of people | opus high | opus high |
| S13 | Settings, Portal: invite, change, actions; members page | sonnet medium | opus high |
| S14 | Settings, Portal address and Public links | opus high | opus high |
| S15 | Builder: a role for the portal | opus high | opus high |
| S16 | Builder: marks, notes, warnings | sonnet medium | opus high |
| S17 | Integrate the company's side: journeys and repairs | opus high | opus high |
| S18 | Accessibility, pictures, and the place in the acceptance list | opus high | opus high |
| S19 | Attack the whole track | opus high | opus high, then once Fable (section 10) |
| S20 | Documents | sonnet medium | opus high |
| S21 | Acceptance | sonnet medium | opus high |

Nothing here waits for another track, except S06 for the merge of main and S09 for the repaired T20D.
