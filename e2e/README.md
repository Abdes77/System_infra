# Browser tests

Rules every test in `e2e/` follows. Run them with `pnpm test:e2e [files]`. `e2e/pwa/` runs only with `pnpm test:pwa`: it needs a production build (`pnpm preview:client`), so `pnpm test:e2e` skips it. `e2e/perf/` (K6 navigation speed) is the same: `pnpm test:perf`, or `pnpm kpi:k6` with the bundle size. `e2e/second-factor/` runs only with `pnpm test:second-factor`: its stack has the authenticator deployed (`SIGNIN_METHODS`) and globex requires a second factor, which would send every other test on globex to that page. Its tests make a member of their own each (`newMember` in `e2e/second-factor/people.ts`): an authenticator, once set up, stays.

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
| acme (CRM, logo and colours; has `inbox.core`, `inbox.test`, `inbox.widget`, `inbox.ai.reply`, `knowledge.core`, `schedule.core` and `calendar.view`, with made-up leads and two coming meetings: `tools/seed/inbox-demo.mjs`) | `acme.ws.localhost:3000` | `admin@acme.test` (admin), `sales@acme.test` (sales), `viewer@acme.test` (viewer), `sales2@acme.test` (sales, for role changes); all but the administrator have a made-up name (`PEOPLE` in `tools/seed/index.mjs`), no other user but two of flows has one |
| globex (CRM) | `globex.ws.localhost:3000` | `admin@globex.test`, `sales@globex.test`, `viewer@globex.test` |
| fjord (CRM, has `ai.history`, `ai.actions`, `workflows.core` by override and the button workflow "Close the task" on tasks; for the AI chat, ten records per type) | `fjord.ws.localhost:3000` | `admin@fjord.test`, `sales@fjord.test`, `viewer@fjord.test` (changes nothing, does not see the amount of a deal) |
| nordic (CRM, has `org.units`, `access.rules`, `access.explain`, `signin.network`, `audit.log`, `builder.role_preview`) | `nordic.ws.localhost:3000` | `admin@nordic.test` (admin), `sales@nordic.test` (sales), `viewer@nordic.test` (viewer), `branch@nordic.test` (sales) |
| basic (CRM, plan `basic`) | `basic.ws.localhost:3000` | `admin@basic.test`, `sales@basic.test`, `viewer@basic.test` |
| flows (CRM; its `workflows.*` keys come from `tools/e2e/reset.mjs`) | `flows.ws.localhost:3000` | `admin@flows.test`, `sales@flows.test` (Tomas Berg), `viewer@flows.test` (Ines Falk): a person is found by name only |
| gallery (CRM + `item`, 30 items, has the features of `GALLERY_FEATURES` in `tools/seed/gallery.mjs`: `calendar.view`, `settings.module`, `design.packs`, `money.*`, data sources, scheduled imports, the http connector, `records.csv`, `email.domains`) | `gallery.ws.localhost:3000` | `admin@gallery.test` (admin), `member@gallery.test` (member) |
| acme and globex | both hosts | `multi@demo.test` (viewer in both) |

acme and globex have the features `builder.role_preview` ("View as" in the builder's preview), `builder.role_apps` (a home page, an order and blocks per role in the builder) and `builder.theme` (a theme the workspace edits: name, colours, logo and app icon) by override; no plan has them. globex alone also has `views.core` (saved views), `records.formulas` (calculated fields) and `ai.builder` (the builder's AI help) by override, so acme shows every screen without them; no plan has them either.

acme has the inbox, the website chat, the knowledge base and the calendar (the seven keys of its row above) by override, not `knowledge.crawl`; its inbox is bound by the seed. A page of another site is made as `website-chat.spec.ts` does it, its route removed before the page calls the API (while a route is active, Playwright answers every CORS preflight itself).

basic is on a plan of its own, `basic`, with exactly `builder`, `core` and `org.units`: not public, so no sign-up and no workspace is offered it, and no override. The staff form "Create tenant" does offer it, and starts on it (the first plan by key): a test that creates a tenant there chooses its plan. The plan is there because the server keeps a workspace's plan for up to 30 s: a test that moves a workspace to another plan (`withPlan` in `e2e/plan.ts`) waits for that twice, there and back, up to a minute. A test that needs a workspace without a feature, or with `org.units`, signs in on basic instead, and first expects `me.get` to list exactly the three features, so a change of the plan or an override turns it red. `expectBasicPlan` of `e2e/plan.ts` asks for that. `settings.module` and `design.packs` are on in the gallery by override for the same reason: `navigation.spec.ts` and `design-pickers.spec.ts` need them on and put back the values they set, never the features. Never change basic's plan, features or overrides in a test, and add no feature to its plan. `withPlan` is for a test that needs the change itself or another set of features.

gallery has the features `assistant.voice` and `settings.module` (the page Voice with its switch, `a11y/voice.spec.ts`) by override from `tools/e2e/reset.mjs`, not from the seed; no plan has them. globex has `assistant.screens` and `assistant.share` (sharing a screen, `a11y/shared-screens.spec.ts`) the same way.

flows is the workspace of the workflow tests only (`workflows.spec.ts`, `a11y/workflows.spec.ts`, with the shared parts in `workflows.ts`): a published workflow starts by what other tests change, and a limit counts the ones that are on, so no other test uses it. `tools/e2e/reset.mjs` gives it `workflows.core`, `.schedule`, `.incoming`, `.approvals`, `.connectors`, `.ai`, `connectors.core` and `connectors.http` by override before any server runs, so nothing waits for the 30 s a changed feature takes; the seed gives it none, because no plan, seed or template holds a `workflows.*` key. Both files expect `me.get` to list them first. Each test there begins by discarding an open draft and ends, also after a failure, by discarding its draft, removing the addresses of its own workflows, rolling back to the version it found and cancelling their open runs, which drops the approvals they wait for; names come from `unique()`, a trigger has a condition on such a name, and a count is compared with the count at the start, never with a fixed number.

What runs there is run by the worker of the stack: `runOf`, `approvalOf` and `byWorker` of `workflows.ts` ask until it has done its part and write how long that took into the report of the run (annotations of type `worker`). On a fresh stack the first wait takes up to 18 s, because the worker first works off what the seed left it; so a test puts what needs no run before it. The secret of an address stands in no message, report or picture: read it with `readSecret`, compare only yes or no (`pageHolds`), use no `expect` on the page while its dialog is open (a failed one writes the fields of the page into `error-context.md`), and call `forgetSecret` first in the `afterEach`. A scan of that dialog gives the browser dots in place of the secret, because a finding quotes the markup.

Ten records per record type in acme, globex, nordic and basic; acme's leads, conversations, messages and
bookings are those of its inbox demo only. The gallery has one page per file in
`e2e/fixtures/gallery/`; see the README there.

`picture(page, name)` of `e2e/flow-picture.ts` is for pictures inside a flow: it fails when the open page scrolls sideways at 390 by 844 and puts the viewport back; with `PICTURES_DIR` set it also writes `<name>-desktop.jpg` (1440 by 900) and `<name>-phone.jpg` (390 by 844) of the visible page. It does not replace the command `test:pictures` that track TUI01 brings.
