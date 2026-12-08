# Runbook

For the owner of the hosted system. Each section says what the task is for, then gives the
exact steps. The hosting is Neon (PostgreSQL, Frankfurt) and Vercel. Nothing here is done by
the build itself: you run these steps yourself.

You practise most of them on your own computer with `pnpm rehearse:restore`. It seeds a
database, backs it up, restores the backup into a copy, compares the number of rows of every
table, then exports one customer (`acme`), deletes it and checks that another (`globex`) is
untouched. Run it before you depend on a backup.

Two kinds of database address are used below. The direct address (`DIRECT_URL`) connects
straight to the database. The pooled address goes through a pooler and has `-pooler` in its
host name. Day to day the apps use the pooled address; every command in this runbook that
changes the database structure uses the direct one.

## Restore a backup or a point in time

Use this when data was lost or damaged. You never overwrite the live database: you restore
into a new branch, look at it, and only then switch to it.

1. Open the Neon console, choose the project, then Branches. Choose Restore, or Create branch.
2. Pick "From a point in time" and give the date and time (UTC), a minute before the damage,
   or pick the last good backup. Name the branch `restore-YYYYMMDD`. Create it.
3. Copy the direct connection string of the new branch. Call it `RESTORE_URL`.
4. Check it. Run these and compare with what you expect (customers and users that should exist):

   ```
   psql "$RESTORE_URL" -c "select subdomain, status from platform.tenants order by 1"
   psql "$RESTORE_URL" -c "select count(*) from platform.tenants"
   ```

   For a stronger check, dump the branch and the live database and compare the row counts of
   every table, the way `pnpm rehearse:restore` does:

   ```
   pg_dump --format=custom --file restore.dump "$RESTORE_URL"
   ```
5. Switch to it. In Vercel, open each of the two projects, then Settings, then Environment
   Variables. Replace `PLATFORM_DATABASE_URL` and `TENANT_DATABASE_URL` (and every
   `TENANT_DATABASE_URL_<ID>`) with the pooled address of the new branch. Redeploy both projects.
6. Open the application and sign in to a customer. Keep the old branch for a week, then delete
   it in the console.

## Export one tenant

Use this when a customer asks for their data. In the staff application (the admin app), sign
in, open Tenants, choose the customer and choose Export. The browser downloads
`tenant-<subdomain>.tar.gz`: one file of lines per table, the uploaded files, and
`manifest.json` with the number of rows of each table. Open the manifest to confirm the counts.
The export is recorded in the staff audit log. Send the file by a safe channel and then delete
your copy.

## Delete one tenant

Deleting is final and only works on a closed tenant. First export the tenant (above) and keep
the archive. Then, in the staff application: open the tenant, choose Close, then Delete and type the
subdomain to confirm. All its rows, its files and its sign-in rows are removed; people who also
belong to other customers keep their accounts. Nothing is cancelled at Stripe: the delete answer
and the audit entry give the Stripe customer and subscription ids; cancel them by hand in the
Stripe dashboard. Practise on your computer with `pnpm rehearse:restore`.

When to delete: a customer who closed their account is deleted 30 days after closing
(`docs/REQUIREMENTS.md` section 9, B4). Nothing deletes
accounts by itself yet (planned in roadmap group S5), so once a week open the closed tenants
in Tenants (each tenant's overview shows the date it was closed), and export and delete each one
closed more than 30 days ago. Never delete a tenant only because it has not paid: non-payment restricts and then shuts
access but keeps the data (`docs/REQUIREMENTS.md` section 9).

## Run migrations and online steps

Migrations change the database structure. They need the direct, non-pooled database URL: a
pooler breaks the locks the migration takes, and `pnpm db:migrate` refuses a pooler host and
stops. Never put the pooled address here.

```
export MIGRATOR_PLATFORM_DATABASE_URL="<direct address, migrator role>"
export MIGRATOR_TENANT_DATABASE_URL="<direct address, migrator role>"
pnpm db:migrate
pnpm db:online
```

`pnpm db:migrate` is safe to run again: it applies only the files not yet applied. `pnpm
db:online` runs the online steps (work done tenant by tenant, such as filling a new column); it
can be stopped and run again, it continues where it stopped. Do the migration before you release
the build that needs it. Never run `pnpm seed` against the hosted database.

### The configuration storage steps (0400 and 0401)

`pnpm db:online` moves every tenant's configuration to rows (step `0400_config_object_rows`)
and then stores its own changes to template objects as changes (step `0401_config_overrides`).
Nothing a user sees changes. Each tenant is one transaction; a tenant that fails is left as it
was and named in the last lines of the output (`config rows: FAILED ...`, `config patches:
FAILED ...` or `SKIPPED ...`). Once its cause is repaired, run it for that tenant alone:

```
pnpm exec tsx tools/config/storage.ts --to-rows --tenant <id>
pnpm exec tsx tools/config/storage.ts --to-patches --tenant <id>
```

To confirm every tenant is done (both change nothing and exit 1 naming the tenants that are not):
`pnpm exec tsx tools/config/storage.ts --check rows` and `--check patches`. The way back for one
tenant is `rollback` to the version before the conversion, or `--to-documents [--tenant <id>]`.

Part 4's release, in this order (added by T04S26):

1. Run the migrations (above): `0400_config_objects.sql` and `0401_config_state_storage.sql` add
   two tables and one column and change no row.
2. Deploy the build of part 4 (next section). It reads and writes both forms, so every tenant
   keeps working while it is still in the old form.
3. Then run `pnpm db:online` with the same direct addresses. It runs
   `0400_config_object_rows` and then `0401_config_overrides`, one short transaction per tenant.
4. Read the last lines. `config rows: <n> tenant(s) moved to storage 2, <n> left alone, <n>
   failed` and `config patches: <n> tenant(s) converted, <n> left alone, <n> skipped, <n>
   failed` are the totals. Each tenant named on a `FAILED` or `SKIPPED` line keeps working in
   the old form: nothing of it was written. `SKIPPED` means it is still in storage 1 (move it
   with `--to-rows` first). `pnpm db:online` still ends with exit 0 and marks the step
   finished, so it does not retry them: do that by hand (item 5). A run that was stopped
   midway continues where it stopped when you start it again.
5. Move or convert one tenant afterwards, once the cause on its line is repaired:
   `pnpm exec tsx tools/config/storage.ts --to-rows --tenant <id>`, then
   `pnpm exec tsx tools/config/storage.ts --to-patches --tenant <id>`.
6. See where every tenant stands: `pnpm exec tsx tools/config/storage.ts --check rows` and
   `pnpm exec tsx tools/config/storage.ts --check patches`. Each changes nothing and prints
   one line: the tenants that are not done, with exit 1, or that every tenant is done, with
   exit 0.

The way back, for one tenant or all: `pnpm exec tsx tools/config/storage.ts --to-documents
[--tenant <id>]`. It brings the tenant back to storage 1 by writing one new version with the
full document; every override is written as a whole body. Older versions are not changed and
stay readable, so a later rollback still works. Run `--to-rows` and `--to-patches` to go
forward again. Every command needs the migrator's direct addresses, like `pnpm db:online`.

## Release a new build and require clients to refresh

1. Run the migrations first (above).
2. Deploy both Vercel projects from the commit you want. Each build gets an id such as
   `20261205T101500Z-ab12cd3`.
3. A release that older pages can still use needs nothing more: people get the new version at
   their next page load, and a prompt offers a refresh.
4. To force everyone onto the new build, set `MIN_CLIENT_BUILD` in the client project to the id
   of the new build and redeploy that project. Pages of an older build then get a "refresh
   required" answer and show a refresh prompt. Set it back to `0` to stop requiring anything.
5. Part 4 (track T04): its release sets `MIN_CLIENT_BUILD` to its own build id once, so every
   open page loads the build that knows the action `openModal` (one refresh prompt for
   everyone; `docs/HUMAN_TODO.md` item 5.T04-1).

## Extend a tenant's grace period

When a customer's payment failed, their workspace locks after the grace period (14 days by
default). To give more time: in the staff application open the tenant, then Overrides, and
either set the number of grace days or set "grace until" to a date. Save. The workspace
unlocks at once if the new date is in the future. The change is recorded in the audit log.

## When the scheduled job stops

The scheduled job calls `GET /api/internal/cron` on the client project every minute (the route
also accepts `POST`). Each call works through the outbox (it has no handlers yet: emails are
sent inside the request) and checks pending custom domains; once a day it also counts seats and
records for usage. Signs of a stop: usage numbers stop at an old date, and custom domains stay
pending after their DNS records are in place.

1. In Vercel, open the client project, then Settings, then Cron Jobs, and look at the last run
   and its log.
2. Check that `CRON_SECRET` is set in the project and that the job sends it.
3. Run it by hand once:

   ```
   curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://<your app host>/api/internal/cron
   ```

   The job continues where it stopped, so running it twice does no harm.
4. If the answer is an error, read the error report (next section) at the time of the call.

## Where the error reports are

Errors are sent to Sentry when `SENTRY_DSN` is set in the project (it is empty, and nothing is
sent, until you set it). Open the Sentry project to see them, with the request id. The same
request id is in the `x-request-id` header of the answer and in the Vercel logs: in Vercel open
the project, then Logs, and search for it. The staff audit log in the admin app shows who did
what.

## First deployment

Nothing is deployed by the build; this is what you do once. The long form with every variable is
in `docs/HUMAN_TODO.md` (entry S085) and `.env.example`.

1. Create two hosting projects from the repository: client (root `apps/client`) and admin (root
   `apps/admin`). Their `vercel.json` files set region `fra1`, the static build, one function for
   `/api/*`, and the cache rules; the client project also has the every-minute cron for
   `/api/internal/cron`, which Vercel calls with `Authorization: Bearer <CRON_SECRET>`.
2. Create the database project in Frankfurt with three roles: `erp_migrator`, `erp_client`,
   `erp_admin`. None is a superuser or has `BYPASSRLS`; `erp_client` and `erp_admin` own no table.
3. Migrations use the direct (non-pooled) URL of `erp_migrator`; `pnpm db:migrate` refuses a
   pooler host (`-pooler` in the name or `pgbouncer=true`) and stops. The two APIs use the pooled
   URLs of their own roles (`PLATFORM_DATABASE_URL`, `TENANT_DATABASE_URL`). Run the first
   migration before the first deploy.
4. Set the variables of each project, add the domain and the wildcard DNS record, deploy.
5. Check `https://app.<domain>/api/health` and `https://admin.<domain>/api/health`.

Both API entries check their database role when they start and the health route checks it again.
If the role is wrong the process exits with "refuses to start: unsafe database role (<reason>)"
and `/api/health` answers `503`. The reason says what to change:

- `superuser`: the role is a superuser. Use a plain role: `ALTER ROLE <role> NOSUPERUSER`, or use
  the right URL.
- `bypassrls`: the role skips row security. `ALTER ROLE <role> NOBYPASSRLS`.
- `owns-tenant-table`: the role owns a tenant table (or is a member of the owner). Migrate with
  `erp_migrator` only, and move the owner back: `ALTER TABLE <table> OWNER TO erp_migrator`.
- `platform-privilege` (client only): the client role holds privileges on platform tables.
  `REVOKE ALL ON ALL TABLES IN SCHEMA platform, staff FROM erp_client` and run `pnpm db:migrate`
  again; check that the client project uses the `erp_client` URL and not the admin one.

After the change, redeploy or call `/api/health` again; it answers `200` when the role is safe.

## Sign in as a customer's user (support sign-in)

Use this to see what a customer sees. In the staff application open Tenants, choose the
customer (it must be active), choose "Sign in as", pick the user and type the reason. Only the
owner and support staff roles may do this. The application opens a one-time link into the
customer's workspace. The link works once, the session lasts at most one hour, and a banner
shows all the time that a staff member is signed in. The reason, and both identities (staff and
customer user), are in the audit log with every change made during the session. Close the tab
or sign out to end it.

## Turn a feature on or off for one customer (feature overrides)

A feature is on for a customer when their plan has it, unless you override it. In the staff
application open the tenant, then Overrides. Each feature shows whether the plan has it, the
override (none, on, off) and the result with its source (plan, override on, override off). Limits
(seats, records and so on) show the plan value, the override and the value in force. Change an
override and save: it applies within a minute and is recorded in the audit log. Setting an
override back to "none" returns to the plan. The same page holds the grace-days override
(see "Extend a tenant's grace period").

## Upgrade a customer to a new template version, and roll it back

Templates are versioned in the staff application under Templates: edit a draft, publish it as a
new version. Customers do not move on their own. Open Upgrades, choose the customers and the
target version, and choose Plan: the change list shows, per customer, what would be added,
changed or removed, and any issue that refuses the upgrade for that customer (their own changes
that clash). Nothing is changed by a plan. Choose Apply to upgrade; each customer is applied on
its own, so one refusal does not stop the others. To undo, open Upgrades, choose the customer
and Rollback: the newest upgrade is undone by a new version holding the pins and document from
before, so history is kept. Rehearse with `pnpm rehearse:upgrade`.

## Export and delete a tenant from the admin app

The steps are in "Export one tenant" and "Delete one tenant" above; both are done in the staff
application under Tenants, need the permission to write tenants, and are recorded in the audit
log. Export before every delete.
