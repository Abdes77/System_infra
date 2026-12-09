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
The online step `0100_launch_tenant_domain_hosts` needs both `APP_DOMAIN` and `TENANT_DOMAIN` set in the operator's shell (`export APP_DOMAIN=<the app domain>` and `export TENANT_DOMAIN=<the workspace domain>`, the values the hosts have): on a hosted database it stops with `TENANT_DOMAIN is not set` and stays not done until they are.
A run of that step that was stopped must be finished with the `TENANT_DOMAIN` it began with; with another value it stops with `an earlier run began with TENANT_DOMAIN=<value>` and stays not done. If the first value was wrong, start the step over as the migrator role, then run `pnpm db:online` with the right value: `delete from meta.online_steps where id = '0100_launch_tenant_domain_hosts';` and `select platform_api.job_cursor_set('online:meta:0100_launch_tenant_domain_hosts', '');`. The same two statements make a finished step run again (a step that finished with a wrong value is marked done). Rows it added under the wrong domain stay in `platform.tenant_domains`; each belongs to its own tenant, remove them by hand.

On a database where an earlier build ran the former example step, `pnpm db:online` prints one
line such as `online: 1 recorded step(s) without a file, left as they are: 0001_example`. That
step's file is gone on purpose; its row in `meta.online_steps` is left as it is. Nothing is to
be done.

## Release a new build and require clients to refresh

   A push to `main` is released by the CI job `deploy`, never by Vercel itself (`git.deploymentEnabled.main`
   is false in both `vercel.json` files). The order is verify, then e2e, then migrate, then
   deploy: `deploy` needs all three, shares a concurrency group with `migrate` (two pushes never
   interleave a migration and a deployment), refuses to run when the migration did not run, and
   deploys the tested commit to both Vercel projects with the Vercel command line. It is skipped
   while the Vercel secrets are missing. CI runs no online steps: after a release that adds one,
   Claude Code runs `pnpm db:online`.

1. Run the migrations first (above); CI does this before `deploy`.
2. Deploy both Vercel projects from the commit you want. Each build gets an id such as
   `20261205T101500Z-ab12cd3`.
3. A release that older pages can still use needs nothing more: people get the new version at
   their next page load, and a prompt offers a refresh.
4. To force everyone onto the new build, set `MIN_CLIENT_BUILD` in the client project to the id
   of the new build and redeploy that project. Pages of an older build then get a "refresh
   required" answer and show a refresh prompt. Set it back to `0` to stop requiring anything.
5. (from T01A) The release order is always: verify, then e2e, then migrate, then deploy (the
   CI job `deploy` waits for the other three). After a release that adds an online step (a new
   file under `packages/db/online/`), run `pnpm db:online` against the hosted database ("Run
   migrations and online steps"); CI never runs it.

## Extend a tenant's grace period

When a customer's payment failed, their workspace locks after the grace period (14 days by
default). To give more time: in the staff application open the tenant, then Overrides, and
either set the number of grace days or set "grace until" to a date. Save. The workspace
unlocks at once if the new date is in the future. The change is recorded in the audit log.

(from T01A) A workspace that has not paid goes through two dates: from the end of the grace period
(day 14 by default) it is read-only (everyone can open, search and export, nothing can be
changed, a banner names the person responsible for payment), and from day 30 by default it is shut
except the payment page. On the same Overrides page, "Shut after (days)" (`shutDays`, days counted
from the failed payment; below the grace days the workspace shuts when the grace ends) or "Fixed
shut date" (`shutUntil`; clear it to go back to the days) move the shut date; extending the grace period moves both dates.
The page shows the stage and both dates.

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
(from T01A) The customer sees it too: before the session starts, a row is written in the
tenant's own staff-access list (your display name, the user, start and latest end; never your
email or the reason), the tenant's admins (members who may manage members) are emailed, and they
see the entry on the page "Staff sign-ins" (`/settings/staff-access`, linked from the members
page). If that row cannot be written, no session starts.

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
