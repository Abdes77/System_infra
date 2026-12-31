STATUS: DONE

# TUI23: the independent review of sign-in, link and roles

Model: fable, effort high, by an agent that did not see the work. Read at commit `080a5d3677`, against the merge base `833fdb67bb`. Nothing was repaired, committed or pushed; the tree is as it was, but for this file.

**0 MUST, 4 SHOULD.** Nothing found lets a stranger read a record, a customer read another customer's, or a customer get a member's right. The four findings are about what stays behind on a device that several people use, and about two admins at once. Three of them were proved by a run (texts under "Proofs"), the first by reading the code and its own test.

No frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**`: no line in the diff). No copied file, no new row needed in `THIRD_PARTY.md`.

## Findings

### 1. SHOULD: a sign-out is refused to a page of an older build, and the session lives on

- Where: `apps/portal/src/signin-api.ts:21` (every call of `post` carries `x-build-id`) and `:77` (`endSession`). The test that fixes the behaviour: `apps/portal/test/session.test.tsx:299`.
- What happens: the server's build check stands before every route. Once the least build is raised, a page that was open before answers a press on "Sign out" with `REFRESH_REQUIRED`: the session is not ended and the cookie stays. The page says "This device may still be signed in" and "A new version is there", and "Sign out again" is refused the same way until the page is loaded anew. The page is honest, and the tab itself lets nobody in.
- Against whom: a customer on a device others use presses "Sign out", sees the sign-in page and leaves. Whoever opens the portal in a new tab of that browser is signed in as them, for up to the session's hours, or the days of "Stay signed in". This is the accepted risk "A sign-out without an answer", but here it does not need a failing network: it happens to every open tab after such a release.
- Smallest repair: `endSession` sends no `x-build-id` (the build check lets a request without it pass; the body and the answer of a sign-out never changed). The test at `session.test.tsx:299` then states the opposite: an old build signs out.
- One thing beside it is not of this track; it was reported privately.
- On the accepted risk itself: see "The accepted risks" below.

### 2. SHOULD: the tab that opens a file gets a copy of the link's token

- Where: `packages/runtime/src/data/files.ts:56` (`window.open('', '_blank')`, then `:58` and `followIn`, `packages/blocks/src/files-model.ts:64`).
- What happens: a tab opened by a script without `noopener` starts with a copy of the opener's `sessionStorage`. On the page behind a link that copy holds `erp.portal.link`. The tab then goes to the file's address, which is another site, so nothing reads it there; but the copy stays with the tab. Proved in Chromium (proof B): after the link's tab is closed, the file's tab opens the link again at `/l`, with no token in the address.
- Against whom: somebody reads a shared record on a device others use, downloads its file, closes the link's tab and leaves the file's tab open. The next person goes to `/l` in that tab (the browser's history offers it) and sees the record until the link ends. `QU23.21` ("in no other storage", "stays in the tab") and the residual risk "The token lives in its tab" do not hold for that tab.
- Smallest repair: in `open`, right after the tab is there, empty the new tab's own storage: `try { tab.sessionStorage.clear(); } catch {}`. It is the copy, not the opener's: proof B shows the first tab keeps its token and the file's tab has none. A browser test beside `e2e/portal/links.spec.ts` can state it.

### 3. SHOULD: after a conflict, a save gives back a role another admin took

- Where: `apps/client/src/views/settings/portal/person-form.ts:42` to `:52` (`rebase`; line 48 takes the roles as a whole), sent by `changeOf` at `:89`.
- What happens: admin A opens a customer who holds "Client" and ticks "Board member". Meanwhile admin B takes "Client" away. A's save is a conflict; the form keeps A's whole set of roles, and the next save sends both: "Client" is back. The drawer does say that somebody else changed the customer and shows "Stored now: …" under the roles, so it is not silent; but A never touched "Client".
- Against whom: nobody attacks with it. A customer keeps a role that an admin has just taken from them, by the next press of a colleague.
- Why it is here: `docs/THREAT_MODEL.md` PB-15 names this as controlled ("sends only what differs"), and its proof, `apps/client/test/portal-people.test.tsx:684`, covers only the case in which A changed no role.
- Smallest repair: in `rebase`, merge the roles one by one: the stored set, plus what A ticked since the opening, minus what A unticked. Proof A is the test, written as it should hold; it fails now.

### 4. SHOULD (small): one more spelling of `/l` leaves the token in the address

- Where: `apps/portal/src/link-token.ts:11` and `:74`.
- What happens: `/%4c#<token>` is the letter `L` written as a code. The pattern knows `l`, `L` and `%6c`, not `%4c`; the router decodes it, draws the page of a link ("Open the link you were sent again") and writes the address as `/L#<token>`, so the token stays in the address and in the history, and a reload then opens the link. Proved (proof C).
- Against whom: nobody gains. Such an address is only written by somebody who has the token already. It is named because PB-3 claims "each spelling the router takes for the page" and the repair of TUI23S19 added spellings one by one.
- Smallest repair: judge the decoded path (`decodeURIComponent` in a `try`, then `/^\/+l\/*$/i`), so that no list of spellings is needed; add `/%4c` and `/%4C` to the two tables of spellings in the tests.

## The five answers

### 1. Can the token, a link's address or a file's address leave its page? Can anything run or send before the token left the address?

No, with the two exceptions of findings 2 and 4.

- **Before anything else.** `apps/portal/src/main.tsx:1` imports `link-token.ts` first; it imports nothing and takes the fragment out at once (`link-token.ts:71` to `:83`, `replaceState` at `:76`). Its listeners for `popstate` and `hashchange` are added before the router's (`:87`). In the built app the order holds too: `apps/portal/test/link-built.test.ts:18` walks the chunks as a browser runs them. A fragment is never part of a request or a referer, so the files the page loads before its script cannot carry it.
- **One key, one header, one origin.** `link-token.ts:7` and `:35` to `:44` (removed before it is written; memory when the storage refuses). Sent only as `x-portal-link` to the page's own origin: `apps/portal/src/api.ts:202` to `:206`, by the client of `apps/portal/src/link-session.ts:78`. Hosting allows no other origin to be called (`apps/portal/vercel.json:28`, `connect-src 'self'`) and sends no referer (`:40`).
- **Not in an address:** the page stays `/l`; record and page are held in React state (`apps/portal/src/link-page.tsx:78`), and the runtime may only go to the same page (`:64`, `:83`).
- **Not in an error, a log or a cache key:** the errors of `link-session.ts` are fixed sentences (`:120`, `:189`); the keys of its query client are the runtime's own (`:171`), with the link's id as the user, never the token. `packages/runtime/src/data/cache.ts` (diff): the change is the switch `poll: false` (`:176`); no key changed.
- **The address of a file** is asked at the press, handed to the new tab and kept nowhere (`packages/runtime/src/data/files.ts:54` to `:66`); the tab is cut from the opener and follows a link with `noreferrer` (`packages/blocks/src/files-model.ts:64`). `Files.tsx` draws name and size only. The address then stands in that tab's address bar for the 60 seconds it works, as it must.
- **The address of a new link** in the member app lives in the drawer's state alone (`apps/client/src/views/settings/portal-links/LinkDrawer.tsx:67`, `:69`); the mutation answers nothing, so no cache holds it.
- **Another tab:** finding 2. **Another spelling:** finding 4.
- Not decidable from here: what a browser keeps by itself. The first address a browser is given (`/l#<token>`) may stand in its own history list, in a synced history or before an extension, before any script runs. `replaceState` changes the entry of the tab; whether the browser's list forgets the first address differs by browser. That is the price of a secret in a fragment and no fault of this code; it belongs among the residual risks of PB-3.

### 2. Can anything lead a person to another site, or show them another person's data?

No.

- **`next`:** a list of what is allowed, checked when written and when followed: `apps/portal/src/next.ts:11` to `:21`, `apps/portal/src/router.tsx:35`, `apps/portal/src/views/signin.tsx:143`, `apps/portal/src/views/signed-in.tsx:17`.
- **`#email=`:** one word with an `@`, drawn as text, out of the address at once: `signin.tsx:41`, `:48`, `:94`. A stranger can still fill in an address of their own choice; a code goes only to that address and the challenge stays in the page that asked. Accepted, rightly.
- **A page's action** opens a page by its id (`packages/runtime/src/actions.ts:95`); on a link's page only the same page (`link-page.tsx:64`).
- **A sign-out without an answer:** nothing is asked while it is not known (`apps/portal/src/session.ts:60`), everything is emptied first (`:190` to `:202`, `:140`). The same tab lets nobody in, also by reload and back button (`:27`, `:33`, `signed-in.tsx:17`). A new tab does: accepted risk, and finding 1.
- **Reload, back button:** a page from the browser's memory is hidden and loaded anew (`session.ts:224`).
- **A second tab:** told at once (`session.ts:159` to `:182`); without the channel, with the next poll, and then everything of the one before goes in the same tick (`:119` to `:131`). The message holds one word.
- **An answer that comes late:** `apps/portal/src/api.ts:138` to `:147` and `:208` to `:219`; an emptied query drops what still arrives. A link's late answer cannot set the state of the next link (`link-session.ts`, the checks after each wait, and `:194`).
- **A link over a session and the reverse:** the link's client never uses the session's signal or events (`api.ts:184`, `:210`), a tab that never asked who is there drops nothing (`session.ts:176`), and a path other than `/l` is a new page load.
- Seen and of no weight: a navigation that a page of the first person began could, if its read hung for the whole time of the next sign-in, move the next person to the address the first one chose. The page is then drawn with the second person's rights; only an id would be in the address.

### 3. Does a screen promise a right the server does not judge, send more than was changed, or widen a role or its audience without saying so? Can a member get a portal role, or a customer a member's permission?

No, with the exception of finding 3.

- **Promises:** what a link shows comes from the server's own answer (`LinkDrawer.tsx:449`); the sentences of the roles editor are advice beside the choice (`packages/builder/src/roles-editor/portal.tsx:193`), and each matches the contract (`docs/contracts/permissions.md` §1.5, §4.2, read for "their own record" and "records they made themselves").
- **More than was changed:** a person's save sends only the fields that differ (`person-form.ts:89`); the portal's values are sent whole because the procedure takes the whole, with the version (`apps/client/src/views/settings/portal/values-form.ts:109`). Finding 3 is the one case.
- **Wider without saying so:** every choice of an action writes exactly its rule, and a choice without its field or condition allows nothing (`packages/builder/src/roles-editor/portal-model.ts:75`, `:98`). An edit keeps tag rules, named actions and links (`model.ts:66`). Going from "condition with links" to "linked" drops the condition; that is a choice on screen, not a silent one.
- **Audience:** written only when chosen, the default is members (`RolesEditor.tsx:147`, `:165`, `model.ts:245`); every later edit carries the body on (`RolesEditor.tsx:210`); a copy keeps it (`copy.ts:80`). No control changes it.
- **A member with a portal role:** the picker offers member roles only (`apps/client/src/views/settings/members.tsx:123`); an old row's portal role is dropped at the next save (`:361`). **A customer with a member's permission:** the drawer offers portal roles only and never sends another id (`PersonDrawer.tsx:152`, `:164`, `person-form.ts:100`); a portal role shows no permission to tick, only "Take it away" (`portal.tsx:106`). The server refuses each of these again.

### 4. Does the build, the catalog, the bootstrap or a refusal tell an outsider anything?

Nothing about members, about whether an address or a link exists. A little about the platform, of no use to anybody.

- **Build:** ends at a module of the staff, the builder, the server or the member app, and at a block that is not the portal's (`apps/portal/vite.config.ts:45`, `:74` to `:101`); no source map, no member's sentence, no feature's description (`apps/portal/test/built-texts.test.ts:117`).
- **Catalog:** cut to a list (`apps/portal/catalog.ts:7` to `:57`).
- **Bootstrap:** name, title, logo's address, colours, pack, mode, remember, locked (`packages/server/src/portal/routes/index.ts:66` to `:77`); the page takes of it only what has the right form (`api.ts:282`).
- **Refusals:** every address is told "If … may sign in here"; a link that does not open says one sentence for every reason (`link-session.ts:51`, `:198`), and "ended on" only with an end this tab was told before. A member's id or name is never drawn (`packages/blocks/src/fields/FieldValue.tsx:62`, `:33`).
- What it does tell: the keys of features the page runtime asks for stand in its code (for instance `packages/runtime/src/data/RuntimeDataProvider.tsx:1594`), and a few sentences of the catalog speak of a "workspace" and its "plan" (`workflows.startErrors`). That names what the platform can do, not what this company has. `index.html` says `noindex` and the title "Portal".

### 5. Where a rule of the server was changed: is it the smallest change, and does its case fail without it?

No rule was changed. `packages/permissions` and `packages/config/src` have no line in the diff. In `packages/server/src`: `design-choice.ts` is the old code of `design.ts` moved, without a change of what it answers; `portal/routes/index.ts:66`, `:73`, `:74` add the two presentation values to bootstrap, read by the rule the member host already uses (the company's own pack only with `design.packs`); `procedures/portal-{settings,links,domains}.ts` each add one entry of Settings, with the feature and the right the page itself asks. The cases: `packages/server/test/portal/app.test.ts` (with and without the feature, with a stored choice that must not count), `packages/server/test/shell/entries.test.ts`.

## The accepted risks

Read: `docs/THREAT_MODEL.md`, "The portal in the browser". Five of the six can stay as they are.

- **"A sign-out without an answer" should not stay as it is written.** It is accepted as a matter of a failing network. One cause is of the app's own making (finding 1). Beyond the repair of finding 1 the whole risk can be made small with one marker in `localStorage` that holds nothing of a person: set when a sign-out is asked, taken away when the server said that the session ended or somebody signed in. A page loaded anew with the marker starts as `/signin?left=1` does. Then also a new tab asks for nobody. This is a proposal, not a finding.
- **"The token lives in its tab"** is not true for a tab opened for a file (finding 2).
- PB-3 should name the browser's own history (answer 1).

## Proofs

Each was written, run once and taken out again.

**A. Finding 3** (`apps/client/test/zz-proof-rebase.test.ts`, `pnpm test <file>`: fails, the save holds `r-client` too):

```ts
import { expect, it } from 'vitest';
import {
  changeOf,
  type PersonValues,
  rebase,
} from '../src/views/settings/portal/person-form';

const person = (roleIds: string[]): PersonValues => ({
  email: 'anna@customer.test',
  name: 'Anna',
  typeId: '',
  recordId: null,
  roleIds,
});

it('gives back a role another admin took, when the first admin ticked another one', () => {
  const was = person(['r-client']); // as the drawer opened
  const typed = person(['r-client', 'r-board']); // the first admin ticks "Board member"
  const stored = person([]); // meanwhile the second admin took "Client" away
  const after = rebase(typed, was, stored); // the form after the conflict
  // What the next "Save" sends: "Client" is in it again.
  expect(changeOf(after, stored, () => false)).toEqual({ roleIds: ['r-board'] });
});
```

**B. Finding 2** (a script with the installed Chromium, no server; it printed `{"token":"SECRET"}`, and with `tab.sessionStorage.clear()` after `tab.opener = null` it printed `null` while the first tab kept its token):

```js
import { createRequire } from 'node:module';
const require = createRequire(`${process.cwd()}/e2e/x.js`);
const { chromium } = require('@playwright/test');
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const context = await browser.newContext();
const answer = (body) => (route) => route.fulfill({ contentType: 'text/html', body });
await context.route('http://portal.test/**', answer('<!doctype html><body>portal</body>'));
await context.route('http://files.test/**', answer('<!doctype html><body>file</body>'));
const page = await context.newPage();
await page.goto('http://portal.test/l');
await page.evaluate(() => sessionStorage.setItem('erp.portal.link', '{"token":"SECRET"}'));
const [tab] = await Promise.all([
  page.waitForEvent('popup'),
  page.evaluate(() => {
    // As `createRecordFiles.open` and `followIn` do it.
    const tab = window.open('', '_blank');
    tab.opener = null;
    const link = tab.document.createElement('a');
    link.href = 'http://files.test/file.pdf';
    link.rel = 'noopener noreferrer';
    tab.document.body.append(link);
    link.click();
  }),
]);
await tab.waitForURL('http://files.test/**');
await page.close();
await tab.goto('http://portal.test/l');
console.log(await tab.evaluate(() => sessionStorage.getItem('erp.portal.link')));
await browser.close();
```

**C. Finding 4** (a copy of `apps/portal/test/attacks.test.tsx` with two more rows in the table of "a fragment that is a token and more", run with `-t "a fragment that is a token and more"`: both fail, the address is `http://localhost:3000/L#<token>`):

```ts
    `/%4c#${TOKEN_A}`,
    `/%4C#${TOKEN_A}&more`,
```

## Not looked at

- No suite, no build and no browser suite was run, as the brief says. The three runs above are all.
- Browsers other than Chromium: proof B was run there only. That a tab opened by a script starts with a copy of the session storage is the standard's rule, so it is expected in the others; it was not tried.
- The server's rules themselves (`packages/server/src/portal/**` beyond the diff, `packages/permissions`), as the brief says. Of them only what finding 1 needs was read, and two clauses of `docs/contracts/permissions.md` for answer 3.
- Whether the member app's own sign-out has the class of finding 1: not read.
- Of the listed files, read in part only: `apps/client/src/views/settings/portal/People.tsx` (the first 110 lines), `Values.tsx` (the first 120 lines; its pure part `values-form.ts` whole), `domain-page.tsx` (the first 95 lines; it is the workspace's page made general).
- Not in the brief's list and not read: `apps/portal/server/**`, `portal-links/RevokeLink.tsx` and the list of links, the settings' `texts.ts` files, the changes to the form, board and picker blocks (`packages/blocks/src/blocks/{form,board}`, `fields/{FieldInput,RecordPicker,UserPicker}.tsx`), and the code moved inside the runtime (`data/print/access.ts`, `data/timeline/writes.ts`). The last is a move of member features; a changed behaviour there would not show in what was read.
- Of the tests, read whole: `e2e/portal/attacks.spec.ts`, `apps/portal/test/link-built.test.ts`, the parts of `attacks.test.tsx`, `built-texts.test.ts`, `build.test.ts`, `link-token.test.ts`, `session.test.tsx` and `portal-people.test.tsx` that belong to a doubt. They drive the real modules and assert what is on the page; none was found to assert nothing.
- Two admins changing one role in the builder at the same time, and a draft of an older revision: not attacked (TUI23S19 says the same).
