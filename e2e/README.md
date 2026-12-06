# Browser tests

Rules every test in `e2e/` follows. Run them with `pnpm test:e2e [files]`.

- Each run starts from a fresh `erp_e2e` (dropped, migrated and seeded), with its own servers.
- A test never relies on rows a previous test changed; any test can run on its own.
- A test that creates or changes data uses `unique()` names, and for signups `unique()` subdomains.
- Requests from Node use `api(host, path)`; `*.localhost` only resolves in the browser.
- Role changes are made on `sales2@acme.test` only; every other seeded user keeps its role.
- `signIn(page, email, host)` leaves the session in the browser; `call(page, host, 'me.get')`.
- Hosts look like `acme.localhost:3000`; the sign-in code arrives in the fake inbox.

| Tenant | Host | Users (role) |
| --- | --- | --- |
| acme (CRM, logo and colours) | `acme.localhost:3000` | `admin@acme.test` (admin), `sales@acme.test` (sales), `viewer@acme.test` (viewer), `sales2@acme.test` (sales, for role changes) |
| globex (CRM) | `globex.localhost:3000` | `admin@globex.test`, `sales@globex.test`, `viewer@globex.test` |
| gallery (CRM + `item`, 30 items) | `gallery.localhost:3000` | `admin@gallery.test` (admin), `member@gallery.test` (member) |
| acme and globex | both hosts | `multi@demo.test` (viewer in both) |

Ten records per record type in acme and globex. The gallery has one page per file in
`e2e/fixtures/gallery/`; see the README there.
