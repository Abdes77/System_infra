# Browser tests

Rules every test in `e2e/` follows. Run them with `pnpm test:e2e [files]`. `e2e/pwa/` runs only with `pnpm test:pwa`: it needs a production build (`pnpm preview:client`), so `pnpm test:e2e` skips it. `e2e/perf/` (K6 navigation speed) is the same: `pnpm test:perf`, or `pnpm kpi:k6` with the bundle size.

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
- Role changes are made on `sales2@acme.test` only; every other seeded user keeps its role.
- `signIn(page, email, host)` leaves the session in the browser; `call(page, host, 'me.get')`.
- Scripted AI answers (`e2e/ai.ts`): `scriptAnswers([{ match, steps }])` tells the running server what the
  AI answers to a question that contains `match`: one step per model turn, tool calls or the final text.
  `match` is a `unique()` text the test puts in its question; ids are read through the API first. Call
  `clearAnswers()` in `test.afterEach`. The suite never asks a live model.
- Workspace hosts look like `acme.ws.localhost:3000` (`tenantHost('acme')` in `e2e/helpers.ts`; the platform is `app.localhost:3000`, staff `localhost:3001`); the sign-in code arrives in the fake inbox.

| Tenant | Host | Users (role) |
| --- | --- | --- |
| acme (CRM, logo and colours) | `acme.ws.localhost:3000` | `admin@acme.test` (admin), `sales@acme.test` (sales), `viewer@acme.test` (viewer), `sales2@acme.test` (sales, for role changes) |
| globex (CRM) | `globex.ws.localhost:3000` | `admin@globex.test`, `sales@globex.test`, `viewer@globex.test` |
| gallery (CRM + `item`, 30 items, has `calendar.view`) | `gallery.ws.localhost:3000` | `admin@gallery.test` (admin), `member@gallery.test` (member) |
| fjord (CRM, has `ai.history`, `ai.actions`, `workflows.core` by override and the button workflow "Close the task" on tasks; for the AI chat, ten records per type) | `fjord.ws.localhost:3000` | `admin@fjord.test`, `sales@fjord.test`, `viewer@fjord.test` (changes nothing, does not see the amount of a deal) |
| acme and globex | both hosts | `multi@demo.test` (viewer in both) |

acme and globex have the features `builder.role_preview` ("View as" in the builder's preview), `builder.role_apps` (a home page, an order and blocks per role in the builder) and `builder.theme` (a theme the workspace edits: name, colours, logo and app icon) by override; no plan has them.

Ten records per record type in acme and globex. The gallery has one page per file in
`e2e/fixtures/gallery/`; see the README there.
