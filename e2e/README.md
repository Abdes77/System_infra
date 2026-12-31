# Browser tests

Rules every test in `e2e/` follows. Run them with `pnpm test:e2e [files]`. `e2e/pwa/` runs only with `pnpm test:pwa`: it needs a production build (`pnpm preview:client`), so `pnpm test:e2e` skips it. `e2e/perf/` (K6 navigation speed) is the same: `pnpm test:perf`, or `pnpm kpi:k6` with the bundle size. `e2e/second-factor/` runs only with `pnpm test:second-factor`: its stack has the authenticator deployed (`SIGNIN_METHODS`) and globex requires a second factor, which would send every other test on globex to that page. Its tests make a member of their own each (`newMember` in `e2e/second-factor/people.ts`): an authenticator, once set up, stays.

`e2e/portal/` runs only with `pnpm test:portal` (`playwright.portal.config.ts`, on GitHub the job `portal`): the portal a company opens to its own customers, on `<company>.portal.localhost:3002`. Its stack is the only one of the browser suites that starts the portal app (`node tools/dev/stack.mjs --target e2e --portal`), and `pnpm test:e2e` and `pnpm test:a11y` run none of its files.

- Two files run at the same time, each in a browser of its own, against one server and one database; the tests of a file run one after another. A test that fails only beside another one has found a fault: repair that, never run it again until it passes.
- A file directly in `e2e/portal/` (project `customers`) reads and writes records and changes no setting, role or configuration of a company. What switches a portal, publishes, invites or gives roles does it on `globex`, in a file of `e2e/portal/company/` (project `company`); those files never meet, one runs after the other, and each leaves the company as it found it.
- The demonstration portal (`tools/seed/portal.mjs`, made by the suite's configuration after the reset; `portalSeed` has its ids by company and key). `nordic` has its portal on: `anna@alpha.test` and `bo@beta.test` (role `x_customer`, two customer companies with their quotes and tickets; Anna's ticket has a clean, a waiting and a blocked file) and `nils@none.test` (no role, no record). `globex` has the same layer and one customer company, its portal off and nobody invited: what switches, publishes, invites or gives roles does it there and leaves the portal as it found it.
- Signing in, within the server's limits on codes (5 for a person and hour, 3 of them from one network; 30 from one network for a company), which no test changes: `portalSession(browser, 'anna' | 'bo' | 'nils')` gives a signed-in context, signed in once in each worker and kept in `.tmp/portal-run` for the run; the caller closes it, and no test signs it out or changes the person. A test that signs in on the page, signs out, or changes rights, state or address takes a person of its own, `newCustomer(company, { email?, roles?, roleIds?, record? })`. `portalSignIn(page, email)` signs in through the origin of the portal the page is on; it counts the codes of the run and fails before the third of a person and the 26th of a company. A test that presses "Send code" on the page calls `askingForCode(company, email)` first: it counts the same way, and what it answers reads the code. `expiredLink({ company, id })` writes a link to a quote that ended an hour ago and gives its token. `passTime(page, ms)` passes a poll on the page's clock (`page.clock.install()` before the first `goto`); never wait 30 s.
- `e2e/portal/helpers.ts`: `portalHost('globex')`; `portalCall(page, 'globex', 'portal.me')` calls a procedure of the portal's API with the cookies of the page; `noIds(page)` fails when an id is drawn; `noRawKeys(page)` fails when the page shows a catalog key in place of a text, so call it once what the page should say is there; `watch(page)`, called before the first `goto`, collects every address, referer and console line of the test, all its tabs included; `refusal(429, 'RATE_LIMITED', data)` is an answer for `route.fulfill` as the server writes it. `listenToTexts(page)`, called before the first `goto`, gives the list of texts the app asks its catalog for and does not find, and is what `speak(page, 'ar-XB')` needs to change the language, also of a page without a language switch; `tabTo(page, locator)` goes on with the Tab key until the element has the focus.
- A new state of a portal screen gets its line in `e2e/portal/a11y.spec.ts` (`state(page, name, there)`: both languages, 390 px, texts, pictures).
- The portal's API keeps the switch of a portal and a company's payment stage for up to 30 s, which no test changes: `serverSays('globex', 'open')` waits for it, `switchPortal(office, on)` switches. `company/gone.spec.ts` waits once for each state and `company/manage.spec.ts` for the switch off and on. A new test that needs such a change belongs into one of them, so that it waits no second time; what needs no answer of the portal's API (the settings, the builder) stands before the wait. While such a wait goes on, the clock of an open portal page stands still (`page.clock.pauseAt`), or the page asks in the middle of it and stands at the sign-in page.

Pictures: `pnpm test:pictures` draws the screens a person looks at, beside the owner's mock-ups (`autobuild/designs/vanyre/mockups/`), and is no part of `pnpm test:e2e`. It runs `e2e/pictures/*.shots.ts` with `playwright.pictures.config.ts` (its own servers and fresh database, one worker, twice the pixels) and writes PNG files to `.tmp/pictures/<track>/`, which is never committed. A track adds one file, `e2e/pictures/<track>.shots.ts`, with the parts of `e2e/pictures/pictures.ts`: `pictureFolder('<TRACK>')`, `picture(page, folder, '<nn>-<state>', 'desktop' | 'phone')` and `drawMockups`. A state that needs a plan or a number is made by answering the request in the browser (`page.route`) with the server's answer plus that part. For one track alone: `pnpm test:pictures <track>`.

- Each run starts from a fresh `erp_e2e` (dropped, migrated and seeded), with its own servers.
- A test never relies on rows a previous test changed; any test can run on its own. GitHub runs the
  files in three parts, each on a fresh database (`tools/e2e/shard.mjs`): a file that needs one
  of another part fails there; one that needs a file of its own part fails only when a new file moves
  the borders, so read the rule above, do not trust the run.
- A test that creates or changes data uses `unique()` names, and for signups `unique()` subdomains.
- Requests from Node use `api(host, path)`; `*.localhost` only resolves in the browser. It
  sends the `Host` header through `node:http` (Node's `fetch` drops it); bodies are strings.
- `apiSignIn(email, host)` signs a user in from Node and returns `call(procedure, input)`:
  "another user" changing data while the browser watches (`live-data.spec.ts`).
- Data on screen refreshes every 30 s; wait for another user's change with a 35 s timeout,
  never with a reload.
- A keyboard drag on the board: wait for each announcement (`getByRole('status')`) before the
  next key; the drag library listens for arrow keys only from the task after the lift.
- A save that the page then edits again (the builder's draft): wait for the save's answer and for the page to show it before the next edit, never a pause (track TFX1).
- A test that writes to acme as a customer takes it out again with `e2e/channel-cleanup.ts` (channels, leads, conversations, messages, facts), in a hook and from Node: a test that ran out of time has no page left.
- Role changes are made on `sales2@acme.test` only; every other seeded user keeps its role.
- Tests of roles, access, the network list and the audit log, also with units, run on `nordic`, which has the keys already; the pages of the organisation alone on `basic`; never with `withPlan` (it waits for the 30 s plan cache). A member's roles and units are cached for 30 s from their first request: set roles and units before the member's first request (before that member signs in), and nothing has to be waited for. Put back what a test changed.
- `scan` and `scanBoth` (`a11y/scan.ts`) wait until the page has come to rest (at least half a second, and as long as a sign of loading is there; a page that loads for ever fails the test); `scanState` of a journey leaves the half second out, so it only follows an `expect` of the content it scans. A request on its way shows no sign: after a click a test first waits for the content it means to scan, never for a time.
- Journeys through the money and data settings share `journey.ts`: `adminOfGallery(browser)` (one kept sign-in,
  made anew when it is missing or refused), `scanState(page, label)` (a scan once the animations are over)
  and `ensureCompany(page)` (a company with a country).
- A camera: `const camera = await pretendCamera(page, codePicture('SN-0001', 'code_128'))` of `camera.ts`,
  before `page.goto`. From then on `getUserMedia` gives a stream drawn from that picture, ten times a second, with no
  start option of the browser and no permission. After the page has loaded: `camera.show(picture)` shows another one,
  `camera.refuse()` is a person who says no, `camera.takeAway()` pulls the camera out, `camera.isOn()` says whether a stream is
  open. A new load begins again with the first picture. `emptyPicture()` has no code: begin with it when the test looks at the
  open dialog, for a code closes it within a second. `codePicture` refuses a format the reader does not read and a text too long
  for the picture; what it gives is a PNG file, also good for `setFiles`. A page whose Permissions-Policy closes the camera is
  refused (`NotAllowedError`), as on the host. The browser's own way to a camera is not in it: `code-reader.spec.ts` goes that
  way, with the device Chromium pretends and the headers of `apps/client/vercel.json`. A real camera is in neither.
- `signIn(page, email, host)` leaves the session in the browser; `call(page, host, 'me.get')`.
- Scripted AI answers (`e2e/ai.ts`): `scriptAnswers([{ match, steps }])` tells the running server what the
  AI answers to a question that contains `match`: one step per model turn, tool calls or the final text.
  `match` is a `unique()` text the test puts in its question; ids are read through the API first. Call
  `clearAnswers()` in `test.afterEach`. The suite never asks a live model.
- Workspace hosts look like `acme.ws.localhost:3000` (`tenantHost('acme')` in `e2e/helpers.ts`; the platform is `app.localhost:3000`, staff `localhost:3001`); the sign-in code arrives in the fake inbox.

| Tenant | Host | Users (role) |
| --- | --- | --- |
| acme (CRM, logo and colours; has `inbox.core`, `inbox.test`, `inbox.widget`, `inbox.ai.reply`, `knowledge.core`, `schedule.core` and `calendar.view`, with made-up leads and two coming meetings: `tools/seed/inbox-demo.mjs`) | `acme.ws.localhost:3000` | `admin@acme.test` (admin), `sales@acme.test` (sales), `viewer@acme.test` (viewer), `sales2@acme.test` (sales, for role changes); all but the administrator have a made-up name (`PEOPLE` in `tools/seed/index.mjs`), no other user has one |
| globex (CRM) | `globex.ws.localhost:3000` | `admin@globex.test`, `sales@globex.test`, `viewer@globex.test` |
| fjord (CRM, has `ai.history`, `ai.actions`, `workflows.core` by override and the button workflow "Close the task" on tasks; for the AI chat, ten records per type) | `fjord.ws.localhost:3000` | `admin@fjord.test`, `sales@fjord.test`, `viewer@fjord.test` (changes nothing, does not see the amount of a deal) |
| nordic (CRM, has `org.units`, `access.rules`, `access.explain`, `signin.network`, `audit.log`, `builder.role_preview`) | `nordic.ws.localhost:3000` | `admin@nordic.test` (admin), `sales@nordic.test` (sales), `viewer@nordic.test` (viewer), `branch@nordic.test` (sales) |
| basic (CRM, plan `basic`) | `basic.ws.localhost:3000` | `admin@basic.test`, `sales@basic.test`, `viewer@basic.test` |
| gallery (CRM + `item`, 30 items, has the features of `GALLERY_FEATURES` in `tools/seed/gallery.mjs`: `calendar.view`, `settings.module`, `design.packs`, `money.*`, data sources, scheduled imports, the http connector, `records.csv`, `email.domains`) | `gallery.ws.localhost:3000` | `admin@gallery.test` (admin), `member@gallery.test` (member) |
| acme and globex | both hosts | `multi@demo.test` (viewer in both) |

acme and globex have the features `builder.role_preview` ("View as" in the builder's preview), `builder.role_apps` (a home page, an order and blocks per role in the builder) and `builder.theme` (a theme the workspace edits: name, colours, logo and app icon) by override; no plan has them. globex alone also has `views.core` (saved views), `records.formulas` (calculated fields) and `ai.builder` (the builder's AI help) by override, so acme shows every screen without them; no plan has them either.

acme has the inbox, the website chat, the knowledge base and the calendar (the seven keys of its row above) by override, not `knowledge.crawl`; its inbox is bound by the seed. A page of another site is made as `website-chat.spec.ts` does it, its route removed before the page calls the API (while a route is active, Playwright answers every CORS preflight itself).

basic is on a plan of its own, `basic`, with exactly `builder`, `core` and `org.units`: not public, so no sign-up and no workspace is offered it, and no override. The staff form "Create tenant" does offer it, and starts on it (the first plan by key): a test that creates a tenant there chooses its plan. The plan is there because the server keeps a workspace's plan for up to 30 s: a test that moves a workspace to another plan (`withPlan` in `e2e/plan.ts`) waits for that twice, there and back, up to a minute. A test that needs a workspace without a feature, or with `org.units`, signs in on basic instead, and first expects `me.get` to list exactly the three features, so a change of the plan or an override turns it red. `expectBasicPlan` of `e2e/plan.ts` asks for that. `settings.module` and `design.packs` are on in the gallery by override for the same reason: `navigation.spec.ts` and `design-pickers.spec.ts` need them on and put back the values they set, never the features. Never change basic's plan, features or overrides in a test, and add no feature to its plan. `withPlan` is for a test that needs the change itself or another set of features.

gallery has the features `assistant.voice` and `settings.module` (the page Voice with its switch, `a11y/voice.spec.ts`) by override from `tools/e2e/reset.mjs`, not from the seed; no plan has them. globex has `assistant.screens` and `assistant.share` (sharing a screen, `a11y/shared-screens.spec.ts`) the same way.

Ten records per record type in acme, globex, nordic and basic; acme's leads, conversations, messages and
bookings are those of its inbox demo only. The gallery has one page per file in
`e2e/fixtures/gallery/`; see the README there.

`picture(page, name)` of `e2e/flow-picture.ts` is for pictures inside a flow: it fails when the open page scrolls sideways at 390 by 844 and puts the viewport back; with `PICTURES_DIR` set it also writes `<name>-desktop.jpg` (1440 by 900) and `<name>-phone.jpg` (390 by 844) of the visible page. It does not replace the command `test:pictures` that track TUI01 brings.
