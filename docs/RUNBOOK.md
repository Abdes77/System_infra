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

   Then ask which workspaces were deleted since that moment, with the variables of the admin project's
   ops store set (`OPS_S3_BUCKET`, `OPS_S3_REGION` and its keys):

   ```
   pnpm deletions:check --url "$RESTORE_URL"
   ```

   Each one it names is in the restored copy again, with its people and its data. See "After a
   restore: deleted workspaces that stand again" and do its step 2 before you switch.

   Then end the public links of the portal in the branch, before it serves anybody: "Public links after
   a restore of a whole database".

   Then forget again the website visitors who refused since that moment: "Website visitors after a
   restore of a whole database".
5. Switch to it. In Vercel, open each of the two projects, then Settings, then Environment
   Variables. Replace `PLATFORM_DATABASE_URL` and `TENANT_DATABASE_URL` (and every
   `TENANT_DATABASE_URL_<ID>`) with the pooled address of the new branch. Redeploy both projects.
   A portal project has the same variables: change them there too and redeploy it, never before
   the links are ended.
6. Open the application and sign in to a customer. Keep the old branch for a week, then delete
   it in the console.

**When a tenant database alone was put back,** and the platform database was not: a website made after that moment is missing in it, while its address still stands in the platform database, and the daily job `sites.clean` takes a free address (`kind` `subdomain`) without a website for one that was never used. So look before step 5, with the moment in place of `<moment>`: `psql "$PLATFORM_DATABASE_URL" -c "select tenant_id, site_id, kind, hostname from platform.site_domains where requested_at > '<moment>' order by requested_at"` (the address of the admin project), and for each row in the restored database, as `erp_migrator`: `psql "$RESTORE_URL" -c "set app.tenant_id = '<tenant_id>'" -c "select id from tenant.sites where id = '<site_id>'"` (without the first statement no row is ever shown). No row: the website is gone. Its free address is given to no other company, for it stays held. Once the job has taken it back, which the first query then shows (within about a day after the switch), tell the company to make the website again under the same name: it gets the address again. Made earlier it gets another ending. A domain of its own (`kind` `custom`) is not given back by the job.

If any plan or tenant has had `ai.overage`: switch the client project's cron off before step 5 and
follow "After a restore of the platform database" under "Billed AI use beyond the allowance" before
switching it on again, or AI use is lost or billed twice.
"Cron off" means every caller of the client project's `/api/internal/cron`: the Vercel cron, or with
`CRON_MODE=external` the external monitor.

## Export one tenant

Use this when a customer asks for their data. In the staff application (the admin app), sign
in, open Tenants, choose the customer and choose Export. The browser downloads
`tenant-<subdomain>.tar.gz`: one file of lines per table, the uploaded files, and
`manifest.json` with the number of rows of each table. Open the manifest to confirm the counts.
The export is recorded in the staff audit log. Send the file by a safe channel and then delete
your copy.
Since T11FS07 the export runs in the background: the button waits until the file is ready (a
large tenant takes some minutes, at most ten) and then downloads it. The archive has format 2: the
lines of a table are split into `tenant/<table>/00001.jsonl`, `00002.jsonl`, … of at most 10,000
rows each, and `manifest.json` also counts the entries of each table and names what was left out
(secrets, token hashes, notes and ids of staff). The file stays in the ops
store for 7 days and is then removed; export again after that.

## Delete one tenant

Deleting is final and only works on a closed tenant. First export the tenant (above) and keep
the archive. Then, in the staff application: open the tenant, choose Close, then Delete and type the
subdomain to confirm. All its rows, its files and its sign-in rows are removed; people who also
belong to other customers keep their accounts. The deletion first cancels the tenant's Stripe
subscriptions; nothing has to be cancelled by hand. What it needs, how it goes on and what to do
when it fails: "Delete a tenant (track T11F)" below. Practise on your computer with
`pnpm rehearse:restore`.

When to delete: not before the tenant's own day. Read it each time: `lifecycle.retention { tenantId }`
answers it as `deleteAt`. For a customer it is at least 90 days after the closing or after the last day he
paid for, whichever is later; for a trial that never paid, at least 30 days after its closing. The deletion by
hand does not check the day, so you do. No `deleteAt`: somebody can still use the tenant, or it owes; do not
delete it. Closing sets its subscription to end with the paid period ("Close a tenant: what happens to its payment"
below); while one still runs at Stripe the day moves on with each period. A workspace that is only shut because its
subscription ended is not in the list of closed tenants: "A workspace whose subscription ended" below has the list and the steps.
Staff delete by hand: no tenant is deleted by itself now, see
"Automatic deletion of closed tenants, and how to hold it" below. Before you delete, ask the customer about invoices and other
documents the law makes them keep. The invoices posted in the app's own invoices are kept in the
storage for retained files ("Posted documents of a deleted tenant" below), and you are asked to
confirm their number. Invoices the customer keeps as records of a type of its own are deleted.
Never delete a tenant only because it has not paid: non-payment restricts and then shuts
access but keeps the data (`docs/REQUIREMENTS.md` section 9).

## Open a closed tenant again

A closed tenant can be opened again until its data is deleted (`docs/OPEN_QUESTIONS.md`, C59P-3). Closing removes
nothing, so its members find everything as it was, and a session that has not run out goes on.
Only prepaid advertising money goes its own way: read "After reopening, look at the advertising money" in
"Before you reopen a tenant" below.

1. In the staff application open the tenant (Tenants, state "Closed"), tab Overview, and choose **Open tenant
   again**. It needs the right to close one (`tenants.write`, the owner role).
2. Type a reason. For a trial nobody paid for, also say until when the trial runs: the old one is over, and without
   a new end the workspace would stay shut. After that day it can be read for the days of its billing policy
   (30), then it closes again.
3. It reaches the members within 30 seconds. An overdue payment still counts: such a workspace opens read-only or
   shut, as before (tab Billing). One whose subscription has ended opens only for the days that are still paid for or
   that staff gave it; after them it stays shut until the customer subscribes again: tell him so first.
4. Read what the page says about the subscription. Closing had set it to end with the paid period; opening takes that
   back. "Goes on": the customer is charged again from the next period. "Still ends": the customer had cancelled it
   before, and that stays. "Over": the period ran out while it was closed, so a new plan must be bought. "Stripe did not
   answer": it is tried again every hour ("An opened workspace whose subscription still ends" below).

## Close a tenant: what happens to its payment

**Close tenant** (tab Overview) first asks Stripe to end each subscription of the workspace with the period that is
paid, and closes the workspace only when Stripe has done it. Nothing more is charged and nothing is paid back; a
refund is made by hand in Stripe. An invoice that is owed stays owed, and Stripe goes on trying to collect it: void
it in Stripe when it is to be forgiven. An open payment page is expired. The staff audit log names the subscriptions
(`tenants.close`: `subscriptionsEnding`, `subscriptionsLeft`). When it is refused, nothing is closed:

| The page says | Reason | Do |
| --- | --- | --- |
| Stripe did not answer | `stripe_no_answer` | Try again in some minutes. Stays it so, look at Stripe's status and at `STRIPE_SECRET_KEY` of the staff application |
| Stripe will not end the subscription | `stripe_refused` | Open the subscription it names in Stripe and end it there (one with a schedule: release the schedule first), then close the tenant again |
| Stripe knows neither the subscription nor its customer | `stripe_not_found` | See below the table |
| Its subscription changed | `subscription_changed` | Close it again |

`stripe_not_found` comes from a wrong key or from a row that was made with another one (in test mode, say). First check that
the staff application has the right `STRIPE_SECRET_KEY`, of the right mode. When it has, search for the subscription's id in the
Stripe dashboard, in live **and** in test mode. Only when it is in neither, or only in test mode, does it charge nobody: then end
its row by hand, as the database owner, note it in the operations log, and close the tenant again:

```sql
update auth.subscription set status = 'canceled', ended_at = now()
 where stripe_subscription_id = '<sub_…>' and reference_id = '<tenant id>';
```

### A closed workspace is still charged

The alert `billing_closed_charged` (critical, looked at every five minutes) names a closed workspace with a subscription
that goes on: it was closed before the release that ends subscriptions at the closing, or by an old server beside
it, or somebody took the subscription up again in Stripe, or it is an `unpaid` one that Stripe would not set to end (it
charges nothing until its debt is paid). Where a closing had asked for the end, the hourly part `closingEnds` sets it again by
itself; an alert older than two hours needs a person.

Since TUI26S04b the hourly part also sets the end of one that was closed before closings did so. So the steps below are
only for an alert that is older than two hours.

1. In Stripe open the customer (search for the address of the person responsible for payment, or list the ids with the
   query below) and cancel the subscription **at the end of the period**. Not at once: the customer has paid for it.
2. If the customer was charged after the closing, decide on a refund and make it by hand in Stripe.
3. The alert closes by itself within five minutes after Stripe's event has arrived.

```sql
select s.reference_id as tenant_id, s.stripe_customer_id, s.stripe_subscription_id, s.status, s.period_end
  from auth.subscription s join platform.tenants t on t.id = s.reference_id
 where t.status = 'closed' and s.status in ('active', 'trialing', 'past_due', 'unpaid')
   and not coalesce(s.cancel_at_period_end, false)
   and not (s.status = 'unpaid' and s.cancel_at is not null);
```

An end set by hand in Stripe is not taken back when the workspace is opened again: do that in Stripe too.

### An opened workspace whose subscription still ends

The alert `billing_end_left` (warning, hourly) names an open workspace whose subscription still has, after two hours,
the end that a closing set: Stripe did not answer when it was opened, or a closing stopped half-way. The hourly part
`closingEnds` of the lifecycle tick goes on trying. If the alert stays, look at Stripe's status and the log line
`closing: an end is not taken back`; then in Stripe choose "Don't cancel" on the subscription and remove the key
`closing_end` from its metadata. The alert closes after the next hourly look. The metadata key says that the end is
that of a closing; an end without it is never taken back.

**What happens to its deletion.** A closed tenant is deleted by itself ("Automatic deletion of closed tenants, and how to
hold it" below). One that nobody paid for has this long, with the standard settings:

| When | What |
| --- | --- |
| the trial ends | it can only be read, for the days of its billing policy (30) |
| 30 days later | it closes |
| 23 days after closing | its deletion is planned, and the person responsible for payment gets an email that names the day |
| 30 days after closing, and never sooner than 7 days after that email | its data is deleted |

So 60 days after the end of the trial at the earliest. A customer's tenant is kept longer: at least 90 days after the
closing or its last paid day, whichever is later (`deleteAt` of `lifecycle.retention`). Later still when
staff gave it more days (`lifecycle.setRetention`) or stopped the deletion (`lifecycle.cancel`). Without the storage
`OPS_S3_BUCKET` nothing is planned, mailed or deleted.

Opening the tenant ends a deletion that is planned, also one that staff asked for, and one that runs but has removed
nothing yet. `lifecycle.operations { tenantId }` shows it as `cancelled` with `not_closed`. After a later closing the days
count anew, with a new email. **Nobody writes to the customer that the day no longer holds: when an email went out, tell
him.** It did when that list shows a deletion with the `reason` `automatic` that ended so, unless its `progress` says
`notice: no_billing_user` (or it was planned within the hour and its email could not be sent yet). What stays as it is: the days staff set for this tenant, and an export
under way.

It is refused when somebody else opened or closed the tenant since the page was read; while its data is being
restored; and once a deletion has begun to remove data, also when that failed half-way: then only the deletion can go
on, by itself or with **Delete** (a restore brings the rows back but not the files, so it does not make such a tenant open
again). If a deletion was running when staff opened the tenant, or an earlier one had failed, its subscriptions may be cancelled
already. The tab Billing says so ("Subscription over", "Ended on") once Stripe's event has arrived. Look at the
customer in Stripe when you are not sure.

- A restore of a closed tenant does not go on by itself, because the job workers skip closed tenants. While it waits,
  neither opening nor deleting works. Finish it with `pnpm tenant:restore resume`, or end it with `cancel` (see the
  section on restoring one tenant).
- A deletion is known by its row in `platform.tenant_operations` (migration `1130`). One that failed on an older version
  left no row, and none in the staff audit log. Before you open a tenant that was closed before that migration, export it
  and look into `manifest.json`. Its data is gone already, and it can only be deleted, when nearly every count whose name
  begins with `tenant.` is 0, or when `objects` (the uploaded files in the archive) is 0 although `tenant.file_objects`
  counts some.
- Never open a tenant by hand in the database: a deletion that has looked at it for the last time would go on ("A tenant
  reopened while it is being deleted" below). The button and `tenants.reopen` keep that from happening.

"Extend the trial" and "Change the rules" do not open a closed tenant (the first is refused; the second is stored
and opens nothing).

What passed the tenant by while it was closed does not come back by itself: messages and webhooks from outside were
refused (the sender may repeat them), an access to a mailbox, calendar or channel may have run out at the provider
(the customer connects it again). An online step that ran in that time skipped the tenant, and `pnpm db:online` does
not repeat a finished step: before you open a tenant that was closed during a release, look in this runbook how each
step of that release is repaired for one tenant. The events that waited are sent again; when the server's log says
`tenants.reopen_events_failed`, run `pnpm jobs:rebuild --tenant <id>`, and once more with `--staff` for the
events of the staff jobs (only the second when the line says role `admin`, only the first when it says `client`).
With code `WRONG_REGION` another region serves the workspace: run it with the variables of that region's project
("With more than one region" under the rebuild of the queue).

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
can be stopped and run again, it continues where it stopped. `online: the connection that held the
lock of this run was lost` means the same: run it again. Do the migration before you release
the build that needs it. Never run `pnpm seed` against the hosted database.
With a standby (`STANDBY_URLS` set) run `pnpm standby:migrate` instead: `pnpm db:migrate` refuses then ("Set up the standby"). `pnpm db:parts` on the primary is safe while a standby copies (the next sync makes the parts there), and the standby needs nothing more for them.
A new column with `default now()`, `gen_random_uuid()` or an identity on a table with rows gets other values on each side and nothing copies them; `pnpm check:migrations` refuses it, and `pnpm standby:init --rebuild` makes a pair equal again. The migration adds the column without a default and then sets the default; the existing rows of a platform table are filled by an `update` between the two, those of a tenant table by an online step on the primary, because an `update` in a migration reaches no row there and gives no error (`docs/HOWTO.md`, "Add a migration").
The online step `0100_launch_tenant_domain_hosts` needs both `APP_DOMAIN` and `TENANT_DOMAIN` set in the operator's shell (`export APP_DOMAIN=<the app domain>` and `export TENANT_DOMAIN=<the workspace domain>`, the values the hosts have): on a hosted database it stops with `TENANT_DOMAIN is not set` and stays not done until they are.
A run of that step that was stopped must be finished with the `TENANT_DOMAIN` it began with; with another value it stops with `an earlier run began with TENANT_DOMAIN=<value>` and stays not done. If the first value was wrong, start the step over as the migrator role, then run `pnpm db:online` with the right value: `delete from meta.online_steps where id = '0100_launch_tenant_domain_hosts';` and `select platform_api.job_cursor_set('online:meta:0100_launch_tenant_domain_hosts', '');`. The same two statements make a finished step run again (a step that finished with a wrong value is marked done). Rows it added under the wrong domain stay in `platform.tenant_domains`; each belongs to its own tenant, remove them by hand.
Since track TS6B: from the first database that only the registry knows, set `DATABASE_SECRET_KEYS` beside the two addresses. Without it a step that visits every database (`0250_records_split`, `1150_logs_switch`) starts nothing and names each database it cannot reach, and a step that goes tenant by tenant ends with an error once it meets a tenant of such a database. The step stays not done: set the variable and run the command again.

If `platform/0646_limits_zero.sql` stops with `cannot call jsonb_each on a non-object`, an old server
stored the limits of a trial offer as text after `0646_limits_text.sql` had run (a save that was open at
that moment). Run that one file again by hand as the migrator role (`psql "$MIGRATOR_PLATFORM_DATABASE_URL"
-1 -f packages/db/migrations/platform/0646_limits_text.sql`; it is safe to repeat), then `pnpm db:migrate`
again. If the file itself stops with `limits that are no JSON object, to be set by hand first`, it names
the rows: nobody can know what was meant there, set them to the right object and run it again.

On a database where an earlier build ran the former example step, `pnpm db:online` prints one
line such as `online: 1 recorded step(s) without a file, left as they are: 0001_example`. That
step's file is gone on purpose; its row in `meta.online_steps` is left as it is. Nothing is to
be done.

Two migrations of track T11B build an index with `create index concurrently`, so they run outside
a transaction: `1100_fleet_tenants_created_idx.sql` (index `tenants_created_idx`) and
`1101_fleet_tenants_name_idx.sql` (index `tenants_name_idx`), both on `platform.tenants`. If one
of them fails (the connection drops, or a lock timeout stops it), PostgreSQL leaves an invalid
index of that name and the migration is not recorded, so `pnpm db:migrate` tries it again and the
rerun fails on the existing name. Recover: `drop index concurrently platform.tenants_created_idx;`
(or `platform.tenants_name_idx`), then `pnpm db:migrate` again. Until both exist the staff tenant
list still works, only slower.

The two files of T11B still need this recovery by hand, because they are written without `if not exists`.
Since track T09F `pnpm db:migrate` mends an index that a file writes with `create index concurrently if
not exists` (such as `0952_imports_schedule_idx.sql`) by itself: it drops an invalid index of that name
and builds it again, and it fails, instead of recording the file, when it cannot
(`packages/db/src/migrate.ts`).

`3112_tenants_region_idx.sql` of track TS7B builds the index `tenants_region_status_idx` on
`platform.tenants` the same way. After a cut connection or a lock timeout every later
`pnpm db:migrate` fails on that name. Recover with the same two commands:
`drop index concurrently platform.tenants_region_status_idx;`, then `pnpm db:migrate` again. Until
it exists the sweep of a region's tenants (`platform_api.sweep_region_tenants`) still works, only
slower.

Migration `0931_webhook_deliveries_due.sql` of track T09E (the index `webhook_deliveries_due_idx` on
`tenant.webhook_deliveries`) is written that way too: after a failure run `pnpm db:migrate` again. Until
the index exists webhooks are sent as usual; only the daily job `webhooks.cleanup` is slower.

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

## Switch the record index off, and fill it

The record index (`tenant.record_index`, `docs/ARCHITECTURE.md` section 6) makes large filtered,
sorted lists fast. It never changes what a list returns, so it can be switched off at any time.

**Switch it off.** Set `RECORD_INDEX=off` in the environment of the client project and of the
admin project (both build a record store), then restart or redeploy the projects so the
variable is read; no release of code and no migration is needed. People notice only that large
lists are slower (a list of a type with millions of records can take over half a second); the
results are the same. Writes still keep the index up to date, so nothing is lost. Switch it on
again by removing the variable (or setting it to anything but `off`) in both projects.

**How a field gets filled.** A field of type number, date, date-time, choice, relation or user
that a type flags `indexed` gets a state row and is filled in the background; it is used by lists
only once it is `ready`. At the first release, run `pnpm db:online` after `pnpm db:migrate`: the
online step `0101_launch_record_index_fill` fills every tenant and can be stopped and run again,
it continues at the saved cursor. For a field flagged later, the scheduled job `record-index-fill`
does it: once a day it gives each flagged field a state row, and every minute it fills for at
most 5 seconds per tenant (and at most a third of the call's time), starting no sooner than 60
seconds after the state row was made. The fill can be stopped at any moment (a stopped job, a
stopped `pnpm db:online`) and continues where it stopped.

**See progress.** In the tenant database:

```
select type_id, field_id, ready, fill_after, created_at, ready_at
  from tenant.record_index_fields where tenant_id = '<tenant id>';
```

`ready` is false while the field is being filled; `fill_after` is the id of the last record
visited and moves up on every page; `ready_at` is set when the field is done. A field that stays
not ready and whose `fill_after` does not move: check that the scheduled job runs (the section
"When the scheduled job stops") and that the row is older than 60 seconds.

Since track T02B the scheduled job `record-index-fill` is gone: the fill is the queue job `records.index.fill`, started by every publish of the configuration and once an hour as a safety net (it runs 5 seconds at a time, waits 60 seconds after a field was flagged, and is described under "A large list cannot be loaded (QUERY_LIMIT)"). `pnpm db:online` still fills at the first release.

## Release a new build and require clients to refresh

   A push to `main` is released by the CI job `deploy`, never by Vercel itself (`git.deploymentEnabled.main`
   is false in both `vercel.json` files). The order is verify, then e2e, then migrate, then
   deploy: `deploy` needs all three, shares a concurrency group with `migrate` (two pushes never
   interleave a migration and a deployment), refuses to run when the migration did not run, and
   deploys the tested commit to both Vercel projects with the Vercel command line. An older commit
   never replaces a newer one that is live, however late its run comes or how often it is repeated:
   the job is then green, and the run's page shows the notice `a newer commit was noted as released
   before it` ("Roll a release back" is the way to do it on purpose). As a **warning** it adds that the
   release of the newer commit did not end well: then that one may not be live either, so run its job
   `deploy` again. It is skipped
   while the Vercel secrets are missing. CI runs no online steps: after a release that adds one,
   Claude Code runs `pnpm db:online`.
   Before it builds the first app, `deploy` asks `pnpm db:versions --gate` once more (track TS6B). When a
   database is `behind`, `changed` or `unreachable`, the step "Every database still has this build's migrations"
   is red and names it, and nothing was deployed or noted: usually it was opened after job `migrate` had looked.
   Repair it, then run the jobs `migrate` and `deploy` of that run again.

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
6. Part 4 (track T04): its release sets `MIN_CLIENT_BUILD` to its own build id once, so every
   open page loads the build that knows the action `openModal` (one refresh prompt for
   everyone; `docs/HUMAN_TODO.md` item 5.T04-1).
7. After a release, run `pnpm contract:export` on main and commit the three files
   (`contracts/<date>-<build id>.json`, `-admin.json`, `-public.json`). `pnpm check:contract` keeps
   public procedures for 365 days from that export.
8. (track T11F) **A condition of the next hosted release:** `OPS_S3_BUCKET` exists before this
   release, else staff exports stop with `no_store` (today they work), and so does every deletion.
   The bucket and its variables: [docs/HUMAN_TODO.md, item 2.T11F-1](HUMAN_TODO.md).
   The bucket alone deletes nobody: automatic deletion is off for every tenant after the release,
   and it is switched on for none yet ("Automatic deletion of closed tenants, and how to hold it").
   An automatic deletion that waits at the release is paused; one that is `running` and has removed
   nothing yet stops too (`switched_off`), but its Stripe subscriptions may already be cancelled.
9. (track TWS5) Deploy the job workers before the web apps. An old worker knows neither the audience of a
   fact nor `ai.sends`: it would send what an administrator has just held back.
10. (track TWS5) Before a rollback to a build older than TWS5, switch off `knowledge.core` and `knowledge.crawl` for
   the tenants that have an internal fact or a setting other than `public` (the old extraction runs under
   `knowledge.crawl` alone), or archive the internal facts: the old code treats every fact as public. Archiving
   does not help a tenant whose setting is not `public`: the old code does not know the setting.
11. Track TUI05 (formulas, saved views, AI help): the blocks `list`, `board`, `chart` and `figure`
   are at version 2, and a page of an older build shows its placeholder for one stored in that
   version. Its release sets `MIN_CLIENT_BUILD` to its own build id once (`docs/HUMAN_TODO.md` item
   5.TUI05-1). Before a rollback to an older build set `MIN_CLIENT_BUILD` back to `0`, else that build
   is refused with "refresh required" for everyone. The track has no migration and no new variable.

## Roll a release back

What is live is noted on GitHub: job `deploy` adds a deployment of the environment `hosted-release` right
before its first deploy command, and the newest one names the live commit, also when that job
stopped half-way. A deployment made by hand on Vercel is not noted there: use the ways below.

**To an earlier commit, in minutes.** Migrations are not undone; they are additive, so the earlier code
runs on the newer database.

1. On GitHub, under Settings, Secrets and variables, Actions, Variables: set the repository variable
   `RELEASE_ROLLBACK_TO` to the full id (40 characters) of the commit to go back to.
2. Under Actions, open the run `ci` of that commit on `main` and run its job `deploy` again. If it says
   that the migration did not run, or `a newer commit was noted as released before this one (see job
   migrate)`, run its job
   `migrate` again; `deploy` follows by itself. The step "Ask whether a newer commit is live" says
   `rollback on purpose`. If it says that a newer commit was noted instead, the run did not get the
   variable: use the second way.
3. While the variable is set every other commit is held: its jobs are red with `held:
   RELEASE_ROLLBACK_TO names ...`. Merge the repair, remove the variable, and run the failed jobs of
   the newest run again. A late run of the commit that was taken back stays out by itself.

GitHub runs a job again for 30 days after its first run, with the workflow file of its own commit. The
files from before this rule neither ask nor note anything. They read the hosting token from the
secret `VERCEL_TOKEN`; the rule's file reads `RELEASE_VERCEL_TOKEN`. So never add a secret called
`VERCEL_TOKEN`: without it the job `deploy` of an old commit skips itself.

**By a new commit, always possible.** Revert the bad commit (`git revert`) in a pull request and merge it: it
is the newest commit and goes out as every release does, after all tests.

`release: GitHub answered ...` means that the list could not be read or written: run the job again. From "Note the
release" nothing was deployed. From "Note how the release ended" both apps were, if their steps are green, and only
the note is missing.
`... are on different histories` means that the history of `main` was rewritten: when the commit is right, set
`RELEASE_ROLLBACK_TO` to it as above and run the job again.

## Release migrations 5980 and 5981 (tracks TUI08S12a and TUI08S12c)

**The whole release of track TUI08 in its order.** The reasons and details stand below.

Before it, in Stripe's test mode: check 9.TUI08-1 (10) of `docs/HUMAN_TODO.md`. On a payment page of our own `payment_link` must
be empty; were it not, nobody who pays would get a workspace.

1. Apply the platform migrations 5980 to 5989 (`pnpm db:migrate`). First, because the new code calls their
   functions; without 5989 **nobody gets from the list of workspaces into one** (500); without 5986, for example, a signup that names a plan that is not public gets an error (500), and
   without 5988 so do the list of plans on `/billing` and the payment of a workspace whose own plan is not public.
   - Without 5987 the new code still makes the workspace of a signup that paid its own page. A payment that belongs to no
     signup, and an event that would end an overdue debt, answer 500, change nothing and come again (Stripe tries for up
     to three days).
   - They need PostgreSQL 16 or later (5984 and its repair use `pg_input_is_valid`): `show server_version_num;` must
     say 160000 or more. On an older one 5984 fails and changes nothing.
   - 5981 can meet a workspace that is being made at that moment (a deadlock: PostgreSQL ends one of the two). Nothing
     is lost: `pnpm db:migrate` tries again by itself, and Stripe sends the event of the payment again.
2. Add `invoice.voided` and `invoice.marked_uncollectible` to the events of the webhook endpoint in the Stripe dashboard
   (Developers, Webhooks, the endpoint; `docs/HUMAN_TODO.md`, item 5.3). No script does this. The old code ignores both. If
   it is forgotten, a customer who paid can stay locked after staff void or forgive an older invoice.
3. Deploy the new code everywhere: all applications and the job worker.
   From here until a day after step 4 change no price at Stripe: a payment page of the old code can be paid for 24 hours.
   When the price has moved to another product or lookup key meanwhile, a new customer who pays such a page gets no workspace
   but the alert `billing_unmatched`, and a workspace that buys another plan on it stays on the plan it had.
   Deleting a workspace and opening a closed one again are safe beside an old server that knows the data lifecycle (part 11):
   its deletions are rows of `platform.tenant_operations`, which the new code reads. It is an older one when
   `select to_regclass('platform.tenant_operations');` gave nothing before step 1. Then delete no workspace and open no
   closed one from here until step 4 is done, nor after going back to that code: such a server leaves no row when it deletes, so
   a half deleted workspace could be opened.
   Do not set OPS_S3_BUCKET on any hosted app before chain F's lifecycle repairs are in main and the closed accounts were looked through:
   within the hour every account closed 23 days ago or longer gets its notice.
   This goes before point 8 of the list above. Until then an export and **Delete** by staff answer that the storage is not set up
   (`no_store`), and no closed workspace is deleted.
4. Stop every server of the old version.
   A deletion that failed on a version without `platform.tenant_operations` left no row either. Before you open such a workspace again, export
   it and look whether its data is whole ("Open a closed tenant again").
5. Run `pnpm db:repair-5984` with the address of the database it is meant for; without one it refuses.
6. Run the two read-only queries below ("Look yourself"): no row, except a description that is plain text. The next
   day, run step 5 and these two once more, and the queries for "one day after the release".
   Look also for events the old servers lost ("Events an old server lost", below).
7. From the day of the release, every working day: the list of open payment alerts ("Every working day", under "Close by
   hand"). The staff app shows them on `/alerts` (TUI19); nobody is told of them otherwise.
8. When both queries of step 6 give no row at all, ask Claude Code for the migration that keeps it so ("Then lock the two columns", below).

The rule: **migrations 5980 and 5981 first, then the new code; once they are applied, no server of
the old version keeps running.** The new code calls the functions of both, so it fails without them.
The old code runs on the migrated database exactly as before, so nothing breaks in the minutes
between, and a deploy that fails leaves the platform as it was. But an old server repairs nothing.
While one still answers, it can:

- sell a second Checkout session that the new servers do not know. It can be paid for 24 hours, also
  after the last old server is gone. A new server cancels the second subscription, with the alert;
- receive the event of a second payment itself. For a workspace it drops it and the subscription goes
  on charging, until its next paid invoice reaches a new server, which cancels it with the alert. For
  a signup it keeps both subscriptions as current, and **nothing finds that later** (query 1);
- record an event, then fail to apply it. The new servers take a recorded event for applied, so it is
  lost, also when it is sent again from Stripe (queries 2 and 3);
- write an old state over a newer one. The next event of that subscription puts it right, since the
  new servers then ask Stripe; after the last event of a cancelled subscription there is no next one.

So: deploy right after the migrations, let the endpoint in Stripe name the production address and never
the address of one deployment, and do not go back to the old code afterwards. If you must, the
migrations stay (they harm nothing), and the points above hold again from that moment.

Migration 5986 (TUI08S14) belongs to the same release: apply it before the new code, whose signup calls
its functions for a plan that is not public. The old code runs beside it unchanged. New code without
the migration still sells public plans; a signup that names any other plan gets an error (500) and
leaves nothing.

Migration 5983 (TUI08S13b) belongs to the same release and the same rule: apply it before the new code,
which calls its functions for every event of a subscription. To see the events that came late and were
rightly not applied: `select * from platform.billing_events where outcome = 'older'`. Events that were
received and never applied: `select f.* from platform.billing_event_failures f where not exists (select 1
from platform.billing_events e where e.event_id = f.event_id)`; with a wrong Stripe key every event about a
subscription ends up there, so repair `STRIPE_SECRET_KEY` and send them again from Stripe. A subscription
ended because Stripe has none of that id: `outcome = 'missing'`; look for it at Stripe by hand.

Migration 5984 (TUI08S06) belongs to the same release: it repairs limits of trial offers and descriptions
of plans that were stored as a JSON string, and **the trials that run on a repaired offer get its limits at
that moment** (the offer is read live, not copied at the start of a trial; mail to outside addresses is held,
for example, unless the offer allows it). A log line `platform.not_a_map` afterwards names a row that an old
server saved since (`pnpm db:repair-5984`, below), or a description that is plain text (save that plan once more).
A line without a row comes from a trial: opening Trials in the staff application logs the offer's id.

What a customer in such a trial notices. Nothing stored is deleted or hidden, also when the workspace is
over a limit already. Mail to outside addresses stops at once: each message is refused as `held`, stands so
in the workspace's email log and is **not sent later**, and no new sending domain can be added; mail to
members goes on. The other three only refuse where limits are enforced (`LIMITS_ENFORCE=1`, or
`limits.enforce` of the workspace; else they are only counted): no new files above 1 GiB, no AI answers once
the tokens of this calendar month, those used before the migration included, reach 200,000, and 60 calls a
minute per API key. All of it ends with the trial's change to a paid plan. To see beforehand whom it
concerns, ask the platform database before the migration (reading only); a customer who should keep one of
these gets another value on the offer (Trials, in the staff application), which holds for every trial on it:

```sql
select t.id, t.subdomain, o.id as offer, o.limits #>> '{}' as limits, b.trial_ends_at
  from platform.tenant_billing b
  join platform.trial_offers o on o.id = b.trial_offer_id
  join platform.tenants t on t.id = b.tenant_id
 where jsonb_typeof(o.limits) = 'string' and t.status = 'active'
   and (b.trial_ends_at > now() or exists (
         select 1 from auth.subscription s where s.reference_id = t.id and s.status = 'trialing'));
```

**When the new code runs everywhere, run 5984 once more.** An old server that still answers after the
migration stores strings again, and `pnpm db:migrate` skips a file it has applied. So, in this order:

1. Deploy the new code everywhere (all applications and the job worker).
2. Stop every server of the old version: no old deployment gets traffic or runs jobs any more.
3. In the shell in which you ran `pnpm db:migrate`, or after setting the same two variables again ("Run
   migrations and online steps": the direct address of the primary, never the pooled one, migrator role):

   ```
   export MIGRATOR_PLATFORM_DATABASE_URL="<direct address, migrator role>"
   export MIGRATOR_TENANT_DATABASE_URL="<direct address, migrator role>"
   pnpm db:repair-5984
   echo $?
   ```

   It runs the statements of 5984 itself and prints the host and the database (**check that they are the ones
   you mean**), how many plans and offers it repaired and how many strings are left, never a value. The last
   line is the exit code. 0: at that moment none was left that holds an object. 1: one was stored during the
   run (an old server still runs: back to step 2), or nothing was done (it says why). It may run at any time
   and any number of times. The trials that run on an offer it repairs get the limits at that moment, as above.
   0 does not prove that the old servers are gone, as they store a string only when staff save a plan or an
   offer: run it again the next day. If it repairs something then, one still runs: back to step 2.
4. Look yourself (reading only). Both must give no row, except a description that is plain text:

   ```sql
   select key, status from platform.plans where jsonb_typeof(description) <> 'object';
   select id, scope, status from platform.trial_offers where jsonb_typeof(limits) <> 'object';
   ```

**Then lock the two columns.** Not in this release: an old server beside it could no longer save a plan or an offer, and
a description that is plain text (5984 leaves it alone) would refuse every later change of its row. When no old server
runs and both queries give no row (open a plan with a plain-text description in the staff application and save it once
more), a later migration, with the next free number, takes exactly these statements. Never type them by hand; one that
meets a wrong row fails and changes nothing:

```sql
alter table platform.plans
  add constraint plans_description_object check (jsonb_typeof(description) = 'object');
alter table platform.trial_offers
  add constraint trial_offers_limits_object check (jsonb_typeof(limits) = 'object');
```

Migration 5985 (TUI08S07b) belongs to the same release: from it on the fixed lock and shut dates staff gave a
customer end with the debt, also with an old server: cleared when the overdue payment is settled, and when a new
debt starts after them. It clears once the stored dates that no debt of now needs, so a customer who is read-only
or shut only because of an old date is open again at that moment; the shut date of a trial that ended unpaid
stays. So does an older date that staff gave while the present debt ran, as `platform.staff_audit` tells (the billing
tab before this release took dates in the past, "shut since last week"): nobody whom staff shut on purpose for this debt is
opened. A date somebody wrote into the table by hand has no such row: give it again on the billing tab before the
release, or afterwards. To see beforehand which dates have passed: `select o.tenant_id, o.grace_until, o.shut_until,
b.past_due_since from platform.tenant_overrides o left join platform.tenant_billing b on b.tenant_id =
o.tenant_id where o.grace_until < now() or o.shut_until < now()`; with a `past_due_since`, only a date before it is
cleared, and only when staff gave no date since.

**Events an old server lost.** An old server records an event before it applies it. When applying then fails, the event is
lost, and **the database cannot show it**: in `platform.billing_events` such a row looks the same as an applied one. Only
Stripe knows, because the old server answered that delivery with an error. After step 4 of the release, in the Stripe
dashboard: Developers, Webhooks, our endpoint, the deliveries that failed, from the day before the release to the stop of the last old
server. For each event id there (`evt_...`):

```sql
select event_id, received_at, outcome from platform.billing_events where event_id = 'evt_...';
```

- No row: a new server never applied it either. Send it again from Stripe.
- `outcome` is `older` or `missing`: a new server judged it. Nothing to do.
- A row with an empty `outcome`, and `received_at` before the last old server stopped: it may be lost. Sending it again does
  nothing, because it counts as done. Compare the workspace with Stripe: is it paid there and overdue here, ended there and
  current here, or are plan or seats different? When all is the same, nothing is lost. When not, ask Claude Code to repair that
  workspace; the next event of the subscription also puts its state right, but may be a month away.

The three queries below find two of the results of such a loss (a paid signup without a workspace or without a subscription),
not an overdue mark that stayed after a payment. For that, compare these with Stripe too:
`select tenant_id, past_due_since from platform.tenant_billing where past_due_since is not null`.

One day after the release, ask the platform database (reading only) and compare each row with Stripe:

```sql
-- 1. Two current subscriptions: cancel the one the customer did not mean, unless staff made it.
select reference_id as workspace, array_agg(stripe_subscription_id) as subscriptions
  from auth.subscription where status in ('active', 'trialing', 'past_due')
 group by reference_id having count(*) > 1;
-- 2. Paid, and no workspace.
select id as signup, created_at from platform.signups where status = 'paid' order by created_at;
-- 3. A workspace from a paid signup that has no subscription here.
select s.id as signup, s.tenant_id as workspace
  from platform.signups s join platform.tenant_billing b on b.tenant_id = s.tenant_id
 where s.status = 'provisioned' and b.trial_ends_at is null
   -- On an offer without an end nobody pays.
   and not exists (select 1 from platform.trial_offers o where o.id = b.trial_offer_id and o.days is null)
   and not exists (select 1 from auth.subscription a where a.reference_id = s.tenant_id);
```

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

## A customer paid and is still read-only

A running clock of non-payment (`platform.tenant_billing.past_due_since`) stops only when Stripe, asked then, says that
nothing is owed (`nothingOwed` in `packages/server/src/billing/events.ts`). It is asked at a paid invoice, at a voided one,
at one written off, at a failed payment that is not owed any more, when a subscription is active again, and when one of several has ended. What staff look at in Stripe, and do there, is item 1.TUI08-8 of
`docs/HUMAN_TODO.md`. The states in which a customer who paid stays read-only:

- an older invoice of one of the workspace's subscriptions is still open after a try, or its due date has passed. Void it, or
  have it paid;
- one of them was written off ("uncollectible"). Only one that staff forgave by hand is no debt (Stripe then gives the reason
  `user_forgiven`), however long ago it was: forgive it in Stripe, or have it paid;
- the subscription is `unpaid` or `past_due`, and its newest invoice is a draft: finalize it, then pay or void it. When the
  workspace bought another subscription since and paid it, the draft of the `unpaid` one holds nothing up; an open invoice of it does.
  A subscription that staff made by hand in Stripe does not count as bought: when it really takes the place of the old one,
  cancel the old one in Stripe or void its draft;
- the payment was a one-off invoice, which belongs to no subscription: it settles nothing by itself. Void what it stands for, or
  mark that invoice as paid;
- the workspace has more than one subscription (staff made one in Stripe beside the one it bought; it may belong to another
  customer there) and one of the others is owed for. The days until read-only are counted for the workspace, so whatever its own
  subscriptions owe must be settled, whichever the customer paid now. The query below lists those it runs on. Have the open invoice of the
  other one paid, or void it;
- a subscription that has ended still has an open invoice. The end settles nothing: void or forgive that invoice, or have it
  paid. It holds nothing up once the workspace runs on another subscription that was paid (a trial whose first invoice was
  nothing is not paid yet);
- a bank debit of another open invoice is still under way: it opens when that money has arrived;
- the paid invoice belongs to a subscription that is not the workspace's (it has no row here): mark the workspace's own invoice
  as paid, or void it;
- the event failed: Stripe did not answer, or the key may not read invoices or subscriptions (403). Stripe sends it again for
  three days. After that, repair the cause and send it again from Stripe (Developers, Webhooks). The query for such
  events is under "Release migrations 5980 and 5981". An event that was applied, but found something owed, does nothing
  when it is sent again;
- `invoice.voided` or `invoice.marked_uncollectible` is not among the events of the endpoint at Stripe
  (`docs/HUMAN_TODO.md`, item 5.3): then an invoice that was voided or forgiven is
  noticed at the next payment, or when the subscription changes.

The subscriptions a workspace runs on (platform database, as `erp_migrator`; look up each id in Stripe):

```sql
select stripe_subscription_id, stripe_customer_id, status, seats, period_end
  from auth.subscription
 where reference_id = '<tenant id>' and status in ('active', 'trialing', 'past_due');
```

A row whose subscription Stripe does not know holds nothing up. One of another Stripe
account does (Stripe finds neither it nor its customer): then each payment event fails, and Claude Code repairs the row.

Until it is found, a later lock date ("Extend a tenant's grace period", above) opens the workspace at once; it is cleared by
itself when the debt is settled.

## When the scheduled job stops

The scheduled job calls `GET /api/internal/cron` on the client project every minute (the route
also accepts `POST`). When no job worker is alive, each call runs the waiting jobs, the
invitation email among them (the sign-in code email is still sent inside the request; see "When
no worker is alive (drain mode)"), and checks pending custom domains; once a day it also counts seats and
records for usage. Signs of a stop: usage numbers stop at an old date, and custom domains stay
pending after their DNS records are in place.

The same call also fetches the reference exchange rates once an hour ("Exchange rates: the hourly fetch and repairs", below).

1. In Vercel, open the client project, then Settings, then Cron Jobs, and look at the last run
   and its log.
2. Check that `CRON_SECRET` is set in the project and that the job sends it.
3. Run it by hand once:

   ```
   curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://<your app host>/api/internal/cron
   ```

   The job continues where it stopped, so running it twice does no harm.
4. If the answer is an error, read the error report (next section) at the time of the call.

## Run the job workers

Some work does not happen while a person waits: today the invitation email, later automations,
PDF files and imports. It is put in a queue inside the database and done by two programs that
run all the time on a container host (`docs/HUMAN_TODO.md`, item 2.10):

- `pnpm worker` does the work of the client app. Give it the variables of the client project and
  `DISPATCH_TENANT_DATABASE_URL`, the direct address of the database role `erp_dispatch`.
- `pnpm worker:staff` does the work of the staff app. Give it the variables of the admin project
  and `DISPATCH_TENANT_DATABASE_URL` too.
- Both also get `DATABASE_DISPATCH_SECRET_KEYS` (step TS6BS14d) once a database has a sealed `dispatch`
  credential; they are the only programs that do (section "Rotate DATABASE_DISPATCH_SECRET_KEYS").

Run both from this repository with Node 22 and pnpm 10 (`pnpm install`, then the command). On your
own computer `pnpm dev:stack` starts both beside the apps. Each program says `worker.started` in
its log, writes a sign of life every 10 seconds and refuses to start, with one line and exit code
1, when its database role is unsafe or `DISPATCH_TENANT_DATABASE_URL` is missing.

1. To release a new build, start the new workers first and then stop the old ones. Both may run
   at the same time; no job is lost or done twice.
2. To stop a worker, send it `SIGTERM` (the host's "stop"). It takes no new job, lets the running
   ones end for up to 25 seconds and logs `worker.stopped`. A job that is still running then, or
   a worker that was killed, is done again after about 30 seconds.
3. Check: in the staff app open Operations. Both workers must show, each seen less than 30 seconds
   ago. The queues show waiting and running jobs.
4. A line `worker.error` in the log says a database could not be reached or an unexpected error
   happened; the worker tries again every 5 seconds and does not stop.
5. **On a host, once: take the queue's login out of the two projects.** When Operations shows both
   workers (item 3), remove `DISPATCH_TENANT_DATABASE_URL` and every
   `DISPATCH_TENANT_DATABASE_URL_<ID>` from the client project (each region's) and from the staff
   project, and redeploy them. The workers keep theirs. From then on only the workers can become the
   database role `erp_dispatch`; every page, alert and readiness fact works without it.
   - Check: `/api/health/ready` with the token (section "Readiness") answers no `notes`. It speaks
     for the client project alone: look by hand, in the host's settings, that the staff project has
     none of these variables left.
   - If the workers fail later, restart them: that is the way back. Putting the variable back into the two
     projects, so that the scheduled call stands in, is for an emergency only; take it out again
     afterwards.

## When no worker is alive (drain mode)

While no container host runs the workers, the every-minute scheduled call stands in for them. The
client project's call (`/api/internal/cron`) runs waiting jobs of the client queues; the admin
project's call runs the jobs of the staff queue. Each does this only when
`DISPATCH_TENANT_DATABASE_URL` is set in that project and no worker has shown a sign of life in the
last 30 seconds. With a live worker the call leaves the jobs alone. Each call uses at most 12
seconds, so work starts up to a minute late, for example an invitation email arrives within about
a minute instead of a second or two.

Signs that this is the case: Operations shows no worker, and the log has the line `drain.run` once
a minute (it is written only when a call did a pass because no worker was alive). Without a worker that is normal; with workers
it means none is alive, so look at item 3 of "Run the job workers".

On a host this is a state that ends at go-live: once the workers run, the variable is taken out of
both projects (item 5 of "Run the job workers") and the scheduled call no longer stands in.
`/api/health/ready` with the token says which state a client project is in (`notes`, section
"Readiness").

Since step TS6BS14d the scheduled calls serve only the databases a variable of their project names
(`DISPATCH_TENANT_DATABASE_URL` and `_<ID>`): the key ring of the sealed `dispatch` credentials is at the
workers alone. So **while the workers are not hosted, a hosted database that only the registry knows has
no background work, whatever is sealed, until `DISPATCH_TENANT_DATABASE_URL_<ID>` is set** in both
projects. That ends at go-live: afterwards a new hosted database gets a sealed credential, and no
project gets the variable.

1. If `DISPATCH_TENANT_DATABASE_URL` is missing in a project, nothing runs the jobs of that
   project at all: invitation emails are not sent and Operations shows waiting jobs growing.
   Set the variable (the pooled address of `erp_dispatch`) and redeploy.
   This holds only while no worker runs. With workers the variable is missing on purpose: then look at the workers, and set
   it again only in an emergency (item 5 of "Run the job workers"). Operations itself shows the
   queues and the failed jobs with and without it.
2. Run the call by hand once for each project:

   ```
   curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://<your app host>/api/internal/cron
   curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://<your admin host>/api/internal/cron
   ```

   `CRON_SECRET` is the same long random value in both projects. The answer says how many jobs ran
   (`drain`: `ran`, `jobs`, `failed`).
3. If the waiting jobs keep growing, start the workers (section "Run the job workers").

## Rebuild the job queue

Every change that writes an event also writes a small pointer that tells the queue to deliver it.
`pnpm jobs:rebuild` writes the pointers again for every event that is not done and has not failed
for good. Run it:

- once after the first deployment that holds the job workers, for the events written before it
  (they have no pointer);
- after the queue's tables were lost or emptied, or restored to an earlier time than the data
  (`pnpm standby:switch` does both steps below itself).

It is safe to run again: a job that already did an event does not do it twice.

1. From a computer with this repository, set the variables of the client project
   (`PLATFORM_DATABASE_URL` and `TENANT_DATABASE_URL`, the `erp_client` address) and run `pnpm jobs:rebuild`. It prints one line per tenant and ends with
   `jobs:rebuild ok (client): <n> tenant(s), <n> pointer(s)`.
2. Once per database, after migration `1124` and before the first `--staff` rebuild, switch-over
   (`pnpm standby:switch` runs that rebuild) or workspace restore: look at the open rows of staff
   jobs ("Open rows of staff jobs" below). Since `1124` only the admin role can write one; a row
   from before it does not say who did.
   Then the same as step 1 with the variables of the admin project and `pnpm jobs:rebuild --staff`:
   it writes the pointers of the staff jobs.
3. For one workspace only, add `--tenant <id>`. The command turns the transaction limit off for
   itself, because a long backlog is written in one change per workspace.
4. The pointers are picked up by a worker, or by the scheduled call within a minute. Confirm:
   Operations shows the waiting pointers go down to 0.

With more than one region (track TS7B): run `pnpm jobs:rebuild` once per region, with that project's variables (in a regional one `APP_REGION`, `PLATFORM_DATABASE_URL` and `DATABASE_SECRET_KEYS`). It ends with `jobs:rebuild ok region=<id> (client): <n> tenant(s), <n> pointer(s)`; `--staff` runs once for all regions (`region=all`), `--tenant <id>` prints `tenant=<id>`. North America is closed ("Open the North American region"), so today there is one region to run.

### Open rows of staff jobs

1. List them for every workspace, on each tenant database, with the address of `erp_backup` (it
   reads past row security and writes nothing):

   ```sql
   select tenant_id, id, topic, payload, available_at from tenant.outbox
    where topic like 'job.staff.%' and processed_at is null and attempts < 10
   union all
   select tenant_id, id, topic, payload, available_at from tenant.outbox_v2
    where topic like 'job.staff.%' and processed_at is null and attempts < 10
    order by 1, 2;
   ```

   No row: done.
2. Today one job writes such rows: `job.staff.tenant_restore.run`, with `{ "runId": … }`. For each
   row look the run up on the platform database:

   ```sql
   select id, tenant_id, state, dry_run, requested_by, reason, created_at
     from platform.tenant_restore_runs where id = '<runId>';
   ```

   The row is right when the run exists, has the same `tenant_id`, is not `done`, `failed` or
   `cancelled`, and the staff member in `requested_by` knows of it. Two open rows for one run, a
   payload with anything else in it, or another topic are not right.
3. A row that is not right: do not run the rebuild. Keep a copy of the row, then end it with the
   address of `erp_admin`, in the table it is in:

   ```sql
   begin;
   select set_config('app.tenant_id', '<tenant_id>', true);
   update tenant.outbox_v2 set attempts = 10
    where tenant_id = '<tenant_id>' and id = '<id>' and processed_at is null;
   commit;
   ```

   Run the list again, and find out who wrote the row as for any incident.

## Failed jobs

A job that fails is tried again after a delay, up to five times (three for PDF files). After the
last try it is a failed job: the staff app lists it under Operations, "Failed jobs", with the job,
the workspace, the number of tries, a short code and the time. The text of the error is never
kept, only its code (for example `timeout` after 20 seconds, `no_host` for an invitation whose
workspace address is missing, `unknown_job`, `internal`), so that no customer data reaches the
list.

1. Open Operations and read the list (filter "Open"). Staff with the support role can read it.
2. To run the job again, as an owner press Retry on its row. The event is delivered again at
   once; the row moves to "Retried". If the event no longer exists the answer says so and the row
   stays open.
3. To give a job up, as an owner press Discard. The event then counts as done for that job and
   nothing runs again; the row moves to "Discarded". Both actions are written to the staff audit
   log.
4. Failed rows older than 90 days are removed by the workers.

Log lines to watch (`docs/HUMAN_TODO.md`, item 9.13 sets an alert on the first three):

| Line | Meaning |
| --- | --- |
| `job.failed` | one run of a job failed (it may be tried again); has the job, queue, workspace id, code and try |
| `tx.timeout` | a transaction ran past its limit (5 seconds in the app, 30 in a worker) and was cancelled |
| `drain.run` | the scheduled call did a pass of jobs, so no worker was alive |
| `tx.slow` | a transaction took more than half of its limit |
| `drain.error`, `worker.error` | a database, schedule or unexpected error in the stand-in or in a worker |

## Where the error reports are

Errors are sent to Sentry when `SENTRY_DSN` is set in the project (it is empty, and nothing is
sent, until you set it). Open the Sentry project to see them, with the request id. The same
request id is in the `x-request-id` header of the answer and in the Vercel logs: in Vercel open
the project, then Logs, and search for it. The staff audit log in the admin app shows who did
what.

What Sentry receives (track TOBS): an event is sent for a request that ends in a 500 in the client
API or in the admin API (errors inside procedures too), for a failed drain or failed sweep job of
the cron routes, for a job that failed on its last attempt (in the client worker, the staff worker
and the cron drains), and for an unhandled rejection or uncaught exception in a worker. Each event
holds the error's type, its stack frames (oldest first, the frame that threw last; frames outside
`node_modules` and Node's internals are marked `in_app`), the `release` (the commit, from
`VERCEL_GIT_COMMIT_SHA`; the worker hosts have none), the `environment` and the tag `requestId`
(the request id, the queue job's id or the worker's id). The message is stated truthfully: for a
background error it is withheld, and only the job or route name, the code and a count are sent;
for an API error it is kept with addresses, tokens, keys and the query values of URLs removed, so
an unmapped error that quotes a request value can still carry that value (`docs/DECISIONS.md`,
TOBS01). An event never holds `server_name`, the raw stack text or a tenant id in a background
report. Quota guard: at most one report per job or route and code every 10 minutes per process; a
failing sweep job is one report per call, with the number of tenants. Not sent: errors a handler
answered (4xx); a worker's own queue or database errors (see the worker's log lines and the
heartbeat, "When the scheduled job stops"); jobs that expired (see `jobs.failures` in the staff
app). To check it: `SENTRY_DSN=<dsn> pnpm test:live sentry` (`docs/HUMAN_TODO.md` item 9.3).

## Readiness: GET /api/health/ready (track TOBX)

`GET /api/health/ready` answers on every hostname without a session: `200` when the deployment is
ready, `503` when it is not. Every answer carries `cache-control: no-store`. One evaluation of the
facts answers a whole process for 15 s (a second one never starts while one is running), so a
monitor that polls faster sees the same answer. Anyone gets `{"status":"ready"}` or
`{"status":"not_ready"}`; the caller who sends `Authorization: Bearer <CRON_SECRET>` (or the
header `x-cron-secret`, as the cron route accepts) also gets `{"status":…,"codes":[…]}`, the codes
below in this order. Without the token, or with a wrong one,
no code is shown.

On a production deployment the answer to the token may also hold `"notes":[…]`. A note is no fault
and never makes a deployment not ready:

| Note | Meaning | What to do |
| --- | --- | --- |
| `jobs-by-cron` | The project has the queue's login, and on at least one shared database it serves no worker was seen in the last 5 minutes: the scheduled call stands in ("When no worker is alive"). | Before go-live nothing. After it, look at the workers. |
| `dispatch-login-left` | A worker is alive on every shared database the project serves, and the project still has a variable `DISPATCH_TENANT_DATABASE_URL` or `_<ID>`. | Take it out (item 5 of "Run the job workers"). |
| `dispatch-login-left`, whether a worker lives or not | Since step TS6BS14d: the project has `DATABASE_DISPATCH_SECRET_KEYS`, the key ring of the queue's credentials. | Take it out at once, and rotate that ring ("Rotate DATABASE_DISPATCH_SECRET_KEYS"): only the two workers and the operator's machine may hold it. |

The job queue counts as missing in `configuration-missing` only when nobody runs jobs: the project
has no login of the queue **and** no worker was seen in the last 24 hours on the shared databases
it serves. A project without the variable whose workers live is ready. While the figures cannot be
read, neither the setting nor a note is named.

| Code | Meaning | What to do |
| --- | --- | --- |
| `database-unavailable` | The database did not answer the role check or `select 1` within 5 s. | Check the database host and the `CLIENT_*DATABASE_URL` settings; see "Restore a backup or a point in time" if the data is lost. |
| `database-role-unsafe` | The client role may do more than it should (for example it is a superuser or owns tables). | Fix the connection string so the client uses the client role; `GET /api/health` names the reason. |
| `migrations-pending` | Migration files are not applied. | Run `pnpm db:migrate` as in "Run migrations and online steps". |
| `queue-lag` | The oldest ready job or due pointer has waited more than 600 s, counted from the time it was due; work planned for later is no lag. | Check that the job workers run and the cron route is called; see "When the scheduled job stops" and "Run the job workers". |
| `jobs-dead` | More than 50 jobs failed after their last attempt in the last hour. | Open the failed jobs and fix the cause; see "Failed jobs". |
| `configuration-missing` | A setting production needs (`AUTH_SECRET`, `TENANT_SECRETS_KEYS`, `CRON_SECRET`, the job queue) is empty, or `FILES_S3_BUCKET` is set and `FILES_SCAN` is not `guardduty`: no upload is scanned then, and every file stays `scanning`. | Set it in the host's environment and redeploy. The names are in the logs (`health: configuration_missing`), never in the answer. |
| `client-address-missing` | A sign-in request reached the client app without a usable client address and its count still runs (ten minutes for an emailed code, one minute for a password). Such requests share one count, so a few of them (the sixth code request in ten minutes) refuse sign-in to everybody who comes the same way. | Find the way in that names no client address: a proxy that does not write `x-forwarded-for`, or a `CLIENT_IP_HEADER` that this proxy does not send. Correct `CLIENT_IP_HEADER` or `TRUSTED_PROXY_HOPS`, or close that way in. The log names the route once a minute (`[auth] client_address_missing`, with `staff` for the staff sign-in, which has no readiness route). Let no automation act on this code: whoever can reach the app past the proxy can raise it. |
| `mail-missing` | No emailed sign-in code reaches anybody: on a production deployment `RESEND_API_KEY` is empty, or `EMAIL_FROM` is empty or an address at the provider's test domain (`resend.dev`). Codes then only land in a folder of the server, or the provider refuses them, and the sign-in page does not say so. | Set both in the client project and redeploy; the domain of `EMAIL_FROM` must be verified at the provider. The names are in the logs (`health: mail_missing`), never in the answer. That the key works, and that a mail arrives, no code says: sign in once. |

The limits: queue lag above 600 s (the work queues of the clients and their due pointers; the
`staff` queue is not counted); more than 50 open job failures of the last hour, `staff` not
counted (one page of 100 failures is read). A fact that cannot be read gives no code.
Since step TS6BS14c the failures are counted, not read as a page, and only the shared databases in
service that the deployment's region serves are asked, never a dedicated one: the alerts
`worker_down` and `jobs_failing` watch those. A database whose migrations are behind is left out,
with one log line `queue.figures_missing`.
Not seen by any code: a second proxy in front while `TRUSTED_PROXY_HOPS` is still 1. Then everybody
behind it has that proxy's address and one count. Whenever a proxy is put in front, repeat the
check of `docs/HUMAN_TODO.md` 12.T12F-1 with a second network.

The client API leaves the migrations fact out: `schema_migrations` can be read only by the admin
database role, and this track adds no grant. `migrations-pending` therefore appears only where a
process can read it; in the client API it does not appear, so run `pnpm db:migrate` as part of
every release.

How it differs from `/api/health`: `/api/health` is liveness and the safe role (what the uptime
monitors call); it keeps its answer. `/api/health/ready` says whether the deployment can do its
work (queue, failed jobs, settings). When the deployment settings are unfit, every route, this one
included, answers `503 {ok:false, reason}` first. The later uptime step (T11D) may read this
route.

## Open routes answer 429 (route limiter, track TOBX)

The open routes without a session answer `429` with a `retry-after` header (seconds) when one
address calls them too often. The limits are the rows of `OPEN_ROUTE_LIMITS` in
`packages/server/src/middleware/route-limiter.ts`:

| Route | Limit per address and minute |
| --- | --- |
| `/api/inbox/hooks/*`, `/api/schedule/hooks/*`, `/api/hooks/*` (webhooks) | 600 |
| `POST /api/inbox/hooks/meta` | 60 refused signatures (`SIGNED_ROUTE_LIMITS`); signed events are not counted |
| `POST /api/auth/stripe/webhook`, `POST /api/hooks/payments` (Stripe) | none |
| `/api/inbox/widget/session` | 20 |
| `/api/inbox/widget/config` | 60 |

Message polling of the widget is not limited here (many visitors share one address; the session
token and the database counters bound it).

The count is per process: on a serverless host each instance counts on its own. It is kept per
address and route, and on `/api/hooks/*` also per hostname; an IPv6 address counts by its /64
prefix. The address is the entry of `x-forwarded-for` that is `TRUSTED_PROXY_HOPS` from the right
(a whole number from 1 to 5; anything else counts as the default 1), or the header named by
`CLIENT_IP_HEADER` when the edge sets one (letters, digits and `-`, 2 to 64 characters, not
`x-forwarded-for` or `forwarded`; any other value is ignored). The provider prefixes share one
count per address across tenants (accepted, `docs/DECISIONS.md`, track TOBX). A request without
any address header is not counted. The tries with an offer code at sign-up (60 a minute from one address)
and the free trials without a card (three in 24 hours) are counted by the same address, so with too few
`TRUSTED_PROXY_HOPS` all visitors share one count.

The sign-in limits of the client and the staff project take the client address by the same two
settings (`countedAddress`, `packages/server/src/network.ts`), with one difference: no `x-real-ip`,
and requests without a usable address share one count. If nobody can ask for a sign-in code and
every refusal is a `429`, the settings do not fit the proxies in front of the project: with too few
hops everybody is one client. Set both settings on the admin project too when a proxy stands in
front of it. Stripe's webhook (`/api/auth/stripe/webhook`) has no such limit.

Stripe's two webhooks never answer `429`, however many wrong signatures come. Stripe does not ask
whether an address belongs to the account that enters it: a stranger can enter ours in an account of
their own, and Stripe then sends us their events, signed with their secret, from the same addresses
as ours. A limit on those would refuse our own events. What bounds a flood is the cost of a request:
a body of at most 2 MB, one signature check, no database call on the platform's address, and at most
one log line a minute.

- The log line `billing: webhook_refused: invalid signature` (at most one a minute per process) alone
  is no fault of ours: it can be a stranger. Look at the endpoint in **our own** Stripe account. When
  its deliveries are answered `400`, `STRIPE_WEBHOOK_SECRET` is wrong (for the payments webhook, which
  logs nothing here, `STRIPE_CONNECT_WEBHOOK_SECRET`); when they are answered `200`, nothing is to be
  repaired. Do not block the sender's address: it is Stripe's.
- `billing: webhook_refused: no webhook secret is set`: set `STRIPE_WEBHOOK_SECRET`.
- A `429` on `POST /api/inbox/hooks/meta` means that 60 requests of that address had a wrong signature
  in that minute; signed ones of the address wait for its end too, and Meta sends them again. Meta posts
  only to an address that answered its handshake, so strangers' events do not come from Meta's
  addresses. If Meta's own deliveries are answered `401` and then `429`, `META_APP_SECRET` is wrong. If only
  some are refused, look at `TRUSTED_PROXY_HOPS`: with too few hops all callers count as one address.

The database counters (the sign-in limit and the webhook endpoint's 120 calls a minute) stay the
deployment-wide limits. To change a limit, edit `middleware/route-limiter.ts` and release; there is
no setting for it. If a caller behind a CDN is refused although it called rarely, check
`TRUSTED_PROXY_HOPS` first: too low a count makes all visitors share the CDN's address.

## Exchange rates: the hourly fetch and repairs

The scheduled job ("When the scheduled job stops") fetches the European Central Bank's reference rates once an
hour, for the whole installation and not per tenant, and stores the days it does not have in
`platform.fx_rates`. It writes three log lines, which show in the Vercel logs of the client
project: `fx.fetch` (`days`, `inserted`) after a run,
`fx.mismatch` (`day`, `currency`, `stored`, `feed`) when the ECB now gives a different rate
than the one stored for that day (the stored rate is kept and the new one is left out), and
`fx.fetch_failed` when a run or a day failed. Design: `docs/design/part-14.md` (4.1).

Two variables in the client project (`.env.example`):

- `FX_SOURCE`: `ecb` reads the ECB's public files; `fixture` stores fixed made-up rates without
  the network; `off` fetches nothing. Empty means `ecb` everywhere except `APP_ENV` `development`
  or `test`, where it means `fixture`. A hosted deployment therefore never needs it set.
- `FX_ECB_URL`: the folder of the ECB's files, only to point at a mirror.

A day the database function refuses (a rate more than 50 % away from the stored rate of the days
before, a weekend day, or any other fault of that day) is logged `fx.fetch_failed` with its day;
the other days of the same run are still stored.

**The fetch fails for days.** Rates do not appear for several days, or `fx.fetch_failed` keeps
coming.

1. Read the `fx.fetch_failed` lines: the error says whether the download failed, the file could
   not be read, or a day was refused.
2. Check that the ECB answers from the hosting region: `FX_SOURCE=ecb pnpm test:live fx`. If it
   fails, the file names or the format changed (`docs/HUMAN_TODO.md`, item 9.14).
3. Fill the gap by hand with the migrator's direct URL (never the pooled one):
   `FX_SOURCE=ecb pnpm fx:load --history`. It inserts every missing day of the full history and
   changes no stored row. Once the newest stored day is more than four days old, the next hourly
   run also catches up on its own, through the ECB's 90-day file.

**One wrong day.** To correct a stored day, run `FX_SOURCE=ecb pnpm fx:load --replace <YYYY-MM-DD>`:
it deletes the rows of that day and inserts the ECB's rates for it, in one transaction. For a
row planted for a day the ECB did not publish (a holiday), the feed has nothing to put in its
place: `FX_SOURCE=ecb pnpm fx:load --replace <YYYY-MM-DD> --allow-empty` deletes the day and
inserts nothing. A wrong rate that stands in the way of later days (the fetch refuses them with
`fx.fetch_failed`) is repaired the same way, then `--history` fills what was refused.

The loader runs as `erp_migrator` and reads its connection from the same variables as
`pnpm db:migrate`: give it the direct URL, never the pooled one. It refuses `FX_SOURCE=fixture`
unless `--target <set>` names a local database. Tenants' own rates are tenant data and are not
touched by any of this.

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
- `wrong-role`: the project signs in as `erp_ops`, the role of the staff side's background work. Give
  it the URL of its own role; `erp_ops` belongs in the `OPS_*_DATABASE_URL` names of the staff
  project only.
- (T12HS15b) `tenant-privilege` (staff only): `erp_admin` holds a right in a database whose rights `erp_ops` holds; `pnpm db:ops-reach --check` there names it, revoke it (a right of `PUBLIC` from `PUBLIC`, a membership as such). `replica-mode`: sessions start without the guard triggers; `RESET session_replication_role` where it is set: `ALTER DATABASE <db>`, `ALTER ROLE ALL`, `ALTER ROLE <role>` (also `IN DATABASE <db>`), or `ALTER SYSTEM` and a reload. Of `erp_ops` only, one log line `db.ops_unsafe` and no refusal: `table-privilege` (revoke its `TRUNCATE`, `REFERENCES`, `TRIGGER`), `system-function` (revoke `EXECUTE` on the function of `pg_catalog`), `parameter-privilege` (`REVOKE SET, ALTER SYSTEM ON PARAMETER <name>`).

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
override back to "none" returns to the plan. While the customer is in a trial or on an offer
without an end, the limits the offer names and the features it switches off win over an override,
until they pay. For a limit the offer does not name, the override and the plan count as always. For
a new customer who is to have other amounts, make a prospect offer for their address before they
sign up ("Make a trial offer"). One who is on the offer already gets more by a paid plan.
The same page holds the grace-days override (see "Extend a tenant's grace period").

## Upgrade a customer to a new template version, and roll it back

Templates are versioned in the staff application under Templates: edit a draft, publish it as a
new version. Customers do not move on their own. Open Upgrades, choose the customers and the
target version, and choose Plan: the change list shows, per customer, what would be added,
changed or removed, and any issue that refuses the upgrade for that customer (their own changes
that clash). Nothing is changed by a plan. Choose Apply to upgrade; each customer is applied on
its own, so one refusal does not stop the others. To undo, open Upgrades, choose the customer
and Rollback: the newest upgrade is undone by a new version holding the pins and document from
before, so history is kept. Rehearse with `pnpm rehearse:upgrade`.

## Apply the CRM upgrade of track T10D

Track T10D added the record types `quote`, `quote_line` and `interaction` and a quote print template to
the template `crm`.

1. On deploy, `pnpm seed:templates` publishes the new `crm` version. New customers get it at once.
2. In the staff app open Upgrades and plan for the customers on the older version. The change list
   shows the three record types with their fields and the quote print template added, and the roles
   `admin`, `sales` and `viewer` changed. There is no conflict with a customer's own changes; this is
   proved by `packages/server-admin/test/crm-upgrade.test.ts`. Then apply.
3. The stored totals of existing records fill in the background; watch them with `formulas.status`.
4. To undo, roll back as in "Upgrade a customer to a new template version, and roll it back".

Since track TUI09 the quote page has a "Download PDF" button (`print.button`). A customer's people see it
once the customer has the feature `print.templates` and its `crm` version holds the quote pages ("Apply
the CRM upgrade of track TUI09").

## Apply the CRM upgrade of track TUI09

Track TUI09 changed only the pages and the menu of the template `crm`: the drawers of interactions (3
pages), the quote list, page and drawers (7), the calendar and its entry drawer (2), the menu entries
"Quotes" and "Calendar", and eight changed pages (the company, contact and deal pages with their
timeline, and five edit forms whose Cancel opens the record again). No record type, role, migration or
feature key is new.

1. Deploy both apps first, then run `pnpm seed:templates` (it publishes the new `crm` version; new
   customers get it at once). The new pages hold blocks and settings that an older build does not
   know, and how an older build takes them was not tried. When the command answers "refused, nothing
   was written", the version published last is from before the link rules with `action`: follow "Release
   the rule that the lines of a quote follow the quote" below, which gives it `--new-build-serves`.
2. In the staff app open Upgrades and plan for the customers on the older version. A customer's own
   changes of the same pages show in the change list; read it before Apply. A customer still on the
   version before track T10D also gets the record types, roles and print template listed in the section
   above. `packages/server-admin/test/crm-upgrade.test.ts` proves the upgrade from that older version:
   no conflict, the customer's own field and page change kept.
3. Give the plan or the customer the features decided on (`docs/HUMAN_TODO.md`, 12.TUI09-1):
   `records.comments`, `records.history`, `calendar.view`, `print.templates`, `notifications.inbox`.
4. To undo, roll back as in "Upgrade a customer to a new template version, and roll it back".

## A quote's total stays old

The total of a quote is a stored value (`SUM(quote_line.amount)`), written by the job
`formula.recompute` after a line is saved or deleted; the lines and their sum are right at once. An
open quote page shows the new total at its next read (every 30 s; give it 35 s) or on a reload. With the
change feed (`changes.feed`) the page is not read every 30 s, and whether the feed tells it of a
recomputed value was not tried: reload. If the total is still old:

1. Look at "Failed jobs" (`jobs.failures`) for `formula.recompute`, and check that a worker is alive.
2. `formulas.status` shows whether the field `total` is `filling` or `failed` (see "Formulas: a
   recalculation is slow" and "Formulas: a computed field is failed").
3. Do not write the total by hand.

## Release the rule that the lines of a quote follow the quote (chain F repair F3)

The CRM template's role `sales` now holds link rules with `action` (`via: [{ field, action }]`). Code
from before this release does not know the member, and it does not skip it: it refuses the **whole**
configuration that holds it (`CONFIG_FORMAT`), the template and every tenant that pins it or saved
such a role itself. So the change is one-way for readers, and the order of the release matters.

**Releasing, in this order:**

1. `pnpm db:migrate` (the two columns of repair F4; nothing here needs them first).
2. Deploy the new build of **both** apps, `client` and `admin`, and wait until the production
   deployment of each is the new one. Do not seed while a deployment of the older build still
   serves.
3. Only then `pnpm seed:templates --new-build-serves` (with the two database variables,
   `docs/HUMAN_TODO.md` 6.2). It publishes the new `crm` version; new customers get it at once.
   Without `--new-build-serves` the command refuses this version and writes nothing ("refused,
   nothing was written ... cannot read"): it cannot see which build serves, so the argument is
   your statement that step 2 is done. Check step 2 before you give it. A version that adds no
   such member, and the first version of a template, need no argument.
4. In the staff app open Upgrades, plan for the customers on the older `crm` version and apply. A
   customer that left the role `sales` alone is offered exactly that one change. A customer that
   replaced the role is listed as `kept`, `overridden`: it keeps its own, wider rule (its sellers can
   still put a line on a colleague's quote). Tell those customers; their administrator adds
   `"via": [{ "field": "<the line's quote field>", "action": "update" }]` to `create`, `update`
   and `delete` of the quote line in their role, or staff do it with them.
5. A line whose owner is not the owner of its quote (put there before this release, or left behind
   by an administrator on a seller's quote) can be changed by neither seller. The customer's
   administrator corrects or removes it; the owner of the quote then adds it again as their own.
   Nothing gives a line another owner today (`docs/DECISIONS.md`, review R8, L3).

**Rolling the code back after step 3, in this order** (a roll-back before step 3 needs none of it):

1. Keep the new build serving until the steps below are done.
2. Tenants first: in Upgrades choose Rollback for every customer upgraded in step 4 (its
   configuration returns to the `crm` version before), or upgrade it to the version of step 3
   below once that exists.
3. Withdraw the seeded version. Template versions only go forward, so "withdraw" is a newer
   version with the content of before, published **with the new build's command** (the older
   build's `seed:templates` cannot read the newest version and stops): in a checkout of the new
   release run `git checkout <the release before> -- templates`, then `pnpm seed:templates`, then
   `git checkout HEAD -- templates`. New customers and later upgrades then get a document every
   build reads.
4. Find the tenants that saved a role with `action` themselves (possible from step 2 of the
   release on). As the migrator role, which reads every tenant:
   `select distinct tenant_id from tenant.config_object_revs where jsonb_path_exists(entry, '$.**.via[*].action')`,
   the same on `tenant.config_draft_entries`, and for tenants still in storage 1
   `... from tenant.config_versions where jsonb_path_exists(doc, '$.**.via[*].action')` (only the
   published version and the draft matter). Repair each with its administrator before the code goes
   back: an entry without `action` asks only that the linked record can be read, which is the wider
   rule, so decide with them what the rule becomes.
5. Only then roll the code back (promote the deployment before, for both apps).

What stays afterwards: the tenant's older configuration versions still name the withdrawn template
version. The older build refuses a Rollback of a tenant to one of them (it fails closed, nothing is
changed); upgrade such a tenant forward instead.

## Export and delete a tenant from the admin app

The steps are in "Export one tenant" and "Delete one tenant" above; both are done in the staff
application under Tenants, need the permission to write tenants, and are recorded in the audit
log. Export before every delete.

## Set and rotate the tenant secrets key

The secrets of connections (tokens, passwords, webhook paths) are stored sealed with a key made
from `TENANT_SECRETS_KEYS`. Without that variable no connection secret can be read, and saving
one fails with `secrets_unavailable`.

1. Make a key: `pnpm secrets:key k2` prints `k2:<base64>`. The first time use `pnpm secrets:key`
   (it prints `k1:<base64>`).
2. Set `TENANT_SECRETS_KEYS` in the client API project and in the worker. To rotate, put the new
   key first and keep the old one listed after it, comma-separated
   (`k2:<new>,k1:<old>`): the first key seals, every listed key opens, so old boxes still open.
   Redeploy. Keep the old key listed while any box may still be sealed with it.
3. Never set it on the admin project: the admin API refuses to start with it set, and the hosted
   admin function answers every call with 503 and that reason until the variable is removed.
4. Keep a copy of every key in the password manager. A lost key means every secret sealed with it
   must be entered again.

## Stop calls to an outside host (EGRESS_BLOCKED_HOSTS)

`EGRESS_BLOCKED_HOSTS` is the kill switch for outgoing calls: a comma-separated list of host
patterns (`api.example.com`, `*.example.com`; the wildcard does not match the bare name). Add the
host pattern in the client API project (and the worker) and redeploy; every connector call to it
is refused with `host_blocked`, at creation and at call time. Remove it and redeploy to allow
calls again.

At the first deployment put the hosting provider's own hostnames of the deployments (for example
the project's `*.vercel.app` names) and any internal host name in `EGRESS_BLOCKED_HOSTS`. The
gate knows only `APP_DOMAIN`, the tenant domains and the custom domains of workspaces, so without
this a connection could be pointed at a deployment hostname it does not know.

## Check tenant isolation on a running database

The isolation probe reads the catalog of every tenant database and asks, with no tenant set and
with a random one, whether any row is visible where none may be (`docs/design/part-11.md`, 2.22).
It reads only: every transaction is `read only`, it writes nothing and it changes no role or
table. Run it:

- after a migration (also a hosted one: after the first migration of a database, and after each
  one that adds a tenant table);
- after any change of a database role or of what a role may do;
- when the hourly alert of track T11D names a defect.

```
export ADMIN_PLATFORM_DATABASE_URL="<admin role, platform database>"
export ADMIN_TENANT_DATABASE_URL="<admin role, tenant database>"
pnpm isolation:probe --role admin
```

Set the admin role's URLs of the admin project (the `ADMIN_` forms win over the plain
`PLATFORM_DATABASE_URL` and `TENANT_DATABASE_URL`; `TENANT_DATABASE_URL_<ID>` for each further
tenant database). Never put the client role's credentials in the admin project; the probe does
not need them. `pnpm isolation:probe --role client` and `--role migrator` run the same probe as
those roles where their URLs are set (on a local machine, or in the client project). Add
`--json` to print only the report.

Exit 0 and a line `isolation:probe ok` means no defect. Exit 1 means a defect or an error (a
database that cannot be reached prints the error, not a defect). Each defect line names a code,
the relation or role, and the rule of `docs/contracts/tenancy.md`:

| Code | Means |
| --- | --- |
| `not_table` | a view, materialized view or foreign table sits in a tenant schema |
| `rls_off` | a table has row-level security disabled |
| `rls_not_forced` | a table does not force row-level security on its owner |
| `policy_count` | a table has no policy, or more than one |
| `policy_text` | the policy is not the `tenant_isolation` policy that `tenant_fn.protect` creates |
| `first_key` | the primary key does not start with `tenant_id` |
| `role_attribute` | an app role is a superuser, or has `BYPASSRLS`, `CREATEROLE`, `CREATEDB`, `REPLICATION`, may create in the database, or is a member of another role |
| `role_owns` | an app role owns a table, function or schema |
| `client_privilege` | the client role holds a privilege tenancy section 1.5 forbids |
| `rows_visible` | the probing role could read a row with no tenant set or with a random tenant |

A defect is a security incident. Stop: do not release, do not run more migrations, and read the
whole report. Nothing in the probe repairs anything; the fix is a reviewed migration or a role
change made by a person, and the probe is run again after it and must exit 0.
## Definitions that read a hidden field

Since the repair of 24 December 2026 nobody can publish a default, a show-when condition, a rule
or a role condition over a field that is hidden from them. What was published before stays as it is.
To see where such definitions stand, after the release and whenever a customer asks:

```
pnpm exec tsx tools/config/hidden-reads.ts [--tenant <id>] [--target <t>]
```

It reads only, as the migrator, and prints one line per definition: the tenant, the kind (`default`,
`showWhen`, `rule` or `condition`), the object and the place in it, and the keys of the roles that
read the record type and do not see a field it reads. No value, label or formula is printed. A line
is no proof of misuse: somebody who sees the field may have meant it. Look at each one that names a
role whose holders may publish or hand out roles, open the object in the builder of that workspace,
and ask the customer. Never change the customer's configuration yourself. A field with such a
default is already hidden from those roles (`docs/contracts/permissions.md`, 3.10); a rule and a
role condition still answer. Exit 1 means that a tenant could not be read; its line says why.

## Come back at another host from the nightly copy

Use this when the database host, its account or the Frankfurt region is lost and the database
cannot be restored there (the section "Restore a backup or a point in time" needs the host). It
puts the latest nightly copy (written by `pnpm backup:run` to the bucket outside that host) into a
new PostgreSQL 16 database at another host. You lose at most one day: the changes made after the
`takenAt` time of the copy. Practise it first on your own computer with `pnpm rehearse:recovery`;
it uses a second local database as the other host, restores the copy into it, starts the client API
against it, signs in and reads a record, checks that `/api/health` answers `503
database-unavailable` once that database is gone, and prints how long the restore took
(`pnpm rehearse:recovery --log` also writes the time into `docs/KPI_LOG.md`).

If any plan or tenant has had `ai.overage`: the copy knows what was reported to Stripe only up to its
`takenAt` time. Switch the client project's cron off before step 7 and follow "After a restore of the
platform database" under "Billed AI use beyond the allowance" before switching it on again (step 8
checks that the cron runs: do that check only then), or AI use is lost or billed twice.

1. At another host (another account, if the account is lost), create a PostgreSQL 16 database in
   an EU region. Note its direct address (no `-pooler` in the host name). Call it `DIRECT_URL`
   below. The database must be empty.
2. Create the three roles there, as `docs/HUMAN_TODO.md` section 3 says: `erp_migrator`,
   `erp_client`, `erp_admin`, none a superuser and none with `BYPASSRLS`, each with a new
   password (the old ones may be known to whoever caused the loss). `--to` connects as a role that
   bypasses row-level security (a superuser or a role with `BYPASSRLS`; otherwise the tenant tables
   would restore with no rows, and the command stops, naming the role) and that may set the three
   roles as owners and grantees (a superuser, or a member of all three). Use the host's own admin
   role if it can do both. If it cannot (some hosts give no `BYPASSRLS` to their admin
   role), create a role for the restore with `CREATE ROLE erp_restore LOGIN BYPASSRLS PASSWORD '<new>'`
   (or ask the host's support to set `BYPASSRLS`), run `GRANT erp_migrator, erp_client, erp_admin
   TO erp_restore` and `GRANT CREATE ON DATABASE <database> TO erp_restore` (without it the
   restore stops at its first `CREATE SCHEMA` and changes nothing), and use its direct address as
   `DIRECT_URL`. Drop that role when you are done, connected to the new database as the admin role:
   `REASSIGN OWNED BY erp_restore TO erp_migrator; DROP OWNED BY erp_restore; DROP ROLE erp_restore`.
3. Set credentials that can read the bucket (read access is enough) and the region of the bucket:

   ```
   export AWS_ACCESS_KEY_ID="<key that can read the bucket>"
   export AWS_SECRET_ACCESS_KEY="<its secret>"
   export BACKUP_REGION="eu-north-1"
   ```
4. Restore. `<name>` is the name of the database in the copy job's `BACKUP_DATABASES` (for example
   `main`); give `--date YYYY-MM-DD` (or `YYYY-MM`, the monthly copy) to take another copy than
   the newest. Run it once for each database of `BACKUP_DATABASES`, each into its own empty
   database at the new host:

   ```
   BACKUP_STORE=s3://<bucket> pnpm backup:restore --name <name> --to "<DIRECT_URL>" [--date YYYY-MM-DD]
   ```

   It refuses, and changes nothing, when the target is not empty, when it is a database the copy
   job reads (`BACKUP_DATABASES` set to the old hosts), when the role is wrong, when the dump does
   not match its checksum, or when a role named by the copy does not exist (it names the role).
   Its last line must say `restore <name>: ok, <key> (taken <time>): <n> tables and <n> rows, all
   equal to the copy, in <s> s`. Any other last line means the restore failed: fix what it says and
   run it again into a new, empty database. Write down the `taken` time: that is what you lost.
5. Bring the structure up to date (a copy can be older than the code you deploy). Use the direct
   address of `erp_migrator` at the new host:

   ```
   export MIGRATOR_PLATFORM_DATABASE_URL="<direct address, erp_migrator, new host>"
   export MIGRATOR_TENANT_DATABASE_URL="<direct address, erp_migrator, new host>"
   pnpm db:migrate
   pnpm db:online
   ```
6. Check the restored database, with the time you started step 1 as `--started` (the check of
   "Timed restore on the hosted database" below, step 3, here against the new host):

   ```
   pnpm rehearse:hosted-restore --url "<DIRECT_URL>" --started "<time, UTC, as 2026-12-07T09:30:00Z>" --log
   ```
   Then run `pnpm deletions:check --url "<DIRECT_URL>"` on the platform database, with `OPS_S3_BUCKET`,
   `OPS_S3_REGION` and the keys of the ops store set: it names the workspaces that were deleted after the
   copy was made and stand in it again. Do step 2 of "After a restore: deleted workspaces that stand again" before step 7.
   Before the application is pointed at the copy, run on each restored database as `erp_migrator`
   (the copy carries the old database's standby role, and with it `standby:cleanup` or `standby:init --rebuild` could close or empty the live database):
   `drop publication if exists erp_standby; update standby.state set role = 'none', pair = null, changed_at = now() where id = 1;`
   Then end the public links of the portal in each restored database, with the variables of step 5:
   "Public links after a restore of a whole database".
   Then forget again the website visitors who refused since the copy was taken, if the old database can
   still be read, and ask the owner if it cannot: "Website visitors after a restore of a whole database".
7. Replace the database variables in both hosting projects (Settings, then Environment
   Variables) with the pooled addresses of `erp_client` (client project) and `erp_admin` (admin
   project) at the new host: `PLATFORM_DATABASE_URL`, `TENANT_DATABASE_URL` and every
   `TENANT_DATABASE_URL_<ID>`. In GitHub, replace the migrator secret (the direct address of
   `erp_migrator`) that the migration workflow reads. A portal project has the same variables: change
   them too, never before the links are ended (step 6), and redeploy it with the others. In the copy job, change `BACKUP_DATABASES`
   to the addresses of the new host (the direct address of the backup role there; create that
   role first, connected as the host's admin role:
   `CREATE ROLE erp_backup LOGIN BYPASSRLS PASSWORD '<new>'; GRANT pg_read_all_data TO erp_backup`,
   as `.env.example` describes `BACKUP_DATABASES`), so the nightly copy carries on.
8. Redeploy both projects in the region next to the new database: set `regions` in
   `apps/client/vercel.json` and `apps/admin/vercel.json` to the Vercel region nearest to it, commit,
   and deploy. The scheduled call (`/api/internal/cron`) belongs to the client project, so it moves
   with that deployment; check in the client project, under Cron Jobs, that it runs.
9. Do not change DNS: the names point at the hosting projects, which stay where they are.
10. Open `https://app.<domain>/api/health` and `https://admin.<domain>/api/health` (both `200`), sign
    in to one customer's workspace and open a record you know.
11. Tell the customers what was lost: everything changed after the copy's `takenAt` time (data
    entered, files uploaded, sign-ups and payments since then). Tell them once the system is back,
    with the time of the copy, and check payments at the payment provider for the same hours.

## Timed restore on the hosted database

Use this once against the real Neon project, to learn how long a restore takes. The target is
four hours (`docs/REQUIREMENTS.md`, section 8). The command checks the restored copy and does
the arithmetic; nothing in the live project changes.

1. Note the time you start, in UTC, as `2026-12-07T09:30:00Z` (`date -u +%Y-%m-%dT%H:%M:%SZ`).
2. Restore the Neon project to a new branch, as "Restore a backup or a point in time" above
   says (steps 1 to 3), and copy the direct address of the branch (without `-pooler` in its
   host name). Call it `RESTORE_URL`.
3. Run the check with the start time of step 1:

   ```
   pnpm rehearse:hosted-restore --url "$RESTORE_URL" --started "2026-12-07T09:30:00Z" --log
   ```

   It reads only. It fails, and names what is wrong, when a migration of
   `packages/db/migrations` has no matching row in `meta.schema_migrations`, when
   `platform.tenants` has no active tenant, or when a table cannot be counted. It never prints
   the address or its password. `--log` adds one row (`restore-hosted`) to `docs/KPI_LOG.md`;
   commit it.
4. Read the last line it printed: the number of tables, rows, tenants and migrations, the
   minutes since the start time, and "target 240 min: met" or "missed". The command exits 0
   whatever the time; a "missed" is a finding to write down, not a failure of the check.
5. In the Neon console, open the project's settings and check that the plan keeps enough
   history to restore to any minute (the five-minute target of the same section). If the
   window is shorter than you need, change the plan.
6. Delete the branch in the console. Nothing else was touched.

## Uptime from outside

State on 9 December 2026: the monitors, heartbeats and status page below exist in Better Stack
(created through its API) and are paused until go-live; the status page is
vanyre-status.betteruptime.com (custom domain status.vanyre.ai needs a DNS record).
At go-live: unpause them and do step 3. Email alerts are on; phone alerts need a paid plan.

Use this to measure the system from outside and to be told when it stops. The service is
Better Stack. `tools/uptime/monitors.json` lists everything to create; replace `<domain>` with
your own domain. Nothing here is created by the build.

1. Create the two monitors of `monitors.json` (type: HTTP status): `client-api-health` for
   `https://app.<domain>/api/health` and `admin-api-health` for
   `https://admin.<domain>/api/health`, each checked every 30 seconds and expecting status 200.
   If your plan offers no interval as short as 30 seconds, take the shortest and write that in
   `docs/DECISIONS.md`. Send the alerts to your phone.
2. Create the two heartbeats (type: heartbeat, also called cron monitor):
   - `nightly-copy`: expect a call every 24 hours (86400 seconds), grace 3 hours (10800
     seconds).
   - `restore-check`: expect a call every 32 days (2764800 seconds), no grace.

   Each gives an address. A heartbeat is a plain GET of that address; the jobs call it only
   after every step succeeded.
3. Put the two addresses into the environment of the nightly job: `BACKUP_HEARTBEAT_URL` (for
   `nightly-copy`, called by `pnpm backup:run`) and `BACKUP_VERIFY_HEARTBEAT_URL` (for
   `restore-check`, called by `pnpm backup:verify`). They are secret: anyone who has one can
   report a false success.
4. Create the status page at `status.<domain>`: add a DNS record for that name as the service
   says, and put both health monitors on the page.
5. What an alert means:
   - A health monitor fails with 503. Open the address: the answer names its reason. A reason
     that is a database role problem (`superuser`, `owner` or another reason of "First
     deployment") means the app connects with a role it must not use: fix the variable of that
     project and redeploy. `database-unavailable` means the app could not run `select 1` within
     five seconds: check Neon (status, the project's limits) and the pooled address.
   - A health monitor does not answer at all: the deployment is down or the name does not
     resolve. Check the hosting project.
   - `nightly-copy` missed: last night's copy failed or did not run. Open the job's log, fix
     it and run `pnpm backup:run` by hand; the copy of a missed night cannot be made later.
   - `restore-check` missed: the monthly check of the copy did not finish; run
     `pnpm backup:verify` and read why.
6. Test it: stop a test deployment (or point a test monitor at a wrong address) and check that
   the status page turns red and your phone rings; start it again and check that the alert
   closes. For a heartbeat, do not call its address for one period and its grace and check the
   alert.

## Run the PDF renderer

The renderer is Gotenberg, a packaged Chromium that turns the HTML of `@erp/print` into PDF. Locally the stand-in of `pnpm print:renderer` does this job; hosted environments need the real one.

1. Build the image: `docker build -t erp-pdf-renderer tools/print` (from `tools/print/Dockerfile`; check its tag and flags against the Gotenberg documentation first).
2. Run it as a private service in the worker's region: no public address and no outbound network. Its flags are set in the image: `--chromium-disable-javascript=true`, `--chromium-allow-list=^file:///tmp/.*`, `--chromium-proxy-server=http://127.0.0.1:9`, `--api-timeout=30s`, `--api-disable-download-from=true`, `--webhook-disable=true`, `--libreoffice-disable-routes=true`, and basic authentication (`--api-enable-basic-auth=true`, with `GOTENBERG_API_BASIC_AUTH_USERNAME` and `GOTENBERG_API_BASIC_AUTH_PASSWORD` in the container's environment).
3. In the worker's and the client API's environment set `PDF_RENDERER_URL` (the private address) and `PDF_RENDERER_AUTH` (`user:password` of step 2).
4. Run `pnpm test:live pdf` with `LIVE_PDF_CANARY_URL` set to an address you watch; it must receive nothing. The command prints what else to check.

What the person printing sees when it fails:

| Code | Meaning | What to do |
| --- | --- | --- |
| `renderer_missing` | `PDF_RENDERER_URL` is empty or not an address in a hosted environment | set it (step 3) |
| `renderer_refused` | the renderer answered 4xx: wrong credentials or a document it will not print | check `PDF_RENDERER_AUTH`; if right, the document is the problem |
| `renderer_failed` | the renderer answered 5xx, something other than a PDF, or the connection broke | look at the renderer's log; printing again may work |
| `renderer_timeout` | no answer within the time given (15 seconds by default; the renderer's own limit is 30) | print a shorter document, or check the renderer's load |

## Print outputs, their cleanup and renderer failures

Use this when someone says a PDF "never came", a file is missing from their list, or the renderer is down (track T10A; `docs/ARCHITECTURE.md`, "Print templates and made files").

**Where things are.** One row per requested file in `tenant.print_outputs` of the tenant's database (state `queued`, `running`, `done`, `failed` or `expired`), and the bytes in the object store as a `tenant.file_objects` row of kind `print_output`. Files are kept seven days; one the person attached to a record is an ordinary attachment and is never removed. Rows hold no record data, only ids, codes and catalog keys. To see them (as the migrator, in the tenant's database): `select id, state, error, created_at, finished_at from tenant.print_outputs where tenant_id = '<tenant id>' order by created_at desc limit 20;`

**What `failed` codes mean** (column `error`):

| Code | Meaning | What to do |
| --- | --- | --- |
| `renderer_failed` | the renderer answered 5xx or the connection broke, on every attempt | see "Run the PDF renderer"; the person asks again |
| `renderer_timeout` | the renderer did not answer in time, on every attempt | check the renderer's load; a shorter document |
| `renderer_missing`, `renderer_refused` | no renderer address, or it refused the document | see "Run the PDF renderer" |
| `print_timeout` | the row stayed `queued` or `running` for an hour: no worker ran the job | check that `pnpm worker` runs (Operations in the staff app) |
| `print_template_missing`, `print_record_missing`, `print_member_missing` | the template page, the record or the person is gone or unreadable now | nothing to repair; the person asks again from a record they can read |
| `print_unavailable` | no object store in this environment (the job could not keep the file) | set the file store (`FILES_S3_BUCKET`, `docs/HUMAN_TODO.md` item 9.T03-1) |
| `print_failed` | the job failed on its last attempt with an error of no known kind | look at the worker's log for the job `print.render`; the person asks again |

**The daily cleanup.** The job `print.outputs.cleanup` (queue `bulk`) runs once a day per tenant by its schedule. It removes the bytes of `done` rows past their expiry, then marks them `expired`; removes the files of `failed` rows; and fails `queued` or `running` rows older than an hour with `print_timeout`. A removal that fails leaves the row `done`, so the next run tries again. It takes at most 1,000 rows a run and runs again at once when it filled a slice. To see that it runs: in the staff app, Operations lists the queues and failed jobs (`jobs.failures`, the code only), and a worker must be alive (`pnpm worker` does the client jobs). Rows `done` with `expires_at` far in the past mean it is not running.

**When the renderer is down.** People see a failed file with `renderer_failed` or `renderer_timeout`; when no renderer address is configured at all (or no file store), `print.render` is refused with `print_unavailable` and no row is made; the preview in the page keeps working because it is built in the request without the renderer. Nothing is lost: bring the renderer back (see "Run the PDF renderer"; locally `pnpm print:renderer`) and ask again. Rows that stayed `queued` are failed after an hour by the cleanup.

**What a person sees for a file error** (track TUI10). The words come from the catalog by the code, never from the server's message: in the dialog of "Download PDF", beside the export buttons of a report page, and in "My files" (`/outputs`).

| Code | What the person reads |
| --- | --- |
| `print_stale` | "My files" and the export block: "This file no longer fits what you may see. Make it again." The print dialog: "The record changed while the document was being made. Try again." |
| `print_not_ready` | "The document is not ready yet." (also a file whose seven days have ended); the export block: "The file could not be downloaded. Try again." |
| `print_unavailable` | "Printing is not available." A report export: "Exporting is not available." |
| `too_many` | "Too many documents are waiting. Try again later." A report export: "Too many exports are waiting. Try again later." |
| `FORBIDDEN` at a print | "You may not export this record.", without "Try again" |
| `FORBIDDEN` or `NOT_FOUND` at a download | "My files" and the export block: "This file is not available." The print dialog has no words of its own for a download: it says the text of the code as at a print |
| `print_not_for_person` | "This document cannot be made for you. Ask an administrator of your workspace." (a holder of `config.edit.pages` reads that a hidden field is needed, `print_hidden_field`) |
| `print_template_missing`, `print_record_missing`, `print_member_missing` | the print template, the record or the person's access is not there any more; a report says "This page is not available." for its page |
| `renderer_failed`, `renderer_timeout`, `print_timeout`, `report_too_large` and the other codes of a failed row | the text of `print:error.<code>` or `reports:error.<code>`; an unknown code reads "The document could not be made. Try again." (report: "The report could not be made. Try again.") |
| another failure of a download | "My files" and the export block: "The file could not be downloaded. Try again." The print dialog: "The document could not be made. Try again." |
| a refused "Attach to record" | in its dialog, the text of `print:files.refusal.<code>` (record changed, may not change, not available, field full, read only), else "The file could not be attached. Try again." |

## Report exports: failures and report_too_large

Use this when someone says a report's PDF or spreadsheet "never came", says "too large", or the notification `report.failed` appears (track T10B; `docs/ARCHITECTURE.md`, "Report pages and exports").

**Where things are.** A report export is one row of `tenant.print_outputs` of the tenant's database with `source = 'report'` (state `queued`, `running`, `done`, `failed` or `expired`; format `pdf` or `xlsx`), and its bytes are an object-store file with a `tenant.file_objects` row of kind `report_export`. The two jobs are `reports.export.pdf` (queue `pdf`) and `reports.export.xlsx` (queue `bulk`). Files are kept seven days and cleaned up by the daily job `print.outputs.cleanup`, as print outputs are ("Print outputs, their cleanup and renderer failures"). Rows hold no record data, only ids, codes and catalog keys. To see them (as the migrator, in the tenant's database): `select id, state, format, error, created_at, finished_at from tenant.print_outputs where tenant_id = '<tenant id>' and source = 'report' order by created_at desc limit 20;`

**What `failed` codes mean** (column `error`):

| Code | Meaning | What to do |
| --- | --- | --- |
| `report_too_large` | the export passed its 15 seconds, or the document or workbook went over a limit of the print engine (`PRINT_LIMITS` of `packages/print/src/model.ts`: for example more than 1,000 rows in one table of a PDF, more than 20 sheets, more than 100,000 rows in a sheet). The caps of a report do not fail it but cut the file: 1,000 groups in a total, 50 pivot columns (the rest in "Other"), 1,000 rows of a list in a PDF and 10,000 in a spreadsheet ("first n rows") | the person narrows the period, uses fewer blocks on the page, or takes the list as a spreadsheet; for raw data the CSV export of a list (`records.exportCsv`) has no such limit on blocks. The row is failed at once; trying again gives the same answer |
| `renderer_failed`, `renderer_timeout` | the renderer answered 5xx, broke or was too slow, on every attempt (PDF only) | see "Run the PDF renderer"; the person asks again |
| `renderer_missing`, `renderer_refused` | no renderer address, or it refused the document | see "Run the PDF renderer" |
| `print_template_missing`, `print_member_missing` | the page is gone or is no longer a report, or the person is no longer a member | nothing to repair; the person asks again from a page they can open |
| `print_unavailable` | no object store (or no renderer for a PDF) in this environment | set the file store (`FILES_S3_BUCKET`, `docs/HUMAN_TODO.md` item 9.T03-1); the procedure `reports.export` refuses the request with this code before a row is made |
| `report_feature_off` | the tenant's plan lacks `reports.pages` | give the tenant the feature in the admin app (plans, or an override) |
| `print_timeout` | the row stayed `queued` or `running` for an hour: no worker ran the job, or `reports.export` is off for the tenant (the queue skips the job) | check that `pnpm worker` runs and the feature is on |
| `print_failed` | the job failed on its last attempt with an error of no known kind | look at the worker's log for the job `reports.export.pdf` or `reports.export.xlsx` |

A report file is the page the person sees, so a column, sort, parameter or block that names a field hidden from them, or a record type they may not read, is not in the file at all and no notice says so; a record or a person whose name they may not read prints "Not available". Two people can so get files of different width from one page; that is by design and needs no repair. `print_template_missing` also stands for a page that is dropped for the person, or on which no `report.*` block is left for them.

**Seeing the jobs.** In the staff app, Operations lists the queues and failed jobs (`jobs.failures`, the code only); a worker must be alive (`pnpm worker`). A row `queued` for long with a worker running usually means the feature `reports.export` is off for that tenant. The person is told by the notification `report.failed` (title only, link to their files) and finds the row in their files with its state.

**What a person can do.** Narrow the period, put fewer blocks on the page, ask for the spreadsheet instead of the PDF (it holds ten times as many list rows), or take the raw rows with the CSV export of the list. No operator action changes the limits.

## Service credits each month

Use this when a month's availability fell below 99.9 % and customers are owed a credit (track
T11C; `docs/ARCHITECTURE.md` section 12, "Service credits"). A credit is a share of the month's
fee (the paid invoices of the month in UTC, without tax): 10 % below 99.9 %, 25 % below 99.0 %,
50 % below 95.0 % (the table on the page, which staff can change), never more than the fee. It is
put on the customer's Stripe balance, and Stripe takes it off the next invoice.

**What happens by itself.** Once track T11D's fleet tick calls `runMonthlyCredits` (it does not
yet: nothing calls it today), each run looks at the last three complete months that are not yet
applied. From the 2nd of the next month it computes the month; from the 5th it computes and
applies it, unless the month is held. A tenant whose Stripe call failed is tried again on the
next run, and a month the run missed is caught up. A month with no availability figure is
skipped: type it (below).

**What to do today.** Until then, do each month by hand, from the 2nd:

1. Open `https://admin.<domain>/credits` (role `owner`; `support` can only read) or run
   `pnpm credits:run` against the admin environment (the admin project's database and Stripe
   variables set, `STRIPE_SECRET_KEY` included). `pnpm credits:run` with no flag is the same as
   the automatic run for today's date; with `--month YYYY-MM` it computes that month, and with
   `--month YYYY-MM --apply --staff <your staff id>` it also applies it and writes an audit row
   with your id.
2. The figure. With `UPTIME_SOURCE` or Better Stack set (`BETTERSTACK_API_TOKEN`,
   `BETTERSTACK_MONITOR_IDS`) it is read for you. Otherwise, or when the page says "The
   availability could not be read. Type the figure.", read the month's availability from the
   Better Stack status page (the lowest of the customer-facing monitors), then on the page
   Service credits open "Type the figure of a month", write the month (`YYYY-MM`), the
   availability in percent and a note (where the number comes from) and press "Save figure".
   A typed figure is kept and never overwritten by a source.
3. Press "Compute credits" on the month's page (or run the command). It works page by page and
   shows "Computing finished." Each tenant with a Stripe customer gets a row: `computed` with a
   credit, or `none` (no fee, or availability at or above every band). Read the rows: fee,
   percent and credit.
4. Compute again after any change: a late invoice, a changed figure, a changed schedule. It
   changes only rows that are `none` or `computed`; a row that is `applied` or `waived` is never
   touched. Computing a month that is already applied (for example after a late invoice) can
   leave a `computed` credit in an applied month. The automatic run never applies it: apply it
   yourself with "Apply credits" on the page, or `pnpm credits:run --month <m> --apply --staff <id>`.
5. Hold a month if something is unclear (a disputed figure, an outage the terms do not count):
   "Hold month" on the month's page. A held month is still computed, but nothing is applied, by
   hand or by the run. "Release month" lifts it; the run then applies it on its next run.
6. Waive one tenant: "Waive" on its `computed` row, with a reason (500 characters at most). The
   row becomes `waived`, is never applied and is kept as the record. Only a `computed` credit can
   be waived.
7. Apply early: "Apply credits" (a confirmation asks) or `--apply` with `--staff`, before the 5th
   or on a held month that you released. Applying twice credits once: the key
   `credit:<tenant id>:<YYYY-MM>` and a look-up of the customer's balance make it safe to repeat.
   The page shows "Applying finished: N credited" and lists the tenants it could not do.

**A tenant that failed** is shown by tenant and code; the row stays `computed` and the next apply
or run tries it again. By code:
- `resource_missing`, `no_customer`: the Stripe customer is gone or the tenant has none. Fix the
  customer at Stripe or in `auth.organization.stripe_customer_id`, then compute again and apply.
- `fee_unknown`: an invoice has no total without tax; look at the invoice at Stripe.
- `period_over_month`: an invoice line covers more than a month (a yearly price). Only monthly
  prices are credited; waive the tenant and credit it by hand at Stripe by the terms of service.
- `amount_mismatch`: Stripe already has a balance transaction for this tenant and month with
  another amount or currency (for example after a change of the figure). Look at the customer's
  balance at Stripe; delete nothing there. Waive the row or fix the cause, then compute and apply.
- `row_changed`: someone changed the row while it was applied. Just press apply again: the call
  finds the transaction at Stripe and reuses it.
- `idempotency_error`, `rate_limit`, `api_connection_error`, `stripe_error` or another Stripe
  code: a Stripe fault or limit. Wait and press apply again.
- A month the page or command refuses: `no_uptime` (no figure: type it), `uptime_failed` (the
  source did not answer: check the token and ids, or type the figure), `month_not_over` (wait
  for the 1st), `month_held` (release it), `not_computed` (compute first; a changed figure or
  schedule makes a month "not computed" again).

**Check a credit at Stripe.** Dashboard, Customers, the customer, "Balance" (the credit shows as
a negative balance until an invoice uses it) and its balance transactions: one of minus the
credit, described "Service credit <month>" with the tenant id and month in its metadata. The
customer's next invoice shows "Service credit <month>" taken off, and the transaction's id is
the row's `stripe_txn_id`.

**A tenant that was deleted** keeps its credit rows (`platform.service_credits` has no foreign
key and the app cannot delete from it); they are the owner's financial record.

## Temporary objects are off for the app roles

This keeps a database session of the app from creating temporary types or tables, which
could take the place of a name inside a function that runs with the owner's rights (track TSEC1,
`docs/ARCHITECTURE.md` section 21).

**Check.** Connected as `erp_client`, `select has_database_privilege(current_user,
current_database(), 'TEMP')` answers `f`.

**Repair.** Connected as the role that owns the database (at a hosted provider the project's
owner role, not `erp_migrator`), run `REVOKE TEMPORARY ON DATABASE <database name> FROM PUBLIC;`
on each database, platform and tenant.

**When to run it again.** After "Come back at another host from the nightly copy" and after any
restore into a new database: the privilege belongs to the database, not to a copy of its
content. Migration `0095_revoke_temp_from_public.sql` does it by itself only where `erp_migrator`
owns the database. `pnpm isolation:probe` does not read it yet (finding F-18).

## Statements are not compiled (`jit`)

PostgreSQL compiles a statement it expects to be expensive before it runs it. Where it expected wrongly, a press took one to three seconds while rows were locked. So `jit` is off on every database of ours, platform and tenant, for every role but `erp_migrator` (migration `6192_no_jit.sql`).

**Check.** On a new connection as `erp_client`, `show jit` answers `off`.

**Repair.** As the role that owns the database (at a hosted provider the project's owner role), run `ALTER DATABASE <database name> SET jit = off;` on each database, platform and tenant. A connection that is open keeps what it had until it closes: behind the pooler a restart of the servers is not enough, its own connections must have closed too. Set by hand, it reaches `erp_migrator` as well, which is harmless.

**When to run it.** Once where `erp_migrator` does not own the database: there migration `6192` changes nothing, the release goes on, and its log does not say so; only the check tells. And again after any restore into a new database, whoever owns it: the setting belongs to the database, not to a copy of its content, and the copy counts the migration as done.

**Back.** `ALTER DATABASE <database name> RESET jit;`, as the same role. One statement that gains from compiling asks for it in its own transaction: `select set_config('jit', 'on', true)`.

## Create the first staff owner, and recover staff access

Use this once on a new hosted database, and again if no active staff user holds `staff.manage` any more (everyone with it was disabled or lost it). Set the hosted environment variables of `docs/HUMAN_TODO.md` item 7.1, then run:

```sh
pnpm staff:owner -- --email you@yourcompany.com --name "Your name"
```

The command takes the staff change lock (`lockStaffChanges`) and waits while a staff change is in progress. It refuses with exit 1 when an active owner exists. It prints the staff id, the admin address and the database host and name it wrote to: check that host before you trust the result. Each run leaves one `staff:owner` row in `platform.staff_audit`. The authenticator is set up at the first sign-in to the admin app.

To recover when nobody holds `staff.manage`, run the same command with `--another`. Warning: `--another` on an address that already exists removes that person's enrolled authenticator, so they enrol again at their next sign-in.

The command also ends that person's staff sessions, so they sign in again. Set `PLATFORM_DATABASE_URL` as item 7.1 shows: with only `ADMIN_PLATFORM_DATABASE_URL` set the command refuses, because it would otherwise write to the local dev databases.

After that, manage staff in the admin app under Staff: roles at `/staff/roles`, users at `/staff/users`.

### A staff member without an authenticator

A new staff member has three days to sign in with the emailed code and set up an authenticator. Whoever has no
authenticator at the release of this rule gets three days from migration `1290` on. After that the emailed code
opens nothing for them: the sign-in page says that the time is over. A staff member with an authenticator notices
nothing.

- **Somebody else can sign in and manages staff:** Staff, Users, "Open setup again" at that person. They have three
  days again; the staff log has a row `staffUsers.openEnrolment`.
- **It is the first or the only staff account, or nobody who manages staff can sign in:** run on the database, with
  the environment of the section above:

  ```sh
  pnpm staff:owner -- --email you@yourcompany.com --name "Your name" --another
  ```

  It makes the account an owner, removes its authenticator, ends its sessions and gives it three days from now, with
  a row `staff:owner` in the staff log. Sign in within the three days and set the authenticator up. Its
  passkeys stay: if somebody else got into the account, delete its rows of `staff.passkey` too. There is no way
  over the network, on purpose. This is also the way back from a lost phone of the only owner.
- **The command cannot run:** connected to the platform database as the role that owns its tables
  (`erp_migrator`), open the setup of that one account (its address in lower case), then sign in:

  ```sql
  update staff."user" u set enrol_until = now() + interval '3 days', two_factor_enabled = false
   where u.email = 'you@yourcompany.com' and not exists (
     select 1 from staff.two_factor f where f.user_id = u.id and f.verified is not false);
  ```

  This leaves no row in the staff log: write down who did it and why. It helps only an account that has no
  authenticator and is not disabled.

The alert `staff_not_enrolled` (warning, one for each person, looked at once an hour) says that a staff member who is
not disabled has had no confirmed authenticator for a day. It names the staff id; the page Users shows who has none.
Ask the person to set it up, or disable the account. It resolves at the next look after that.

## Switch the file scanner on (before the first customer uploads)

**When.** Together with the file store, and before the first customer uploads a file: GuardDuty Malware
Protection for S3 with object tagging on (`docs/HUMAN_TODO.md` item 2.13), then `FILES_SCAN=guardduty`
(item 5.T03-1). It scans and tags only objects uploaded after it is on. Files from before need a scan
on demand; until then they stay `scanning`, nobody can download them, and `files.sweep` fails once a
day per tenant with their number.

**When `files.sweep` fails with "attached file(s) without a verdict".** Look at the tag
`GuardDutyMalwareScanStatus` of an object of that tenant (`t/<tenant id>/<file id>`):

- no tag: the object is older than the scanner, or tagging was off. Scan it on demand.
- `ACCESS_DENIED`: the role of GuardDuty may not read the object. Repair the role, scan it on demand.
- `FAILED`: an internal error of GuardDuty. Scan it on demand.

The next daily sweep asks for the verdict. A file with the tag `UNSUPPORTED` (password-protected, too
large) is not among them: it ends as `failed`, stays with its record and is never served; the person
uploads it again without the password.

## Move old logos to the object store

Before the object store exists every logo is a row of `tenant.files`. Once the bucket variables
(`FILES_S3_BUCKET` and the three that go with it, `docs/HUMAN_TODO.md` item 5.T03-1) are set, new logos
go to the bucket and old ones keep being read from the database. `pnpm files:move-logos` copies the
old ones to the bucket; every logo URL keeps answering while and after it runs, and nothing is
deleted from `tenant.files`.

**When.** Once, after the bucket variables are set in the environment of the shell you run it from
and the release that carries them is live. It can be run again at any time and can be stopped and
started again: a logo whose id is already in `tenant.file_objects` is skipped.

```
pnpm files:move-logos                       # every tenant of the database in the environment
pnpm files:move-logos --tenant <tenant id>  # one tenant
pnpm files:move-logos --target dev          # a local database (dev, test, split, e2e, perf)
```

Without a bucket in production it prints `no object store (no bucket in production); nothing to
do` and changes nothing.

**Check it.** The last line is `files:move-logos ok (s3): <n> tenant(s), <m> moved, <k> skipped`; a
second run says `0 moved`. In the tenant database the two counts match:

```
select count(*) from tenant.files where kind = 'logo';
select count(*) from tenant.file_objects where kind = 'logo' and deleted_at is null;
```

The counts match only when no logo was saved after the bucket came: such a logo is only in
`tenant.file_objects`, so the second count can be higher. The check that always holds is that no
old logo is left without its copy; this must give 0:

```
select count(*) from tenant.files f
 where f.kind = 'logo'
   and not exists (select 1 from tenant.file_objects o
                    where o.tenant_id = f.tenant_id and o.id = f.id);
```

Then open one tenant's logo URL (`/api/files/<id>`): it must still show the logo. If the command
stops with an error, read it, fix the cause (usually the bucket variables) and run it again.

## A unique field that failed its check

A field marked `unique` is enforced only once the check of the existing records found no duplicate
(`docs/ARCHITECTURE.md` section 24.6). If it found some, the state is `failed` and nothing is
enforced for that field.

1. **Read the state.** As a person with the grant `customize`, call `records.uniqueStatus` with the
   record type; or in the tenant database:

   ```
   select field_id, state, duplicates, sample, started_at, finished_at
     from tenant.record_unique_fields where tenant_id = '<tenant id>';
   ```

   `building` is a check still running (a large type takes a while; the job works in the
   background); `active` is enforced; `failed` has `duplicates` (the number) and `sample` (up to
   20 record ids of duplicates).
2. **Find the duplicates.** Open the sample records. To see all of them, export the type with
   `records.exportCsv` and look for repeated values in the column of the field (text, e-mail, phone
   and URL compare without case). Ask the customer which record to change or delete; never delete
   one for them.
3. **Check again.** After the duplicates are gone, call `records.uniqueRecheck` with the field id
   (the feature `builder` and the grant `customize`). The state goes back to `building`, the job
   `records.unique.build` runs, and the state becomes `active` or, if some remain, `failed` with
   the new number.
4. **If the state stays `building`.** Check that the job workers run (the sections "Run the job
   workers" and "Failed jobs"): the job is `records.unique.build`, queue `bulk`.

## Where the service keys live (9 December 2026)

The owner's service keys are Vercel team shared environment variables (encrypted): `RESEND_API_KEY`
(production, preview, development), `SENTRY_DSN` and `BETTERSTACK_API_TOKEN` (production). Also
`RENDER_API_KEY` and `NEON_API_KEY`. The
Sentry project is `vanyre-group/vanyre-server` (EU region). Only the names are written here; the
values never enter the repository. Build sessions do not use these keys: every live check stays
one the owner starts (`docs/HUMAN_TODO.md`).

The Neon project exists (created 25 December 2026): `vanyre-erp` (id `rough-pine-19978355`),
organisation VANYRE AI, region `aws-eu-central-1`, PostgreSQL 16, Scale plan. Build sessions do not touch it. Setting it up (roles, `pnpm db:migrate`
against it) is the owner's step at go-live (`docs/HUMAN_TODO.md`).

## Resume a workspace's paused email

A workspace's external mail (anything to people outside it) pauses by itself when, in the last 7 days, at least 100 of its external messages reached a final status and more than 5 % bounced or more than 0.1 % were complaints. Mail to its own members keeps going. The workspace's alert address gets an email, and the Email page of the workspace shows a banner. Staff can also pause one by hand.

1. In the admin app, open Email (`/email`). Under the paused workspaces find the name and the reason (`bounce_rate`, `complaint_rate` or `staff`).
2. Read the log to see why: sign in as the workspace's user (see "Sign in as a customer's user"), open Settings, Email, Log, and filter by status `bounced` or `complained`. Look for a list with old or mistyped addresses, or mail the recipients did not expect. The log keeps recipient, sender, kind and status, never a subject or text. Bounced and complained addresses are suppressed already.
3. Talk to the customer. Resume only when the cause is gone.
4. On the staff Email page choose Resume for that workspace and write the reason; it is kept in the staff audit. The count restarts: only messages sent after the resume count towards the next pause.
5. If the same workspace pauses again, keep it paused and ask Resend whether its domain's reputation is kept apart from the others (`docs/HUMAN_TODO.md`, item 12.T09C-1).

## A sending domain that fails

A workspace can send tenant mail from its own domain once the domain is verified. If a verified domain stops verifying (a DNS record was removed, the provider reports it failed), the daily check marks it `failed`, mail from that workspace goes from the fallback sender (`"<workspace> via <platform name>"`) at once, the workspace's alert address gets an email, and the Domains tab of its Email page shows the domain as failed. Mail is not lost and nothing is held. A pending domain that stays unverified for 7 days also becomes `failed`.

1. On the staff Email page filter the domains by `failed` to see which ones and for which workspace.
2. Ask the customer to open Settings, Email, Domains. The page shows the records they must have in DNS (DKIM, the return path for SPF, the MX for bounces) and DMARC advice. Compare them with the DNS of the domain, for example `dig TXT resend._domainkey.<domain>` and `dig TXT _dmarc.<domain>`.
3. After the records are fixed, "Check now" on the Domains tab (20 checks an hour per domain) asks the provider to verify again; a verified domain is used again from the next message. A `failed` domain is not asked by the daily check again, so "Check now" is needed.
4. If the provider says failed while the records are right, check the domain at the provider's dashboard; remove the domain and add it again if it stays stuck.

## Orphan domains at the email provider

Every sending domain of a workspace exists twice: a row in `platform.email_domains` and a domain at the email provider (Resend). Deleting a workspace deletes the row and tries to delete the provider's domain; if that failed the provider keeps a domain that nothing owns, and it counts against the provider's domain limit (`docs/HUMAN_TODO.md`, item 12.T09C-2).

1. Set `RESEND_API_KEY` and the platform database address in the shell, as for the other tools.
2. Run `pnpm email:orphans`. It prints each domain the provider holds that no row holds, then `orphans: N`. The platform's own sending domains (the ones of `APP_DOMAIN` and `FALLBACK_EMAIL_DOMAIN`) are never listed.
3. Read the list. When every name belongs to a deleted workspace, run `pnpm email:orphans --remove`. It prints `removed ...` for each and `removed: N`, and exits 1 when a removal failed; run it again.
4. Do this after deleting workspaces, and when the count on the staff Email page nears the provider's limit.

## Device copies: AUTH_SECRET rotation and switching them off

- Rotating `AUTH_SECRET` signs everyone out (sessions no longer verify) and also changes the device
  key that `deriveDevice` derives from it, so every copy on every device becomes unreadable. Nothing
  else has to be done: the next sign-in is a new session with a new key and store id, `device.open`
  answers `fresh`, and the old entries are wiped and deleted at the next start. Nothing readable
  was in them (only names, sizes, times and versions).
- `AUTH_SECRET` is also the key of the note of names that customers had connected
  (`platform.hostname_holds`, free website addresses too) while `HOSTNAME_HASH_KEY` is empty. Before the change, put the old
  value of `AUTH_SECRET` into `HOSTNAME_HASH_KEY` of the client project of every
  region, the same value in each, and leave it there. Without it
  the domains of customers who left are forgotten; those connected now, closed workspaces included,
  are noted again within an hour or so (job `domain-notes`), and a customer who was told a TXT record
  gets another value.
- A tenant switches its copy off itself: Settings, "Data on devices", "Keep nothing on devices"
  (needs the grant `customize`). Each open page and each device follows at the next start, when the
  page is shown again, or within about 15 minutes, and wipes its copy.
- Staff switch the whole feature off for one customer by removing the feature `device.copy` (see
  "Turn a feature on or off for one customer"); the copy is wiped at the next start. The feature is
  off in every plan.
- A support sign-in never writes a copy and wipes the one of the same browser's user.
- The fastest wipe for one person is signing out: it deletes every profile of the address.
## Notifications: an email stuck in "sending"

A notification email is sent by the job `notifications.deliver`. It claims the row with a plain
commit (`email_state` from `queued` to `sending`, `email_at` set), sends the email outside any
transaction with the idempotency key `<job>:<event id>`, and records the result (`sent`, `failed`
or `skipped`) in the job's one final commit. If the process dies between the claim and the final
commit, the row stays `sending`.

- A run that finds `sending` younger than 10 minutes does nothing and returns `again`: the next run
  looks again. An older `sending` is claimed again and the email is sent with the same idempotency
  key, so the provider does not send it twice. Nothing needs doing in most cases: wait 10 minutes
  and the next run settles it.
- To see the rows (as the migrator, in the tenant's database):
  `select id, user_id, email_state, email_at from tenant.notifications where tenant_id = '<tenant id>' and email_state = 'sending' order by email_at;`
- Act only when a row is `sending` and older than an hour: look at "Failed jobs" for
  `notifications.deliver` (`jobs.failures`, the code only) and check that a worker is alive. Fix
  the cause (no `RESEND_API_KEY`, a worker down) and the next run sends it; do not edit the row.

## Notifications: a digest that failed

`notifications.digest` runs hourly and sends one summary email per user once their local hour is at
or after their digest hour and the summary of that local day was not sent. Its rows (`email_state =
'digest'`) end `sent`, `skipped` (the person is no longer a member, or no email key and no fake
inbox is set) or `failed` (no host, the provider refused). A `failed` row is not sent again.
An error before the send (reading the rows, rendering) fails the run after the day is claimed: the
rows stay `digest` and go into the next local day's summary. To see them:
`select user_id, count(*) from tenant.notifications where tenant_id = '<tenant id>' and email_state = 'digest' group by user_id;`
Act when many rows stay `digest` for more than a day (check the failed jobs, the worker and the
email key) or `failed` rows pile up (check the provider's dashboard).

## Push: rotate the VAPID keys

1. `pnpm push:keys` prints a new key pair.
2. Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:` address) in the
   client and worker hosting projects and redeploy both.
3. Every existing subscription was made with the old public key and stops working: the push
   services refuse it and the rows are removed over time (the cleanup also removes a subscription
   that failed 10 times). People turn push on again with the push button on their notification
   settings, once it is built (`autobuild/UI_DEFERRED.md`; until then nobody can).
4. What people see: no push on their devices until they turn it on again; the inbox and emails are
   not affected.

## Move the records to the split tables after a release

Since track T02B a workspace's records live in one of two places: the old tables, or the new split
tables (the same records, cut into 32 parts so that a very large workspace stays fast). A release
that brings the split tables moves every workspace over by itself, while people keep working; the
old tables are not deleted and keep their rows. Nothing about the move is visible to users. At
most a save of one workspace waits a few milliseconds, once.

**Steps, at every release** (after `pnpm db:migrate`, see "Run migrations and online steps"):

1. Deploy the new build, then wait until the old build has stopped answering requests.
2. Run `pnpm db:online` once, with the same variables as `pnpm db:migrate` (the direct address).
   Since track TS6B: from the first database that only the registry knows, set `DATABASE_SECRET_KEYS` beside the two addresses. Without it the run names that database and ends with an error.
3. Confirm with `pnpm db:storage status`. It must print `default split`, `legacy 0`, `copying 0`
   (and `split <n>`, the number of workspaces). If you reach several tenant databases, the same
   lines appear under `database <id>: default split`. A line `database <id>: not reached by this
   target` means that database's variables are missing; set them and run the command again.

**What the log lines say.** The step prints one line per workspace and a closing line:

```
records-split: tenant <id>: <rows> rows in <ms> ms, longest lock <ms> ms, repaired <n>
records-split: database <id>: default split after walk <n>
records-split: done: <tenants> tenants, <rows> rows in <ms> ms, longest lock <ms> ms, repaired <n>
```

"Longest lock" is how long saves of that workspace had to wait; it should be a few tens of
milliseconds (the limit the build was accepted on is 500). "Repaired" counts records the final check
found missing in the new table and copied; 0 is normal, a small number means a save came from the
old build at the last moment and was caught, and it is not an error. A line `records-split: tenant
<id> is in database ..., which this run does not reach` stops the step with an error: that
tenant's database has no variables in this run; set them and run the step again.

**Stopping and running again.** The step can be stopped at any time (close the terminal, press
Ctrl-C, lose the connection). Run `pnpm db:online` again: it continues where it stopped and a
second run on a finished database changes nothing. While a workspace is being moved, the old
build, if it is still alive, keeps working: its changes are noted and copied again. That is why
the step is run after the old build has stopped (step 1): it then has almost nothing left to copy
again.

## Put one workspace back on the old tables

This is an emergency tool, for the case that one workspace shows wrong or missing records after the
move and Claude has not yet found the cause. It does not repair anything by itself.

```
pnpm db:storage revert --tenant <workspace id>
```

Use the same variables as for `pnpm db:online`. What it does: it takes the workspace's lock, copies
every record of the split tables back into the old tables where the old one is missing or older
(and removes an old record that was removed later), replaces the old index entries, and marks the
workspace `legacy`. **While it runs, the workspace's saves wait** until it ends (a save that waits
longer than its time limit fails with an error, and can be tried again); reading is not stopped. The
command itself waits up to 10 seconds for the lock. It prints one line `tenant <id>: reverted from split to legacy: ...`.
A workspace that is `copying` (being moved) is refused: wait until its move ends. A workspace
that is already `legacy` is left as it is.

**Afterwards the workspace stays `legacy`.** `pnpm db:online` does not run its step again once it is
done, so nothing moves the workspace back by itself. `pnpm db:storage status` shows it as
`legacy 1`; that is expected until Claude has found the cause and moved it again. The split tables keep their
rows. Never run this for all workspaces in a loop.

## A large list cannot be loaded (QUERY_LIMIT)

A workspace that holds many records of one kind (a record type with 25,000 or more) is protected
against a list or a figure that would take the database too long. A list, board, chart or figure
then shows "could not be loaded" instead of its content, because the system refused the question or
stopped it after 2 seconds. In the technical log and the answer of the system the error is called
`QUERY_LIMIT`, and it has three codes:

- `FILTER_NOT_INDEXED`: the record type has 50,000 or more records and the list filters or sorts by
  a field that has no index. The list was refused at once (nothing was read). The answer names the
  field to index.
- `FILTER_INDEX_FILLING`: the field is already marked `indexed`, but the system is still preparing
  the index. Nothing is wrong; try again in a few minutes. The answer names the field.
- `QUERY_TOO_SLOW`: the question was started and stopped after 2 seconds. With a field named, indexing it
  would help; without one, no index can help (a filter on long text, a sort by the time of the last
  change, a total) and the list or figure has to ask less, for example filter by an indexed field.

Below 25,000 records of a type nothing is ever stopped or refused. A count of 10,000 or more is shown
as "10,000+" (not an error). Counts of records are refreshed every 10 minutes.

**To cure it.** Flag the named field `indexed` in the workspace's configuration and publish it: in
the record type's field set `"indexed": true` (it works for number, date, date-time, choice,
relation, user, text, email, phone and URL fields), apply the draft and publish (`builder.draftApply`,
`builder.publish`). The builder screen has no "Indexed" checkbox yet (the screen is deferred), so
Claude does this through the configuration. Publishing starts the background job
`records.index.fill`; it waits at least 60 seconds, then fills the index 1,000 records at a time
for about 5 seconds per run, and runs again until the field is ready. Expect about a minute
before it starts. On the local machine the build's own test fills 100,000 records in a few
seconds of work; a type with millions of records takes minutes. The time on the hosted database
is not measured yet. The job
needs a worker, or the scheduled call, which runs it within about a minute. The list answers
normally once the field is ready. Until then the answer is `FILTER_INDEX_FILLING`.

**Staff can read the numbers** through the staff procedure `recordStorage.tenant`: for one
workspace, whether it is `legacy`, `copying` or `split`, the number of records of each record type
with the time of the count, and the indexed fields still being filled and since when. (Its page in
the staff app is not built yet; Claude reads it through the API.) A field that stays "filling" for
much longer than expected: check that the job queue is running ("Failed jobs", "When no worker is
alive (drain mode)").

## Comments: a mention that notified no one

A person was mentioned (or replied to, or owns the record) and sees nothing in their inbox. Check in
order:

1. The tenant has the features `records.comments` and `notifications.inbox` (admin app, the
   customer's features). Without `notifications.inbox` the job runs and writes nothing.
2. The person may read the record: `comments.notify` tells only people whose own record store
   answers the record now. Someone who lost the right, left the tenant or is not a member is skipped
   on purpose. A mention of an id that is not a member of the tenant stays plain text.
3. Their notification preferences for `comment.mention`, `comment.reply` or `comment.on_owned`
   (the inbox channel may be off). Also, the author is never told, and a person gets one
   notification per comment, with the first kind that fits them.
4. The job `comments.notify`: look at "Failed jobs" (`jobs.failures`) and the job tables as in
   "Notifications: an email stuck in "sending"" and check that a worker is alive. A run that
   finishes cleanly with nobody to tell is normal. A second run of the same comment creates
   nothing (dedupe key `comment:<id>`).
5. Do not insert into `tenant.notifications` by hand.

## Comments: take a comment down

A member with the grant `customize` (or the comment's author) removes a comment with
`comments.remove` (the comment id and the record's type and record id). The row stays: `body` and
`mentions` are emptied and `deleted_at` is set, so replies keep their place; nothing else of the
text is kept. The audit log has the row `comment.deleted` with identifiers only. A deleted comment
with no live reply no longer appears in `comments.list`; with one it appears as deleted, without a
body. A support session writes nothing. The tenant's feature `records.comments` must be on for the
call.

## Deploy the repository as it is (track TDEP)

A plain Vercel deploy of the committed repository works; nothing is built by hand. The
`buildCommand` of `apps/client/vercel.json` and `apps/admin/vercel.json` is
`pnpm build && node ../../tools/build/functions.mjs <app>` (`client` or `admin`).

- It writes `apps/<app>/.vercel/output` (Build Output API v3): `static/` (the Vite build),
  `functions/api/index.func/index.mjs` with its `.vc-config.json` (Node 22, `maxDuration` 30), and
  `config.json` (the filesystem handle and the app's crons from `apps/<app>/server/crons.json`).
- The function is `apps/<app>/server/hosted.ts` bundled by esbuild into one module with every
  `@erp/*` package and every dependency inside, so nothing imports a `.ts` file or a workspace
  package when it runs. The hosted entries are `apps/client/server/hosted.ts` and
  `apps/admin/server/hosted.ts`.
- `vercel.json` stays the only source of the headers, the rewrites (`/api/*` to `/api/index`) and
  the region (`fra1`): Vercel merges them with the output itself, so the build does not write them.
- A plain Vercel deploy from git and the CI deploy (`vercel build`, then `vercel deploy
  --prebuilt`) both run this build command.

`pnpm check:deploy-build` (it also runs inside `pnpm verify`) proves it on your computer. For each
app it builds the function as the buildCommand does, scans the bundle, copies the function out of
the repository and starts it with plain `node` (no tsx, no loader), then calls it over HTTP. When
it fails, the message says:

- `unresolved @erp/ module <name>`: the bundle still asks for a workspace package at run time.
  Look at the package's `exports` and at how `server/hosted.ts` reaches it.
- `does not start under plain node: <first error line>`: the built function crashes when it starts
  (a missing module, a `.ts` file, a syntax plain node does not read). The first error line is the
  cause. A function that does not listen and answer every call within 30 seconds is killed with
  `no answer within 30 s, killed`; `esbuild could not bundle: <warning>` means esbuild left code
  out of the bundle (a dynamic import, a `require`, `__dirname`).
- `.ts import left in the bundle: <path>`: a `.ts`, `.tsx`, `.mts` or `.cts` file is imported from
  outside the bundle; `@erp/ import left in the bundle: <path>` is the same for a workspace package.
- `external outside the allowed list: <module>`: a dependency was left out of the bundle. Only
  Node's own modules and `pg-native` (which `pg` requires only inside `try`) may stay outside.
- `<call> answered <status>: <body>`: a call did not answer as expected. The checked calls are
  `/api/health` (200 and `ok: true`), the cron route with `CRON_SECRET` (200) and a session route
  (any answer below 500); for the admin, `/api/health` with `TENANT_SECRETS_KEYS` set
  answers 503. The body and the function's stderr follow the message. The functions use a scratch
  database of their own (`erp_deploy_build_<pid>_<hex>`, made and migrated at the start of the run
  and dropped at its end, never erp_test); `the scratch database could not be made` or
  `database-unavailable` means the local database is not running (`pg_ctlcluster 16 main start`,
  then `pnpm db:setup`).

## Test hosting on a shared platform domain (track TDEP)

A free test on `*.vercel.app` (for example Vercel Hobby). It is a test, never the real domain, and
never for customers: both apps sit on one shared domain, workspaces are created by staff only, and
production refuses the mode. Set these in each project (the other variables as in "First
deployment" and `.env.example`):

| Variable | Client project | Admin project |
| --- | --- | --- |
| `DEPLOY_MODE` | `test` | `test` |
| `APP_ENV` | `staging` | `staging` |
| `TENANT_DOMAIN` | `vercel.app` | `vercel.app` |
| `APP_DOMAIN` | the client project's host, e.g. `erp-test.vercel.app` | the same value |
| `ADMIN_HOST` | the admin project's host, e.g. `erp-test-admin.vercel.app` | the same value |
| `CRON_MODE` (build variable) | `external` on Hobby | `external` on Hobby |

`APP_DOMAIN` and `ADMIN_HOST` are each one label under `vercel.app`, not a reserved name (`app`,
`admin`, `www`, ...) and different from each other. `APP_ENV` must be a plain name such as
`staging` (set `APP_ENV=staging`); `production`, `development`, `test` and empty are refused.

**The order:**

1. Deploy both projects (Vercel assigns their `*.vercel.app` hosts; set the variables above to
   those hosts and redeploy if they were not known before).
2. Create the staff owner: `pnpm staff:owner` prints `https://<ADMIN_HOST>` as the address to sign
   in at (not `admin.<APP_DOMAIN>`).
3. Add the `<name>.vercel.app` alias of each future workspace to the client project (a domain
   under `vercel.app` is added to the project in Vercel, as an alias).
4. Create the workspace from the staff app. Self-signup is refused in test mode (`signup.start`
   and `signup.status` answer `VALIDATION`, issue `self_signup_off`).

What is refused: with `DEPLOY_MODE` set, `APP_DOMAIN` and `ADMIN_HOST` never resolve to a workspace
(staff creation of such a name answers `reserved_subdomain`). When the mode cannot be honoured (an
unknown `DEPLOY_MODE`, `APP_ENV` empty, `production`, `development` or `test`, `TENANT_DOMAIN` not
`vercel.app`, an `APP_DOMAIN` or `ADMIN_HOST` that is not one label under it, or the two equal)
both APIs answer 503 on every route, and `/api/health` gives the reason `deploy-mode-invalid`; the
function log names the problem (`api: refusing to serve: <problem>`, `admin api: refusing to
serve: <problem>`).

To leave test mode: empty `DEPLOY_MODE` and `ADMIN_HOST`, set `APP_ENV=production`, `TENANT_DOMAIN`
and `APP_DOMAIN` to the real domain as in "First deployment", and redeploy. Production refuses the
mode on purpose: `DEPLOY_MODE=test` lifts the rule that `APP_DOMAIN` and `TENANT_DOMAIN` may not
sit one under the other, which only a shared platform domain can need.

## Background work without an every-minute cron (track TDEP)

Vercel Hobby refuses a cron that runs more often than once a day. On that plan build both
projects with the build variable `CRON_MODE=external`: `config.json` then has no cron and the
deployment is accepted. Empty (the default) keeps the every-minute cron; any other value fails the
build.

Then an external monitor (the test used Better Stack) calls `GET` or `POST
/api/internal/cron` of each project (client and admin) with the header `Authorization: Bearer
<CRON_SECRET>` (or `x-cron-secret: <CRON_SECRET>`; `packages/server/src/routes/cron.ts`) every 15
or 30 minutes; 15 minutes is the recommended interval. Each call runs one bounded drain pass of
the waiting jobs (up to 12 seconds) and, on the client project, the sweep, as in "When no worker
is alive (drain mode)"; the admin project's call drains the staff queue only.

What changes: background work (invitation emails, automations, imports) waits up to one interval
instead of about a minute, and the work the sweep does (usage, custom-domain checks) runs less
often. Nothing in the code is weakened, and a worker host, when you add one, still takes over
("Run the job workers"). The header value is a secret: keep it in the monitor's secret field, never
in the URL. See also "Uptime from outside" for the monitors and the check by hand.
## Inbox: a channel in error

A channel whose sign-in or connection failed is `error` (the poll sets it; `inbox.channels.list` shows `status` and `lastErrorCode`). To handle it:

1. Read `last_error_code` in `tenant.inbox_channels` (or `lastErrorCode` from `inbox.channels.list`): `auth_failed` (wrong or revoked password), `tls` (certificate or port), `timeout` or `connect_failed` (host unreachable), a gate code such as `host` (the host is private or refused by the outgoing-call gate), `secrets_unavailable` (the sealing key is missing in this environment).
2. Test it: `inbox.channels.test` with the channel id (at most 10 tests an hour for one channel, then `rate_limited`). It returns `{ ok, code }`.
3. Rebind: fix the cause, then `inbox.channels.update` with `expectedVersion`, giving the new secrets again (a changed host needs its password given again: `secret_required`) and `status: "active"`. The next poll (within 60 seconds) clears the error. Mail that arrived meanwhile stays in the mailbox and is read then; nothing is lost.
4. If the tenant changed the CRM so the binding no longer fits, the answer is `inbox_binding_stale`, not a channel error: publish a fitting version and call `inbox.settings.bind`.

The live mailbox check is `pnpm test:live inbox-email` (`docs/HUMAN_TODO.md`, 9.TINB-1).

## Inbox: routes out of step

`platform.inbox_routes` maps a provider account to its tenant. The schedule `inbox.routes.reconcile` runs daily for every tenant with `inbox.core` and compares the routes with the tenant's channel rows: it releases a route whose channel does not exist (after 900 seconds, so a channel being created is not taken), and claims one a channel lacks. An account claimed by another tenant stays with that tenant and the run reports `inbox_route_taken` (`ROUTE_TAKEN`) in the event `inbox.routes.reconciled`; the channel that lost it receives nothing. To resolve: find which tenant holds the route (`platform_api.inbox_route_find(kind, externalId)`), decide with the owner of the account who keeps it, remove the channel of the other tenant (`inbox.channels.remove` releases the route), then update or recreate the channel of the right tenant.

## Inbox: personal data and deleting a tenant

`tenant.inbox_identities` and `tenant.inbox_identity_keys` hold personal data (names, email addresses, phone numbers). The erasure of one person (T12I) must erase their rows in both tables, as well as their records. Deleting a tenant (`packages/server-admin/src/procedures/delete.ts`) removes its `platform.inbox_routes` rows since TINBS01.
Since TINB4: `tenant.inbox_lead_assessments.written_values` (and `pending_values` of a write under way) and the conversation keys of `tenant.inbox_identity_keys` hold personal data too, so an erasure of one person (T12I) clears them, with that person's rows of `tenant.inbox_identity_confirmations`.

## Inbox: a Meta token was revoked (track TINB2)

A channel goes to `error` with `lastErrorCode` `connection_revoked`, and the workspace's administrators get `inbox.channel.error` once. It is found by a webhook (WhatsApp: the app was removed from the business account) or by a send that Meta refuses for the token or its permissions; the failed message keeps its Graph code.

The administrator: makes a new token in Meta, saves it on the connection (`connections.update`, the secret `accessToken` or `pageAccessToken`), runs `inbox.channels.test` (it proves the account again), then `inbox.channels.update` with `status: 'active'`, and retries failed messages (`inbox.messages.retry`; a WhatsApp reply older than 24 hours needs a template). `lastErrorCode` may still show the old code after the reactivation. Webhooks of a channel in `error` are still stored.

When the app was removed from the account, a new token alone brings no webhooks back: subscribe the account to the app again too (`docs/HOWTO.md`, "Connect a Meta channel", step 3).

If the account now belongs to another workspace of the platform, remove the old channel (`inbox.channels.remove`): until then its route stays, its messages keep arriving there and the new owner is refused `inbox_route_taken` (finding F-TINB2-4).

## Inbox: Meta retries and the 503 answer (track TINB2)

`POST /api/inbox/hooks/meta` answers `503` with `retry-after` when one part of a body failed (log line `inbox: hook_failed kind=meta`) or a delivery status arrived before the send had stored its message id. Meta delivers the whole body again; parts already stored are not stored twice. Repeated `503`: read the `hook_failed` lines and fix the cause (database, tenant). A `401` for every delivery means `META_APP_SECRET` does not match the app; a `403` on the handshake means `META_WEBHOOK_VERIFY_TOKEN` does not. The route is also behind the open-route limiter of `/api/inbox/hooks/*` (600 calls a minute per address).

## Inbox: rotate a website chat key (track TINB2)

`inbox.widget.rotateKey` with `{ id, expectedVersion }` gives the channel a new signing secret and ends every visitor session at once; visitors start again. The public key and the website snippet do not change. To stop the chat altogether, set the channel `disabled` or remove it.

## Inbox: an email channel stuck unverified (track TINB2)

`inbox.channels.list` shows `unverified`. Call `inbox.channels.verify`: it reads the mailbox, or sends a new message. Read `lastErrorCode` and the answer's `state`:

- `suppressed`: the address is on the workspace's suppression list. Check `emailSuppressions.check`, lift it with `emailSuppressions.remove`, then verify again.
- `send_failed`: the platform could not send; check `EMAIL_FROM` and the email provider, then verify again.
- `inbox_route_taken`: another workspace holds the address; it must remove its channel first.
  The answer's `state` is then `taken`.
- `rate_limited`: at most 5 messages a day per channel, 5 per address and 20 per workspace.
- `pending`: the message has not been found yet. It must reach the folder the channel reads (check spam rules and the IMAP settings). A token is good for 24 hours.

`send_failed` and `rate_limited` come as the code of a refused call (`VALIDATION`), not as a `state`.

Replies queued meanwhile are held and fail after 24 hours with `channel_unverified`.

## Inbox: personal data of website chat sessions (track TINB2)

`tenant.inbox_widget_sessions` holds personal data: `profile` (name, email, phone as typed), `ip_hash` (a keyed hash of the address), `origin` and `visitor_id`. `visitor_id` is the visitor's `external_id` in `tenant.inbox_identities`, which links the two. The erasure of one person (T12I) must erase these rows too, besides the identity tables above. No job deletes expired sessions. Deleting a tenant removes its tenant tables and routes.

## Workflows: a stuck run

Use this when a workflow's run does not finish, or a person says "nothing happened".

1. Find it: `workflows.runs` (Settings, Workflows, Runs) filtered by workflow and status; the run's
   drawer (`workflows.runGet`) lists its step runs, each with its status and error code (the text of
   each code is in the catalog namespace `workflows`).
   The Settings screen is not built yet (`autobuild/UI_DEFERRED.md`): call the procedure.
2. Read the status. `running` is a step in progress or queued: wait a minute, the job `workflows.step`
   retries a transient error five times. `waiting` is a `wait` step until its time or an `approval`
   until a decision (or its escalation): nothing is wrong. `paused` means the tenant could not write
   (billing stage `restricted` or `shut`) when a writing step came up: the run goes on by itself when
   the tenant can write again; fix the billing stage first. `failed` carries its `error_code`.
3. `workflows.retry` starts the failed step again as the run's principal (same step run and command
   id, so a record written before the failure is not written twice). A run that failed with
   `principal_gone`, `role_gone` or `definition_stale` fails again until the person, the role or the
   formula is repaired.
   Correction to this item: `workflows.retry` takes a `failed` run only and starts the step it
   failed at as a new step run with a new command id; what the failed attempt already committed is
   not undone, so check the step's record before you retry.
   Correction (repairs 22 of chain E): the new step run goes on under the keys of what the failed ones
   had begun. A record they wrote is not written again (for 14 days, as long as `command_log` keeps a
   command), a message they sent is not sent again, and a call carries their `idempotency-key`. A
   system that knows no such key can still do a call twice, unless the first call is known to have been
   taken and the step keeps no answer (`saveAs`): look there before you retry. A call whose fate is
   unknown keeps its key at every retry; when the other system goes on refusing that key, look whether
   the first call arrived there, and if not start the workflow anew.
   A new run does every step again, also the mails, records and calls before the stuck step, and only a
   workflow with a button can be started by hand: a record, a schedule or an incoming call has to
   trigger the others.
4. Dead letters: a `workflows.step`, `workflows.trigger`, `workflows.fire`, `workflows.arm` or
   `workflows.escalate` job that failed its last attempt is in the jobs list of the admin app
   (Operations) with its error text; fix the cause (for example a feature key or a connection),
   then retry the job there or `workflows.retry` the run.
   Correction to this item: those jobs are rows of the staff procedure `jobs.failures` (filter
   by tenant), retried with `jobs.retry`. A `workflows.step` job that failed for good leaves no
   run `running`: on its last attempt it fails the step and the run with `retries_exhausted`;
   when the job ended outside its handler (the platform could not be read, the run was cut off
   at its time limit, the job expired without a runner) the job's own `failed` does the same, and
   the daily `workflows.cleanup` closes what both missed. So `workflows.retry` the run, not the
   job. A `workflows.fire` job that failed for good queues `workflows.arm`, which arms the
   schedule from now; the daily `workflows.cleanup` does the same for a schedule no job will
   fire. The missed time is not made up.

## Workflows: cancel all runs of a workflow

Use this when a workflow is doing something wrong and must stop now.

1. Disable the workflow first (the builder, publish with the workflow disabled), so no new run
   starts: a trigger of a disabled workflow is skipped (`disabled`).
2. `workflows.cancel` with `workflowId` ends every run of that workflow that is not over (`running`,
   `waiting`, `paused`); with `runId` it ends one. Open approvals of a cancelled run are closed and
   their notifications archived. A step that was already running may finish its last action.
3. Check with `workflows.runs` that no run of the workflow is still open.

## Workflows: raise a tenant's limits

Four limits keep a tenant's automation bounded: `workflows.runsPerMonth` (default 2000),
`workflows.callsPerMonth` (5000), `workflows.emailsPerDay` (200) and `workflows.active` (50 enabled
workflows). The tenant's plan sets them; staff raise one for one tenant with the override.

1. Admin app, Tenants, the tenant, Plan: the four limits are shown with the tenant's usage. (The
   screen is not built yet, `autobuild/UI_DEFERRED.md`; the procedure is.)
2. `overrides.setLimit` with the tenant, the key (one of the four above) and a whole number;
   0 allows none. The change shows within the tenant's runtime cache time.
3. Take the override off with the same procedure to go back to the plan's value.
   Pass `value: null` to take it off (a value of 0 is no way to do that: it allows none).

## Restore one tenant to a past moment

Use this when one customer asks to go back to how their workspace was at a moment of the last
days (the owner's decision of 10 December 2026, `docs/design/part-38.md`). Only that tenant
changes: no row of another tenant is read for writing, written or locked, and the platform's own
rows (billing, domains, plan) stay as they are. This is not "Restore a backup or a point in time"
above, which puts the whole database at an earlier host state; use that one when the damage is
wider than one tenant. Only a staff member with the `owner` role holds the permission
`tenants.restore`; `support` does not.

**On the screen** (track TUI19): the customer's tab "Restore" (`/tenants/<id>?tab=restore`) has "Allow
restoring for this customer" (point 1), the moment and reason with "Show what would change" (point 3), the
report (point 4), the start (point 5), progress by phase, cancel before the swap (point 6), past runs and their
undo point (point 8). It does not offer to switch the feature off while the newest run has not ended. The
customer's plan tab can still switch it off then: do not. A run in `needs_command` is still finished by the
command of point 7; the screen shows it.

The start asks for the subdomain and for what the preview makes necessary. Nothing is chosen or ticked
beforehand, and what was deleted has to be answered before anything is sent:

- Records or comments were deleted since: "They stay deleted" (`keepDeleted: "all"`) or "They come back"
  (`confirmDeleted: true`), for all of them together. Ask the company first (point 4). To keep only some of
  them deleted, start from the same preview with the command of point 5, with `--keep-deleted <id,id>` for
  those and `--confirm-deleted` for the others, which come back (without it: `deleted_review_required`), and
  `--confirm-access-changes` when access changes. The report on the screen lists the first 200 ids of each
  kind, `tenantRestore.get` up to 10,000.
- Files were taken off a record: they come back whatever is chosen, and that has a tick of its own
  (`confirmDeleted: true`). Have those that must not return taken off again right after the restore.
- Roles, groups or units of people, what a role may do, org units, pages and the like change back: the screen
  lists them and has the tick "I have read whose access changes, and what" (`confirmAccessChanges: true`);
  without the tick the server refuses. Org units, and people who are no members now, have no name there:
  `tenantRestore.get` (`{ runId }`) gives their whole ids. Members who lose access, lowered roles and public
  links that end are listed too, but the server asks no tick for them: read them.
- "Give removed people their access back" (`restoreRemovedAccess: true`) is needed only when the workspace would
  have no owner without it: the run then ends `no_owner_after`, nothing changed; start again from the same
  preview with it. With it the screen names who gets what back (`access.giveBack`).

1. **Switch the feature on for that tenant.** The feature `tenant_restore` is off for every
   tenant and every plan. In the admin app (or `overrides.setFeature` with
   `{ tenantId, key: "tenant_restore", enabled: true }`, permission `plans.write`; the change is
   audited) turn it on for the one tenant. Without it every procedure, the job and the command
   answer `feature_off`. Switch it off again when the work is done.
2. **Check the source and the window.** `RESTORE_SOURCE` must be `neon` in production (`fake` is
   for a local computer only; the default `none` refuses every run with `source_unavailable`).
   How far back a restore can go is the Neon plan's history window; a moment before it is
   refused `at_too_old` (so is a moment before the tenant was created). The moment must be at
   least one minute in the past (`at_in_future`).
3. **Preview.** `tenantRestore.preview` with `{ tenantId, at, reason }` (`at` in ISO 8601 with `Z`
   or an offset; the reason is 3 to 500 characters and stays in the staff audit log) or
   `pnpm tenant:restore preview --tenant <id> --at <ISO> --reason <text> --staff <email>`. A
   preview counts and changes nothing. It makes a copy of the databases as they were at `at`
   (a Neon branch named `erp-restore-<run id>`), reads the tenant's rows from it and writes the
   report into the run row. Follow it with `tenantRestore.get` (`{ runId }`) or
   `pnpm tenant:restore status --run <id>` until the state is `done`; `pnpm tenant:restore list
   [--tenant <id>]` lists the runs.
4. **Read the report** (counts and ids only, never a value of a record):
   - `tables`: per table of schema `tenant`, its kind and the rows that go (`removed`: live only),
     come back (`added`: in the snapshot only) and stay (`kept`: in both). `keepLive` counts the
     tables that are never rewound (audit log, outbox, sent mail and the like).
   - `records`: the same counts per record type.
   - `deleted`: the records deleted since `at`, which the restore would make live again: how many,
     per type, and their ids (up to 10,000; `complete` is false when there are more).
     In it also `comments` (deleted since `at`, they would have their text again) and `files` (taken
     off a record that is still there), each with its number and ids; the command prints
     `deletedBack`, `commentsBack` and `filesBack`.
     `changedRecords`: per type, how many go back to an earlier content. `kept` counts both as kept,
     because their rows are there on both sides.
   - `outbox`: events set aside (written after `at`, not yet sent: they will never go out), by
     topic, with up to 10,000 ids. Events already sent stay marked sent and are not sent again.
   - `access`: members removed (added after `at`), members not restored, roles lowered, roles
     kept live, invitations removed, sessions ended, and `tenantRolesChanged` (user ids whose
     rows in the tenant's own role, group and unit tables change). `roleDefinitionsChanged`: the
     roles whose rights differ now from what they were at `at`, or that were removed since. Each
     comes back as it was at `at`, which may be wider: a role somebody cut down since gets its
     old rights again. `apiKeys`, `portalUsers` and `webhookEndpoints` count what is bound to the
     role now; the restore leaves those bound to it. Beside it, everybody who holds the role. The
     command prints the number of these roles as `rolesChanged`. `orgUnitsChanged`: the org units
     that were moved, removed or changed since. `configAccessChanged`: the pages, data sources and
     other parts of the configuration whose access differs. `giveBack`: the memberships and roles
     that `restoreRemovedAccess` gives back. What is in none of these lists does not come back.
   - `links`: `revoked`, how many public links of the portal the restore ends: all that are open or
     suspended now. The command prints the number as `linksRevoked`, and no `linksRevoked` when there is
     none. With one or more, tell the company before you start: these addresses never open again, also not after an undo.
   - `objects`: `missing` (a restored file row whose bytes are gone from the object store) and
     `newerKept` (files uploaded after `at`: their rows go, their bytes stay).
   - `schema`: migrations and online steps done since `at`.
   - `refusals`, when the run ended `failed` at its check phase. The codes:
     - `tenant_absent_at`: the tenant did not exist at `at`.
     - `online_step_since:<id>`: an online step finished after `at`; its conversion would be
       missing from the restored rows. Choose a later moment.
     - `no_owner_after`: the sign-in rows would leave the tenant without an `owner` member.
     - `replay_missing:<hook>`: a table of the tenant needs a replay step that is not
       registered (for erased persons, `privacy.erasures`); the restore refuses rather than bring
       an erased person back.
     - `changed_since:<table>`: a table of posted documents changed after `at`; those are never
       rewound. `changed_since:storage_state`: the tenant's record layout (`legacy`, `copying`,
       `split`) is not the one it had at `at`; choose a moment after the move to the split table.
       The swap checks the tables of posted documents again: an invoice written while the run
       worked ends it `failed` with this code, nothing changed.
     - `records_copying`: the tenant's records are being moved to the split table (the online
       step `0250_records_split`), live or at `at`; wait until the step is done and choose a
       moment after it. Also checked again while the run counts and in the swap (the run then
       ends `failed` with this code or `changed_since:storage_state`, nothing changed).
     - `access_review_required`: see step 5. `notConfirmed` in the report names what changed.
     - `snapshot_live_refused`: what was opened as the copy is a live database, so nothing was read;
       check `RESTORE_SOURCE` and the Neon projects. An export can end with it too.
     - `database_unreached`: only the command says it, and the run waits as it is: from where it was
       started the tenant's database cannot be opened by the role `erp_ops`.
     - `source_unavailable`, `source_failed`: the source could not make the copy. `internal`:
       read the run's `errorCode` and the error reports (`## Where the error reports are`).
   **Ask the company before you start** which of the records and comments in `deleted` a person
   asked to have deleted (the right to erasure), and which of the files. Nothing in the database
   says so: a record deleted on such a request looks like any other deleted record. Those must stay
   deleted (step 5). When the company cannot say, keep all of them deleted. A file
   (`deleted.files`) comes back with the value of its record and cannot be kept off: note which
   ones, and have them taken off again right after the restore. The same for a value a person had
   removed from a record that is still there: `changedRecords` only counts those records.
5. **Start.** `tenantRestore.start` with `{ previewRunId, confirmSubdomain, restoreRemovedAccess?,
   confirmAccessChanges?, keepDeleted?, confirmDeleted? }` or `pnpm tenant:restore start --preview
   <run id> --confirm <subdomain> [--restore-removed-access] [--confirm-access-changes]
   [--keep-deleted <id,id|all>] [--confirm-deleted] --staff <email>`. The
   preview must be a finished dry run of the same tenant, at most 24 hours old
   (`preview_required`, `preview_expired`), and no restore of the tenant replaced the rows since it was made
   (`preview_used`: make a new one, the old one counts nothing of what happened since); type the tenant's subdomain
   exactly
   (`subdomain_mismatch`). The real run uses the preview's `at` and reason. When the preview's
   `access.tenantRolesChanged`, `access.roleDefinitionsChanged`, `access.orgUnitsChanged` or
   `access.configAccessChanged` is not empty, give
   `confirmAccessChanges: true` after you have looked at them, else
   `access_review_required`. What you confirmed is exactly what comes back: the run looks again
   while it counts and once more in the moment it replaces the rows, however long it waited. It ends
   `failed` with the same code, and nothing changed, when anything of it changed after the preview:
   `notConfirmed` in its report says what. Make a new preview, read it and start again. When a
   role must not get its old rights back, cut it down again right after the restore, or revoke
   its keys before. Memberships are only narrowed: members
   added after `at` are removed and roles are lowered to the snapshot's. A member removed
   after `at` stays removed, and a role lowered after `at` stays lowered, unless
   `restoreRemovedAccess` is true, and then only those the preview named in `giveBack`. An erased
   person and a deleted account are never added back. If the company would be left without an owner
   after the rows were replaced (the only owner left it meanwhile), the owner of before stays one;
   `ownersKept` in the report names them.
   When the preview's `deleted` is not empty, say what happens to these records and comments, else
   `deleted_review_required`: `keepDeleted` names those that stay deleted (their ids, or `all`), and
   `confirmDeleted: true` says that the others come back; with a file in `deleted.files` it is
   always needed. A file taken off after the preview ends the run with `deleted_review_required`,
   nothing changed, and `notConfirmed` in its report names the file: make a new preview, ask the
   company about that file too, and start again. A comment kept deleted stays without its text
   (`keptComments`). An id that the preview does not name is
   refused (`keep_deleted_unknown`). A record deleted after the preview stays deleted without a
   question. With a kept record stay deleted all records that were deleted because of it (the rule
   "delete too" of a link field, over every level), also when you did not name them; to bring one of
   them back, let the first one come back. A record that comes back or is there now and points at a
   kept record stays, and a job empties that field of it a moment after the restore. The report of
   the run counts the records kept deleted (`keptDeleted`) and how many of them only followed
   another one (`keptAlong`). A record that two links would have deleted stays deleted when either of
   the two records does. All this holds again when you restore a second time. A run that ends with
   `delete_rules_waiting` changed nothing: records are just being deleted together with one that
   stays deleted. `notConfirmed` in its report names that record (`record:<id>`). Wait some
   minutes, make a new preview and start again. When it is refused again, waiting does not help:
   - the job failed for good: in the staff app under Operations, "Failed jobs", press Retry on
     `records.links.apply` of this workspace (`## Failed jobs`); start again when it has run;
   - the workspace is closed: its jobs do not run. The staff app cannot open a closed workspace
     again: that is a change by a developer, and after it the jobs run by themselves.

   In the restored history of a kept record its last content is
   still there, as it is for every deleted record.
   Only one run per tenant can be open (`run_open`), and a tenant with an open run cannot be
   deleted; an export of it waits for the end of a real run (`tenants.export` answers
   `restore_open`). A restore does not start while an export or a deletion of the tenant is queued
   or running (`lifecycle_operation_open`): wait until the export has ended, or cancel it. For a
   closed workspace it can be the automatic deletion that waits its 7 days: do not cancel that one
   (a cancelled one is never made again until the workspace is closed anew), but give the workspace
   more time with `lifecycle.setRetention`, a day more than 7 days away, which ends it without that.
   A tenant another region than the EU's serves cannot be restored yet (`other_region`,
   preview and start): its files are in that region's object store (finding `TS7B-F4`).
6. **Follow, and cancel before the swap.** The run goes through the states `requested`,
   `snapshot`, `checking`, `counting`, `staging`, `swapping`, `auth`, `finishing` and ends
   `done`, `failed` or `cancelled`. A staff job (`staff.tenant_restore.run`, queue `staff`) does
   the work in slices of 20 seconds; the staff worker or the admin cron route must be running
   (`## Run the job workers`). Until the swap nothing live has changed: `tenantRestore.cancel`
   (`{ runId }`) or `pnpm tenant:restore cancel --run <id> --staff <email>` ends the run
   `cancelled` and removes the copy. From `swapping` on it answers `not_cancellable`. A run that
   stopped for a crash is picked up again when its lease (60 seconds) ends; nothing is done twice.
   Once the rows are replaced the run always goes on to its end: it tries again every two minutes,
   also when the feature was switched off meanwhile or the copy is gone (`snapshotLeft` in the
   report: look for a stray copy, below). Do not switch the feature off to stop a run; cancel it.
   When a run stopped, the command says in words why, what changed and what to do.
7. **When the job cannot finish.** The swap is one database transaction on the tenant's rows. The
   worker's transaction limit is 30 seconds (5 seconds on the admin cron route). When the swap does
   not fit, it is rolled back, nothing live has changed, and the run waits in the state
   `needs_command`. Run the swap in your own process, which sets no limit:

   ```
   pnpm tenant:restore resume --run <id> --staff <email>
   ```

   The command needs the admin database URLs and the restore source variables in its environment,
   checks that the staff member holds `tenants.restore` and that the feature is on (not asked for a
   run that already began to replace the rows), and prints one
   line per phase and a last line `tenant:restore <run id>: <state> ...`. It exits 0 when the run
   ends `done`. The same command can run a whole restore (`preview`, `start`) when the admin app
   is not available.

   **One worker at a time for a restore.** Before you run `resume`, see that no other command works on the
   same run and that the staff job has stopped with it (the state is `needs_command`, or nothing of the
   run has moved for some minutes). Do not stop a command that is replacing the rows; when one was stopped or
   lost its connection, run `resume` once more: the rows may be replaced already, and only the phases after
   that narrow the access and sign everyone out. Have no restore open while a release is rolled out: two versions of
   the program should not work on one run. `swap_running` means that another worker is at it: wait a
   minute.

   **After a run that ended `failed` while it replaced the rows** (its report has a duration for
   `swapping`), look in the company's own log before you start again, whatever the run says:

   ```
   begin read only;
   select hosting.enter('<tenant id>', '<database_id>', false);
   select count(*) as entries_of_the_run from
     (select object_id from tenant.audit_log_v2 union all select object_id from tenant.audit_log) l
    where object_id = '<run id>';
   select at, action from
     (select at, action, object_id from tenant.audit_log_v2
      union all select at, action, object_id from tenant.audit_log) l
    where object_id = '<run id>' and action = 'tenant.restore.applied';
   rollback;
   ```

   Run the lines together as `erp_admin` on the company's own database (`<database_id>` is `database_id` in
   `platform.tenants`); an error in the second line means the wrong database. The first number must not be 0 (every
   run writes its request there): with 0 you are on the wrong database or the company is not set, and the
   second answer says nothing. No row in the second: nothing was replaced so far. First make
   sure that no worker of the run is still at work (no `pnpm tenant:restore` runs anywhere, and ten minutes have
   passed), ask once more, and with no row then a restore can be started again. A row: the rows **were** replaced at
   that time. Do not start another restore from the same preview: it would throw away what people did since. The
   access may not have been narrowed: make a new preview of the same moment, take from its `access` part the
   members, roles and invitations that came after that moment, remove or lower those by hand, and
   have the company's sessions ended. Tell a developer, with the id of the run.
8. **Undo.** When the run is `done`, its report carries `undoAt`, the second before the swap
   replaced the rows. A second restore (preview, then start) of the same tenant to `undoAt` brings the tenant
   back to just before the first one, while the host's history window still reaches `undoAt`.
   Files uploaded after the first `at` kept their bytes, so the second run finds them. The events
   the first restore had set aside and that `undoAt` holds as not yet sent are sent after the undo
   (`outbox.reopened` in the report). Not brought back by itself: members the first restore removed
   (give `restoreRemovedAccess`), invitations it deleted (invite again) and public links (make new ones).
9. **What happens to people.** Everyone of the tenant is signed out (all their sessions are
   deleted) and signs in again; the new session has a new device key, so every device copy of the
   tenant is wiped at its next start (`## Device copies: AUTH_SECRET rotation and switching them
   off`). They see the workspace as it was at `at`. Invitations made after `at` stop working.
   Every public link of the portal has ended, whoever made it (`links.revoked` in the report). When the
   number is not 0, tell the company: each shared address must be made anew and sent again. Their
   `portalLinks.list` with `includeEnded: true` shows which records were shared, by whom and with
   which note; the links this restore ended have its time as `revokedAt`.
   A change that began before `at` and was saved after it is undone too: the restore point is what
   had been saved by then. Saves made during the swap wait for it, at most 5 seconds, then they
   are answered `TENANT_BUSY` (try again) and nothing of them is saved. A form that was open before the restore cannot be saved
   over the restored record (it is told that the record changed), also
   after an undo: every restored record has a new, higher version number. The audit entry
   `tenant.restore.applied` names that number per table (`versions`), so a jump in a record's
   history is explained there.
   The configuration is published again as a new version above every earlier one, so version
   numbers never go back.

What is restored and what is not (design 2.4, 2.8, 2.9):

- Restored: the tenant's records and their versions, links, indexes and search rows, the
  configuration (published and draft), users' roles, groups and org units, notifications, the
  files table and its rows. Counters of issued numbers (`record_counters`) go to the larger of
  live and snapshot, so a number is never issued twice.
- Restored: workflow runs, their step runs and approvals, the workflow bodies they ran and the
  schedule rows. After the swap `workflows.arm` arms anew every schedule whose job is no longer
  pending, so schedules go on firing from now (a missed time is not made up). A run that was
  `running` or `waiting` at `at` and whose step, wait or escalation job ran after `at` comes back
  with no job left to move it on: list the open runs started before `at` with `workflows.runs`
  and end each one that does not move within a few minutes with `workflows.cancel` (`runId`).
- Ended: every public link of the portal; a link revoked before stays revoked.
- Never rewound (workflows): the signing secrets of workflow hooks, the receipts that refuse a
  replayed call, and the usage the limits count (`workflow_usage`).
- Never rewound: the tenant's audit log (the restore adds its own entries
  `tenant.restore.requested`, `.previewed`, `.applied`, `.failed`, `.cancelled`), the outbox,
  sent mail and suppressions, integration connections and their call log, command log, push and
  device registrations and settings, staff access.
- Not restored (platform rows): the tenant's name, subdomain, plan, billing and Stripe ids,
  domains, overrides, usage meter, signups and staff audit. They record the outside world or the
  platform's own decisions.
- Not restored: the bytes of files in the object store (they are not versioned). A file removed
  after `at` whose bytes the sweep already deleted shows as missing (`objects.missing`).
- The queue is rebuilt from the outbox for this tenant after the swap; events set aside never run,
  unless an undo brings them back (step 8).
- Not sent twice: a notification that was mailed or pushed since `at` keeps that state, one that is
  gone now is not mailed, and nobody gets the same daily summary again. A workflow step that sent its
  mail since does not send it again.
- A conversation a person took over since `at` stays with the person, messages that came since count
  as handled, and an AI that is switched off now stays off. Tell the company to look through the
  conversations of the undone time: nobody answers them by itself.

Stray copies and `sweep`. A run removes its copy at its end, whatever the end. When a run died
without that, `pnpm tenant:restore sweep` removes the copies older than 24 hours (a Neon branch
named `erp-restore-…`; with `fake`, the databases `erp_rstrun_…`). Neon also expires a branch
after 24 hours when the API accepts the field. `sweep` also clears staged copies of the tenant's rows
that a run left behind when it ended (runs of the last 30 days). Check the Neon console for branches named
`erp-restore-…` after any run that failed in an odd way.

Variables (`docs/ARCHITECTURE.md` section 18): `RESTORE_SOURCE` (`none`, `fake`, `neon`),
`NEON_PROJECT_ID` (and `NEON_PROJECT_ID_<DATABASE ID>` for another tenant database), `NEON_API_URL`
(empty: Neon's own) and the secret `NEON_API_KEY`. The live check on Neon is
`docs/HUMAN_TODO.md` item 12.TRST1-1.

Merged leads (track TINB4). A restore to a time before a merge brings both lead records back unmerged, with the
merge suggestion as it stood then (both lead tables are `restore`), and the next run of `inbox.leads.merge` (an
automatic pair) or a member merges them again; a suggestion written after that time is gone, and a member merges.
The people (`inbox_identities`, `keep`) stay with the kept lead and the bookings (`schedule_holds`, `restore`) go
back to the merged one, so until that second merge the AI neither names nor cancels those meetings; a member does,
in the schedule. Open: F-TINB4-mergemain-6 (restore, merge suggestions; low).

### A restore that names a copy that is not its own

The critical alert `restore_source_refused`, or a run that ended with the code `source_refused`: the row of the
run (`platform.tenant_restore_runs`, `source_ref`) names a copy, a project or a connection point that the run
did not make. Nothing of it was read and nothing of it was deleted. The program writes only what it made, so:

1. Do not start the restore again yet. Compare `source_ref` with the run's id: the copy of a run is the
   branch `erp-restore-<run id>` in one of the configured projects (`NEON_PROJECT_ID`, `NEON_PROJECT_ID_<ID>`).
   When a project was taken out of the configuration since the run began, that is the reason: put it back.
2. Otherwise find out who or what wrote to the platform database, and treat it as a security incident.
3. The run's own copy may still be there. `pnpm tenant:restore sweep` removes the copies of restores older than a day;
   it goes by their names, not by the row.
4. Then make a new preview. A run whose rows were replaced has gone on to its end; only its copy was left.

## Passkeys and the platform domain (track T05)

A passkey is bound to the platform address `app.<APP_DOMAIN>` (its relying party id, design
2.11 of `docs/design/part-05.md`). Changing `APP_DOMAIN` makes every passkey unusable: people
then sign in with the emailed code (or a password) and add a passkey again on the account page.
Announce such a change before making it.

## Switch sign-in methods on, and what a secret or domain change breaks

Passkeys and the platform domain: see "Passkeys and the platform domain (track T05)" above.

- **Switch on.** Set `SIGNIN_METHODS` in the client project, for example
  `password,passkey,totp,google,microsoft` (Google and Microsoft also need their client id and
  secret, `docs/HUMAN_TODO.md` item 5.T05-1), and redeploy. Unset or empty keeps the emailed code
  only. Then give each workspace the two feature keys `signin.methods` (accept the deployed methods)
  and `signin.policy` (the workspace's own policy) in the admin app, tenant number one first. Both
  keys start off.
- **Switching a method off** (removing it from `SIGNIN_METHODS`) ends no session row: a session
  proven only by that method answers 401 at its next request, and works again if the method is
  switched back on within the session's own limits.
- **Never remove `totp` from `SIGNIN_METHODS` once anyone has enrolled an authenticator**, and going
  back to dormant (an empty `SIGNIN_METHODS`) counts as removing it. The authenticator routes then
  answer 404 while the rule that a person with an authenticator needs the second factor still holds,
  so that person can sign in only with a passkey. A workspace that requires a second factor goes on
  requiring it too: whoever has none yet stays outside. The API logs a warning at start when
  `SIGNIN_METHODS` is set without `totp`.
- **Before every release or redeploy that changes `SIGNIN_METHODS`**, run
  `pnpm signin:rules --methods <the new list>` (or `none`) against that target: it names the workspaces
  whose saved rule the new list cannot meet and then exits 1. Do not go on until it exits 0: a saved rule
  never becomes a looser one by itself, so agree a change with those workspaces, or help them as in "A
  workspace whose sign-in rule nobody can meet". The findings that end in `-without-key` keep nobody out
  and alone exit 0. Name `google` and `microsoft` only if their client id and secret are set too: the
  command takes them as set up. Afterwards `GET /api/signin/options` on the platform address shows what is
  offered, and the alert `signin_rule_unmet` tells within an hour if a workspace was missed.
- **Taking `signin.policy`, `signin.methods`, `signin.sso` or `signin.network` away** locks the editor
  only. What a workspace saved stays in force: its policy, its network list, and company sign-on where its
  policy requires it or accepts nothing else. An override `false` releases nobody.
- **Sessions made while a saved policy did not hold** (a plan without the keys, before the release of
  J-3) keep the limits they were given, at most 90 days. `pnpm signin:rules` lists these workspaces as
  `policy-without-key`. Where one wants its rule applied at once, its admin ends the members' sessions
  (`signin.sessionsEnd`), or staff give it `signin.policy` and its admin saves the policy again.
- **`AUTH_SECRET` changed:** everyone is signed out and every authenticator becomes unusable (its
  secret is encrypted with it); people need a staff removal (below) and enrol again. Change it only
  if it leaked, and announce it.
- **`APP_DOMAIN` changed:** every passkey becomes unusable (it is bound to `app.<APP_DOMAIN>`);
  people sign in with the emailed code or a password and add a passkey again.
- **A browser cookie from before the release** (30 days) is not set again now that renewal is off
  and ends 30 days after the library last set it; the session rows are kept. Say so if someone
  asks why they were asked to sign in after a month.
- **Cookies named `__Host-…`** (keeper repairs 16): the release that brings them signs everybody out once
  (members, staff, portal visitors), and so does a rollback to a build from before. Say so beforehand.
- **A person lost their authenticator and backup codes.** Staff with `tenants.write` (the `owner`
  role) call the admin procedure `signin.authenticatorRemove` with `tenantId` (a workspace the
  person belongs to) and `userId`. It deletes the authenticator, ends all the person's sessions on every
  host, writes the audit row and emails the person a notice. A workspace admin cannot do this. The
  person signs in with the emailed code and may enrol again. In the admin app it is
  "Remove authenticator" at the member, on the members of the workspace.

## Live updates: after a restore or failover

The change feed (`changes.feed`, `docs/ARCHITECTURE.md` "Live updates: the change feed") hands out
cursors that name a database and an epoch per tenant. After a restore or a failover the database
may be at an earlier point than the browsers' cursors.

After every restore or failover run `pnpm feed:reset -- --all`.

It raises `tenant.change_feed_epoch` of every tenant (`--target <name>` picks another database) as
the migrator through `commitChange`, so every cursor in a browser is refused with `reset: true` at
its next poll and the page re-reads what is on screen. It is safe to run again. `pnpm
rehearse:restore` runs it on the copy and checks that every epoch is above the source's.

After `pnpm standby:switch` nothing is left to run by hand: the switch runs `jobs:rebuild`, `jobs:rebuild --staff` (the staff jobs, with the admin project's variables) and `feed:reset -- --all` itself. A `STANDBY_AFTER_SWITCH` of your own must name all three.

`FEED_POLL_SECONDS` (environment of the API, default 15, never below 15) lengthens the poll period
of the browsers that are active, for everyone, without a release. Set it when the polling load
needs to go down; idle tabs already poll every 60 s.

## Inbox AI: the daily limit

Every AI turn of the inbox counts one request on the same counter as `ai.ask` (`ai-requests:<tenant id>:<UTC day>`). The limit is `limits.aiRequests` of the tenant's plan, default 200 a day. Past it the model is not asked, the turn is recorded as `limit` in `tenant.inbox_ai_turns`, the conversation is handed over to people, and the notification `inbox.handoff` with reason `ai_limit` goes out once a UTC day (key `inbox.handoff:ai_limit:<day>`).

More precisely (TINB4S06d): past the limit the conversation is not handed over; the customer gets the fixed safety notice, the message stays unanswered until a later run reaches the model, and staff get `inbox.unanswered` with the cause `limit`, at most once an hour per conversation, instead of the once-a-day notice. This also replaces what the correction below says of the message counting as handled.

Correction (review of TINB3S12): past the limit the conversation is not held. The customer's message counts as handled (`handled_through_seq` moves to it) and is left to members, with no hold set; the AI answers the customer's next message once the limit allows.

To raise the limit for one tenant: `overrides.setLimit` (admin app, Tenants, the tenant, Plan; permission `plans.write`) with the tenant, key `aiRequests` and a whole number; `value: null` takes the override off. The change shows within the tenant's runtime cache time (30 seconds). The counter resets at 00:00 UTC.

The month's AI tokens (`ai.tokens_month`) stop a turn in the same way, until the month ends or the limit is raised, and only where limits are enforced ("Tenant limits"). The turn is recorded as `limit`, and the message stays unanswered until a later run reaches the model. The customer gets the fixed safety notice, at most once an hour per conversation, again with a message they write after that hour. Staff get `inbox.unanswered` with the cause `limit` for each such conversation, also at most once an hour. An hour brings at most 5 of these notices for website chats and 30 for all other channels together, each cap shared with the other causes except forged mail; past a cap one closing notice stands for the rest. A long stop can therefore bring many notices: raise the limit, or set the channel's `ai_mode` to `off` and let the team answer.

## Inbox AI: a stuck lease or an unanswered conversation

Use this when a customer wrote and the AI did not answer, though the channel is in mode `auto`.

1. Read the thread row in `tenant.inbox_threads`: `reply_lease_until` is the reply job's claim; it runs out by itself after 60 seconds, so a crashed turn blocks the conversation for a minute at most. `ai_paused_until` (a future time or `infinity`) and `ai_paused_reason` (`member`, `provider`, `ai`) say whether the AI is held on purpose.
2. Read `handled_through_seq` against `message_seq`: the AI answers only while `message_seq` is greater. Equal means the AI believes it has answered (or chose not to).
3. Read the turn rows: `select seq, outcome, guard_codes, created_at from tenant.inbox_ai_turns where conversation_id = ... order by created_at desc`. `failed` and `handoff` with a guard code tell why nothing was sent; `limit` points to "Inbox AI: the daily limit".
4. If the hold is wrong, a member with the update right calls `inbox.conversations.release` for the conversation: it lifts the hold and starts a turn where a customer message is unanswered.
5. Check the channel's `ai_mode` and the tenant's AI settings (`inbox.ai.settings.get`, `enabled`).

## Connections: an OAuth refresh failed

When a vendor refuses to renew a connection's access, the tenant's administrators get the notification `connections.oauth.failed` once (in the inbox and by email), with a link to `/settings/connections`.

1. Read the state with `connections.oauth.status` for the connection id: `connected`, `expiresAt`, `refreshFailedAt` and `refreshFailedCode` (the vendor's error code, never a token).
2. A code-flow connection is not refreshed again until someone signs in again: call `connections.oauth.start` for the connection and open the `url` it answers; the finish clears the failure. One marked `oauth_refresh_refused` (a day of refusals that did not say that the token is dead) is still asked, every six hours, after 14 days once a day, after 60 days only when a person makes a call with it, and comes back by itself when the vendor says yes. A client-credentials connection is tried again by itself at most every 15 minutes. A vendor that is away (5xx, 429, a timeout) marks nothing; after a day in a row the page says that it cannot be reached (`unreachableSince` of the status) and nobody has to do anything: it is asked again after waits of at most five minutes, or as long as its `Retry-After` says, up to half an hour.
3. A fault of the platform's own app at the vendor (a wrong or expired client secret) marks no connection and tells no customer. Staff get the alert `oauth_client_refused`, once per connector ("What each alert means"). Check that `OAUTH_<VENDOR>_CLIENT_ID` and `OAUTH_<VENDOR>_CLIENT_SECRET` (the names are in `.env.example`) are set and still valid, and that the redirect URL `https://app.<APP_DOMAIN>/api/connections/oauth/callback` is registered at the vendor. After the repair nothing else is to do: every connection is asked again by itself, at the latest after 30 minutes (`refresh_retry_at` of `tenant.integration_oauth`). A call in between answers `oauth_refresh_paused`.
4. The schedule `connections.oauth.refresh` runs every 30 minutes and refreshes every token that runs out within the hour; its runs are in the job queue.

Deleting a tenant removes its `platform.oauth_states` rows.


## Offline use: switching it on for a tenant, and revoking a lost device

Switch it on: in the admin app, give the tenant the feature `offline.use` through a feature override ("Turn a feature on or off for one customer"); it is in no plan. Until then every `offline.*` procedure answers `NOT_FOUND`. The tenant's own admin (grant `customize`) then allows offline use and chooses the window, the roles and the working sets (`docs/HOWTO.md`, "How a tenant allows offline use"); staff do not write those rows (`erp_admin` only reads them).

A lost device: its owner, or a member with `manageMembers`, calls `offline.deviceRevoke`; turning offline use off with `offline.settingsSet` revokes every device of the tenant. A revocation marks the row (`revoked_at`, `revoked_by`, `revoked_reason`) and stops new re-checks. It does not reach into the device: a lost device keeps its sealed copy until it connects again, for at most the tenant's window (`max_days`, 1 to 13). Revoking works while the workspace is locked or read-only (`offline.deviceRevoke` is lock-exempt). Device rows are never deleted by the app, so the list shows which devices held data.

What does not revoke anything: switching the feature `offline.use` off for the tenant revokes nothing (the procedures answer `NOT_FOUND` and the rows stay active until track T21C's check refuses them), and removing a member leaves their device rows unrevoked. Revoke a member's devices first (`offline.devicesAll`, then `offline.deviceRevoke`), then remove the member. Likewise, to shut offline use for a tenant, have the admin turn `allowed` off before staff switch the feature off.

## Offline use: a user lost an enrolled device

Do both steps, as soon as you hear of it. The screens are deferred, so call the procedures with a session of a tenant member who holds `manageMembers`.

1. **Revoke the device.** `offline.devicesAll`, find the user's device by its label and last check, then `offline.deviceRevoke` with its `deviceId`. The reason is set by the server: `admin` when the caller is not the device's owner, `user` when it is. Only `admin` discards the unsent changes; after a `user` revocation the device sends them first and then empties itself. So ask another admin to revoke, not the owner of the device: a device that is already revoked keeps its first reason. Revoking works while the workspace is locked or read-only.
2. **End the user's sessions.** `signin.sessionsEnd` with `{ userId }` (also lock-exempt).

What happens when the device connects. A revocation does not reach into the device; it is heard at the device's next contact.

- With a live session (step 2 not done, or done after it connected), `offline.check` answers `revoked`, `admin`: sending stops, everything of the profile is wiped, and nothing that was queued is sent.
- With the sessions ended, the device is answered `UNAUTHENTICATED` first: copies, working sets and the wrapped device key are wiped and nothing is sent. The sealed queue and the grant stay on the device until the same user signs in there again; the check before the first send then answers `revoked` and wipes them, still sending nothing.
- A device that stays connected can still send a change saved within the last minute before it hears of the revocation.
- A device that never connects keeps its sealed copy, and shows it without a connection until its window ends (the tenant's `max_days`, 1 to 13).

## A bad website (track TWS12)

For whoever is woken by an alarm about a website. A bad website is one that cheats or harms visitors: a false bank, a page that asks for passwords or card numbers, a shop that takes money and sends nothing.

**Where.** The alert's mail links to `/alerts?id=<id>` in the staff console (`admin.<APP_DOMAIN>`). An alert about one website names the tenant id and the website id and has no link to the website: type `/sites/<tenant id>/<website id>` after the address of the console. All websites stand under "Websites" (`/sites`), the reports of visitors under "Reports" there.

**Who may.** `sites.read` (the roles `owner` and `support`) sees the list, a website and the reports. Stopping, ending a stop, looking at a version, clearing and working off a report need `sites.manage`, the switch for all needs `sites.switch`, the main domain `sites.mainDomain`, a feature of one company (`sites.core` below) `plans.write`: of the two seeded roles only `owner` has these. **With `support` alone you can only read: wake an owner.**

**Opening a website's page, and looking at a version, leaves a line in the company's own log** that says which staff member looked.

### The alerts

Each is looked at every 5 minutes and ends by itself when its cause is gone. `sites_flagged_live`, `sites_flagged` and `sites_reported` end within minutes after a stop, or when what waits is cleared or the reports are worked off. **Taking websites off with `sites.core` or with the switch for all does not end them:** the website still has to be judged.

| Alert | Means | First three presses |
| --- | --- | --- |
| `sites_flagged_live` (critical) | the look found something in a version of a website that is online. It can be a version visitors do not see now. Nothing was taken off | 1. open `/sites/<tenant id>/<website id>`. 2. "Look at it" under "What waits for you"; read what was found and the whole version. 3. "Stop the website" if it cheats or harms; else "Clear this version". Several versions can wait: look at each |
| `sites_flagged` (warning) | the same on a website that is not online. That version cannot go online before staff clear it, and visitors do not see it | 1. open the website. 2. "Look at it". 3. "Clear this version" if it is honest; else "Stop the website" |
| `sites_reported` (critical) | three open reports of different senders, within 24 hours, about one website that is not stopped. The company was not told | 1. "Websites", "Reports": read the reports of this website (the list has no filter by company). 2. follow the report's link to the website's page. 3. "Stop the website", or "Mark as worked off" on the reports |
| `sites_look_failed` (warning) | last night's look failed for some versions. Nothing was marked suspicious for it, nothing was taken off | 1. read the count in the alert. 2. search the log of the job runner (the worker, or the client app's cron route) for `sites.look_failed`: version and kind of error. 3. nothing to press: the next night tries again. It matters when it stays a second night |
| `sites_main_domain` (critical) | the platform's own domain shows a website whose company may not have it (closed, without `staff`, or not the only one with `staff`). Nothing was taken off | 1. open the website. 2. if a switch was a mistake, put it right: the company's page, tab "Plan", "Features", `staff` (on for the owner's company, off for any other). 3. else "Take off the main domain": type the domain, give a reason. It needs a sign-in of the last 15 minutes. If the page does not open because the company is being deleted, the deletion takes both names off by itself |
| `sites_failing` (warning) | of all websites in 60 minutes, from 500 requests on: 2 % ended in an error of ours, or 10 % took over a second | 1. the error reports of the site app ("Where the error reports are"). 2. `/api/health` of any website address ("The website server answers 503"). 3. look at the databases |
| `sites_refusing` (warning) | 1,000 or more sendings of all websites in 60 minutes were refused as a robot's. Nothing was stored | 1. find which website is the target (below). 2. open its page: compare "Refused as robots" with "Requests" of the last 24 hours. 3. nothing has to be stopped, the door does its work; if honest visitors complain, it is a matter for the next working day |
| `sites_entries_failing` (warning) | 20 or more entries of visitors in 60 minutes could not be stored. **It cannot open yet:** the forms that would count them come with track TWS8 | as for `sites_failing`, at once: people's messages are lost |

The last three name no website. Which one it is, with the platform database address of the **admin** project (read only; `'errors'` or `'slow'` in place of `'refused'`):

```
psql "$PLATFORM_DATABASE_URL" -c "select tenant_id, site_id, sum(count) from platform.site_measures where kind = 'refused' and hour > now() - interval '2 hours' group by 1, 2 order by 3 desc limit 10"
```

### Stop one website, end the stop, clear a version

- **Stop:** on the website's page "Stop the website", choose "Reason the company is told", write your own "Reason" (3 to 500 characters, kept in the platform's log), press "Stop". It works whatever the company's bill. Nobody of the company can put it online again.
- **A stop is of one website.** The company can make another one, also at the same address. To take all websites of one company off: the company's page, tab "Plan" (`/tenants/<tenant id>?tab=plan`), under "Features", `sites.core`, "Switch off". **First note what stands under "Source"**, for it says how to undo it: "Switch on" where it was "Override on", "Use the plan" where it was "Plan".
- **End a stop:** "End the stop", give a reason. The website is then paused (new if it was never online), **not online**: the company puts it online itself. The version that would go online is looked at first; what is found makes it wait for staff. If that look fails, the stop stands: try again later. Private links to it that have not run out open again with the end of the stop, unless their version waits for staff.
- **Clear:** "Look at it", then "Clear this version" in the drawer, give a reason, press "Clear". Nothing goes online by it: the company approves the version itself. It holds for this version only; a later version with the same words waits again.

### All websites off, and on again

"Websites": "Switch all websites off", give a reason, "Switch all off". On again: "Switch all websites on", "Switch all on". Every company is hit and none is told. A website that is paused or stopped stays offline.

### How long until visitors see it

The target is at most 90 seconds. Measured behind a stand-in of the hosting network (KWS23, `docs/KPI_LOG.md`, step TWS12S15): the last page was seen 67.6 s after a stop of one website, and 66.7 s after the switch for all. The other ways and their times: "Switching websites off (track TWS1)". Putting websites back on was not measured. **When a company's database gives no answer**, the website's page in the console does not open, so "Stop the website" cannot be pressed, and a page the network holds can stay for up to about 11 minutes: use `sites.core` for that company, or the switch for all.

### What the company is told

- **Stop and end of a stop:** each admin gets a service mail, also when the company does not pay, and a notice in the app where the company has the notification centre. A stop says the reason you chose, in words, and names the website and the workspace.
- **Clearing:** the same two, saying that the version may go on.
- **No mail or notice says** your own reason, what the look found, or that there are reports. What the look found stands in the company's own log all the same, as codes; your reason and the reports do not. The switch for all and `sites.core` send nothing.

### Which reason to take

| Reason | Take it when |
| --- | --- |
| "Pretends to be somebody else" | it shows itself as a bank, an authority, a brand or a person it is not |
| "Asks for passwords or card details" | a page asks visitors for a password, a code, a card or another secret |
| "Deceives visitors" | it is made to get money or data by false claims |
| "Against the law" | something on it is forbidden |
| "Harms visitors" | it leads to harmful files or links, or can hurt visitors |
| "A complaint is being checked" | you have a serious complaint, also of copied work, and have not judged it yet |
| "Another reason" | none fits. The company is told to ask the support |

Choose the most exact one. Changing the reason later ("Change the reason of the stop") tells the admins the new one.

### When the console does not answer

A **last resort**, and only for all websites at once: the row `id = 1` of `platform.site_switch`, written with the role `erp_admin` (the platform database address of the admin project). The command stands under "Switching websites off (track TWS1)", "All websites, when the admin app is away". There is no supported way to stop one website by hand in the database. The statement leaves no line in the staff audit: write down who did it, when and why, and switch on again with the button or the same command.

## Alerts and fleet health (track T11D)

The platform raises alerts by itself: the fleet tick (the admin cron route after its drain, and the
staff worker every 30 seconds) evaluates its rules and refreshes each tenant's health
(`docs/ARCHITECTURE.md`, "The fleet tick, health and alerts"). Warning and critical alerts are
emailed once to the addresses in `ALERT_EMAILS` (admin project; without it they are only shown in
the app). Staff with `fleet.read` (owner, support) read alerts with `alerts.list`; `alerts.manage`
acknowledges one. The email's link `/alerts?id=<id>` opens that alert on the page "Alerts" of the staff
app (track TUI19), where it is read, acknowledged and, for a payment, closed with a note.

**What each alert means and what to do.**

- `tenant_bad` (warning): a tenant's health is `bad`: at least 50 server errors in 7 days and 2 % of
  its calls, or 10 or more open failed jobs. Read the tenant's health and reasons (below), look at its
  errors and failed jobs ("Failed jobs"), fix the cause or contact the tenant. It resolves when the
  next snapshot (every 15 minutes) is no longer `bad`, or the tenant is closed.
- `worker_down` (critical): the `worker` or `staff` job worker of a database reported in the last 24
  hours and then nothing for 5 minutes. Background jobs of that database are not running. Follow "Run
  the job workers" and "When no worker is alive (drain mode)"; the alert resolves by itself a minute
  after the worker reports again.
  It also ends when the worker has been silent for 24 hours, which is no repair: where the queue's
  login was taken out of the projects, nobody runs the jobs then. For `worker` readiness names the
  job queue as missing from that time on; for `staff` nothing does, so look at Operations.
- `jobs_failing` (warning): 20 or more failed jobs are open across all tenant databases. Open
  "Failed jobs", find the common cause, fix it, retry or close the failures. It resolves when fewer
  than 20 are open.
- `isolation_defect` (critical): the hourly isolation check found a defect, or could not run, in a
  database. Treat it as urgent: follow "The hourly isolation check" below. It resolves when the next
  check of that database is clean. While no host reaches the database it stays as it is, and
  `database_unreached` is open.
- `credits_pending` (info, no email): a month's service credits are computed and still not applied 6
  days after the month ended. Open the credits ("Service credits each month"), then apply, hold or
  waive them. It resolves when the month is applied or waived.
- `signup_plan_unavailable` (critical): the plan with the key `standard` is missing, retired or not
  public, so every signup whose link names no plan is refused; no other plan is taken instead. In the
  admin app open Plans, then `standard`, and make it active and public; if it is missing, run
  `pnpm seed:platform`. It resolves within five minutes. Not raised where self-signup is off.
- `billing_event_open` (warning): payment events of Stripe were first taken more than an hour ago and
  their work is still not done; the alert names how many. A customer may have paid and wait. Follow
  "A payment event that is never done". It resolves at the next look (hourly) after the last of them
  is done.
- `billing_closed_charged` (critical): a closed workspace has a subscription that goes on being charged. Follow
  "A closed workspace is still charged". It resolves by itself once the subscription is set to end.
- `billing_end_left` (warning): the end that a closing set on a subscription could not be taken back. Follow
  "An opened workspace whose subscription still ends". It resolves by itself.
- `finder_canary_missing` (warning): the file `t/finder-canary` is not in the bucket, so the import of the catalogue
  of businesses cannot prove that its key reaches no tenant's file. Start no import or clean; put it back with the
  app's key (`docs/HUMAN_TODO.md`, 39.TLFC-1, step 1) and find out who removed it. It resolves at the next look
  (hourly).
- `oauth_client_refused` (critical): the vendor of a connector refuses the platform's own OAuth client when a
  customer's token is to be renewed (`oauth_invalid_client`: the client secret is wrong or has run out). Every
  customer of that connector is hit within the hour. Correct the client id and secret in the environment and
  deploy; no customer signs in again, each connection is asked again within 30 minutes ("Connections: an OAuth
  refresh failed"). It resolves two hours after the last refusal.
- `oauth_refusal_unlisted` (warning): a vendor refuses to renew a customer's token, three times in a row or more,
  with a code our code does not know. After a day the connection is marked, the customer's administrators are told,
  and the vendor is asked only every six hours, later once a day. The alert stands as long as one marked connection
  is still refused, up to 26 hours after the last refusal.
  Look the code up at the vendor and list it in `packages/server/src/connectors/oauth/refresh.ts`. It resolves two
  hours after the last refusal.
- `signin_rule_unmet` (warning): at least so many workspaces have a saved sign-in rule that the client's
  deployment cannot meet, so people there cannot sign in. The staff side asks the client's platform
  address which methods it offers, once an hour, then reads every workspace. Run
  `pnpm signin:rules --methods <the client's list>` to see which they are; put the method back, or help
  them as in "A workspace whose sign-in rule nobody can meet". The deployment stays ready: the other
  workspaces are not concerned. Each database is looked at by a host that reaches it; the alert resolves when
  the looks of the last two hours reached every workspace of every database and found none.
  While the client does not answer or a workspace cannot be read, the alert neither opens nor closes and
  the log says `alert.rule_failed rule signin_rule_unmet`; if that comes every hour, see that the staff
  project has the client's `APP_DOMAIN` and that `/api/signin/options` there answers without a sign-in to
  the hosting.
- `staff_not_enrolled` (warning): a staff member who is not disabled has had no confirmed authenticator for a day.
  What to do: "A staff member without an authenticator".
- `oauth_vendor_away` (warning): for six hours in a row no renewal of a customer's token at the vendor of a connector
  got an answer (a timeout, no address, a bad certificate, 429 or 5xx), and nobody else's worked meanwhile. One alert
  per connector. Look at the vendor's status page; if it works for others, look whether its token address moved
  (`tokenUrl` of the connector) or our outgoing calls are blocked. No customer signs in again. It resolves with the
  first renewal that works.
- `ads_wrong_account` (critical): an advertising request named an account or object that is not the
  tenant's, or was built wrongly, and was not sent. First: find the lines `ads.wrong_account` in the
  log (tenant id, our account id, platform) and see whether a release changed a platform's wire or
  binding just before. A `TypeError` beside it (a repeated header, a method override, a wrong
  placeholder) is a mistake of our code: fix it. Without one, treat it as an attempt to reach another
  account until shown otherwise: ask who of the tenant acted and keep the logs. Never widen
  `transport/reach.ts` or `accounts.ts` to silence it. It resolves when no count of today or
  yesterday (UTC) is above 0.
- `ads_funds_alarm` (critical) and `ads_funds_stranger` (critical): the prepaid advertising money of a
  tenant, or an advertising invoice that leads to no tenant, needs a person. What to do for each code:
  "Alarms of prepaid advertising money" below. They resolve when no count of today or yesterday (UTC)
  is above 0, whether or not somebody acted.
- `experiment_figures_missing` (warning): of an open test of the platform more than 2 % of the results
  that decide it never came, a week after they were due. The test names no winner until then. Find out
  why the source of these results has no answer. It resolves when the share is 2 % or less again, or the
  test ends (looked at every hour).
  For a test of a tenant there is no alert: the error reports hold a line with the same code and the kind of
  test, once per test and day, and no tenant. Look for a fault in the source of that kind's results.
- `experiment_waits`, `experiment_applied`, `experiment_returned`, `experiment_worse`,
  `experiment_undo_blocked` (warning) and `experiment_none_allowed`, `experiment_watch_silent` (critical):
  about tests of the platform and of tenants. Each says in its text what happened; the test is named by
  its id, a tenant by the detail `tenantId`. Nothing has to be answered to stay safe, and each closes by
  itself. `experiment_undo_blocked` also stands for a winner that was not put into use, because somebody changed
  what was in use during its test (the test ended as `stopped`, code `changed_since`), and for one that was in use no more when its 14 days were over (code `undo_blocked`), on the platform and in a tenant. A tenant's silent watch has no alert: after 3 hours the old version is given, and failing jobs
  raise `jobs_failing` from 20 open failures on.

**Acknowledge.** `alerts.acknowledge` (permission `alerts.manage`, audited as `alert:<id>`) marks an
open alert as seen, with who and when; it does not close it. Apart from the payment alerts below, an
alert closes only when its rule no longer finds the condition (the times above); a resolved alert is
never reopened: if the condition returns, a new alert is opened and a new email is sent. While an
alert stays open and unchanged, no second email is sent. If an email failed, the next evaluation sends
it again.

**Close by hand.** `alerts.resolve` (permission `alerts.manage`) closes the alerts about a payment that
only a person can settle, once you did what the alert says in Stripe, with a note of what you did (3 to
500 characters, kept in the staff audit log only): `billing_duplicate` and `billing_duplicate_late` in
state `cancelled`, `billing_unattached`, `billing_unmatched`, `billing_unprovisioned` with reason `address_taken`, and
`billing_end_refused`, `billing_price_differs`, `billing_price_untold` and `billing_price_refused` (below; they need no refund). Every
other alert answers `not_allowed`: it closes when its cause is gone. The same condition does not open the
alert again (migrations `5982` and, for `billing_unmatched`, `5987`, applied before the new code like the others);
only `billing_price_differs` opens again while its cause is there.

- **Look in Stripe before you close.** The subscription the alert names must say "Canceled". For
  `billing_unattached`, `billing_unmatched` and `address_taken` nobody cancels it but you, and **nothing tells you later**: a
  customer who is charged again next month raises no new alert. Refund every invoice that was paid, not
  only the one the alert names: it may have charged more than once before you came to it.
- `billing_unmatched`: somebody paid on a page that names a signup, but not what that signup bought, so nothing was
  made for it. Look up the payment page (`cs_...`) or the subscription in Stripe and see who paid, and what for:
  - `other_reference` with no signup (`none`): most likely the customer paid for a workspace that staff had deleted
    while his payment page was open. Cancel and refund as below, and write to him;
  - `other_reference` otherwise: the page came from a payment link, or names two signups. When that link is one of ours for
    something else, the customer may have bought that properly: then nothing is cancelled or refunded, and the note says so. If
    the link is sold to anybody who puts a signup's number into its address, switch it off in Stripe;
  - `other_purchase`: another price or number of seats than the signup chose. Around the release this can be an
    honest customer, on a page that was opened before it and whose price was replaced meanwhile (another line of the plan, or a price of another product);
  - `other_subscription`, `unknown_signup`: staff copied our data onto something in Stripe, or the signup was
    deleted.

  In every other case: cancel the subscription at once (not at the end of the period), refund every paid invoice, and write to
  the customer that he can sign up again; look first whether he has done so already and has his workspace. No
  payment of the signup's own page closes this alert, because the first payment still needs its refund.
- `billing_duplicate_late`: first check which period the invoice is for. Money that is owed is not
  refunded; then the note says so.
- **No name, e-mail address or card number in the note.** The audit log cannot be changed or erased
  afterwards. Write what was done, when, and the invoice number of Stripe.
- Two alerts cannot be closed by hand though their text lets you cancel in Stripe yourself:
  `billing_duplicate` (or `_late`) in state `not_cancelled_yet`, and `billing_unprovisioned` with reason
  `failed`. Such a one can then stay open for good (a known limit): nothing but a payment event that is
  still to come ends it. Acknowledge it, and do not take it for a new case.

**`billing_end_refused`: the end of a customer's older subscription is not right at Stripe.** (Track TUI26, migration
`5994`.) The customer cancelled, and his page says so rightly: his running subscription ends on the last paid day.
Beside it stands an older one in `unpaid` that holds a debt. It should end an hour after that day, or with its own
period, so that whoever pays the debt later is not charged for it again every period. Stripe refused that
(`refused`) or gave no answer (`no_answer`); `code` is Stripe's.

Since migration `5995` the end that was set is followed until that debt is paid or the subscription is over: it is
set anew when the last paid day moves later, and taken back when the customer buys another plan or goes on. Three more
reasons say what is wrong with it, each with what to do below: `back_refused`, `back_no_answer`, `ends_too_early`.

- **`refused`, `no_answer`: nothing is lost and nobody is waiting.** The debt stays owed and access is as before. The sweep asks again once a
  day, and the alert closes by itself when the end is set, the debt is paid, the subscription is over, or the customer
  takes the cancellation back or buys another plan. Where it has an end already that comes too early, it is asked for
  every 10 minutes from a day before that end.
- **`back_refused`, `back_no_answer`: do it the same day.** The customer goes on with another plan, and Stripe did not
  take back the end we had set on the older subscription. The sweep asks again every 10 minutes. When that end comes
  first, the debt is no longer held and he is open without having paid. Open the subscription (`sub_...`) in Stripe and
  remove the planned cancellation ("Don't cancel"); change nothing else. The next sweep closes the alert.
- **`ends_too_early`: look before that day.** Somebody set an end at Stripe that comes on or before the customer's last
  paid day. We never touch an end that staff set. Is it meant? Then leave it and close the alert with a note: from that
  day the debt is no longer held. If not, move it at Stripe to a day after the last paid day, or remove it: with an
  end that fits the alert closes, and one that is removed is not set again before the customer cancels anew.
- **After three days, or at once when `code` is `api_key_expired` or the like:** look first whether other calls to Stripe
  fail too (`STRIPE_SECRET_KEY`, Stripe's status page); then it is not about this customer. Else open the
  subscription (`sub_...`) in Stripe, "Cancel subscription", "On a custom date", and take a day after the last paid
  day, without a proration or a refund. A sweep in the next half hour puts it on record and closes the alert.
- **Never cancel it at once while the debt is open, and do not void its invoice for this:** an ended one beside a paid
  one no longer holds the debt, so the customer would be open without having paid.
- If Stripe refuses it in the dashboard too: close the alert with a note, and tell Claude Code Stripe's words. The end is
  still asked for every day; the same reason raises no new alert.

**`billing_price_differs`: a plan is not sold, because its price at Stripe is not what our price says.** (Track TOF2,
migration `4220`.) Somebody wanted to buy and was refused, before anything was charged. It is the one payment alert that is
also mailed (`ALERT_EMAILS`); the mail opens the plan's page. Companies that pay already go on as before. Nobody can buy
at this price until it is right, and a company in its trial that holds this price cannot pay either. There is one
alert for each price; it names the plan and the last reason. `plans.prices` says for each price of the plan what Stripe
says of it now (`check`).

- **`archived`: somebody archived the price at Stripe.** Open the plan's product in Stripe, find the price and activate it
  again. If it was archived because the plan shall cost something else: make the new price in the staff app, put it in use,
  and activate the old one all the same while a company in its trial still holds it.
- **`differs`: the price at Stripe says something else than ours** (amount, currency, month or year, tax), or it can also be
  paid in a second currency. Stripe lets nobody change the amount of a price, so mostly something was added: take the
  second currency away at Stripe. What Stripe does not let you change stays wrong: make a new price in the staff app and put
  it in use; a company in its trial that holds the old one then needs a word from you.
- **`missing`: Stripe does not know the price.** Look first whether other prices are `missing` too. Then the key of this
  server (`STRIPE_SECRET_KEY`) is most likely the one of another Stripe account: put the right key back and make no new
  price. Only when the key is right: make a new price and put it in use.
- **Then close the alert with a note.** It does not close by itself. Closed while the price is still wrong, it opens again,
  with a new mail, at the next try to buy.
- Never move or set a lookup key at Stripe to get around it: the subscriptions of today are recognised by it.

**`billing_price_untold` and `billing_price_refused`: a price you gave one company has not come to it.** (Track TOF3,
migration `4246`; the price itself: "Another price for one company", below.) The company goes on paying what it paid, and
nothing was charged or credited for the present period. There is one alert of each kind for a price, mailed once to
`ALERT_EMAILS`; it is tried again once an hour, and the alert closes by itself when the company was told, pays the price,
or the price is given anew or taken back (`billed_before` and `taken_back_late` do not). If you close it by hand you do
not hear of the same code again, and the price stays open all the same (`tenants.price.get`).

- **`billing_price_untold nobody`: there is nobody to write to.** The workspace has no person responsible for payment and no
  administrator with an address. Ask the company to name one.
- **`billing_price_untold mail_failed`: the mail did not go out.** See the server's log and the mail service. The 14 days
  before a higher price count from the mail that goes out, not from the day you gave it.
- **`billing_price_refused billed_before`: the company paid more than its mail said.** It was told of a lower price "from your
  next bill", and a bill came before the price was on the subscription (the server or Stripe was away for hours, or Stripe
  said no). Give back the difference at Stripe, write to the company, then close. The price itself is put on by itself, unless
  it is over by now: the alert also comes when, after that bill, you took the price back or gave another one, the company
  cancelled, or its plan was changed by you. Not when the company itself changed its plan: Stripe then gives back what was
  paid for the rest of the period. This one stands beside another alert of the same kind, such as the one with Stripe's
  code, and has a mail of its own.
- **`free_now`:** the price on the subscription is 0, or is in steps, of which one can be 0. Stripe begins a new period and
  charges at once when a price of 0 is changed, whatever was told, so it is not done. End that subscription at Stripe (one
  that was paid for: with its period), and once it is over give the price again: the company holds it and pays it from the
  day it buys.
- **`billing_price_refused other_terms`:** the company bought in another currency, or by the month in place of the year or the
  other way round. That subscription cannot be changed to this price: give a price that fits, or take it back.
- **`other_plan`:** the subscription has the price of another plan than the one the workspace is on. Put the plan right first.
- **`price_moved`:** somebody put a cheaper price on the subscription at Stripe after the company was told. Give the price
  again: the company is then told of a higher one, 14 days before.
- **`other_mode`:** the price was made under a test key and this server has a live one, or the other way round.
- **`taken_back_late`:** you took a lower price back in the second in which it was put on the subscription. It stays, since
  the company would pay more without being told. Give the price of before, which is told as a higher one. Then close.
- **Any other code is Stripe's.** Look at the price and the subscription at Stripe: an archived price can be activated again
  there. If you had taken the price back, the one of before could not be put back: see to it before the next bill.

**Every working day, from the day of the release: look at the open payment alerts.** Staff see them on the
page "Alerts" (`/alerts`, tab "Open") of the staff app, and no e-mail is sent, except for `billing_price_differs`, `billing_price_untold` and
`billing_price_refused`. The query below reads the same,
reading only, on the platform database:

```sql
select a.first_seen_at, a.code, coalesce(a.params ->> 'reason', a.params ->> 'state', a.params ->> 'code') as why,
       coalesce(a.params ->> 'tenantId', 'none') as workspace, coalesce(a.params ->> 'signupId', 'none') as signup,
       coalesce(a.params ->> 'duplicateSubscriptionId', a.params ->> 'subscriptionId') as subscription,
       a.params ->> 'keptSubscriptionId' as keep_this_one, a.params ->> 'invoiceId' as invoice,
       a.params ->> 'sessionId' as payment_page, a.params ->> 'planKey' as plan, a.acknowledged_at,
       case a.code || ' ' || coalesce(a.params ->> 'reason', a.params ->> 'state', a.params ->> 'code')
         when 'billing_duplicate cancelled' then 'refund the invoice at Stripe; the payer may not see it in his portal and nobody told him: write to him; close'
         when 'billing_duplicate_late cancelled' then 'see which period the invoice is for; refund it only if nothing was owed, and write to the payer; close'
         when 'billing_duplicate not_cancelled_yet' then 'wait a day; then cancel this subscription at Stripe, never the one to keep; refund and write as above'
         when 'billing_duplicate_late not_cancelled_yet' then 'wait a day; then cancel this subscription at Stripe, never the one to keep'
         when 'billing_unprovisioned address_taken' then 'cancel, refund every paid invoice, write to the customer; close (HUMAN_TODO 1.TUI08-3)'
         when 'billing_unprovisioned failed' then 'wait a day, it is tried again; then ask Claude Code; no refund before that'
         when 'billing_unattached workspace_closed' then 'he paid for a closed workspace: cancel, refund every paid invoice, write to him; close'
         when 'billing_unattached other_customer' then 'the workspace belongs to another Stripe customer: see who paid; cancel, refund every paid invoice, write to him; close'
         when 'billing_unattached customer_of_another_workspace' then 'the payer is the customer of another workspace: see which he meant; cancel, refund every paid invoice, write to him; close'
         when 'billing_unmatched other_reference' then 'see at Stripe who paid and for what, and what other_reference means ("Close by hand"); then close'
         when 'billing_unmatched other_purchase' then 'see at Stripe who paid and for what, and what other_purchase means ("Close by hand"); then close'
         when 'billing_unmatched other_subscription' then 'see at Stripe who paid and for what, and what other_subscription means ("Close by hand"); then close'
         when 'billing_unmatched unknown_signup' then 'see at Stripe who paid and for what, and what unknown_signup means ("Close by hand"); then close'
         when 'billing_end_refused refused' then 'wait three days, it is asked for again daily; then open the subscription at Stripe and set it to cancel on a day after the last paid day, never at once'
         when 'billing_end_refused back_refused' then 'today: he goes on with another plan; open the subscription at Stripe and remove its planned cancellation, nothing else'
         when 'billing_end_refused back_no_answer' then 'today: he goes on with another plan; open the subscription at Stripe and remove its planned cancellation, nothing else'
         when 'billing_end_refused ends_too_early' then 'an end set at Stripe comes before the last paid day: move it to a day after that, or leave it if it is meant and close'
         when 'billing_end_refused no_answer' then 'wait three days, it is asked for again daily; then open the subscription at Stripe and set it to cancel on a day after the last paid day, never at once'
         when 'billing_price_differs archived' then 'the plan is not sold: activate its price at Stripe again, or make a new price in the staff app and put it in use; then close'
         when 'billing_price_differs differs' then 'the plan is not sold: take away at Stripe what was added to its price, or make a new price in the staff app and put it in use; then close'
         when 'billing_price_differs missing' then 'the plan is not sold: see first whether STRIPE_SECRET_KEY is of the right account; only then make a new price and put it in use; then close'
         when 'billing_price_untold nobody' then 'the company cannot be told of its new price: have it name a person responsible for payment; it goes on by itself'
         when 'billing_price_untold mail_failed' then 'the mail of a new price did not go out: see the log of the server and the mail service; it goes on by itself'
         when 'billing_price_refused billed_before' then 'the company was told of a lower price and a bill still came at the one of before: give back the difference at Stripe and write to it; close'
         when 'billing_price_refused free_now' then 'the price on the subscription is 0, or in steps of which one can be, and cannot be changed without a charge at once: end that subscription at Stripe, then give the price again'
         when 'billing_price_refused other_terms' then 'the subscription has another currency or interval than the price given: give a price that fits, or take it back'
         when 'billing_price_refused other_plan' then 'the subscription has the price of another plan than the workspace: put the plan right'
         when 'billing_price_refused price_moved' then 'something cheaper was put on the subscription at Stripe: give the price again, so that it is told as a higher one'
         when 'billing_price_refused other_mode' then 'the price given is of the other mode than the key of the server: give one of this mode'
         when 'billing_price_refused taken_back_late' then 'the lower price stayed: give the price of before, if it is to come back; close'
         when 'billing_price_refused ' || (a.params ->> 'code') then 'Stripe does not take a price given to one company: look at the price and the subscription at Stripe; it is tried again every hour'
         else 'not in this list: ask Claude Code'
       end as what_to_do
  from platform.alerts a
 where a.resolved_at is null
   and a.rule in ('billing_duplicate', 'billing_unattached', 'billing_unmatched', 'billing_unprovisioned', 'billing_end_refused', 'billing_price_differs', 'billing_price_untold', 'billing_price_refused')
 order by a.first_seen_at;
```

Which customer paid is on the subscription at Stripe: the alert names ids only. A test runs this query as it stands here
(`alerts-resolve.test.ts`), so change it here and nowhere else.

No row: nothing to do. An alert you dealt with and could not close stays in the list: note its date.

In the staff app: `/alerts`, open the alert, "Close with a note" (role with `alerts.manage`). Where the
page offers no button, it says why a person cannot close that alert.

**Read a tenant's health.** `tenants.list` shows `health: { state, reasons }` for each tenant (`null`
before its first snapshot, at most 15 minutes after the tenant is created) and takes the filter
`health: 'ok' | 'watch' | 'bad'`. `fleet.health` gives one tenant's snapshot and its last 30 or 90
days. The state is the worst reason: `errors_high` (watch from 10 errors and 0.5 % of calls in 7 days,
bad from 50 and 2 %), `jobs_failing` (watch from 1 open failure, bad from 10), `near_limit` (watch: a
usage metric is at 90 % or more of its plan limit; the reason names the metric), `inactive` (watch:
no call for 14 days) and `unreadable` (watch: the tenant's database could not be read; look at the
platform logs). A tenant without a snapshot, or one older than an hour, means the tick is not running:
check the staff worker (`worker_down`) and `FLEET_TICKS` (it must not be `off`).

On the screen: the customer list shows health and can filter by it; a customer's tab "Health"
(`/tenants/<id>?tab=health`) shows the reasons, the figures and 30 or 90 days of each metric.

**Credits.** The daily credits call is now made by the fleet tick (the sentence under "Service
credits each month" that nothing calls it yet no longer holds); `pnpm credits:run` stays for a
manual run.

## The hourly isolation check (track T11D)

Once an hour the fleet tick runs the isolation probe (`probeIsolation` of `@erp/db`, "Check tenant
isolation on a running database") over every database listed in `platform.databases`, each by a host that
reaches it and as the role it is reached by (a run may therefore hold a part of the databases).
It reads the catalog and probes with live reads, in read-only transactions, with no tenant set and
with a random one: every tenant table has security on and forced, the exact policy, `tenant_id` first
in its key, and no app role sees a row where none may be. It writes nothing to tenant data and
changes no role or table.
Since track TS6B this visits the databases in state `active` and `draining` only, not every row.

**Where results are kept.** One row per run in `platform.isolation_checks` (`checked_at`, `ok`,
`duration_ms`, and `databases`: per database its defects, or an error code when the database could not
be probed; one that the host does not reach is not in the row). The overview calls the last check good only when
every listed database has a clean entry of the last two hours. Rows older than 90 days are deleted by the daily sweep. Read them with `isolation.checks`.
A defect or an error opens the critical alert `isolation_defect` for that database at once and emails
`ALERT_EMAILS`.

**Run it now.** Staff with `alerts.manage` call `isolation.run` (audited; it answers
`isolation_running` when a check is already running, and its lease ends after 15 minutes). From a
terminal on demand: `pnpm isolation:probe --role admin` with the admin database variables set (see
"Check tenant isolation on a running database"; this one prints but does not store a row).

On the screen: `/alerts`, "Run the isolation check now"; the last ten checks are listed below it.

**On a defect.** Do not wait for the next hour. Read the check's `databases` (`isolation.checks`):
each defect names the table or role, never a tenant's data. Fix it (a missing policy or a changed role
setting is a migration or a role repair, both of which need the independent review of
`docs/REQUIREMENTS.md` section 12), then run the check again with `isolation.run`; the alert resolves
by itself on the first clean check. Until it is fixed, treat tenant isolation of that database as not
guaranteed. An `error` instead of defects (for example `ECONNREFUSED`) means the probe could not reach
the database: check the connection and the role, then run it again.
## Formulas: a computed field is failed

A computed field shows `failed`: its recalculation ended five failed runs.

1. Find it: `formulas.status` (needs `config.edit.data`) lists `fieldId`, `typeId`, `state`,
   `done`, `total` and `error`; or read the row of `tenant.computed_fields` for the tenant.
2. Read `error`: the code of the last failed run (`recalc_failed` when none was kept). Look at
   "Failed jobs" (`jobs.failures`) for `formula.recalc` and `formula.recompute` of the tenant.
3. Fix the cause: a formula that cannot run on some records (check it with `formulas.check`), a
   rollup over a reference that is not `indexed` (`needs_index`), or the data. Publish a changed
   formula; the reconcile starts a new recalculation by itself.
4. Without a change, call `formulas.retry { fieldId }`: the field goes back to `filling` and the
   recalculation continues. Do not edit `tenant.computed_fields` by hand.
   The retry starts the recalculation again from the first record (cursor and `done` are reset).

Meanwhile users see the computed value of `save` fields (calculated from the row), the old value of
`job` fields, and `field_not_ready` for filter, sort and totals on the field.

## Formulas: a recalculation is slow

A field stays `filling` for long on a large record type.

1. `formulas.status` gives `done` and `total`; if `done` grows, it is working. The rate target
   (KD2) is at least 5,000 records per second in a slice run; the job `formula.recalc` runs on the
   `bulk` queue, so it waits behind other bulk work. Check the queue as in "Failed jobs".
   Correction: KD2's target is at least 1,000 records per second (`autobuild/SPEC.md`); the build
   measured 5,066 records per second on 20,000 records.
2. If `done` does not grow, check that a worker is alive and the field is not `failed`. A change of
   the formula during a run restarts it from the start.
3. A `job` field waits until the computed fields it reads are `ready`; look at those first.
4. What users see meanwhile: new values at once in records they open and in lists; "field_not_ready"
   (shown as "being calculated") for filter, sort, grouping and totals on that field; `job` values
   with `stale: true`. Publishing and saving are not held back.

## Scheduling: Calendly not delivering

Bookings made at Calendly do not arrive. Read `tenant.schedule_calendly` for the tenant (or `schedule.settings.get`, which answers `calendly.syncedAt` and `calendly.errorCode`):

1. No row: the tenant is not connected (`schedule.calendly.connect` with a `calendly` connection, feature `schedule.calendly`).
2. `error_code` set: the daily job `schedule.calendly.sync` found a refusal that trying again cannot change (`http_401` or `http_403`: the token is revoked or lacks rights; `409`; a secret box that does not open). Fix the connection's token, then run the sync again or disconnect and connect.
   The codes stored are exactly: `http_<status>` of the call (`http_401`, `http_403`, `http_409`, ...), `secrets_unavailable` (the secret box does not open) or `invalid_answer` (Calendly's answer lacked the user or the subscription URI).
3. `synced_at` old and no `error_code`: the job is not running; check the job `schedule.calendly.sync` and its retries (a timeout, `429` or `5xx` is retried by the queue).
4. Disconnect and connect again: `schedule.calendly.disconnect` deletes the subscription and releases the route; a transient Calendly failure answers `schedule_calendly_call_failed` and changes nothing, so repeat it. Then `schedule.calendly.connect` makes a new route key and signing key.
5. `schedule_calendly_connected` on connect means the row still exists: disconnect first. A route key that `platform.schedule_hook_routes` holds for another tenant is refused at the claim; the key is random, so repeat the connect, and report it if it repeats. A delivery for a released route answers `401`.

The live check against Calendly is `pnpm test:live schedule-calendly` (`docs/HUMAN_TODO.md`, 12.TSCHS06-1).

## Scheduling: a slot stays taken

A time is taken by a live hold in `tenant.schedule_holds` (state `held` or `confirmed`) whose buffered span overlaps it. When no booking shows for it:

1. Find the hold by `booking_id` (and `external_id` for Calendly). Read its record through the record store, by that id.
2. A `held` hold without a record is a crashed book: `schedule.holds.sweep` (every 600 seconds) deletes it after 10 minutes. A `confirmed` hold whose record is `cancelled` is cancelled by the sweep; one whose record has moved takes the record's times.
3. If the sweep does not settle it, check the job ran (`schedule.holds.sweep` for the tenant; at most 500 holds a run, oldest first) and that the booking type is bound (`schedule_not_bound` makes the sweep skip the tenant).
4. A booking the member cancelled is cancelled by `schedule.cancel`, which also gives the time back; a record cancelled by another path is given back by the next sweep.

## Knowledge: a website crawl that fails

Read the source: `knowledge.sources.list` gives `status`, `lastErrorCode`, `lastCrawlAt` and `pagesFound`; the table `tenant.knowledge_crawl_pages` (through the tenant's own connection) gives each page's `state` (`queued`, `read`, `unchanged`, `disallowed`, `off_site`, `failed`) and `error_code`. Crawl codes are on the source; page codes are on the page rows. The audit actions `knowledge.crawl.start`, `.page`, `.fail`, `.finish` and `knowledge.extract.mark` show what the job did.

| Code | Where | Meaning and what to tell the tenant |
| --- | --- | --- |
| `robots_unavailable` | page or source | The site's robots.txt answered with a server error, so nothing is read. Ask them to fix it or wait; try again later. |
| `address_not_public` | source or page | The address points to a private or internal network. A site must be on the public internet. |
| `host_not_allowed` | source or page | The address is not a valid web address, or a page left the site. Check the address typed. |
| `knowledge_crawl_failed` | source | The run stopped for good (for example a source left `crawling` more than 30 minutes). Press "Read the site now" again. |
| `knowledge_ai_limit` | page | The workspace's daily AI allowance was used up; the page is read again by the next crawl, tomorrow or after the limit is raised. |
| `knowledge_ai_month_limit` | page | The workspace's AI tokens of the month (`ai.tokens_month`) are used up; the page is read again by the first crawl after the month's end (UTC) or after the limit is raised. No crawl starts by itself: press "Read the site now". |
| `knowledge_spend_paused` | page | The workspace's billing stage is `restricted` or `shut`; extraction resumes when it is back to normal, on the next crawl. |
| `knowledge_extract_failed` | page | The model call failed on its last attempt; try the crawl again, and look at the model adapter's logs if every page fails. |
| `ai_off` | page and source | No fault: an administrator set "What the AI may be sent" (`ai.sends` of the module `knowledge`) to off, or the stored value is not one of `off`, `public`, `all` and counts as off (log `knowledge.ai_sends.invalid`). The website is read, no model is called; the source stays `ready`. To get facts again, set the setting to `public` or `all`, then press "Read the site now": the marked pages are read and turned into facts. |

`knowledge_crawl_limit` is not a failure: 3 crawls of one site in a UTC day; tell the tenant to wait for the next day. A site that forbids `VanyreBot` in robots.txt has its pages in state `disallowed`; this is correct and is not worked around.

Two rows above, as the code has them (review of TKNWS13b): `knowledge_crawl_failed` is set only when a run of the job `knowledge.crawl` starts its last attempt (the earlier attempts threw); a source left `queued` or `crawling` for more than 30 minutes (`CRAWL_STALE_MINUTES`) keeps its status and gets no code, and "Read the site now" (`knowledge.sources.crawl`) may start it again. A link or a redirect that leaves the site's two hosts is recorded as page state `off_site` with no code; `host_not_allowed` is the gate's own refusal: on `knowledge.sources.add` as the message of `knowledge_url_refused`, on the source when the start host's robots.txt call was refused, or on a page whose call the gate refused. A source whose address no longer reads as a website ends `failed` with `knowledge_url_refused`. Other page codes: `timeout`, `http_error`, `not_html`, `too_many_redirects` and the gate's codes (such as `connect_failed` or `response_too_large`).

## Dated parts: the hourly warnings

The admin cron route and the staff worker look at the parts of `tenant.outbox_v2` and `tenant.audit_log_v2`
once per hour per tenant database between them (T11AS08; the worker not with `LIFECYCLE_TICKS=off`) and never changes them: only the owner run makes parts and drops
old outbox days (`pnpm db:migrate` at every release, the daily `pnpm db:parts`). Each look writes
one log line `lifecycle.parts` (database id, where the last parts end, the default parts'
estimated rows, the warnings). A warning reaches the error reports as
`lifecycle.parts: <warning> on database <id>: …`:

- `horizon_short`: the last part of the outbox ends less than 14 days ahead, or that of the audit
  log less than 3 months ahead; the owner run has not run for about a month.
- `overflow`: a default part holds rows (saves beyond the last part); the next owner run moves them.
- `drops_late`: an outbox day that ended more than 16 days ago is still there (the warning names
  it); the owner run drops days at 14 unless a row is still to deliver.

For each: run the owner run with the direct `erp_migrator` URLs,
`MIGRATOR_PLATFORM_DATABASE_URL=<direct erp_migrator URL> MIGRATOR_TENANT_DATABASE_URL=<direct erp_migrator URL> pnpm db:parts`
(add `MIGRATOR_TENANT_DATABASE_URL_<ID>` for further tenant databases), and find out why the daily
schedule stopped. A `drops_late` that stays after the run means a day still holds a row to
deliver: see "Failed jobs". An error of the look itself is reported as
`admin cron: lifecycle.parts failed` and retried the next hour. A log line with `skipped` names the
reason: `not in service, and no address names it` (looked at again the next hour), `not reached from here`
(another host may; it stays due, and the alert `database_unreached` tells when none does), or `the registry could
not be read` (also reported; looked at again at the next call; check `DATABASE_SECRET_KEYS`, see
"Rotate DATABASE_SECRET_KEYS").
Since track TS6B: from the first database that only the registry knows, set `DATABASE_SECRET_KEYS` beside the two addresses. Without it the run names that database and ends with an error. The hourly look visits the databases in state `active` and `draining` only.

## Dated logs: the switch after a release and the daily parts (track T11A)

Since track T11A the audit log and the outbox are written to two new tables cut into parts by time
(`tenant.audit_log_v2`, `tenant.outbox_v2`; `docs/ARCHITECTURE.md`, "Dated audit log and outbox (track
T11A)"). The old tables stay. A database that held audit rows when the release was migrated keeps
writing the old tables (`lifecycle.settings` key `logs` is `legacy`) until you run the switch;
a new database starts on `v2`. People notice nothing: no write pause, no waiting screen.

**Switch, once, after the release that brings the dated tables** (the steps of "Move the records to the
split tables after a release" apply the same way):

1. `pnpm db:migrate` with the direct `erp_migrator` URLs (at every release; it also makes the parts).
2. Deploy the new build, then wait until the old build (the API and the job workers) has stopped.
3. Run `pnpm db:online` once with the same variables. Its step `1150_logs_switch` sets the flag to `v2`,
   waits 75 seconds (so that no process still writes the old tables), then copies the audit rows of
   every active tenant to `audit_log_v2` and deletes the old rows that have an identical twin. It can
   be stopped and run again at any point; a second run on a finished database changes nothing. Log
   lines: `logs.switch {"tenantId","databaseId","copied","deleted","mismatched","left"}` per tenant
   that had old rows, `logs.switch.parts` when a part was `skipped`, and `logs.switch.done` at the end.
4. Confirm with `pnpm db:logs status` (same variables; `--tenant <uuid>` shows one tenant). Per
   database it prints `database <id>: logs v2 since <time>`; per tenant with switch rows or old rows
   `tenant <id> (<status>): copied <n>, deleted <n>, mismatched <n>, old rows <n>`; then
   `database <id>: <n> tenant(s) shown, <m> with nothing to switch`. It must print `v2` for every
   database and `mismatched 0`. Old rows may remain only for closed tenants (they are not walked;
   their rows are still read, and leave with the tenant's deletion).

`pnpm db:logs switch` runs the same engine on demand, without the online step's saved state; use it
to run the switch again after a stop or on one more database, then check `pnpm db:logs status`.

**What the numbers mean.** `copied` and `deleted` are equal when all went well. `mismatched` counts old
rows whose twin in `audit_log_v2` has a different value: nothing is deleted for them and an
investigation is needed (compare the two rows by id; a tool or a person wrote the old row after the
copy). `left` (in the `logs.switch` line) are old rows still without a twin after three rounds,
copied by the next run; nothing is lost, readers read both tables. `old rows` in `status` that
does not go to 0 for an active tenant: run `pnpm db:logs switch` again.

**The owner run of the parts, `pnpm db:parts`.** Parts are made and dropped only with the migrator's
direct URL, never by the app. The run happens at every `pnpm db:migrate` and in the switch; the daily
schedule of `docs/HUMAN_TODO.md` section 6 runs

`MIGRATOR_PLATFORM_DATABASE_URL=<direct erp_migrator URL> MIGRATOR_TENANT_DATABASE_URL=<direct erp_migrator URL> pnpm db:parts`

(plus `MIGRATOR_TENANT_DATABASE_URL_<ID>` for each further tenant database; `--target <t>` for a local
target; `--from YYYY-MM-DD` also makes the months back to that day, for a database that was restored
from older data; and the settings of the ops store, without which no archived audit month is dropped:
"Archive runs of old audit months"). It prints one line per action, `database <id>: <action> <part> (<detail>)`, or
`database <id>: nothing to do`, and exits 1 when any database failed (the others are still done).
Parts are made 24 months ahead for the audit log and 45 days for the outbox, so a gap of a few weeks
between runs does no harm; a save beyond the last part still succeeds and lands in the default part.
Since track TS6B: from the first database that only the registry knows, set `DATABASE_SECRET_KEYS` beside the two addresses. Without it the run names that database (`its migrator credential does not open with DATABASE_SECRET_KEYS`) and ends with exit code 1.

| Action | Meaning | What to do |
| --- | --- | --- |
| `created` | a new part was attached | nothing |
| `moved` | rows that had landed in the default part (overflow) were moved into the new part | nothing; this clears an `overflow` warning |
| `dropped` | an outbox day over 14 days old with no row left to deliver was dropped | nothing |
| `kept` | an outbox day over 14 days old still holds a row that is not delivered (`processed_at` empty, fewer than 10 attempts) | nothing to do for the run; the day stays until the row is delivered or fails. Find the job in Operations ("Failed jobs"); a `kept` day that stays for weeks is a stuck event |
| `skipped` | a lock was not granted within 500 ms (people were writing), or another run holds the advisory lock | run `pnpm db:parts` again; the next run retries it by itself |
| `waited` | this run waited for another one | nothing |

A refusal ends the run with an error and changes nothing: `owner_required` (the URL is not the
migrator's, or it is a pooler or superuser URL: use the direct `erp_migrator` URL), `part_name_taken`
(a table of the part's name exists in `tenant_time` and is not a part of the parent: investigate before
touching it), `dated_table_invalid` (a registry row names a table that is not partitioned by range of
`id`), `invalid_from` (a bad `--from`).

**The hourly warnings** of the admin cron route (`lifecycle.parts` in the error reports) are
explained in "Dated parts: the hourly warnings" above. In short: `horizon_short` means the owner run has not
run for weeks (run `pnpm db:parts` and repair the daily schedule); `overflow` means a default part holds
rows (run `pnpm db:parts`; the run moves them: a `moved` line); `drops_late` means an outbox day that
ended over 16 days ago is still there (run `pnpm db:parts`; if it stays, the day is `kept` because an
event is not delivered). A warning that returns after a successful `pnpm db:parts` on the same
database id is real: check that the schedule uses that database's variables (`_<ID>`).

**The daily sweep** (job `lifecycle.sweep`, shown in Operations like any job) deletes delivered or failed
rows of the old outbox over 14 days old and `jobs_done` rows over 15 days old, per tenant, in batches. It
needs nothing from you; a failed run is retried the next day and shows in "Failed jobs".

**Look at the flag by hand** (read only, as `erp_admin` or `erp_migrator`):
`select value, updated_at from lifecycle.settings where key = 'logs'`. Put a database back on the old
tables only with the owner's decision: the readers read both tables, so rows of both stay visible.

## The portal project (track T20A)

**The portal's screens reach nobody until the hosting project `portal` exists and is deployed**
(`docs/HUMAN_TODO.md`, "Portals", item 1). `ci.yml` has no step that deploys it, so whatever a company
switches on, nobody outside sees a portal before that. The settings pages and the builder's part reach
companies with the client's normal deployment.

The hosting project `portal` (`apps/portal`) serves the app and its API, on hosts `<workspace>.<PORTAL_DOMAIN>`
and on a company's own address: sign-in by emailed code, the pages the company built for its customers, their
profile and the page behind a public link (`docs/ARCHITECTURE.md`, "The portal's screens (track TUI23)").

**Proof.** In the repository `pnpm test:portal` runs the screens on the demonstration portal (no secret is
needed; `pnpm dev:stack` shows the same on `http://nordic.portal.localhost:3002`). On a deployment,
`https://<workspace>.portal.<tenant domain>/api/health` answers 200, `/api/portal/bootstrap` answers 200 for a
company whose portal is on, and the root address shows the sign-in page.

The portal project is no target of `pnpm standby:switch` yet: after a switch it stays at the old database until its database variables are changed by hand ("Switch to the standby (lost region)").

**Settings.** The same database settings as the client project, `RESEND_API_KEY`, `EMAIL_FROM`,
`APP_DOMAIN`, `TENANT_DOMAIN`, `SENTRY_DSN` and `PORTAL_DOMAIN`. `PORTAL_DOMAIN` is `portal.<tenant
domain>` or unset (the default is the same); the client project needs the same value (invitation
links). In production a value the code refuses (`portalDomainProblem()`) makes every route answer
`portal-domain-invalid`, `/api/health` included. Locally `pnpm dev:stack` starts the portal API on port 3102.

**Switch a tenant's portal on.** (1) Staff switch the feature `portal` on for the tenant (admin app,
or `overrides.setFeature` with `{ tenantId, key: "portal", enabled: true }`, permission `plans.write`).
(2) The tenant's admin (grant `manageMembers`) calls `portalSettings.set` with `enabled: true` (and a
title and session limits if wanted; `version` 0 for the first write), then `portalUsers.invite`.
Until both, every portal route answers 404.

**The same in the app, step by step.**

1. Staff switch `portal` on for the company, as above. Each of these is a feature of its own, only if wanted:
   `portal.links` (public links), `portal.domains` (an own address), `files.attachments` (files of a record),
   `builder.role_apps` (a home page per role), `views.core` (saved views for lists and boards). Steps 3 and 4
   need the feature `builder` and the rights to edit roles and pages and to publish.
2. An admin (right `manageMembers`) opens Settings, "Customer portal" (`/settings/portal`), ticks "Customers
   can use the portal", gives a title if wanted and saves. The page shows the portal's address.
3. In the builder: "New role", "Who holds this role?" "Customers in the portal". Choose what each action
   reaches ("Their own record" first, on the record type that stands for the customer; "Linked through …" for
   what belongs to it). If customers may update or delete records, choose "Linked through …" with the link to
   the customer's record there too, not "Records they made themselves": that choice does not hold a record to
   its company, and "Linked through …" does, for everybody of that customer. Both conditions in one rule cannot
   be chosen on this screen (`docs/HOWTO.md`, "Add a screen to the portal").
4. In the builder: the pages for customers, their menu items and the saved views their blocks use, if any; name
   the customers' role on each of them. Give them a welcome with a block `text` at the top of their home page
   (without `builder.role_apps` that is the first page of their menu). Publish.
5. Settings, "Customer portal", "Invite a customer": email address, name, the record they are, their roles.
   They get an invitation by email at once, so invite nobody before the project `portal` is deployed: the
   address in it would not open.
6. Optional: "Public links" (`/settings/portal/links`, every member) and "Portal address"
   (`/settings/portal/domain`, right `customize`).

**What a customer sees.**

| State | On screen |
| --- | --- |
| The company lacks the feature, or its portal is off | "There is no portal at this address" (an open page says it within about a minute, or shows the sign-in page first) |
| The company's portal is shut because of its payment stage | "The portal is not available at the moment" |
| The server cannot be reached | "The portal could not be loaded", with a way to try again |
| Not signed in | the sign-in page: email address, then the 6 digits of the code from the email. The page says the same for every address |
| Signed in, nothing shared | "Nothing has been shared with you yet" |
| Signed in | the home page of their role, else the first page of their menu; "Your profile" |
| A role is taken away | gone from the screen within 30 s |
| Disabled, removed or sessions ended | signed out at the next request |
| A public link `/l#…` | the one record; or "This link does not open", "This link ended on …", "Open the link you were sent again" |

**End a portal user's sessions.** `portalUsers.sessionsEnd` with `{ id }` (the tenant's admin), or
`portalUsers.disable`, `remove` or a new address, which end them in the same transaction. Switching
the portal off deletes every portal session and code of the tenant.

**Throttles.** 5 codes per portal user and 200 per tenant in 60 minutes, of which one network gets at
most 3 and 30 (C-3), 5 wrong tries per code, a
code valid 10 minutes, the start and verify answer no sooner than 800 ms, at most 5 invitations per
user in 24 hours. A throttled start still answers `{ challengeId }`.

**A portal user gets no code.** The code is platform mail (not held, not suppressed): look in the
mail provider's log for the platform sender, not the tenant's `email_messages`. The portal must be on,
the user `invited` or `active` and the address exactly the invited one. After 5 codes in an hour, or 3
from one network, wait, or let a member with `manageMembers` call `portalUsers.resetSignIn { id }`: the
person can ask again at once (3 times an hour for one person; sessions stay). When many people of a
workspace get no code, or the log says `[portal] client_address_missing`, check `TRUSTED_PROXY_HOPS` and
`CLIENT_IP_HEADER` of the **portal** project: a wrong value makes all visitors one network.
The invitation is tenant mail: see the tenant's mail log (kind `portal.invitation`); `resendInvitation`
sends again. Locally both are files in the fake inbox (`FAKE_INBOX_DIR`, default `.tmp/inbox`).

## Custom portal domains (track T20E)

A tenant's portal can answer on a hostname of its own (for example `portal.acme.example`) besides
`<workspace>.<PORTAL_DOMAIN>`. The tenant's admin does this on Settings, "Portal address" (`/settings/portal/domain`),
or with the procedures below.

**Switch it on.** Staff switch the feature `portal.domains` on for the tenant (admin app, or
`overrides.setFeature` with `{ tenantId, key: "portal.domains", enabled: true }`, permission `plans.write`);
the tenant needs `portal` on too. Set `HOSTING_PORTAL_PROJECT_ID` (the portal project's id) on the client
project; without it, in production or with `HOSTING_API_TOKEN` set, `portalDomains.request` and `.verify`
answer `NOT_FOUND`.

**What the tenant's admin does** (grant `customize`; the same two DNS steps as for the workspace's own domain):
(1) `portalDomains.request` with the hostname; the answer holds the DNS record to create; (2) create that
record at the DNS provider, then call `portalDomains.verify` until the name is active. `portalDomains.list`
shows the names and their state.

**What the job does.** `domain-recheck` (hourly cron, after the workspace names) works on every tenant's portal
names; only the activation of a pending one needs `portal.domains`. A pending name expires after 7 days; an active name is checked about hourly; the first
failure of an hour or more sends a warning; 48 hours of failing without a break deactivates the name. A check
that fails because the hosting itself errs records nothing. Expiry and deactivation end the name's portal
sessions.

**Remove a name by hand.** `portalDomains.remove` (tenant admin, or staff acting for the tenant) removes it
from the platform, the portal project and the sessions made on it. If that does not work: as the migrator,
`select platform_api.portal_domain_deactivate(<tenant id>, '<hostname>');`, remove the name from the portal
project's domains, then delete the tenant's sessions of that host: `delete from tenant.portal_sessions where
tenant_id = <tenant id> and host = '<hostname>'` (through the tenant's database). A removed name may still
answer for up to 30 s in another process (the resolve cache is per process); its sessions are already gone,
so nobody stays signed in on it. A session works only on the host it was made on: a cookie of the default
portal host does not open the custom name and the reverse.

**A customer who leaves should delete its DNS record.** Tell every customer who disconnects a domain or closes its
workspace to delete the DNS record at its DNS provider; the app, the emails and the notice of the deletion say it
too. A name one workspace had connected (workspace or portal) is given to another workspace only with a proof: the
request answers `CONFLICT` `hostname_proof` with a TXT record (`_workspace-proof.<name>`, a value of that
workspace's own); the customer creates it, waits until it has spread and adds the name again. It stays until the
name is active. The workspace that held the name last needs no proof. There is no switch to skip it.

**A request failed and the name stays "pending".** The log says "the hosting still holds a domain whose request
failed": the hosting did not take the name off either. The pending row keeps the name; the job removes both after
7 days and counts a failure of `domain-recheck` while the hosting refuses. The customer can also press Remove, or
verify the name and use it. "The hosting did not remove a domain" (a connected name was removed) is not repeated:
take the name off the project's domains by hand, or nobody can connect it again.

**A name that nobody can add (`hostname_taken`), though no workspace has it.** The hosting still holds it
without a row of ours: a removal got no answer, the process ended between the removal of the row and the call,
or an adding was carried out late. Every kind of name can be left so, and no job looks for it.

1. Look for a row, in the platform database: `select 'workspace' as what, tenant_id from platform.tenant_domains where
   hostname = '<hostname>' union all select 'portal', tenant_id from platform.portal_domains where hostname =
   '<hostname>' union all select 'website', tenant_id from platform.site_domains where hostname = '<hostname>';`.
   A row means that somebody has the name: stop here.
2. Look for a call under way: `select until from platform.hosting_calls where hostname = '<hostname>' and until >
   now();`. With a row, wait until that time and begin again at 1.
3. Look at the domains of the client, the portal and the website project at the hosting, in each region. Take
   the name off the project that holds it. A name that none of them holds belongs to somebody else at the
   hosting: leave it.
4. Ask the customer to add the name again.

**The warning emails** go to the tenant's admins and say "portal address": that a pending name expired
(7 days), that an active name no longer points at the portal (failing, with the 48-hour limit), and that it
was disconnected (48 hours). They are the workspace emails of the same three events with `scope: 'portal'`.

**A name does not verify.** Check (1) the DNS record is exactly the one `portalDomains.request` returned and
has spread; (2) the name is listed among the domains of the portal project at the hosting provider (and not on
the client project: one name lives on one project); (3) `HOSTING_PORTAL_PROJECT_ID` is the portal project's
id, not the client project's (the code cannot tell); (4) the tenant still has `portal.domains` (without it the
job activates nothing); (5) the name was another workspace's before: "A customer who leaves should delete its DNS record" above. The provider's side of a second project of the same team is from memory, not verified.

## AI model, effort and the EU route (track T13C)

Variables (all optional except as noted; `.env.example` has each with a comment):

- `ANTHROPIC_API_KEY`: turns the stand-in off. With it `AI_MODEL` is required (no default in code).
- `AI_MODEL`: the model id of the default route; `'default'` in a task row means this.
- `AI_FALLBACK_MODEL`: the model a declined question is asked of once more (default route).
- `AI_TASK_OVERRIDES`: JSON per task, e.g. `{"chat":{"effort":"medium"}}`. When malformed, start is
  refused and health answers 503 with reason `ai-task-overrides-invalid`; fix or empty the value.
- `AI_BEDROCK_REGION`, `AI_BEDROCK_MODEL`, `AI_BEDROCK_ACCESS_KEY_ID`,
  `AI_BEDROCK_SECRET_ACCESS_KEY`: the EU route (Amazon Bedrock).
- `AI_BEDROCK_FALLBACK_MODEL`: the fallback of the EU route (optional).

**Switch a tenant to the EU route.** Set the four Bedrock variables and deploy, run
`pnpm test:live` (the Bedrock case), then switch `ai.route_eu` on for that tenant with a staff
override. Switch it off the same way; the EU route never falls back to the default route.

**EU rules.** `AI_BEDROCK_REGION` must be an `eu-` region. `AI_BEDROCK_MODEL` must be an EU
inference profile (`eu.`) or a plain model id, never `global.`, `us.` or `apac.`. No `AWS_*`
variable is read; only the four above.

**`AI_UNAVAILABLE`.** Users see the "unavailable" text. `reason: route` means the tenant is on the
EU route but the Bedrock settings are missing or refused: check the four variables, the region and
the model id. `reason: provider` means the vendor failed or refused the call: check the key or the
access key, the model id, the vendor's status page and the quota. `AI_DECLINED` is not an outage:
the model declined the question.

**Model ids for reading documents (`intake.extract`).** The answer must reach the provider as
structured output (`output_config.format`). With the AI SDK installed (ai 7.1.1,
@ai-sdk/amazon-bedrock 5.0.154) that depends on the model id on the EU route:

- Work on the EU route: `eu.anthropic.claude-opus-5-5`, `eu.anthropic.claude-sonnet-5-5`,
  `eu.anthropic.claude-opus-5`, `eu.anthropic.claude-sonnet-5`, `eu.anthropic.claude-fable-5-1`,
  `eu.anthropic.claude-opus-4-6`.
- Do not work there (they get a forced `json` tool instead, which the provider's current models
  refuse): `eu.anthropic.claude-opus-5-6`, `eu.anthropic.claude-sonnet-5-6`,
  `eu.anthropic.claude-opus-4-8`, `eu.anthropic.claude-opus-4-7`, `eu.anthropic.claude-sonnet-4-6`,
  `eu.anthropic.claude-haiku-4-5-20251001-v1:0` and any id the SDK does not know.
- The sign of it: every piece of a document fails and nothing is read.
- The default route sends the format for every id tried, `claude-opus-5-5` among them.
- Before setting a new id (`AI_BEDROCK_MODEL`, `AI_BEDROCK_FALLBACK_MODEL`, `AI_TASK_OVERRIDES`),
  put it into `packages/server/test/intake/documents/request-body.test.ts` and run that file.

After changing this section run `node tools/checks/runbook.mjs`; it must pass.

## Paid, but no subscription row or no workspace

Until migration `0647` a payment event was recorded before its work. When the work failed once
(the database or Stripe did not answer while the webhook ran), Stripe's retry was answered as done
and the work was never finished (`docs/DECISIONS.md`, "Chain F repairs 14"). Since `0647` the
retry finishes it. Customers hit before are found with the four lists below; run them once
after the release, and again whenever a customer reports a payment that changed nothing. The
lists only read: run them with `psql` on the platform database between `begin transaction read
only;` and `rollback;`.

1. **A workspace of a signup without a subscription row.** It works, but has no seat limit from
   the subscription (the plan's limit applies) and the billing page shows no subscription.

   ```sql
   select s.id as signup_id, s.email, s.seats, s.created_at, t.id as tenant_id, t.subdomain
     from platform.signups s
     join platform.tenants t on t.id = s.tenant_id
     left join platform.tenant_billing b on b.tenant_id = t.id
    where s.status = 'provisioned' and t.status = 'active'
      and b.trial_ends_at is null
      and not exists (select 1 from platform.trial_offers o
                       where o.id = b.trial_offer_id and o.days is null)
      and not exists (select 1 from auth.subscription a where a.reference_id = t.id)
    order by s.created_at;
   ```

   A tenant with a `trial_ends_at` began as a card-less trial and has no subscription by design,
   so it is left out here, and so is one on an offer without an end. One of them that paid since is
   on list 4.

2. **A paid signup without a workspace.** `signup.status` finishes it only while the owner has
   the signup page open.

   ```sql
   select s.id as signup_id, s.email, s.company_name, s.subdomain, s.seats, s.created_at
     from platform.signups s
    where s.status = 'paid' and s.tenant_id is null
      and s.created_at < now() - interval '1 hour'
    order by s.created_at;
   ```

3. **Paid at Stripe, but the signup still says `started`.** The platform holds no trace of the
   payment, so this list starts at Stripe: in the dashboard, the paid Checkout sessions of the
   time in question, each with its `client_reference_id` (the signup id). Put the ids in:

   ```sql
   select s.id as signup_id, s.email, s.status, s.tenant_id, s.created_at
     from platform.signups s
    where s.id = any ('{<signup id>,<signup id>}'::uuid[]) and s.status = 'started';
   ```

4. **An existing workspace that paid and has no subscription row.** A workspace that buys a
   subscription itself (`billing.checkout`, usually at the end of a card-less trial) has no
   signup in its session: the session's metadata names the workspace (`tenantId`), and it has no
   `client_reference_id`. Such a customer pays and stays on a trial that ends. This list starts
   at Stripe too: the paid Checkout sessions of the time in question whose metadata has a
   `tenantId`, each with its subscription (`sub_...`). Put the pairs in:

   ```sql
   select v.tenant_id, v.subscription_id, t.subdomain, t.status, b.trial_ends_at
     from (values ('<tenant id>'::uuid, '<sub id>'),
                  ('<tenant id>'::uuid, '<sub id>')) v (tenant_id, subscription_id)
     left join platform.tenants t on t.id = v.tenant_id
     left join platform.tenant_billing b on b.tenant_id = v.tenant_id
    where not exists (select 1 from auth.subscription a
                       where a.stripe_subscription_id = v.subscription_id)
    order by 1;
   ```

   Every row is a paid subscription that no workspace holds.

**First look at the subscription in Stripe**, for every row of every list: open the Checkout session
(lists 1 to 3: search the signup id; list 4: the session you started from) and the subscription it
made. When that subscription is cancelled, or its payment was refunded, **do not resend**: the resend
would make or open a workspace for somebody who does not pay for it any more. Settle it with the
customer; one who wants to work with us again signs up or pays anew. Go on only when the subscription
is `active`, `trialing` or `past_due` and its payment was not refunded.

**What to do with a row.** In Stripe's dashboard find the Checkout session (lists 1 to 3: search
the signup id; list 4: the session you started from) and send its event
`checkout.session.completed` again ("Resend"). Its work is safe to repeat: for a signup it marks
the signup paid, makes or completes the one workspace of the signup and writes the subscription
row and the seat limit; for a workspace it attaches the subscription. The answers:

- 200 with `processed: true`: the run ended without an error. That alone is not proof that
  something changed. **Run the list again.** When the row is still there, the event had nothing
  to do, for one of two reasons:
  - The session was paid by a delayed method (a bank debit): its `checkout.session.completed`
    says `payment_status: unpaid` and changes nothing. The event to resend is the session's
    `checkout.session.async_payment_succeeded`.
  - The subscription was not attached to the workspace (list 4). The server's log has the line
    `billing: Checkout session <id> not attached: <reason>` (the workspace is closed, it has
    another current subscription, the customer is another workspace's). That is for a person to
    settle with the customer, usually with a refund; nothing more is to resend.
- 200 with `processed: false`: the event id is recorded as done, before `0647` or by a server of
  the old build. The record must be taken away first, see below.
- 409: another run of the same event is at work, or took it over; Stripe sends it again by itself.
- 500: the work failed again; the server's log names the cause. Stripe sends it again for three
  days in live mode, then no more: resend it after the cause is repaired. Such an event is also
  on the list of the next section.

**The one write of this section.** Only for a `checkout.session.completed` or
`checkout.session.async_payment_succeeded` event of the session you found, never for an invoice
or subscription event, and only after the resend was answered `processed: false`:

```sql
delete from platform.billing_events where event_id = '<evt id>';
```

with the migrator's connection, then resend. Name the event id and the signup or workspace in the
incident note. The resend is then an ordinary run: it reads the subscription from Stripe and
saves nothing from the event's own old copy.

An event can be resent from Stripe's dashboard for 15 days after it was made, and with Stripe's
command line (`stripe events resend <event id> --webhook-endpoint=<endpoint id>`) for 30. A
resend by hand does not stop Stripe's own repeats of an event that failed; they find it done.
For an older row of list 1 change nothing in
the database: any change of the subscription in Stripe (for example a metadata note) makes a new
`customer.subscription.updated` event, which writes the row and the seat limit of the workspace
of the signup that the subscription's metadata names, unless that subscription has ended. An older row of list 2, 3 or 4 goes to a
developer.

## A payment event that is never done

A payment event whose work fails is answered 500 and stays open: Stripe sends it again for three
days (live mode), then no more. An event whose run died is taken over by Stripe's next delivery
after 300 seconds. Both are rows of `platform.billing_event_claims` until the event is done. The
alert `billing_event_open` (warning, by email to `ALERT_EMAILS`) tells you when at least one is
older than an hour; it resolves by itself within the hour after the last one is done. The list,
read-only as above:

```sql
select c.event_id, c.first_at, c.tries, c.claimed_at
  from platform.billing_event_claims c
 where c.first_at < now() - interval '1 hour'
   and not exists (select 1 from platform.billing_events e where e.event_id = c.event_id)
 order by c.first_at;
```

`tries` is how often a run took the event; `claimed_at` is set while a run holds it and empty
after a failure. For each row:

1. Find the event in Stripe's dashboard by its id: its kind and which customer it is about. A
   paid Checkout among them is a customer who paid and waits.
2. Find the cause in the server's log at the times of its deliveries (the 500 answers of
   `/api/auth/stripe/webhook`). Possible causes: the database or Stripe did not answer for a while
   (then the next delivery ends it, and there is nothing to do), the Stripe key of the server
   cannot read the subscription (wrong mode or account; the log then says `No such
   subscription`), the workspace's address was taken.
3. When the cause is repaired, resend the event from the dashboard. Answer 200: it is done and
   leaves the list. Stripe resends an event for 15 days from the dashboard and for 30 days with
   its command line. After that, change something harmless on the subscription at Stripe (its
   metadata, say): the new event does the work, and the old one is removed as in step 4.
4. An event that must never be applied (it is of a test, or of something sold at Stripe that is
   not ours): `delete from platform.billing_event_claims where event_id = '<evt id>';` with the
   migrator's connection, with a line in the incident note. Stripe's later deliveries of it would
   open it again, so do this only once Stripe has stopped sending it.

While servers of the build before `0647` still answer webhooks, they do not see these rows: such
a server takes an open event as new, records it and does the work in its old way. The row is
then gone from this list although its work may have failed; that case is the first section's.

## A customer pays every month and is still overdue or shut

The non-payment clock (`platform.tenant_billing.past_due_since`) is the only thing that ever shuts
a workspace that does not pay. It is cleared only when Stripe shows that nothing is owed: of the
workspace's subscriptions no invoice is open whose payment was tried or whose due date has passed, and none is written off
("uncollectible") for another reason than that a person forgave it. Stripe is less strict: by
default the subscription's status follows its most recent invoice, so a customer who pays the
newest invoice (with a new card, say) while an older one that failed is still open reads
`active` at Stripe and stays overdue here; at the end of the grace days the workspace is shut.
The customers this can be about, read-only as above (a clock that runs beside a subscription
that reads paid up):

```sql
select b.tenant_id, t.subdomain, b.past_due_since,
       a.stripe_customer_id, a.stripe_subscription_id, a.status
  from platform.tenant_billing b
  join platform.tenants t on t.id = b.tenant_id
  join auth.subscription a on a.reference_id = b.tenant_id
 where b.past_due_since is not null and a.status in ('active', 'trialing')
 order by b.past_due_since;
```

For each row:

1. Open the subscription in Stripe's dashboard (by its id) and look at its invoices with the
   status `open` (the dashboard can show another badge on them, such as "Past due" or
   "Retrying") and `uncollectible`. Each open one whose payment was tried holds the clock, and each
   uncollectible one that Stripe wrote off by itself. Whether Stripe leaves such an
   invoice open for ever or writes it off after its last try is a setting of the account at
   Stripe (its failed payment settings).
2. The way out is one of two, per invoice. The customer pays it: send the customer the
   invoice's page, or "Charge customer" on the invoice's page in the dashboard. Or the debt is
   forgiven: "Change invoice status" to "Void" (an open or an uncollectible one), or an open one to
   "Uncollectible". Each sends an event (`invoice.paid`, `invoice.voided`,
   `invoice.marked_uncollectible`), and the one about the last debt clears the clock at once. An
   invoice that Stripe itself wrote off is not forgiven by that, and cannot be marked again: void it
   when the debt is given up. Void only what is given up: a voided invoice can never be paid.
3. The customer must work now and the invoice cannot be settled today: `overrides.setStage` with
   `graceUntil` and `shutUntil` and the reason (section "Plans, trial offers, stage overrides and
   the billing sweep"). It moves the dates, not the clock; take it back when the invoice is
   settled.
4. Nothing is owed at Stripe and the clock still runs: the event that would have cleared it did
   not arrive. Look whether the endpoint sends all eight events (next section) and whether the
   event is in "A payment event that is never done". Then change something harmless on the
   subscription in Stripe (a metadata note): the `customer.subscription.updated` this sends reads
   the invoices again and clears the clock when nothing is owed. It works on a subscription that
   ended, too. The clock still stands: look for a line `billing: workspace <id> has more than` in the
   log; then there is more at Stripe than the server reads, and a developer decides.
   An event that was answered as done is not applied again when it is resent. There is no staff
   procedure that writes the clock.
5. A payment that is with the bank (a SEPA debit, "Processing" in the dashboard) is not paid yet: it
   starts no clock and clears none. Stripe says to wait at least 6 business days; when it succeeds
   its `invoice.paid` clears the clock. Step 3 bridges the time when the grace days are too short.

**A customer whose subscription ended while an invoice was unpaid** (by hand or by Stripe after its
last try) stays overdue and is shut: the end of a subscription settles nothing. The clock ends when
the old invoices are paid or voided, or when the customer pays a new subscription through
`billing.checkout`; the workspace is then judged by the new one, and the old debt stays in
Stripe for a person to follow up. The billing page (`/billing`) sells one: the person who pays chooses a plan there and
goes on to Stripe's payment page. A Checkout that was begun and not paid changes nothing. When the
old subscription still stands in Stripe as `unpaid`, paying a new one does not end the clock: settle
the old invoices, or cancel the old subscription: that clears the clock when the new one is paid.

**A second subscription of the same customer** (made by hand at Stripe, or paid twice) is not the
workspace's: while the workspace runs on one, the second one gets no row, gives no seats, and none of
its invoices starts or clears the clock. Cancel and refund the one that is too many.
The server cancels one by itself when it was bought on our payment page, or when it names the
workspace in its metadata and an invoice of it is paid; staff then have the alert `billing_duplicate` or
`billing_duplicate_late` and look at the refund by hand.

**A subscription made by hand for a workspace** (a replacement, an offer of its own) counts only when it
names the workspace: in Stripe, on the subscription (not on the customer), add the metadata `tenantId`
with the workspace's id (`platform.tenants.id`). End the old subscription first. The metadata can be
added later: that change sends the event that makes the row, gives the seats and looks at the clock.
Without it the subscription changes nothing here, and the workspace has no seats of it. Use the
workspace's own Stripe customer; a new one only if the workspace has none, for the payment page opens
the customer the workspace has, and the subscription could not be seen or paid there. A customer that
belongs to another workspace is refused, with a line in the log.
Check the id before you save it. The id of another workspace that runs on no subscription gives that
workspace the row at once, with its seats, plan and clock, and correcting the metadata does not move
the row. Then: end that subscription at Stripe, void its open invoices (refund a paid one), and make a
new one with the right id, for the right workspace's own Stripe customer (a new one only if it has
none), not for the customer of the mistake: it may now belong to the wrong workspace. Ask a developer to look at the wrong
workspace: its plan, its Stripe customer (the payment page would open that one), and its trial, whose
end date no longer counts once a subscription has a row.

## The events the Stripe endpoint must send

The webhook endpoint at Stripe (Developers, Webhooks, `https://app.<domain>/api/auth/stripe/webhook`)
must have these eight events selected; the server does nothing with any other
(`HANDLED_EVENTS` in `packages/server/src/billing/events.ts`):

| Event | What the server does on it |
|---|---|
| `checkout.session.completed`, `checkout.session.async_payment_succeeded` | the paid signup gets its workspace and its subscription row; a paid `billing.checkout` gets its row |
| `customer.subscription.updated`, `customer.subscription.deleted` | status, seats and plan as Stripe has them now, the end; nothing for a second subscription while the workspace runs on one, nor for one that names no workspace. They also clear the clock, the end too, when nothing is owed, and start it when none runs and the newest invoice of an overdue or ended subscription is owed (its `invoice.payment_failed` was lost) |
| `invoice.payment_failed` | starts the non-payment clock, when the payment is still owed at Stripe; also after the subscription ended, unless the workspace runs on another one that was paid; not for the first payment of a Checkout that never went through |
| `invoice.paid` | clears the clock, when nothing of the workspace is owed (the section above) |
| `invoice.voided` | the same: staff voided the invoice that was owed |
| `invoice.marked_uncollectible` | the same, when staff wrote it off by hand; an invoice Stripe wrote off by itself, for any reason, clears nothing |

Besides these eight, the endpoint takes those named under "Revenue from Stripe" and, for prepaid advertising
money, the twelve of TADY-2 in `docs/HUMAN_TODO.md`. Without the events of advertising money its two jobs still
read the invoices themselves, only later: an unfinished one every 15 minutes (once a day for a closed workspace
or one without the key), a paid one once a day while it is younger than 150 days (longer after a refund of ours
or a dispute). What happens to an older paid invoice is then not booked.

An event that is not selected is never sent, and nothing here notices that it is missing. Without
the last two, a customer whose debt staff forgave at Stripe stays overdue, and is shut in the end,
until the next event of the subscription: a month, or a year on a yearly plan. Look at
the endpoint's list whenever a customer says so. An event that happened while it was not selected
is not sent afterwards by selecting it: resend it from the event's page in the dashboard (15
days), or do as in step 4 of the section above.

## Plans, trial offers, stage overrides and the billing sweep (track T06B)

The staff pages are described in "Plans, trials and presets on the staff pages" below. Behind them stand the staff API procedures named here (`plans.*` and `trials.offers.save`/`end` need `plans.write`, the owner role; `overrides.setStage` and `trials.extend` need `billing.override`, which support also holds). Each call is audited with its reason.

**Make a plan.** `plans.save` (key, name, description as a language map, `seatMin`, `seatMax`, `sort`, `public`, `status`, `billingPolicy`; null policy means `default`), then `plans.setFeature` once per feature and `plans.setLimit` once per limit (`plans.get` shows the result, `plans.list` the tenant counts). A plan is listed to tenants only when it is `public` and `active`, and it needs a price: a Stripe price whose lookup key equals the plan key (`docs/HUMAN_TODO.md` item 5.3), or, once one was taken over or made, a price in use ("Change the price of a plan (track TOF2)"). The workspace that is on a plan keeps it: it can pay for it and change its seats also when the plan is not public; once it is retired, only a running subscription may still change its seats. A change of seats keeps the price the customer pays, active at Stripe or not. To pay for the first time, as after a trial, needs the customer's price active at Stripe (`no_price` otherwise), so archive no price there that a workspace in its trial or on an offer without an end still holds. Every other plan that is not public stays closed. Of the plans the seed makes only `limited`, the one of the free version, has the feature `billing.self_service`; for the others the owner decides: giving it with `plans.setFeature` is what switches the billing user's plan and seat changes on for that plan's tenants. `billingPolicies.save` changes the grace days, shut days, trial read-only days, reminder days and the features kept in read-only mode (`expectedUpdatedAt` guards two people editing).

**Make a trial offer.** Three scopes, all with `trials.offers.save`: a campaign offer (a code the visitor puts in the signup link, `?offer=<code>`; a new one has at least 8 characters: take one nobody guesses, not the name of the campaign alone, and end an offer whose code is shorter), a prospect offer (one email address) and a plan offer (every signup for that plan; one active per plan). A plan that is not public can be signed up for only with a campaign code or a prospect offer for that plan; the key in a link is not enough, a plan offer does not open it, and a retired plan is refused with a code too (`plans.save` can retire a plan whose offers still run: end those). Set the days, `cardRequired` (false makes a card-less trial: a code is sent to the address and `signup.verify` checks it), `featuresOff`, `limits`, `maxUses` and `validUntil`. An offer with a card may not name more users than the fewest seats its plan sells (`card_seats`), and one without an end needs a plan with the export (`no_export`); both are asked again when an ended offer is made active or an earlier version is offered again, by the plan as it is then. `trials.offers.list` shows uses; `trials.offers.end` stops one (the tenants already on it keep their trial). The scope of an offer cannot change: end it and make a new one. A card-less trial is refused (and the visitor is offered the normal Checkout) when the address had a card-less trial before, or a fourth comes from one network address within 24 hours.

**What an offer can be, on `/trials`.** How long it lasts: days, or "No end" (then no card). "Kinds of record": all, or only those you name by their key; others can be read, exported and deleted, not added or changed. "What follows": the offer a company may go on with by itself, which needs the feature `billing.offers` in its plan. "Save as draft" gives it to nobody; "Publish" does. Once published, a change of what it gives makes a new version for new visitors, and an earlier one can be offered again from the offer itself. Numbers that only count by default (records, storage) refuse for the companies on an offer that holds `limits.enforce_quotas` 1.

**What a company at a limit sees.** One person more than allowed: the invitation is refused with both numbers. One record more: adding is refused with the number used and the limit, everything else goes on, and a customer's message waits until there is room. A kind that is not in the offer: no "New record" and no import there. The assistant where the offer leaves it out: it is not there. `/settings/usage` shows the numbers.

**Switch offers off.** For everybody new: end the offer on `/trials`, or offer its earlier version again; companies on it keep what they have. Going on with a next offer: take `billing.offers` from the plan, or switch it off for one customer. For one company that is on an offer: it leaves it by buying a plan.

**Going back to servers of before this release.** The migrations stay; they work with the older servers. But those apply an offer only while a trial runs: a company on an offer without an end would have all features, kinds and amounts of its plan until the newer servers are back, and their staff app cannot list the offers while a draft exists. So before going back end the drafts and the offers without an end on `/trials`, so that nobody new comes onto one; the companies on them are `select tenant_id from platform.tenant_billing b join platform.trial_offers o on o.id = b.trial_offer_id where o.days is null and b.trial_ends_at is null and not exists (select 1 from auth.subscription s where s.reference_id = b.tenant_id and s.status not in ('incomplete', 'incomplete_expired', 'paused'));`. Once the newer servers run again, their offers hold again within 30 seconds; records made meanwhile stay.

**Releasing offers without an end.** TOF1S09a, TOF1S09ab and TOF1S09b go into `main`, and so to customers, together: S09a makes a signup on such an offer work, S09ab lets staff publish one, and S09b lets a company go on with the next offer, which the signup page already names. After that release's migrations and before its new servers, look at the offers that ask for a card (`docs/HUMAN_TODO.md` item 7.TOF1-3): such an offer never allows more people than the seats it sells.

**Override a stage.** `overrides.setStage` for a tenant: `policy` (a key of `billingPolicies.list`, or null for the plan's), `graceDays` and `shutDays` (0 to 3650, or null for the policy's), `graceUntil` and `shutUntil` (a future ISO time, or null to clear) and a `reason` (1 to 500 characters; required with an `until`; at least one field must be sent). Who, when and why are stored and shown by `overrides.get`. It changes what the tenant may do at once (the state is computed, not stored by a job); the tenant's cached state is at most 30 s old. The two dates end with the debt: they are cleared when the overdue payment is settled (migration `5985`), while the policy and the day counts stay; given to a tenant that owes nothing they stay, and count for its next debt unless they passed before that began.

**Extend a trial.** `trials.extend` with `tenantId`, a new end `until` (an ISO time) and a `reason`: only for a card-less trial that never paid and is not yet closed (`no_trial` otherwise; a tenant already past its read-only days is refused, even before the sweep has closed it; see "Open a closed tenant again").

**What the sweep does.** `billing-advance` runs from the every-minute cron but at most once in ten minutes for the whole installation. It stores each tenant's computed state, closes a card-less trial whose read-only time is over (never a failed payment), and sends the reminder notices: payment failed (policy days after the failure), trial ending (days before the end) and the moves to `restricted`, `shut` and `closed`. Each notice is mailed once per recipient. To see what it sent: the audit rows with action `billing.notice` in the tenant's audit log, the `platform.billing_notices` rows (`sent_at` null means not yet mailed; it is claimed again after an hour, three times at most) and the mail provider's log (idempotency key `billing-notice:<tenant>:<key>:<recipient>`). A failed notice is logged as `billing.notice_failed` with its kind and error code. `pnpm kpi:billing` runs the sweep against 200 tenants and kills the worker five times.

**Deleting a tenant cancels its subscriptions.** `tenants.delete` now cancels each open Stripe subscription before it removes anything, so the manual step 12.8 of the launch checklist is gone. If Stripe refuses, the answer is `CONFLICT` with reason `stripe_cancel_failed` and the subscription id in `fields`, and nothing was deleted: cancel that subscription in the Stripe dashboard (or fix the key, `STRIPE_SECRET_KEY`), then call `tenants.delete` again; a subscription Stripe already cancelled counts as done. Cancelling the customer is still the accounts team's choice. `trial_uses` rows stay, so a deleted tenant's address cannot take a second card-less trial.

**A deletion waits for advertising money** (alert `deletion_advertising`, or `progress.waitingFor` is `advertising`). A deletion, automatic or of staff, settles the tenant's prepaid advertising money first: nothing is cancelled or removed meanwhile. `tenants.delete` answers `CONFLICT` with the reason, but the deletion stands: it asks again every hour, goes on where it ended, and never fails for it. You need not call it again; doing so asks at once. You are told after 14 days of `advertising_refund_open` and after 40 days of `advertising_not_settled`.

- `advertising_not_settled`: the first look stops collection and voids unpaid invoices. It takes 7 days; when days of spending are missing or lead finding does not finish, at most 35 days from the stop. When it takes longer, Stripe does not answer: look in the log for `lifecycle: funds.unanswered` and `funds.unsettled`, and check `STRIPE_SECRET_KEY`.
- `advertising_refund_open`: see `advertisingFunds.funds.get`. A refund that is `sending` or `waiting` needs time at Stripe. For a `failed` one, call `funds.refund` to pay it back again; or pay by hand and take the amount out with `funds.adjust`, down to what is no longer refundable (`refundableMinor` 0).
- With some dozens of advertising invoices or more, one look cannot read or pay back all of them, and either reason can mean only that. Each look reads about 70 invoices or pays back about 20; the next hour goes on. To be faster, call `tenants.delete` again at once, several times.
- While the workspace's database takes no write, because it is being moved, nothing can be settled or cancelled and the deletion waits: that ends with the move. If no move is under way and people there still read `TENANT_MOVING`, the owner decides whether it is opened ("A deleted workspace put back"); after that it can be settled.
- A deletion that ends with `fundsUnsettled` in its result left money unsettled, because an earlier deletion had already closed the database for good: look the customer's advertising invoices up in Stripe (metadata `tenantId`) and pay back by hand what is owed.
- The ledger, the charges and the refunds of a deleted tenant are kept like its audit log, in `retained/<tenant>/adsfunds/`, `adscharges/` and `adsrefunds/` of the ops store.

**Alarms of prepaid advertising money** (alerts `ads_funds_alarm`, which names the tenant and the code, and `ads_funds_stranger`). One alert and one mail for a tenant and a code; while the alert is open, a second case of the same code raises only its count, so look for all of them. A refund that failed and a dispute are told of on each day with a new case, with a mail of its own. The alert closes by itself after a day or two, also when nothing was done. The log lines `advertising.funds.alarm` hold the ids (charge, invoice, refund, dispute). Open the money of the workspace in the staff app (`/money/<tenant id>`, `advertisingFunds.funds.get`): under "Needs a person" stand the faults of invoices that nothing has put right yet. `advertising.funds.alarm_not_counted` in the log means that the alert of that line could not be raised: act on the line itself.

- `invoice_mismatch`: an advertising invoice does not fit its charge (tenant, customer, currency or net amount), so nothing of it was booked. Compare the invoice in Stripe with the charge on the page. Something changed at Stripe by hand: change it back; the next reading of the invoice books it and takes the entry away. If the customer paid an invoice that belongs to no charge, pay it back in Stripe. As `ads_funds_stranger`: the invoice's customer leads to no workspace, mostly one that was deleted; look the invoice up (metadata `tenantId`), and pay back what is owed.
- `paid_without_money`: Stripe calls the invoice paid, but no payment of ours is in it (marked paid by hand, or paid from a credit balance). Nothing was booked as received. If the money did arrive another way, put it in with `funds.adjust` and the reason; else nothing is owed.
- `refund_failed`: money we paid back did not arrive (the card is closed, say); it is in the ledger again. "Pay back what is left" or "Try again" on the page sends it once more; if that fails too, pay by hand and take the amount out with `funds.adjust`.
- `dispute`: the customer had their bank take a payment back. Collection has stopped, and the amount is out of the ledger. Answer the dispute in Stripe before its deadline; ask the customer first. If it is won, the money is booked again by itself.
- `fee_missing`: neither the tenant nor its plan has a fee, so the next month cannot be charged and advertising will run out of money. Set the fee of the plan on `/money`, or the tenant's own on its page. Raised once a month.
- `share_open`: lead finding did not finish for a stopped tenant, so the rest is not paid back. Look at the tenant's lead finding runs and the failed jobs. 35 days after the stop the money goes back all the same, and what lead finding still books is our loss.

## Tenant limits

The fair-use limits of track T06C (`docs/ARCHITECTURE.md`, "Tenant limits (track T06C)") start in
`observe`: they refuse nothing and count what they would have refused as `over.<key>` metrics in
`platform.usage_daily`. The staff screens are not built yet (`autobuild/UI_DEFERRED.md`); the
procedures below are.

**Read the limits report.**

1. Staff procedure `limits.report { days }` (admin API, permission `usage.read`; `days` a whole
   number 1 to 30): one row per tenant and limit key with `over` (the sum of the days), `lastDay`,
   the tenant's `name` and `planKey`, most first, at most 500 rows. `days` outside 1 to 30 answers
   `VALIDATION`.
2. For one tenant, `usage.daily` lists every metric of each day, the `over.*` ones included.
3. Read `over.db.concurrent` with care: in `observe` one request that would have waited can be
   counted twice (once by the front door, once by the database cap).

**Raise one tenant's limit.**

1. `overrides.setLimit { tenantId, key, value }` (permission `plans.write`) with one of the keys
   `rate.tenant`, `rate.user`, `rate.key`, `rate.portal`, `db.concurrent`, `records.count`,
   `storage.bytes`, `ai.tokens_month`, `import.rows`, `portal.users`, `portal.links` and a whole number
   (a `storage.bytes` value above 2 GiB is accepted). 0 allows none: `db.concurrent` or `rate.tenant` 0
   shuts the workspace out where limits are enforced. "No limit of its own" is `value: null`, never 0.
2. The change reaches the request path within the tenant-state cache time (30 s) and the job runner
   at the tenant's next run.
3. `value: null` takes the override off; the plan's value (or the default) applies again.

**Spare or enforce one tenant.** `overrides.setLimit` with key `limits.enforce`: `1` enforces that
tenant's limits, `0` keeps it in `observe` even after `LIMITS_ENFORCE=1`; `null` leaves it to
`LIMITS_ENFORCE` again.

**Switch everyone to `enforce`.** Set `LIMITS_ENFORCE=1` in the client API, the worker and the portal project
(see "Portal fair use (track T20C)" below) and redeploy. Do it only after the `docs/HUMAN_TODO.md` items of track T06C (the two weeks
of readings, the import dialog, the front-door decision). What then changes, for each tenant
without its own `limits.enforce`:

- a request over `rate.tenant` or `rate.user` answers `429 RATE_LIMITED` with `Retry-After` and
  the `RateLimit-*` headers;
- a transaction or request over `db.concurrent` waits up to 2 s, then answers `429 TENANT_BUSY`
  (`Retry-After: 1`); a job refused so is queued again after 1 s without using an attempt;
- a procedure that would pass a quota with a value (`records.count`, `storage.bytes`,
  `ai.tokens_month`) answers `402 QUOTA_EXCEEDED` `{ key, used, limit }`;
- a job that would ask a model past `ai.tokens_month` does not: a workflow's AI step fails with
  `ai_monthly_limit`, an inbox reply is not sent (turn `limit`, one `inbox.handoff` notice a UTC
  day), a web page of the knowledge base waits with `knowledge_ai_month_limit`;
- `records.importCsv` refuses a file of more than 200 rows with `use_import_start`
  (`records.importStart` must be used);
- the client app retries a refused read twice and shows one toast for a refused write.

To go back, unset `LIMITS_ENFORCE` (or set it to anything but `1`) and redeploy.

## Portal fair use (track T20C)

Requests on portal hosts and the ceilings on portal users and public links (`docs/ARCHITECTURE.md`,
"Portal fair use (track T20C)"). The portal app says a refusal itself (track TUI23).

**Raise one tenant's limit.** `overrides.setLimit { tenantId, key, value }` (permission `plans.write`)
with `key` `rate.portal` (requests a minute of one portal visitor), `portal.users` or `portal.links` and
a whole number above zero. 0 is taken but is not "none": it reads as the default (120, 1,000 and 1,000). It takes effect within 30 s; `value: null` goes back to the plan's value or
the default.

Correction (T20DS07, 29 December 2026): 0 no longer reads as the default. Since 25 December 2026 it allows none for
these three keys too, as "Raise one tenant's limit" under the tenant limits above says; use `value: null` for the default.

**Read the counts.** `limits.report { days }` and `usage.daily` show `over.rate.portal`,
`over.rate.tenant` and `over.portal.users`. `limits.status` (the tenant's own procedure) lists
`portal.users` with the count and `portal.links` with the count of live links. It does not show the portal
process's request buckets.

**Spare or enforce one tenant.** `overrides.setLimit` with key `limits.enforce`: `1` enforces, `0` keeps
the tenant in `observe`, `null` leaves it to `LIMITS_ENFORCE`.

**Switch on.** The portal is a process of its own: `LIMITS_ENFORCE=1` must also be set on the portal's
hosting project, then redeploy. What then changes:

- from the portal project's variable: a portal visitor over `rate.portal`, or any request once the
  tenant is over `rate.tenant` there, gets `429 RATE_LIMITED` with `Retry-After` and the `RateLimit-*`
  headers (the portal app tries a refused read again, twice at most, and never a write); work over `db.concurrent` waits up to
  2 s, then gets `429 TENANT_BUSY` (a sign-in step answers as for an unknown address or a wrong code
  instead; the visitor asks again);
- from the client API project's variable, not the portal's (invitations are made in the client app): an
  admin who invites a portal user at `portal.users` gets `402 QUOTA_EXCEEDED` `{ key, used, limit }`.

## Rollouts: step by step (track T11E)

Use this to move every customer on a template to a new version of it, in waves, instead of
choosing up to 100 customers under Upgrades. In the staff app (track TUI19) this is "Upgrades", tabs
"In waves" (`/upgrades/waves`) and "Change sets" (`/upgrades/change-sets`); the procedures named below are
what the screens call: a change set is made, previewed and applied on its tab, "Start waves with version N"
opens the filled-in form, "New upgrade in waves" creates, and the page of one upgrade
(`/upgrades/waves/<id>`) holds the report, "Start", "Pause", "Go on", "Cancel the upgrade" and the progress.
You need the owner role (`upgrades.run`, `templates.write`). A rollout moves only when the rollout tick runs:
the staff worker every 30 seconds (`FLEET_TICKS` must not be `off`) or the admin cron route every
minute.

1. **Make the new template version.** Either edit the template and publish it as before
   (`templates.draftApply`, `templates.publish`), or, for the same change in several templates, use
   a change set: `changeSets.create` (a `name` and the operations), `changeSets.preview`
   (`changeSetId`, `templateIds`; it shows issues, counts and open drafts and writes nothing), then
   `changeSets.apply`. Apply publishes a new version of each template and cannot be undone as a
   publish, so preview first, and do not apply to a template whose preview says
   `no_published_version` (apply could publish it as version 1). A template with an open draft is
   skipped (`draft_open`): publish the draft, then apply again. Note each template's id and new
   version (`templates.list`, `templates.versions`).
2. **Create.** `rollouts.create` with `templateId` and `version`, once per template. Optional:
   `selector` (`planKeys`, `regions`, `tenantIds`, `excludeTenantIds`), `waveSizes` (default 10,
   50, 250, then the rest), `observeMinutes` (the watch after each wave, default 30),
   `maxFailures` (default 0), `errorThreshold` (default 5) and `note`. Tenant number one, when it
   is among the customers, is wave 0, alone. `CONFLICT` `rollout_open` means the template already has a rollout that is not
   done, empty or cancelled.
3. **Wait for the plan.** `rollouts.get` until the state is `ready`. `empty` means no customer
   needs the version.
4. **Read the preview report.** `rollouts.targets` (`rolloutId`, filters `state` and `wave`, paged
   by `cursor`). `planned` customers show the counts of added, changed, removed, kept and merged
   objects, and `notices` when a role's condition needs a look ("An upgrade that asks for a look at
   a role's condition" below; the customer is upgraded all the same). `blocked` customers show the issues or an error code; they are never upgraded, so
   decide what to do about each (`upgrades.plan` shows their change list). `skipped` customers are
   already at the version or closed. Customers not on the template are not listed. The plan reads
   health snapshots that are up to 15 minutes old: a customer whose template version changed just
   before (for example just rolled back) can be missing.
5. **Start.** `rollouts.start`. Nothing is upgraded before this.
6. **Watch the waves.** `rollouts.get` shows the counts by state and, per wave, how many were
   applied or failed, when it ended and its gate result. After each wave the rollout waits
   `observeMinutes`, checks the wave, and goes on by itself. `rollouts.pause` (with a `reason`; do
   not use exactly `wave_failures`, `job_failures` or `errors` as the text) stops it before the
   next batch of up to four customers; `rollouts.resume` goes on. The end is `done`.
   `rollouts.cancel` ends a rollout that is not finished; it undoes nothing.

## Rollouts: a paused rollout (track T11E)

A rollout pauses by itself when the check after a wave fails. You get the warning alert
`rollout_paused` (email to `ALERT_EMAILS`, and `alerts.list`), and `rollouts.get` shows the state
`paused`, `pauseReason` and the gate of the wave. No further customer is upgraded until you act.

On the screen: the alert on `/alerts` links to the waves; the page of the upgrade shows what the check
found, the failed customers with their reasons, and "Go on" or "Cancel the upgrade".

It also pauses, with the reason `starter_gone`, when the person who started it (or last resumed it) was disabled or may
not run upgrades any more: nothing is upgraded in their name. The alert says so. Nothing is wrong with the
customers: look at the waves and choose "Go on", which makes you its person, or cancel it.

**Where to look, by reason** (when several hold, `pauseReason` names the first; the wave's gate
lists all):

- `wave_failures`: more customers of the wave failed to upgrade than `maxFailures`. Call
  `rollouts.targets` with `state: 'failed'` and the wave: `errorCode` and `errorMessage` say why
  each was refused (usually the customer's own changes clash with the version; `upgrades.plan` for
  that customer and version lists the issues without changing anything).
- `job_failures`: an upgraded customer of the wave has a background job that failed after its
  upgrade. List the wave's `applied` customers (`rollouts.targets`) and look at `jobs.failures` for
  them (`tenantId`, `state: 'open'`). Fix the cause, then retry or discard the failures ("Failed
  jobs").
- `errors`: an upgraded customer's server errors rose by at least `errorThreshold` since its
  upgrade. For the wave's `applied` customers read `usage.daily` (metric `api_errors`),
  `fleet.health` and the error reports ("Where the error reports are"). If the new version causes
  the errors, cancel the rollout and roll back ("Rollouts: rolling back").

**Then resume or cancel.** `rollouts.resume` accepts the problem and goes on to the next wave; it
does not check that wave again. `rollouts.cancel` stops for good: customers not yet upgraded stay
on their old version. The alert resolves by itself within about a minute after either.

**Failed customers are not tried again.** After `rollouts.resume` following a `wave_failures`
pause, a failed customer stays on its old version until you fix the cause and upgrade it one-off
(`upgrades.plan`, then `upgrades.apply`; permission `upgrades.run`), or include it in a new
rollout (possible once this one is `done` or cancelled; select it with `tenantIds`).

A rollout you paused yourself raises no alert, and `rollouts.resume` continues the same wave.

## One-off upgrades (T12HS10)

`upgrades.apply` upgrades up to 100 customers at once, also while a rollout in waves of the same template is open. It
answers each customer's result and `rolloutId`; `rollouts.get` and `rollouts.targets` show that rollout for good,
`rollouts.list` does not, and `rollouts.rollback` takes it back. It cannot be paused or cancelled: what nobody began
within 10 minutes ends by itself.

- `CONFLICT` `background_off`: no staff process reaches the database of one of the customers; nothing was made.
- `task_pending` with the rollout's id: it goes on. The console asks again by itself; so can you, with the same call
  and the header `x-staff-task`. The results are kept for 10 minutes after the end, the targets for good.
- A customer `expired`: nobody began it within 10 minutes. `forbidden`: who asked may not run upgrades any more. In both
  nothing of the customer was opened. Ask again.
- A customer `interrupted`: the upgrade was begun, and then the process died, the database went away, or nobody might
  begin it again (who asked lost the right, or the workspace was being moved). Nobody can say whether it was written, so
  look first: the version and the template on the Overview tab of the customer. Upgraded: nothing is to be done. Not upgraded: ask
  again, or, when the customer shall stay as it is, look again some hours later: a process that still waits for the
  database may write the upgrade once it answers. It comes after 10 minutes when a staff process looked and found
  nothing, after 30 when none could look; until then the call answers `task_pending` and `rollouts.rollback`
  `rollout_running`.
- **After `rollouts.rollback` of a one-off** look in `rollouts.targets` for customers that are `failed` with the code
  `interrupted`. The rollback does not take them and does not name them. Look at the versions of each, now and some hours
  later: one that was upgraded all the same is taken back with `upgrades.rollback`.
- A customer `ERROR`: the reason is in the error reports (`one-off upgrade failed`), not in the answer.

**Releasing T12HS10.** The admin project and the staff worker get this release together. The rollout tick of an older
staff process takes a one-off for a rollout in waves: it writes no row in the customer's own log, and a failure
pauses it with an alert. While one of them is older, set `FLEET_TICKS=off` on it; the same before a rollback of one
of them alone.

## Rollouts: rolling back (track T11E)

Use this when the new version is wrong for customers who already have it. Each rollback writes a
new configuration version that copies the one before the upgrade, so history is kept; it is not a
data restore.

**On the screen:** pause, then "Take back..." on the page of the upgrade: everybody, one wave (wave 0 too)
or chosen customers. It reads the ids of every matching upgraded customer first and names each in exactly
one call of at most 100, so there is no calling again while `left` is above 0. A refused customer is listed
once with the reason and is not tried again in that run. While something else holds the upgrade it repeats
the call three times, 10 seconds apart, then stops and says what is left. Keep the page open until it ends.
The steps below are for the procedures.

1. If the rollout is `running`, `rollouts.pause` it (otherwise `CONFLICT` `rollout_running`).
2. `rollouts.rollback` with `rolloutId`, and optionally `wave` (1 or higher) or `tenantIds`;
   without a filter it takes every applied customer. Tenant number one (wave 0) is taken with
   `tenantIds` or without a filter; `wave: 0` is refused.
3. The answer holds `rolledBack`, `refused` (tenant and code) and `left`, and `notices` for a rolled
   back customer with a role's condition that needs a look (below). One call takes at most
   100 customers: call again while `left` is above 0. Refused customers stay `applied` and are
   taken again first by the next call, so when many are refused, name the others with `tenantIds`
   or a wave. `CONFLICT` `rollout_busy` means the tasks of another rollback are open or the tick holds the
   rollout: wait two minutes and call again. `task_pending`: send the same call with the header `x-staff-task`
   and the id in `fields`; the console does it by itself.
4. `rollouts.cancel` (if the rollout was paused and should not continue). A resume would upgrade
   the customers still `planned`, not the rolled back ones.

**What the refusals mean.** `not_upgraded`: the customer's newest configuration version is no
longer the one the rollout wrote (they published a change, were rolled back already or upgraded
again since). Nothing was changed; look at their versions and agree with them before doing
anything, and if a later upgrade lies on top, undo that one first. `task_expired`: no staff process
began it within 10 minutes; nothing was changed, call again. `task_interrupted`: the process that did it died:
call again, and `not_upgraded` then says that the customer was taken back already. `workflow_issues`: going back
is refused by the customer's workflow checks; `upgrades.rollback` for that customer answers the
issues in full (see "Rollback refused for a customer" below). `not_provisioned`: the customer has no configuration. `ERROR` or another code:
read the error reports and try again.

**When to use `upgrades.rollback` instead:** for one customer whose newest upgrade was not made by
this rollout (an upgrade with `upgrades.apply`), or to see the workflow issues of a refused one. It
takes only `tenantId`, undoes only the newest upgrade, and does not mark the rollout's target (a
later `rollouts.rollback` then answers `not_upgraded` for it).

**Rollback refused for a customer: why, and what to do instead.** Going back would let a workflow of
that customer do more than it does now, so it is refused and nothing is written. This happens
although the target is what the customer had before the upgrade: a workflow is judged against what
it may do today, because a rollback has no publisher whose own rights could cover more. Trying
again gives the same answer. Instead:

1. Read the issues: press "Roll back the last upgrade" on the Configuration tab of the customer in
   the console, or call `upgrades.rollback`. The console names each workflow (its id when your role
   may not read the configuration) with the reason and the code; the `message` of the issue in the
   answer of the call names the steps, record types and fields. An issue at `objects.<id>` is about
   the workflow with that id, one at `objects` about all of them.
   - `run_as_exceeds`: it could read or change more than it can now, or its role would be wider.
   - `missing_ref`: it names a record type or field that it may not see.
   - `invalid_formula`: one of its formulas names something that it may not see.
   - `too_many_active`: more workflows would be switched on than the customer's plan allows
     (`workflows.active`). For this one, raise the limit and roll back again. When the customer
     switches a workflow off instead, that publishes a version, and the rollback then answers
     `not_upgraded`.
2. Publish a new version of the template that takes the bad change back and leaves what the refused
   workflow leans on as it is now: keep the field, the reference or the role the issues name.
3. Upgrade that customer to it (`upgrades.apply`, or "Upgrades" in the console). An upgrade is
   checked the same way: when it is refused as well, the new version still takes back what the
   issues name.

**An upgrade that asks for a look at a role's condition.** The upgrade or the rollback went through
(or, in a plan, can go through), nothing was switched off and nothing is refused, but a workflow, an
API key or an outgoing webhook of that customer now picks its records by a value its own role may not
see. It happens when the
condition of the role ("reads the tickets whose total is x") uses a computed field or a number, and
the version makes that field read a field that is hidden from the role, or gives the role such a
condition. Who sees what the workflow does, holds the key or receives the webhook's calls can then
learn the hidden value. The console says it
under the change list, under the result of the upgrade and under "Roll back the last upgrade";
`upgrades.plan`, `upgrades.apply`, `upgrades.rollback`, `rollouts.targets` and `rollouts.rollback`
answer it as `notices`. Rollouts have no screen yet, so read their `notices` in the answer.

1. Read the notice, code `role_condition_hidden`: what acts as the role, `roleId`, and the condition by
   record type (`typeId`), `action` and field (`fieldId`). `reaches` holds the ids of the hidden
   fields that field reads. The console shows names, or ids when your role may not read the
   configuration. What acts as the role is a workflow (`workflowId`), or `acting` with its `kind`
   (`api_key` or `webhook`), its id and the name the customer gave it. `rollouts.targets` leaves that
   name out; the answer of `rollouts.rollback` has it. Only live ones are named: not a revoked or
   expired key, nor a webhook that is off; a paused webhook is. Without the name, ask the customer's
   admin: the workspace's own lists (`apiKeys.list`, `webhooks.list`) show the id, the name and the
   role of each.
2. Decide which of the two is right:
   - The role should not depend on the hidden value: change the condition of the role to a field it
     may see. When the template holds the role, publish a new version of the template and upgrade
     the customer; when the customer holds it, agree it with their admin.
   - The role may know the value: let the role see the hidden field.
   - Only the key or the webhook should not: give it another role. The role of a key or a webhook
     cannot be changed, so ask the customer's admin to make a new one with that role and then revoke
     the old key or remove the old webhook. Nothing stops it before that.
3. Was the new formula of the field the mistake? Publish a new version of the template that takes it
   back, then upgrade the customer to it.
4. A key or a webhook is not judged again when it is used, so the notice is all that says it. The
   notice is given once, by the write that causes it: a later upgrade does not repeat it. In a
   rollout it stays on the customer's target (`rollouts.targets`). The workflow editor does not say
   it either.

## Legal entities and the default entity (track T14E)

Track T14E added the tables `tenant.legal_entities`, `tenant.currencies` and `tenant.exchange_rates` (migrations `1410` to `1412`) and the online step `1415_money_default_entity`, which gives every existing active tenant its default legal entity (code `MAIN`, base currency `USD`, an empty name that the product shows as the workspace name).

1. After a release that carries T14E, run `pnpm db:online`. It runs `1415_money_default_entity` tenant by tenant.
2. See that it finished: `select id, status from meta.online_steps where id = '1415_money_default_entity';` shows it done, and the output of `pnpm db:online` ends without a "failed" list. A run that was stopped resumes after the last finished tenant when you run `pnpm db:online` again; a second full run writes nothing. A tenant that failed is listed with the repair command and is retried at the next run.
3. A tenant with no default entity (the step has not reached it, it failed, or it was closed and reopened): run the step again, or repair that one tenant with `tsx tools/money/default-entities.ts --tenant <id> [--target ...]`; it prints whether it created the entity, made `MAIN` default, or found one. Meanwhile `money.context` answers `defaultEntityId: null` with base currency `USD` and money inputs use the default currency, so nothing stops. Closed tenants have no default entity; the step skips them.
4. Switch the features on per workspace: in the staff application open the tenant, then Overrides, and set `money.entities` (several legal entities) and `money.currencies` (currencies, manual rates, converted totals) to on (see "Turn a feature on or off for one customer"). Both are off for every plan until the owner decides (`docs/HUMAN_TODO.md`). To raise the number of entities a workspace may have (50 by default), add a limit override with the key `money.entities`; the key is typed by hand because the plan tab does not list it.
5. There are no screens yet (`autobuild/UI_DEFERRED.md`): call `money.entities.*`, `money.currencies.*` and `money.rates.*` through the API.

## Country packs of a workspace (track T14K)

A country pack is applied per company (legal entity). Packs ship for Sweden (`SE`) and the United States (`US`). Migration `1420_money_country_packs` adds the table; it runs with the other migrations and there is nothing else to run. There is no screen yet (`autobuild/UI_DEFERRED.md`): call the procedures through the API.

**To make a workspace ready**, in this order:

1. Switch `money.entities` on: in the staff application open the tenant, then Overrides.
2. A workspace admin sets the company's country with `money.entities.update`. A provisioned company has none. Check it: it cannot be changed after step 4.
3. Switch `money.packs` on.
4. The admin calls `money.packs.apply` with the company's `legalEntityId`.
5. Switch on `finance.tax` (part 15), and the finance keys of parts 17 and 18 when they exist.

**Refusals**, and what to tell the customer:

| Code | Meaning | What to do |
| --- | --- | --- |
| `no_country_pack` | there is no pack for the company's country | a pack has to be added first (`docs/HOWTO.md`, "Add a country pack") |
| `entity_country_missing` | the company has no country | set it (step 2) |
| `pack_not_applied` | the pack was not applied, or a release added a part that the work needs | call `money.packs.apply` |
| `not_in_pack` | the pack lacks what the work needs, or does not allow the fiscal year's start month | choose an allowed month (`money.packs.defaults` lists them), or add to the pack |
| `locked` (on `country`) | a pack is applied, so the country is fixed | see below |

**After a pack update**, `money.packs.status` says `outdated` for a company. Call `money.packs.apply` for it. An applier error leaves nothing behind, so fix the cause and call it again. If it still says `outdated` after an apply, a part skipped itself because something it needs, such as a record type, is not published.

**A wrong country after apply.** The country is `locked` and the pack is never taken back. Create a new company with the right country and archive the old one with `money.entities.setArchived`. The default company cannot be archived: make the new one the default first (`money.entities.setDefault`).

## Network allow-lists (track T12F)

A workspace with a saved list is reachable for its members only from the listed ranges, also when its
plan no longer holds the feature key `signin.network` (the key only opens the editor); others get `403 NETWORK_NOT_ALLOWED`. So do programs with one of its API keys: before a
list is saved, add the addresses its programs call from (`apiKeys.usage` shows them per key and hour), or they
stop. The admin of the workspace
keeps the list on the page `/settings/network` (Settings, Network; track TUI02), which calls `signin.networkGet` and
`signin.networkSet`.

### A locked-out tenant

1. Check who asks. Act only for an admin of that workspace, confirmed through a contact you already
   know (their account's address), not on an unverified message: this removes a protection.
2. Open a support session of that admin in the staff application. It is not checked against the list.
   In it, open `/settings/network` by its address, note the ranges it shows, write why you do it under "Reason", in
   words the workspace may read (it stands in the workspace's own audit log, beside your name), and press
   "Remove the list", and confirm. A support session can only remove the list, never save one. The same without the page:
   `signin.networkSet` with `{ cidrs: [], version, reason }`, the `version` as `signin.networkGet` showed it.
3. After at most 30 s every network is allowed, for its API keys too. The admin signs in, opens
   `/settings/network`, reads the address under "Your address now" and saves the corrected list (a sign-in no older
   than 15 minutes). A list that does not hold the caller's own address is refused. This needs the key
   `signin.network`; without it the workspace stays without a list.

Switching the key off for the tenant does not help: the list stays in force.

### A workspace whose sign-in rule nobody can meet

`pnpm signin:rules` names it (`methods`, `second-factor` or `no-method`), the alert `signin_rule_unmet` counts
it, or an admin reports it. Check who
asks as above. Then, in a support session of an admin, call `signin.policyGet`, note what it shows, and
`signin.policyLoosen` with `{ version, drop, reason }`. `drop` holds only what is needed: `methods` (the
emailed code is accepted too), `secondFactor` (no longer required), `ssoRequired` (nobody has to use company
sign-on) or `limits` (the usual session limits, where longer). It never makes a value stricter and ends no
session, with one exception: without the key `signin.sso`, dropping what made the rule rely on company
sign-on ends that way in and its sessions; the emailed code is accepted instead, and those people sign in
with it. Is a second factor required too, drop `secondFactor` in the same call, or whoever has none stays
outside. The reason stands in the workspace's audit log. It works without the key `signin.policy` and in
a read-only or shut workspace; an admin who is still signed in can do the same without a reason.

### The trusted header

The address compared with the list comes only from `CLIENT_IP_HEADER` when set (exactly one entry),
else from the entry of `x-forwarded-for` that is `TRUSTED_PROXY_HOPS` (default 1) from the right.
There is no fallback: an absent header or a shorter chain gives no address, and no address is in no
list. So before a change of hosting, or putting a CDN in front, set these two for the new path before
the switch, or every tenant with a list is shut out. With a CDN the origin must be reachable only
through the CDN, or its header can be forged. To check: the `address` of `signin.networkGet` equals
the caller's public address.

### A workspace's own domain

The two settings are per deployment, custom domains per tenant. A workspace with a list must not put
its custom domain behind a CDN or proxy: every visitor then has the proxy's address, and saving "your
address" admits everyone. Before saving, compare the shown address with the person's real public one.
For IPv6, list the office's prefix, not one address (a device changes its address).

## A customer asks who can see a record (track TUI02)

Their admin reads it alone: open the record's details and press "Who can see this?", or open "Check access" at a person in
Settings, Members. It needs the key `access.explain` and the right to manage members. What the page says:

- **"Can see it"** with the roles that give it. Above the list stands each such role's rule, in words.
- **"No single role, as far as you may know"**: the person sees it, and no role can be named to this admin: several roles
  give it together, or what decides it is hidden from the admin.
- **"Depends on something you cannot see"**: neither yes nor no. An admin whose roles see that field or record gets the answer.
- **Customers of the portal and people with a public link are not in the list**, nor staff in a support session.
- A role, unit or group changed a moment ago counts after at most 30 s. Wait that long, then reload the page in the
  browser: without a reload the list may show its last answer for 30 s more.
- To change what it says, change the role in the builder and publish, or the person's roles, units or groups.

Do not answer such a question from the database: the conditions, links and units of all the person's roles decide together.

## Stored AI conversations (track T13D)

**Switch `ai.history` on for a tenant.** It needs `ai.chat`. In the staff app open the tenant, then
Overrides, and set `ai.history` to on (see "Turn a feature on or off for one customer"), with
`ai.chat` on by the plan or an override. It is off for every plan unless granted. Read the privacy
line of `docs/HUMAN_TODO.md` first: from then on the tenant's questions and answers are stored per
user. Switching it off stops storing and showing them; the stored ones stay until they expire.

**Keep conversations longer or shorter.** `ai.conversationDays` is 90 by default and takes a whole
number from 1 to 3,650 (a larger one counts as 3,650, 0 as not set).

- One tenant: the staff limit override, `overrides.setLimit` with `tenantId`, `key:
  "ai.conversationDays"` and `value` (permission `plans.write`); `value: null` takes it off.
- A plan: `plans.setLimit` with the plan's `key`, `limitKey: "ai.conversationDays"` and `value`.

The change shows within the tenant's runtime cache time (30 seconds). **Existing conversations keep
their date**: the new value applies to each from its next message. One that gets no further message
expires on the date set when it was last answered. A user can delete their own at any time while
`ai.history` is on (with it off, `ai.conversationRemove` is refused too).

**Check that the daily job runs.** `ai.conversations.expire` (queue `bulk`) is queued once a day for
every active tenant and needs a live worker or the scheduled job ("When the scheduled job stops").

1. In the tenant database, `select last_run_at, next_run_at from jobs.schedules where name =
   'ai.conversations.expire';` shows a `last_run_at` within the last day.
2. In the staff app, Operations lists the queues and failed jobs (`jobs.failures`, the code only).
3. A run that deleted something leaves the audit entry `ai.conversations_expire` with the count; a
   run with nothing to delete leaves none. Conversations with `expires_at` more than a day or two
   in the past mean the job is not running.

**A question fails or has no answer.** `QUOTA_EXCEEDED` is the monthly AI token quota
(`ai.tokens_month`); `daily_limit` is the daily request limit (`aiRequests`). A stored answer with
`step_limit` and no text used all six model turns or the 24 seconds the call gives the model: ask a
narrower question. An internal error from `ai.converse` with `TransactionTimeoutError` in the error
report means one of the model's reads reached the 5-second transaction limit: nothing was stored,
and asking again calls the model again. A hosted function stopped at 30 seconds is possible when
such slow reads come at the end of the 24 seconds. An answer shown as withheld drew on a record the
user can no longer read, or on more than 200 records.

## Reporting copy

A read replica of a tenant database that takes heavy reads off it (track TS9A;
`docs/ARCHITECTURE.md`, "Reporting copy (track TS9A)"). Nothing has to be done when there is none.

**What reads it.** The CSV export (`records.exportCsv`) only; its answer says up to when its data
reaches (`asOf`). Lists, totals, search, writes and imports read the database itself.

**Variables** (client project and worker host; restart or redeploy after a change):

| Variable | Meaning | Default |
| --- | --- | --- |
| `REPORTING_TENANT_DATABASE_URL` | the `erp_client` URL of the copy of tenant database `main` | empty: no copy |
| `REPORTING_TENANT_DATABASE_URL_<ID>` | the same for tenant database `<ID>` | empty: no copy |
| `REPORTING_MAX_LAG_SECONDS` | how far behind the copy may be | 300 |
| `REPORTING_STATEMENT_TIMEOUT_MS` | time limit of a statement on the copy, still capped by the transaction limit | 30000 |

**Check it.**

```
pnpm db:reporting status [--target dev|test|split|e2e|perf]
```

It prints, per database id with a variable, one line, and `no reporting copy is configured` when
there is none:

```
<id> configured=yes usable=<yes|no> lag=<n>s|unknown asOf=<ISO instant> reason=<reason or ->
```

It exits 0 in both cases and 1 on a bad command line; it prints no URL. For a hosted database run it
with `PLATFORM_DATABASE_URL`, `TENANT_DATABASE_URL` (the `erp_client` URL) and the reporting
variables of the client project in the shell: without a platform URL the command uses the local
development database for the database's own side.

**`usable=no`.** Exports keep working: they read the database itself.

- `reason=lag`: the copy is more than `REPORTING_MAX_LAG_SECONDS` behind, or behind with no replay
  time. Look at the replica's health and replication delay at the provider.
- `reason=error` (`lag=unknown`): the copy cannot be reached or is too slow (over 2 s), a query on it
  failed, or it is not proven to be this database as `erp_client`: another user or database name,
  another cluster, or a server that is not in recovery and is not the database itself. Check the URL.
  A refusal for the role, user, database name or cluster is kept until the process restarts: after
  correcting the server under the same URL, restart or redeploy.

**After a standby was promoted** (or a branch or clone took its place), change the variable: such a
server is never used.

**First hosted run.** Check that `erp_client` can run `pg_control_system()` on both sides:

```
psql "$TENANT_DATABASE_URL" -c 'select system_identifier from pg_control_system()'
psql "$REPORTING_TENANT_DATABASE_URL" -c 'select system_identifier from pg_control_system()'
```

Both should print the same number. When neither side can run it, the copy is still accepted, on a
weaker proof (role, user and database name). When only one side can, the copy is refused.

**Switch it off:** unset the variable and restart or redeploy.

**Log line.** `reporting.fallback {"databaseId":"<id>","reason":"lag"|"error"}`: a read of the copy
ran on the database itself (at most once per 10 s per database and process). A recovery conflict on
the replica reruns the read on the database itself without a line.

**Local.** `pnpm dev:stack` (`dev`, `e2e`) sets `REPORTING_TENANT_DATABASE_URL` to the client role's
own tenant URL with `application_name=erp_reporting` (a stand-in); `pnpm db:reporting status` in a
plain shell still prints `no reporting copy is configured`.

## Scheduled imports: a paused or silent schedule

A scheduled import writes records as its **owner**: whoever last created, updated or resumed it (`docs/ARCHITECTURE.md`, "Data sources and scheduled imports").

**Look.** `importSchedules.list` (needs `imports.scheduled` and `config.edit.workflows`) gives each schedule's `status`, `ownerUserId`, `nextAt`, `lastFiredAt`, `lastCode` and its 5 newest imports with their counts. In the database these are `status`, `last_code`, `next_at`, `last_fired_at` and `last_import_id` of `tenant.import_schedules`, and the rows of `tenant.imports` with its `schedule_id`. The row errors of an import are only for whoever owned the schedule when it fired (`records.importStatus`), so a new owner does not see those of earlier imports. An empty `lastCode` means the last firing started an import; look at that import's `failed` count. Each firing that wrote its outcome has an audit row `import_schedule.fire` with the code.

**Act.** `update` and `resume` judge the definition with the caller's rights and make the caller the owner. A support session can `list`, `preview` (it calls outside and writes nothing), `pause` and `remove`, not `create`, `update`, `resume` or `runNow`. `runNow` fires an active schedule once, as its owner, at most 6 times an hour.

Every change of a connection (its name, its address, its secrets, off and on again) changes its pin, so each schedule that uses it pauses with `connection_changed` at its next firing. To lose no firing, an administrator checks the connection and calls `resume` right after the change; `resume` also works on a schedule that is still active.

| `lastCode` | What to do |
| --- | --- |
| `owner_gone`, `owner_no_grant` | paused: an administrator who may write the mapped fields resumes it and becomes its owner |
| `connection_changed` | paused: an administrator checks the connection (above all where it points), resumes and becomes the owner |
| `invalid_schedule` | paused: `update` it with a sound schedule, then `resume`; `resume` alone is refused |
| `connection_disabled` | enable the connection. Enabling changes its pin, so the next firing pauses with `connection_changed` and an administrator resumes |
| `connection_missing` | the connection was removed: `update` the schedule with another one, or `remove` it |
| `connector_off` | switch the connector's feature on; the schedule goes on by itself |
| a code of the definition (`unknown_field`, `field_readonly`, `forbidden`, `match_unusable` and the like) | give the owner the right back, or `update` the definition |
| `upstream_status`, `connect_failed`, `dns_failed` and other codes of the call itself | check the outside system and the connection; the next firing tries again |
| `upstream_invalid`, `too_large` | does not mend itself: the answer has not the rows the definition names, or is larger than 5 MB. `update` the definition or narrow the call |
| `secrets_unavailable`, `host_blocked`, `invalid_input` and the like | the platform refused the call: mend the connection and then `resume`, or `update` the definition |
| `timeout` | the outside system was too slow (a firing has 15 s); narrow what the call asks for |
| `failed` | an unexpected error or a lost job: look for `job import_schedules.fire failed` in the error reports; the next firing tries again |
| `still_running` | the import before is not finished: wait; one unfinished after 24 hours is cancelled at the next firing |
| `too_many_rows` | narrow the call, or raise the tenant's limit `import.rows` |
| `no_rows` | nothing to do if the outside system has nothing |
| `quota_exceeded` | the records limit `records.count` is reached: raise it or remove records |
| `feature_off` | switch on `imports.scheduled` and `records.csv`; it goes on by itself |
| `workspace_read_only` | settle the workspace's status or billing; it goes on by itself |

**Limits.** Staff with `plans.write` raise a tenant's `imports.schedules` (how many schedules; default 10) and `datasources.calls_month` (calls of `dataSources.rows`, `importSchedules.preview` and the firings of schedules; default 20,000) with `overrides.setLimit` `{ tenantId, key, value }`; `value: null` removes the override. A schedule whose last code is `quota_exceeded` met that limit or the one on records (`records.count`); it fires again at its next time.

**A silent schedule** (active, `nextAt` in the past, nothing fires): check that the job worker runs. `import_schedules.arm` queues a firing for each active schedule without a pending job, after each publish and once a day.

**After a tenant restore** ("Restore one tenant to a past moment") connections stay as they are and schedules go back, so a schedule whose connection changed since that moment pauses with `connection_changed` when it fires; `import_schedules.arm` arms the others.

A schedule that was paused, removed or taken over since the restored moment is again as it was then, so it can be active and have its earlier owner: look through `importSchedules.list` and pause or remove what should not run.

## Releasing track TS6A: migrate first

Platform migrations `3000` and `3002` and tenant migration `3001` must be applied before the new
code serves: run `pnpm db:migrate` first (the release order of "Release a new build and require
clients to refresh"), with the URL of every tenant database set, because every tenant
transaction of the app roles calls `hosting.enter`. No new variable is needed to start;
`DATABASE_SECRET_KEYS` and `TENANT_POOL_MAX` are optional. The CI job `migrate` knows one tenant
database, `main`; a further one is migrated at a release only once its URL is added to that job
(`docs/HOWTO.md`, "Register a database and its credentials", step 3).

Since track TS6B that last sentence no longer holds: the job migrates every database of the registry (`pnpm standby:migrate --all`, then `pnpm db:versions --gate`), so a registered database that cannot be reached holds the release ("A database holds a release back").

## Rotate DATABASE_SECRET_KEYS

The stored database credentials are sealed under the first key of the list. Without the key that
sealed them they cannot be opened.

1. Make a new key: `openssl rand -base64 32`.
2. Everywhere the variable is set, put `DATABASE_SECRET_KEYS=<new id>:<new key>,<old id>:<old
   key>`: the new key first, the old one second. That is the client and the staff project, the
   portal project, both job workers (`pnpm worker`, `pnpm worker:staff`) and GitHub. Deploy the
   projects and restart the workers. Do this before step 3: a process that lacks the new key
   cannot open what the next step seals.
3. From the operator's machine, with the same list, run `pnpm db:databases reseal`. It seals
   every row under the first key in one transaction, or changes nothing, and prints counts per
   old key id.
4. Remove the old key from the list in all those places, deploy and restart the workers again.

A lost key: write each credential again with `pnpm db:databases set-credential` (`docs/HOWTO.md`,
"Register a database and its credentials"). A leaked key together with a copy of the platform
database opens every stored URL, so change the database passwords at the host too.
Track TS6C: once the copy job runs with `BACKUP_DATABASES=registry` it holds the list too, in the
secret of the parameter `DatabaseKeysSecretArn`. Change it there in step 2 and again in step 4.
Since step TS6BS14d this ring opens the credentials of every role but `dispatch`: a leak of it no longer
opens the queue's. `reseal` prints the rows of each ring apart and does each in a transaction of its
own. When the other ring is missing or one of its rows does not open, this one is done all the same;
the command names what is wrong and ends with exit code 1.
Since track TS6B `reseal` also names the databases still in state `preparing`: a creation that is running stores its credentials under the key it began with, so run `reseal` once more before the old key goes out in step 4.

## Rotate DATABASE_DISPATCH_SECRET_KEYS

The ring of the queue's credentials (role `dispatch`) is held by the two job workers (`pnpm worker`,
`pnpm worker:staff`; each region's) and the operator's machine, by nobody else. It rotates alone, in
the order above:

1. Make a new key: `openssl rand -base64 32`. Never use a key of `DATABASE_SECRET_KEYS`: every command
   refuses it, and the workers count the ring as malformed.
2. Put it first, the old one second, at every worker and in the operator's shell; restart the workers.
3. `pnpm db:databases reseal`, with both rings in the shell. The lines that begin with `dispatch:` are this ring's.
4. Take the old key out in all those places and restart the workers. Keep it somewhere safe as long as
   the restore window of the platform database: after a restore to an earlier time the old rows are
   back, so put the key back behind the new one and run `reseal` again. The same holds for `DATABASE_SECRET_KEYS`.

A leaked key together with a copy of the platform database opens the queue's login on each database
with such a credential: change that password at the host too, and store the new URL.

**The first time** (credentials that were sealed before this ring existed): give both workers the new
ring beside `DATABASE_SECRET_KEYS`, restart them, and run `reseal` at once: it moves those rows
(`dispatch: resealed from key ... of DATABASE_SECRET_KEYS`). In between a database whose row is still
under the other ring has no background work, so do it in one go.
The value sealed under the old ring stays in the history of the platform database (its backups and restore window). The two rings are wholly apart only once the password of `erp_dispatch` has been changed at the host and the new address stored.

The log line `db.credential_unusable` with `"code":"NO_KEY_RING"` (the variable is not set) or
`"BAD_KEY_RING"` (malformed, or a key of the other ring) names the databases a process leaves out.
At a worker, correct the variable and restart it. In a client or staff project it is as it should be.

## What TENANT_MOVING and db.mismatch mean

`TENANT_MOVING` (503, `Retry-After: 30`): the tenant's database refused the tenant, because its
row in `hosting.tenants` is `read_only` (writes only), `incoming`, `restored` or `moved`. No
move exists before TS6D, so it means a hosting row was set by hand, or a restore of a database to
an earlier point brought one back. Check the row as `erp_migrator` in that tenant database:

```
select set_config('app.tenant_id', '<tenant id>', false);
select state, moved_to, changed_at from hosting.tenants where tenant_id = '<tenant id>';
```

Only when the platform (`platform.tenants.database_id`) names this database and the row is
wrong: `select hosting.set_state('<tenant id>', null, null);` removes it, and the next write
creates it as `active`.

`db.mismatch {"routed":"<id>","own":"<id>"}`: the URL used for database `routed` reaches a
database whose own id is `own`, so the request was refused before any row was read. Check the two
ids and fix the URL (the environment variable, then deploy; or `pnpm db:databases set-credential
--id <routed> --role <role>`, which the next transaction reads). Never change the
`hosting.settings` row to make the error go away.

## A dedicated database is asleep

Sleeping is meant: an idle dedicated database is left alone so that its host can suspend it
(`docs/ARCHITECTURE.md`, "Worker, copies and capacity over the registry (track TS6C)").

1. See it. The worker's log has `db.sleep {"databaseId","until","reason"}` and `db.wake`
   (`reason`: `due`, `check`, `touched`, `off`; the staff side adds `"kind":"staff"`). Without a
   worker the same lines are in the log of the cron route. `pnpm db:databases list` shows
   `sleep=asleep until <time>` by the client worker's note, the job cursor
   `jobs.sleep:worker:<id>` on the platform (the staff worker's is `jobs.sleep:staff:<id>`).
2. Wake it. Any write through the app wakes it within about 10 s of a worker (a minute in drain
   mode), and so does a staff member who opens the tenant's data. Or restart nothing and wait: it
   wakes after an hour at the latest. `pnpm db:databases sleep off --id <id>` wakes it and keeps
   it awake.
3. A feature or plan changed by staff is not a write to the tenant's database, so it can take an
   hour to be noticed there.
4. When it is a fault: the alert `worker_down`. It is also raised for a database of the registry
   without a usable `dispatch` credential (log line `db.credential_unusable` with a code): store it
   again with `set-credential --role dispatch` (for a hosted database see first the note in `docs/HOWTO.md`, finding TS6C-L2-1), then `pnpm db:databases set --id <id> --state active` without `--accepts-new` (why: `docs/HOWTO.md`, "Register a database and its credentials", after a new `dispatch` credential). A dead worker of a sleeping database that nobody
   writes to is reported after about 65 minutes at the latest; one that is written to, about 5
   minutes after the first write.
   Since step TS6BS14d the note about finding TS6C-L2-1 is settled: a `dispatch` credential is stored for a
   hosted database too, once both workers hold `DATABASE_DISPATCH_SECRET_KEYS`, and not before; then the
   same `set --state active`. With the code `NO_KEY_RING` it is the ring that is missing, not the credential.
   Since step TS6BS14c the staff process does not look at the `dispatch` credential itself: the alert
   comes when no worker was ever seen on the database although a living worker of its region (or
   the staff worker) says that it serves others and not this one, 5 minutes after the last change of
   its row. The line `db.credential_unusable` is in the log of the workers.
5. A variable that names a retired database or a restored copy (`DISPATCH_TENANT_DATABASE_URL_<ID>`):
   no worker serves it and no alert says so (for a retired one, or an id the registry does not hold,
   the log line is `queue.database_unlisted`), but `/api/health/ready` still reads its queue
   figures, so remove the variable. The same call also queries a sleeping database that a variable
   names, so its host wakes it.
   No longer since step TS6BS14c: `/api/health/ready` asks the registry's shared databases in
   service only, whatever a variable names, so it wakes no sleeping database and reads neither a
   retired one nor a copy. Remove the variable all the same.
6. Run a worker before many databases are registered. Without one the cron route's first pass can
   use its whole time every minute when many databases are awake, and the pass over `webhooks` is
   not reached (finding TS6C-M2-1).

After a switch to the standby the sealed `dispatch` and `backup` credentials still name the old
address. Set `DISPATCH_TENANT_DATABASE_URL_<ID>` for the workers and the two projects, and
`BACKUP_DATABASE_URL_<ID>` and `BACKUP_PLATFORM_URL` for the copy job (the environment wins), or
seal them anew with `pnpm db:databases set-credential` (`dispatch` of a hosted database not yet:
`docs/HOWTO.md`, finding TS6C-L2-1). Read in the code, not tried; track TS7C
owns the rest.
Since step TS6BS14d `dispatch` of a hosted database is sealed anew like the others, once both workers
hold `DATABASE_DISPATCH_SECRET_KEYS`: `set-credential --role dispatch`, then `pnpm db:databases set --id
<id> --state active`. Without the workers the variable is the way.

## Switch sleeping on or off

Sleeping is off for everybody until an operator switches it on. Switch it on only once the job
workers and the staff app run the code of this track (TS6CS10: the alert rules know sleep), or a
sleeping database raises `worker_down`. No deployment is needed.

Do not switch it on for a customer yet: until finding TS6C-L2-2 is repaired, some background jobs on a
sleeping database (quotas, record counts, the clean-up of stuck messages and bookings) can run up to
two hours late.

1. Set `MIGRATOR_PLATFORM_DATABASE_URL` as for the other `db:databases` commands
   (`docs/HOWTO.md`, "Register a database and its credentials"), or pass `--target <t>`.
2. All dedicated databases: `pnpm db:databases sleep on`, and `pnpm db:databases sleep off`.
3. One database: add `--id <id>`. `sleep off --id <id>` keeps it awake also while the others
   sleep; `sleep on --id <id>` takes it off that list, and does nothing while sleeping is off for
   all.
4. A worker reads the switch within 10 s; in drain mode the next pass does. Confirm with
   `pnpm db:databases list` (`sleep=on`, `off` or `asleep until <time>`).

## Open a closed shared database to new tenants again

Once an hour the admin cron route measures the tenant databases and closes a shared one at 90 % of
`max_tenants` or `max_bytes` (log line `db.capacity_full {"databaseId","reason","value","limit"}`).

1. Either raise the limit (`pnpm db:databases set --id <id> --max-tenants <n>` or `--max-bytes
   <n>`) or make room, then `pnpm db:databases set --id <id> --accepts-new true`. The command
   needs the database's migrator URL (from the environment or stored), as at registration.
2. The next look closes it again while it is still over 90 %.
3. The last shared database of a region that takes new tenants is never closed: the line has
   `"lastOpen":true` and the alert `database_last_open` is open. It needs a new database
   (`docs/HOWTO.md`, "Register a database and its credentials") before it is full.

## The nightly copy over the registry

With `BACKUP_DATABASES=registry` the copy job copies the platform database and every tenant
database of the registry (`shared` or `dedicated`, `active` or `draining`); a newly registered one
needs no change of the job, only its `backup` credential.

1. The job's variables: `BACKUP_DATABASES=registry`, `BACKUP_PLATFORM_URL` (the direct address of
   the platform database as `erp_backup`), `DATABASE_SECRET_KEYS`, and as before `BACKUP_STORE`
   and the rest. `BACKUP_DATABASE_URL_<ID>` wins over a sealed credential. In
   `tools/backup/aws/backup.yml` the secret of `DatabasesSecretArn` holds the word `registry`, and
   `PlatformSecretArn` and `DatabaseKeysSecretArn` are given. These are secrets of the copy job:
   the credential of `erp_backup` never goes into a hosting project.
2. The names of the copies in the store: `platform` for the platform database, else the database
   id with `_` written as `-`. Restore with `pnpm backup:restore --name <name> --to
   "<DIRECT_URL>"` ("Come back at another host from the nightly copy", step 4). While the platform
   and `main` are one database it is copied twice.
3. `pnpm backup:verify --registry` (the template's daily task at 12:00 UTC) names every database
   without a copy younger than 26 hours. It restores nothing, needs `BACKUP_STORE` and
   `BACKUP_PLATFORM_URL`, and requests `BACKUP_HEARTBEAT_URL` only when all are fresh.
4. A line `verify <name>: FAILED` or a failed night: look at the job's log. A database without an
   address needs `BACKUP_DATABASE_URL_<ID>` or `set-credential --role backup`.
## Create a dedicated database

Track TS6B: one command makes a tenant database on a server of its own, or goes on where an earlier run stopped. It also makes a shared one (`--kind shared`). What each stage does: `docs/HOWTO.md`, "Create a dedicated database".

**Before.** In the shell: `MIGRATOR_PLATFORM_DATABASE_URL` and `MIGRATOR_TENANT_DATABASE_URL` (direct addresses, role `erp_migrator`), `DATABASE_SECRET_KEYS`, and the host's access: `NEON_API_KEY` for `--host neon`, or the owner's URL of an empty database for `--host postgres`. Each PostgreSQL server holds one database of ours: the login roles belong to the server, so give every database a server of its own (the command refuses a server whose roles serve another database). A server that logs statements writes the new role passwords into its log: switch statement logging off while creating. The owner's URL ends in `sslmode=verify-full`; for Amazon RDS set `NODE_EXTRA_CA_CERTS` to the file with the provider's root certificate. Give each platform (production, staging) a Neon organization of its own, or never use one database id on both.

**The command.**

```
pnpm db:create --id <id> --kind dedicated --region eu --host neon
printf '%s' "$OWNER_URL" | pnpm db:create --id <id> --kind dedicated --region ca --host postgres --owner-url-stdin
```

The URL is never an argument. `--note <text>` notes something for staff; `--target <t>` takes the addresses of a local target.

**Check.** The last lines say `<id>: active in <n> s`, or `<id> is active already`. Then `pnpm db:versions` shows the database `ok` and `pnpm db:databases list` shows it `active` with its credentials. A line that says a role was not made (`erp_backup`: the owner may not grant `BYPASSRLS`) means that the nightly copy cannot read the database: see to the role at the host before the database holds data.

**A run that stopped** (its line ends "run the same command again to continue"): run the same command with the same `--id`, `--kind`, `--region` and `--host`. A role refusal that names a mark ("the login roles were made for another platform, or for another row of a registry") is answered only when the roles are certainly yours: as the owner, `comment on role erp_migrator is null`, then run again. When the server no longer accepts a stored credential, every further `db:create` run for that id stops until `pnpm db:databases set-credential` has replaced it.

**Background work and the queue's credential.** Store no `dispatch` credential for a hosted database before both job workers hold `DATABASE_DISPATCH_SECRET_KEYS`, the queue's key ring ("Rotate DATABASE_DISPATCH_SECRET_KEYS"); no client, portal or staff project gets that ring. Without the ring nothing opens the credential, and one sealed under `DATABASE_SECRET_KEYS` would open for those projects. With the ring in your shell `pnpm db:create` stores it by itself, so leave the ring out of that shell until both workers hold it; without it the command stores none and says so. Until both workers hold the ring, name the queue by `DISPATCH_TENANT_DATABASE_URL_<ID>` in the client and staff API projects and at the workers (do not use `set-credential` for this role there). In this order:

1. `pnpm db:create` ends with the database `active` and closed. When the ring was in its shell, the credential is stored and has passed the gate: go to 3.
2. The password the command gave `erp_dispatch` was shown to nobody, so first set a new one as the owner of that database: `alter role erp_dispatch password '<new>'`. Build the direct address with it. Then either store it under the queue's ring (`pnpm db:databases set-credential --id <id> --role dispatch`, the address on standard input) and pass the gate again (`pnpm db:databases set --id <id> --state active`, without `--accepts-new`; why: `docs/HOWTO.md`, "Register a database and its credentials"), both with `DATABASE_DISPATCH_SECRET_KEYS` in your shell beside `DATABASE_SECRET_KEYS`; or set `DISPATCH_TENANT_DATABASE_URL_<ID>` in the two projects and at the workers, deploy, and restart the workers.
3. Only then open it.

From the moment a `dispatch` credential is stored, every `set` that brings the database into service or opens it needs that ring in your shell, and so does a further `pnpm db:create` run for an id that is not `active` yet.

Between 1 and 2 the critical alert `worker_down` for the database is expected; after step 2 it must be gone before the database is opened.

**Before it takes a tenant.** All of this must hold:

- `DATABASE_SECRET_KEYS`, the same ring, at the client, staff and portal projects (and the project `workspace` where it exists), at both job workers, as the GitHub Actions secret of that name (without it the job `migrate` of the next release cannot open the database and stops the release), at the copy job (`DatabaseKeysSecretArn`), and in the shell of the daily `pnpm db:parts`.
- The queue: a `dispatch` credential with `DATABASE_DISPATCH_SECRET_KEYS` at both workers, or `DISPATCH_TENANT_DATABASE_URL_<ID>` (above).
- The copy: the database has a `backup` credential and the copy job runs with `BACKUP_DATABASES=registry` ("The nightly copy over the registry"). In that mode the copies of the databases of every region go to the one `BACKUP_STORE`.
- One PostgreSQL server holds one database of ours.
- No standby is configured (`STANDBY_URLS`, below).
- `pnpm db:versions` shows it `ok`.
- Last: `pnpm db:databases set --id <id> --accepts-new true`. A dedicated database takes the tenant that names it as soon as it is `active`, whatever `accepts_new` says, so place no tenant on it before all of the above.

Put no tenant on a database that only the registry knows, a dedicated one included, before its queue and its copy are served: the workers run, both hold `DATABASE_DISPATCH_SECRET_KEYS` and its `dispatch` credential is stored (step TS6BS14d), or `DISPATCH_TENANT_DATABASE_URL_<ID>` names it in the client and staff projects and at the workers; and it has a `backup` credential with `BACKUP_DATABASES=registry` in the copy job. Until then background jobs (invitation emails among them) and the nightly copy do not reach it. The last line that `pnpm db:create` prints still says that they reach it "only with track TS6C": that track is in; what it takes is what this section says.

**With a standby.** Create no database while a standby is configured: from the moment the database has a migrator credential, `pnpm standby:migrate --all` (the job `migrate` of every release) refuses until track TS7C ("A database holds a release back"). `pnpm db:create` refuses when `STANDBY_URLS` is in its environment and only warns when the platform database is marked as a standby's primary: the list may stand in GitHub only, so look there first. A database registered by hand (`pnpm db:databases add`) leads to the same stop. The reverse holds too: with a database that only the registry knows, set up no standby before TS7C. The standby's fence lets in `erp_migrator`, `erp_replicator` and `erp_backup` only, not a role added later (`docs/HOWTO.md`, "Add a login role").

## A database holds a release back

The job `migrate` runs `pnpm standby:migrate --all` and then `pnpm db:versions --gate`; a red run deploys nothing. `pnpm db:versions` names the database and its status.

- **The line says the registry holds databases without a standby** (only with `STANDBY_URLS`). A database that serves nobody: `pnpm db:databases set --id <id> --state disabled`, and the release goes on. One that serves tenants, at every release until TS7C: from the operator's shell, in a clone at the commit that is being released, run `pnpm standby:migrate` without `--all` (with the migrator's addresses, `STANDBY_URLS`, `STANDBY_REPLICATOR_URLS` and `STANDBY_SOURCE_URLS`; it migrates the standbys and the primaries of the environment), then run the job again with the GitHub secret `STANDBY_URLS` empty for that one run, and set it back afterwards.
- **One registry credential that names a pooler or is malformed** stops the whole `--all` run; the message names it. Store it again with `pnpm db:databases set-credential --id <id> --role migrator` (the direct address).
- **A database in use whose credential reaches a database with another id, or one with no id** although it was migrated before: the release and the gate refuse it. Store the right address with `set-credential`; never change `hosting.settings` to make the error go away. A database that was lost and made anew is let through once it is `draining` and no tenant points at it.
- **A moved database**: replace its migrator credential first.
- **The wait for another run**: `--all` waits at most 20 minutes for one database's migration lock, all tries together when the connection was lost and the lock taken again; that database then fails and the others are done.
- **A database that serves nobody** can be set `disabled`, a creation that broke off (`preparing`) too; its id is then spent.
- **A database that was disabled and is wanted again** must be migrated before it is `active`: `pnpm db:migrate` first when the platform database is behind (`--database` does not migrate it), then `pnpm db:migrate --database <id>`, then `pnpm db:databases set --id <id> --state active`, without `--accepts-new`, then `pnpm db:logs switch`, and `pnpm db:logs status` must show `v2` for it. Only then may it take tenants. The switch comes after `active` because it leaves a `disabled` database out, as the online steps that ran meanwhile did, which do not run again. A database that staff closed before migration `3012` is opened again by the operator with the same `set` command.
- **A database that serves tenants cannot be set to `preparing`** (or disabled): store its migrator credential again with `set-credential` instead.
- **Staff see `DATABASE_BEHIND` for `main`** when it was only migrated with plain `pnpm db:migrate`, which records no version: run `pnpm db:migrate --all` once.

## Retire and remove a database

A database that goes is first `retired` (`pnpm db:databases set --id <id> --state retired`; refused while a tenant points at it). A creation that broke off is set `disabled`, then `retired`; when it stopped during its migrations, finish it first (below). Its id is never used again. Then:

```
pnpm db:create --remove <id> --confirm <id>
```

**Refused** when `--confirm` is not the id, the row is not `retired`, a tenant of the platform database names it, or the database cannot be looked at: the migrator credential does not open (or is missing although the database was migrated once), the database says another id or is a platform database, it holds a tenant, the host does not show the same database, or another database in use is served by it. A database holds no tenant when every row of `hosting.tenants` is `moved`, or `restored` in a restored copy, or belongs to a deleted workspace of which nothing is left. A creation that stopped before its credentials were stored is looked at as the owner of what the host holds, and refused when that is in use or was made for another row. One that stopped during its migrations is finished first: with the same `pnpm db:create` command while it is `preparing`, or with `pnpm db:migrate --database <id>` once it is `disabled` (`db:create` refuses the id then; a `retired` one is set `disabled` again first). A refusal that says a project cannot be looked into: nothing was dropped; look at the project in the host's console before anything else.

**What goes.** The command looks at the database in the same run, then drops it at its host and deletes its credentials and version record; the row stays `retired` with `removed_ref`. A second removal says "was removed before" and asks the host for nothing. For the host `postgres` nothing is dropped: the database, its login roles and its server are removed at the host, by hand.

**A removal that stopped.** Run the same command again. While the removal mark stands, `pnpm db:databases set` refuses another state, host or reference. A later run that finds for certain that the database is not to be dropped (in use by another platform, another id, name or owner, tenants on it, a creation that got further) refuses and takes the mark out, so `set` works again; a run that could not look leaves it. The older words "a removal that has begun can only be finished" hold only that far.

**A project deleted by hand.** `pnpm db:create --remove <id> --confirm <id> --project-gone <project id>` is your word that the project is gone. It is refused while the host still shows the project or the migrator credential still opens a database, and when the id is not the stored one. When the project was deleted before the first removal and the credential is stored, the plain command answers that the database "could not be looked at, so nothing was dropped", with a login code, and does not name `--project-gone`: that is the way.

## Set up the standby

A standby is a second PostgreSQL 16 database per primary, in another region, filled by logical replication (`docs/ARCHITECTURE.md` section 15). Nothing is switched on until `STANDBY_URLS` is set. The owner's part comes first: `docs/HUMAN_TODO.md` items `9.TS7A-3` to `9.TS7A-9` (the database, logical replication on the primary's host, the roles and the database ownership, the watcher). The standby's database is new and empty, and has the roles of the primary and `erp_replicator`.
Since track TS6B: set up no standby while the registry holds a database that only it knows ("Create a dedicated database", "A database holds a release back"); a standby of its own for such a database comes with track TS7C.

1. In your shell, export the primaries' direct addresses as in "Run migrations and online steps" (`MIGRATOR_PLATFORM_DATABASE_URL`, `MIGRATOR_TENANT_DATABASE_URL`, `MIGRATOR_TENANT_DATABASE_URL_<ID>`), then three lists, each `name=url,name=url`, direct addresses only. The names are `main`, `platform` (only when the platform database is not the same one) and one for each further tenant database (its id in lower case, `_` written `-`):
   - `STANDBY_URLS`: the standbys, as `erp_migrator`;
   - `STANDBY_REPLICATOR_URLS`: the standbys, as `erp_replicator`;
   - `STANDBY_SOURCE_URLS`: the primaries, as `erp_replicator`, at the address the standby's server reaches them by, with the password.
2. `pnpm standby:check`. It names what a role lacks on either side, and a database that `erp_migrator` does not own (`erp_migrator: owner of the database`; mend it with `docs/HUMAN_TODO.md` item `9.TS7A-6`). It must print `standby:check ok <name>` for every pair.
3. `pnpm standby:migrate`, before the first `pnpm standby:init`. It migrates the new standbys and ends `not set up yet: <pair>, run pnpm standby:init`; `standby:init` refuses a standby that is not migrated.
4. `pnpm standby:init` (`--names a,b` for some pairs). It fences the standby (the application roles cannot connect), copies every table and waits until the copy is complete.
5. `pnpm standby:status` must say `streaming` for every pair.
6. In GitHub, set the secrets `STANDBY_URLS`, `STANDBY_REPLICATOR_URLS` and `STANDBY_SOURCE_URLS` together. The `migrate` job then migrates each standby before its primary. When `standby:migrate` stops half-way it says so (`run pnpm standby:migrate again ...`): run it again, and do not switch over before it has finished.
7. Start the watcher next to the standby, a small always-on container: `docker build -f tools/standby/Dockerfile -t erp-standby-watch .` from a fresh clone, with the `STANDBY_*` variables and the migrator's database variables of the primaries (`pnpm standby:watch` is its command). Set `STANDBY_HEARTBEAT_URL` to the heartbeat `standby-lag` (`tools/uptime/monitors.json`, "Uptime from outside").

**Keep these out of the hosting projects:** the addresses of `erp_replicator`, `erp_migrator` and `erp_backup`. The credential of `erp_backup` never goes into a hosting project: that role can read the replicator's password, which PostgreSQL stores in the standby's subscription. After a failed `pnpm standby:init` the log of the standby's host may hold that password too (what to do: `docs/THREAT_MODEL.md`, "Standby copy and switch-over (track TS7A)").

**When `standby:init` stops.** Correct the cause and run `pnpm standby:init --names <pair> --rebuild`, never `pnpm standby:resume`. A refusal that names a slot the primary still holds means the pair's entry of `STANDBY_SOURCE_URLS` reaches another server: correct the entry, then `--rebuild`.

## When the standby falls behind

The uptime alert `standby-lag` fires when the watcher's heartbeat stops for two minutes: a pair is not `streaming`, or its lag is over `STANDBY_LAG_LIMIT_SECONDS` (60), or the watcher is down. While it lasts, a lost region loses more data. While the standby does not read, the primary keeps its write-ahead log for the slot and its disk fills.

1. `pnpm standby:status` (`--names a,b`, `--json`), with the variables of "Set up the standby". Read the watcher's log too: `standby.status`, `standby.lag_high`, `standby.broken`, `standby.beat_failed`, `standby.sync_failed`.
2. By state:
   - `streaming` with a high lag: load or a long transaction on either side, or the network; it catches up by itself. Watch it.
   - `copying`: a first copy is running; wait.
   - `disabled`: an error stopped the copy (the standby host's log names it; often a missing column or part). Mend the cause (`pnpm standby:migrate` for a missing migration), then `pnpm standby:resume` (`--names a,b`). After an `init` that stopped use `standby:init --rebuild` instead.
   - `broken`: the subscription or the slot is gone (a host may remove a slot that nobody read for some days): `pnpm standby:init --names <pair> --rebuild`.
   - `unreachable`: the `error` says which side; check the variables, the hosts and the passwords.
3. When the watcher itself is down, start the container again. `pnpm standby:watch --once` checks once by hand.

## Switch to the standby (lost region)

Use this when the primary's region is lost. Changes made after the standby's data-up-to time may be lost. Nobody is signed out. If the database itself can be restored in its region, see "Restore a backup or a point in time"; without a standby, "Come back at another host from the nightly copy".

If any plan or tenant has had `ai.overage`: the standby knows what was reported to Stripe only up to its data-up-to time. Switch the client project's cron off before step 4 (the switch redeploys, and the cron would run at once) and follow "After a restore of the platform database" under "Billed AI use beyond the allowance" before switching it on again, or AI use is lost or billed twice. A planned switch loses nothing and needs none of this.

1. In a clone with `pnpm install` done, export the variables of "Set up the standby" step 1 and:
   - `SWITCH_CLIENT_<VARIABLE>` and `SWITCH_ADMIN_<VARIABLE>`: the new values of `PLATFORM_DATABASE_URL`, `TENANT_DATABASE_URL` and every `TENANT_DATABASE_URL_<ID>` of each project, the pooled addresses at the standby's host of `erp_client` (client) and `erp_admin` (admin);
   - `STANDBY_HOSTING_REGION` (the hosting region next to the standby, for example `lhr1`), `APP_DOMAIN`;
   - `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_CLIENT_PROJECT_ID`, `VERCEL_ADMIN_PROJECT_ID`.
2. Pause the deployment of `main` until you are switched back: the committed `vercel.json` files (client, admin, portal) still say `fra1`, and a deployment would move the functions away from the database. Merge nothing; to be sure, remove the GitHub secret `RELEASE_VERCEL_TOKEN` (the job `deploy` skips itself without it).
3. Delete a state file (`standby-switch.json`) left by an earlier, finished switch, or give another `--state <file>` each time: it refuses a new switch, the plan too. `pnpm standby:status` shows what each standby holds. `pnpm standby:switch --disaster` prints the plan and changes nothing; `--dry-run` also runs the read-only preflight.
4. `pnpm standby:switch --disaster --confirm main` (every pair of the run, comma separated, for example `--confirm platform,main`; `--names a,b` for some). `--log` adds the time to `docs/KPI_LOG.md`. It fences the old primary if it can, opens the standby, sets the hosting variables, redeploys in the region, runs `jobs:rebuild` and `feed:reset -- --all`, and checks `/api/health`. A `STANDBY_AFTER_SWITCH` of your own must name those two commands.
5. Each finished stage is written to `standby-switch.json` in the working folder (`--state <file>` for another). When a run stops, mend the cause and run the same command with `--resume`. With `--driver manual` (a host without an API) the run stops after naming the variables: set them, redeploy, then `--resume`.
6. Read the report:
   - **Lost data.** Changes after "data up to" may be gone. A number series may issue a number again: compare the documents sent after that time with the provider's copies (email, e-invoicing) before numbered work goes on, and check payments at the payment provider.
   - Old primary `unreachable`: run "Switch back to the first region" step 1 when it returns, before it serves anything.
   - Old primary `failed`: it is up and may still take writes. Stop its writers now (stop whatever still points at it, or change its application passwords), then clean it up.
   - The old primary did not answer when the standby was opened (lost after `detach`): it had been fenced; run `pnpm standby:cleanup --old-primary <name>` before it serves again. A database brought back from a copy older than the fence is not fenced at all.
   - The standby lacks rows its applied migrations seed (a `standby:migrate` had not finished): add the rows of the named migration files by hand.
   - Tables the standby did not copy are named: their rows are missing there.
   - A workspace deleted after "data up to" stands there again: run `pnpm deletions:check --url "<platform database>"` ("After a restore: deleted workspaces that stand again").
   - A website visitor who refused after "data up to" stands there again: "Website visitors after a restore of a whole database".
7. Change by hand what the switch does not reach:
   - GitHub: point the secret `MIGRATOR_PLATFORM_DATABASE_URL` at the new primary and remove the three `STANDBY_*` secrets until a new standby exists.
   - The watcher gets the swapped variables (an old one logs `standby.beat_failed`), and the job workers and the nightly copy (`BACKUP_DATABASES`) the new addresses.
   - A portal project is no target yet and stays at the old database until its variables are changed by hand. First end the public links in the new primary ("Public links after a restore of a whole database"): one revoked after "data up to" would open again. Only then change the variables and redeploy it. A planned switch loses nothing and needs no ending of links.
   - The reporting copy: unset `REPORTING_TENANT_DATABASE_URL` and every `REPORTING_TENANT_DATABASE_URL_<ID>` of the client project and the workers, and redeploy or restart them (a running process keeps what it proved of a copy). They name a copy of the old primary. Exports then read the database itself; set the variables again once the new primary has a copy ("Reporting copy").

**A planned switch** (`--planned`, the switch back and the staging rehearsal) pauses the app for about two minutes with "The service is briefly unavailable. Please try again in a minute.": announce it in advance and take a quiet hour. No migration and no online step runs during it. A refusal that names tables or migrations is mended with `pnpm standby:migrate`.

**Giving a switch up.** Possible only until the stage `open` of the first pair has run. After it the standby is a primary, `standby:init` refuses it, and the way on is `--resume`. Before it, in this order:

1. If the stage `fence` had run, the old primary refuses the application. Open it again first, so that people can work: as `erp_migrator`, on each database of the run, `grant connect on database <database> to public;`.
2. Delete the state file. Never resume from it later.
3. `pnpm standby:init --rebuild`.

**With a region beside the EU (track TS7B).** Once a database is in the registry, the operator's shell also holds `DATABASE_SECRET_KEYS`. The target `client-na` is switched only when `VERCEL_CLIENT_NA_PROJECT_ID` is in the shell, and then needs `SWITCH_CLIENT_NA_PLATFORM_DATABASE_URL` (the pooled address of `erp_client` at the standby's platform database) and, for `jobs:rebuild` and `feed:reset` of `na`, `DATABASE_SECRET_KEYS`; its functions stay in `iad1`. `jobs:rebuild` runs once per region; the report's last lines name a target left out (set its new values and redeploy it by hand) and, when `jobs:rebuild` of `na` failed, the command to run by hand. `jobs:rebuild --staff` goes on past a database another region serves that does not answer: the switch continues, and the report's last lines name it with the command to run again once that region answers; a failure of the EU's own databases still stops the stage. When the North American project fails in the stage `hosting`, the EU's `jobs:rebuild` and `feed:reset` wait too: empty `VERCEL_CLIENT_NA_PROJECT_ID` and run `--resume` at once. `pnpm standby:check` also fails when `na` is open or has tenants and `VERCEL_CLIENT_NA_PROJECT_ID` is missing, and when it has tenants and `DATABASE_SECRET_KEYS` is missing. North America is closed until track TS6B has landed.

## Switch back to the first region

When the first region is well again. The old primary becomes the standby of the new one, then a planned switch goes back.

1. With the variables as they were before the switch, on the old primary: `pnpm standby:cleanup --old-primary <name>` for each pair. It fences it, drops the publication and the slot and marks it to be rebuilt. Running it again changes nothing. A planned switch does this itself.
   If the old primary does not come back, or its host lost it, make a new, empty database in the first region instead, with the roles and the ownership of "Set up the standby". It takes the old primary's place in the steps below. Delete the old database at its host should it turn up later: it is not fenced.
2. Swap the variables: `MIGRATOR_*` name the new primary, `STANDBY_URLS` and `STANDBY_REPLICATOR_URLS` the old one, `STANDBY_SOURCE_URLS` the new primary as the old host reaches it. Both hosts need the role attributes of both sides (`pnpm standby:check`). Give the watcher the same.
3. Rebuild:
   - the old primary: `pnpm standby:init --rebuild`. Not `pnpm standby:migrate` first: it refuses a cleaned old primary with `it has no subscription`;
   - a new, empty database: `pnpm standby:migrate`, then `pnpm standby:init` without `--rebuild`.

   If `standby:init` says of the old primary `it lacks <n> migration(s) of the primary` (`main` gained a migration while you were switched over), do not follow its hint `pnpm standby:migrate`. After a switch of some pairs only (`--names`) take a new, empty database (step 1), because the command below would also migrate the others, which are live. Otherwise:
   1. In a clone that has those migrations, set the variables of step 1 again (before the swap) and run this, with `STANDBY_URLS` empty. It migrates every database that `MIGRATOR_*` names and leaves the old primaries fenced. If it fails on the old rows, take a new, empty database (step 1).

      ```
      STANDBY_URLS= pnpm db:migrate
      ```

   2. Swap the variables again (step 2) and run `pnpm standby:init --rebuild`. Online steps need nothing: they change rows only, and the rebuild copies them.
4. `pnpm standby:status` until every pair is `streaming`. Then set the three `STANDBY_*` secrets in GitHub, swapped like your own, with `MIGRATOR_PLATFORM_DATABASE_URL` naming the new primary. From here `pnpm standby:migrate` with the swapped variables works again.
5. Set `SWITCH_<TARGET>_<VARIABLE>` to the first region's pooled addresses and `STANDBY_HOSTING_REGION` to the first region again (`fra1`). `APP_DOMAIN` and the `VERCEL_*` variables of "Switch to the standby (lost region)" step 1 are needed again.
6. Delete the state file of the earlier switch, or give a new `--state <file>`. At a quiet hour, announced in advance: `pnpm standby:switch --planned` (the plan), then `pnpm standby:switch --planned --confirm <names>`.
7. At once, because the second region is fenced now: check both `/api/health` pages and sign in, put the portal back by hand if you moved it, and give the job workers and the nightly copy the first addresses again.
8. Make the second region the standby again: with the original variables (those of step 1), `pnpm standby:init --rebuild`, then `pnpm standby:status` until every pair is `streaming`. Before that the job `migrate` stops with `it has no subscription` (or, with the swapped secrets, `standby.state is primary`), changes nothing, and nothing is deployed.
9. Only then give the watcher and the GitHub secrets the first addresses again, and last switch the deployment of `main` on again.

Tried on 23 December 2026 on two private PostgreSQL 16 clusters, with these commands in this order, for one database and for `platform` and `main` apart, also with a migration made while switched over, and with a new, empty database in place of the old primary (that one up to `streaming`, step 4). The hosting was done by hand (`--driver manual`) and the health check answered by a stand-in. Not tried: the steps in GitHub, at Vercel, on the job workers, the watcher and the nightly copy.

## Timed rehearsal of the switch-over

**On your computer:** `pnpm rehearse:standby --gate` runs the whole life of a standby on two private PostgreSQL clusters (set up, write load, a lost primary, cleanup, rebuild, planned switch back) and prints the readings: lag (KSB1), the disaster switch (KSB2, at most 300 s), the planned switch back (KSB3, pause at most 120 s). `--log` writes them into `docs/KPI_LOG.md`. It needs the PostgreSQL 16 server binaries (`PG_BINDIR` if they are elsewhere). It seeds with `pnpm seed --urls-from-env`, which seeds the database named by the environment and refuses any database that is not on this machine.

**On staging, twice a year:** with a staging standby and staging hosting projects, run `pnpm standby:switch --planned --driver vercel --log` as in "Switch to the standby (lost region)", then "Switch back to the first region", and keep the times in `docs/KPI_LOG.md` (`docs/HUMAN_TODO.md` items `9.TS7A-1` and `9.TS7A-2`).

## Generated tables of large record types (track TS10A)

### Run the generated migrations

`pnpm db:migrate` runs them after the files, and the workflow `generated-migrations` runs them every
hour. To run them by hand, with the direct (non-pooled) migrator addresses, as for any migration:

```
export MIGRATOR_PLATFORM_DATABASE_URL="<direct address, migrator role>"
export MIGRATOR_TENANT_DATABASE_URL="<direct address, migrator role>"
pnpm db:migrate --generated
```

It prints a line `migrate: generated applied <name>` per migration, `migrate: generated <name>
failed: <code>` per failure, a line for each row it skips or leaves for the next run, and ends with
`migrate: generated ok, <n> applied, <m> failed`. It exits 1 when `<m>` is not 0. Running it again is
safe. While another migration holds the lock it waits.

### See where they stand

`pnpm db:typemoves status` (same two variables; locally `--target dev` and the like) only reads and
prints no address. Per tenant database: `database <id>: <n> generated table(s), ledger <n> entries`
(last entry, count per kind), then `table <name>: <columns> columns, <size>` per table. Then
`pending <n>` and a line `pending <tenant> <type> <state>` per type still waiting. A database it could
not read shows `not read: <reason>`.

### An index request is `failed`

Three builds ended invalid. The table works; the index is missing and nothing retries it.
`db:typemoves status` does not list it. Find it on the platform database:

```sql
select tenant_id, type_id, last_error from platform.record_type_moves
 where last_error ->> 'code' = 'index_failed';
```

Fix the cause first (the database log of the build names it; a text value too long for an index entry
is one). Then, as `erp_migrator`, on the tenant's database in one transaction:

```sql
select set_config('app.tenant_id', '<tenant id>', true);
update tenant.record_type_columns set index_state = 'requested', index_attempts = 0
 where type_id = '<type id>' and field_id = '<field id>';
update tenant.record_type_placements set last_error = null where type_id = '<type id>';
```

and on the platform database:

```sql
update platform.record_type_moves set ddl_pending = true, updated_at = now()
 where tenant_id = '<tenant id>' and type_id = '<type id>';
```

then run `pnpm db:migrate --generated`. If the cause cannot be removed, leave the request `failed`.
Other failures stay pending and are tried again by every run; `table_mismatch` means a table or a
placement differs from what the plan renders, and a person has to compare them.

Since track TS6B this phase and `pnpm db:typemoves status` also reach the databases that only the registry knows: set `DATABASE_SECRET_KEYS` beside the two addresses. A line `migrate: generated <name> failed: database_not_reached: database <id>: <why>` means a database could not be reached (no key, a credential that does not open, a host that does not answer); `<name>` is `<tenant id>/<type id>` for each pending table there, or the database's id when none is pending. The other databases are done. `pnpm db:migrate --generated` then exits 1, so the hourly job is red; a release only logs it, and the next run tries again. Mend what `<why>` says and run `pnpm db:migrate --generated` again.

## A leaked API key

A key that is in a repository, a log, a mail or a screen share is leaked. Act in this order.

1. **Revoke it**: `apiKeys.revoke` with its id (a member holding `manageMembers`; `apiKeys.list` shows the keys
   with their last four characters). It stops with the next request. This works in a read-only and in a shut
   workspace, and without the feature `api.keys`.
2. **See what it did**: `apiKeys.usage` with its id gives the hours of up to 30 days with calls, errors and at
   most five caller addresses per hour. It needs `api.keys` and is refused in a shut workspace; the staff application
   can still read the audit log of steps 3 and 4.
   A call refused for its network (`403 NETWORK_NOT_ALLOWED`) counts there too, with its address and not as an
   error: an address outside the workspace's list has changed and read nothing.
3. **Wait for the audit rows**: the job `api_keys.audit` runs hourly and writes `api_key.usage` rows (hour, calls,
   errors, addresses) for finished hours. The last hour appears after its end.
4. **Look for changes**: every change a key made has a request id starting `apikey:<key id>:` in the audit log.
   The log is read in the workspace (Settings, Audit log), for staff after a support sign-in. `audit.list` and
   its download show `requestId` but cannot filter by it: filter by time and look through the rows.
5. **Make a new key** for the program that needs one, with the narrowest role that does its job, and replace the
   old one there.

**Limit where keys work from.** A workspace with a saved network list (the feature `signin.network` opens its editor) accepts its keys,
like its members, only from the listed ranges ("Network allow-lists (track T12F)" above). A key that leaks is then
of no use elsewhere. It does not replace revoking the key.

**Switching `api.keys` off is the last resort.** Do it for the workspace (see "Turn a feature on or off for one
customer"). Every call with a key answers `404`. Also: the hourly summary stops until the feature is on again, `apiKeys.usage`
answers `404`, and a key that was not revoked works again when the feature returns. Revoke it anyway.

**After a restore.** A restore of one tenant keeps the live keys, so a revoked key stays revoked. A point-in-time
recovery of the whole database does not: keys revoked after the recovery moment are active again. Revoke them
again (the audit log of the time before the recovery, if kept, names them; otherwise check every active key with
its owner).

## Scheduling: a connected calendar stops syncing

Read the row of `tenant.schedule_calendars` for the tenant (`schedule.calendars.list` answers `errorCode`, `syncedAt` and `signedIn`): `error_code`, `synced_at`. The job `schedule.calendars.sync` runs every 300 seconds.

1. A chosen calendar that cannot be read blocks: every time when its first read was refused, or when it is still unread 120 seconds after it was chosen (F-3732); once later reads fail, every time past `busy_until` (F-3730). Customers then see no free times.
2. `error_code` set (for example `http_401`, `http_403`, `invalid_answer`, `response_too_large`, `schedule_calendar_too_many_events`): the job found a failure that trying again cannot change. `synced_at` old and no code: a failure that may pass (a timeout, `429`, `5xx`) is being retried, or the job is not running.
3. Read the sign-in with `connections.oauth.status` for the connection id. To sign in again call `schedule.calendars.connect` with the same connection: the chosen calendar stays. If another account signs in, the old calendar is refused: choose one of the new account.
4. Otherwise choose another calendar (`schedule.calendars.choose`) or `schedule.calendars.disconnect`, which frees the blocked times at once.

A sign-in that ended shows as `oauth_refresh_failed` (the vendor no longer renews the access; "Connections: an OAuth refresh failed"), or `oauth_not_connected` when nobody finished the sign-in. A code in `error_code` need not be cleared by hand: the run every 300 seconds tries again, and a read that works removes it. After a renewed sign-in with the same connection nothing starts that run earlier, so the blocked times are free again within 300 seconds.

**If building the index of migration `3733_schedule_holds_caller_idx` is cut off,** drop the invalid index before you run the migration again: `drop index concurrently tenant.schedule_holds_caller_idx;`, then `pnpm db:migrate`. The file says `if not exists`, so a second run would skip the invalid index and record the file as applied.

## Scheduling: a booking's event was not written

A booking whose event failed for good has `calendar_error_code` on its hold in `tenant.schedule_holds`, and the job does not take that hold again.

| Code | Meaning |
| --- | --- |
| `http_<4xx>` (not `401`, `403`, `429`) | the vendor refused this event, for example the calendar is gone (`http_404`) |
| `invalid_input` | the record has no usable time, or a value the connector refuses |
| `schedule_calendar_event_deleted` | the event was deleted in the calendar and the vendor does not make it again |
| `schedule_calendar_event_id` | the vendor's event id is too long to keep |

A refusal of the connection (`401`, `403`) is stored on the calendar's row instead. A failure that may pass stores nothing and is tried again. One failing event does not hold back the others; three in a row end the run (TSCH2-08b-2).

Repair the cause, then clear the code so that the job tries again. The table forces row security, so set the tenant first, in the tenant's database:

Use the direct address, never the pooled one, and run the lines as one session that you close afterwards: the tenant set here stays set for the session.

```sql
select set_config('app.tenant_id', '<tenant id>', false);
update tenant.schedule_holds set calendar_error_code = null
 where tenant_id = '<tenant id>' and booking_id = '<booking id>';
```

The next run (within 300 seconds) takes the hold again, a confirmed one only while its meeting has not ended. Two cases need something else:

- `schedule_calendar_event_deleted` at Google: clearing brings the same code back, because the event's id is made from the booking's and Google keeps the id of a deleted event. The booking stands and blocks its time without the event; add one by hand if the team wants to see it.
- A code on a hold in state `cancelled`: the delete failed, so the event of the cancelled booking is still in the calendar. Clear the code, or delete the event by hand and leave the code.

## Scheduling: calendar events left behind

An event is left out of the busy time only while its id is on a hold of the tenant and it lies inside that hold's times. Every other event, the platform's own included, blocks its time until it is deleted in the calendar by hand. So:

- after a tenant restore, the event of a booking that no longer exists stays and blocks;
- after `schedule.calendars.choose`, `connect` of another calendar or `disconnect`, the events in the old calendar stay, and block again when that calendar is chosen again.

Find the event in the calendar (it carries the title, the time and the customer's details) and delete it.

Delete only the event of a booking that is cancelled, moved or gone. When a Google calendar is chosen again, the job finds the events of the bookings that still stand by their ids and takes them back; one deleted by hand would not be made again (`schedule_calendar_event_deleted`).

## Scheduling: known limits of calendar events

Each blocks more time, never less; the remedy is to delete the event in the calendar by hand.

- A create whose answer was lost and whose booking was cancelled before the retry leaves an event no hold names.
- A booking whose time changed keeps its event at the old time (no event is moved).
- Events in a calendar that is no longer chosen stay, as above.

## Company sign-on and SCIM (track T12E)

How to set it up: `docs/HOWTO.md`, "Connect a company identity provider" and "Give a tenant a SCIM
token".

### The tenant secrets key

The OpenID Connect client secrets are among the boxes sealed with `TENANT_SECRETS_KEYS`. Never
replace the key without re-sealing: add the new key first in the list and keep the old one until every
box is resealed ("Set and rotate the tenant secrets key" above). No command reseals these boxes; one
is sealed with the new key when its connection is saved with the client secret entered again
(`signin.ssoSave`). While in doubt, keep the old key listed.

### A tenant locked out by its identity provider or by `sso_required`

Either the break-glass member signs in their usual way (they are not bound by `sso_required`) and,
if they hold `manageMembers`, switches the connection or the policy off, or staff open a support session of
an admin and call `signin.policyLoosen` with `drop: ["ssoRequired"]`, or `["ssoRequired", "methods"]` where
`sso` is the only method (see "A workspace whose sign-in rule nobody can meet" above, also for what
happens without the key `signin.sso`). Removing the
connection there (`signin.ssoRemove`) also ends the rule's hold, and every session made by it. Switching
the key `signin.sso` off does not help: a rule that relies on company sign-on keeps it.

### New colleagues are refused at company sign-on

The code stands in the address of the sign-in page (`/login?error=<code>`), and the log line
`sso: <code>: <which check>` names no person.

- `sso_account_not_company` (Google only, known people too): the account is not of a Google organisation
  whose domain the workspace has verified. The admin verifies every domain the organisation uses in
  Google (`signin.domainAdd`, `signin.domainCheck`). A company without a Google organisation cannot use
  Google for company sign-on: its people use the emailed code.
- `sso_email_unproven`: the provider says the address is not confirmed (then it has to be confirmed
  there), or says nothing and nobody has the address here yet. Any one of these helps: the provider
  sends `email_verified: true`; its host is in a verified domain; the admin saves the connection with
  `oidc.companyOnly: true`, if strangers cannot have an account there; the person first gets an account
  here by the emailed code or an invitation.
- `sso_provider_unavailable` with "the discovery document names no single issuer": the issuer is one of
  Microsoft's addresses for everybody. The admin saves the address of the company's own directory.

Never make the statement for a customer: a support session cannot save a connection, and only they know
who can have an account there. Where the rule requires company sign-on and nobody gets in, see "A tenant
locked out" above.

### A sign-on from outside the network allow-list

It ends with `403 NETWORK_NOT_ALLOWED` and writes nothing; the same request works from inside
("Network allow-lists (track T12F)" above). The directory feed is not bound by the list.

### 503 while the database is away or the tenant moves

Company sign-on and `/api/scim/v2` answer 503 (`SERVICE_UNAVAILABLE` or `TENANT_MOVING`) with
`Retry-After`, and the directory is told to try again by itself; nothing needs to be done. A person
whose mailed code was already used up gets a 500 instead: they sign in again through the provider and
need no code.

### A directory floods `/api/scim/v2`

A tenant has 600 requests a minute per server process; above that the answer is `429` with
`Retry-After`, and one address has 60 refused tokens a minute on a host. If the directory does not
stop: the workspace's admin revokes the token (`signin.scimTokenRevoke`), or staff switch
`signin.scim` off with `overrides.setFeature` (the feed then answers 404, hand changes of
directory-managed people are accepted again and a connection with `jit` adds people again).

### An admin leaves

Revoke the directory tokens they made (`signin.scimTokens` shows who made each,
`signin.scimTokenRevoke`); a token outlives its maker's roles and membership (finding T12E-F3). Make
the new token first if the directory must keep running: while no token is active, a connection with
`jit` adds people again at their first sign-on (except those the directory removed).

### The directory took the last member who manages members

Neither the directory nor a new map asks `last_admin` (finding T12E-F5). There is **no staff
procedure that gives a member a role**. What exists, read in the code and never tried for this
purpose:

- At the identity provider: put an administrator back into the directory group that the map gives the
  managing role (reactivate them first if they were deactivated). This works only when the map gives
  that role.

Until T12HS11 staff could also publish a configuration that gives `manageMembers` to a role some member
holds. They cannot any more: staff change a configuration only after a support sign-in, as a member, and a
member gives no role more than they hold. When no mapped group gives the managing role, there is no way
yet. A tenant restore is not one: it rewinds all of the tenant's data.

### After a tenant restore

**After a tenant restore, re-run provisioning from the identity provider**, or save the group mapping
again (`signin.directoryMapSet` with the map as it is recomputes every managed member): the restore
brings back roles, units and groups the directory may have taken away since.

## Webhooks: a paused endpoint (track T09E)

The administrators of a workspace get a mail when an endpoint is paused. It names the endpoint, its
host and the reason:

- `failing`: ten deliveries in a row failed for good (seven attempts each, about 24 hours).
- `role_gone`: the role the endpoint acts as is no longer in the published configuration.

**Look.** `webhooks.list` shows each endpoint with `status`, `pausedReason`, `consecutiveFailures` and the
delivered and failed counts of seven days. `webhooks.deliveries { endpointId }` lists the deliveries;
read `lastStatus` and `lastCode` of each. `http_<status>` is the receiver's answer. Codes of the
call: `timeout`, `connect_failed`, `tls`, `dns_failed`, `address_not_public`, `host_not_allowed`, `host_blocked`,
`response_too_large`, `self_host` (the address is a workspace or the platform). Other codes:
`not_visible`, `quota`, `workspace_off`, `endpoint_off`, `held_too_long`, `event_gone`, `stuck`,
`interrupted`, `body_too_large`, `secrets_unavailable` (the sealing key of this environment cannot
open the secret; check `TENANT_SECRETS_KEYS`). These procedures are called through the API:
there is no screen yet (`autobuild/UI_DEFERRED.md`, row T09E).

**Test and resume.** Fix the receiver. `webhooks.test { id }` sends one `webhook.test` at once, also to a
paused endpoint, and answers status or code (10 an hour). For `role_gone`, publish the role again (same
id) or make a new endpoint: a role cannot be changed on an endpoint. Then `webhooks.resume { id }`: it
needs `manageMembers`, all rights of the endpoint's role and a sign-in of the last 15 minutes, and is
refused to a support session.

**What is lost.** Events held for more than 24 hours expire (`held_too_long`) at `resume`; the answer
says how many were queued and how many expired. An `expired` or `failed` delivery can be sent again with
`webhooks.redeliver { deliveryId }` while its row exists (90 days); a `record.*` event is then built from
the record as it is now.

**Raise a limit** with `overrides.setLimit { tenantId, key, value }` (permission `plans.write`), key
`webhooks.endpoints` (default 10) or `webhooks.deliveries_month` (default 50,000, a whole number, 0 allows none;
a delivery over it fails with `quota` only where limits are enforced). `value: null` removes the
override. A plan can set the same keys.

**A secret leaked.** Call `webhooks.rotateSecret { id }` and give the receiver the new secret. For 24 hours
every call carries both signatures, so the receiver switches without a gap. Have the receiver drop the
old secret **at once**: whoever holds it can forge calls for as long as the receiver accepts it. When a
token in the address leaked, change the address with `webhooks.update`. To stop everything,
`webhooks.update { id, expectedVersion, status: 'disabled' }` (`version` of `webhooks.list`) or
`webhooks.remove { id }`.

**Webhooks without a worker host.** Today the calls are made by the every-minute cron call, in a pass of
their own with what is left of its time after the other jobs and the sweep. A busy minute (more than
about 8 seconds of other work) sends none. One receiver that hangs leaves one call a minute for all
workspaces together until its endpoint pauses. Nothing is lost: deliveries wait. Hosting `apps/worker`
ends both limits.

**After a tenant restore**, a waiting delivery whose job was made after the restore point has lost it (the
swap sets those events aside): it ends `expired`, `stuck`, at the first daily cleanup more than 24 hours
after it was due, and is then sent again with `webhooks.redeliver`.

## Tax provider down: US invoices wait as drafts (track T15P)

The tax-provider adapter (`docs/ARCHITECTURE.md`, "Tax-provider adapter (track T15P)") asks Stripe Tax for the tax of a US invoice. When it cannot answer, it answers `unavailable`, and the invoice stays a draft: nothing is posted with a guessed rate (owner decision). T15U's job retries the invoice later.

**What you see.** Once T15U is built, posting an invoice answers `waiting_tax_provider` and the invoice stays a draft; it posts by itself on a later retry once the provider answers. Until T15U is built nothing calls the adapter.

**What to check.**

1. The key: `STRIPE_TAX_API_KEY` is set in the client project, the portal project and the worker, is the stored key of `docs/ACCOUNTS.md`, and has no space or line break (`key_invalid`). A process started without it runs with the provider off: its log has `tax provider off: STRIPE_TAX_API_KEY is not set` and every call answers `key_missing`. A 401 is also `unavailable` (`http_401`): the key is wrong or was rotated. Fix it and redeploy; the invoices wait.
2. `TAX_PROVIDER`: `stripe` in production. `fake` is refused in production and the process does not start; on a hosted test it gives invented rates.
3. Stripe's status page, and the outgoing-call gate: `EGRESS_BLOCKED_HOSTS` must not list `api.stripe.com` (see "Stop calls to an outside host (EGRESS_BLOCKED_HOSTS)").
4. The `unavailable` details of the failed calls: `http_429`, `http_5xx` and `http_409` (retry later), `bad_json` (a proxy or maintenance page), `too_many_pages`, `egress_failed` or an `EgressError` word (the gate refused or timed out after 10 s). Details hold only short words, never an address or a key.

Other failures are not outages and are not retried: `invalid_address` (the customer's address is wrong), `not_registered` (the tenant has not switched Stripe Tax on or is not registered for the state) and `rejected`.

After changing this section run `node tools/checks/runbook.mjs`; it must pass.

## Roll back past the queue data `without` (track T15U)

Since T15US05a the dispatcher leaves `invoicing.recalc` out for a workspace without `invoicing.core` and names it in the field `without` of the event's other queue jobs. A build from before that refuses such a job with code `bad_data`, on its last attempt for good. The way forward needs nothing: while an older build is alive nothing is left out.

**Before a rollback to such an older build:** let the queue drain first. Count what still carries the field, in each tenant database, also those only the registry knows (`pnpm db:databases list` names them): `select count(*) from pgboss.job where data ? 'without' and state in ('created', 'retry', 'active');`. Roll back at a quiet time, when it is at or near 0.

**After it,** when the newer build has been gone for two minutes: run `pnpm jobs:rebuild`, once per region. An event whose job was refused this way is still open, and the older build queues all its jobs again. The refused jobs stay in the list of failed jobs with code `bad_data`; discard them there.

## Stored totals: switching on, reading, repairing (track TS9B)

Stored totals make `totals` of large record types faster. The feature is `totals.rollups`. It is off
and in no plan. There is no screen yet: the staff procedures are called on the staff API.
Design: `docs/ARCHITECTURE.md`, "Stored totals in the record store".

**Before you grant it to a workspace.** The online step `0250_records_split` must be finished:
`select id, status from meta.online_steps where id = '0250_records_split';` in the platform database
shows `done`, and `pnpm db:storage status` prints `default split` and `copying 0` for the workspace's
database (it prints counts per database, not names of workspaces). A workspace that gets stored
totals before the step has adopted it can show totals that are too low (below, "Totals that are too
low").

**Switch it on for one workspace.** In the staff application open the tenant, then Overrides, and set
`totals.rollups` to on (see "Turn a feature on or off for one customer"). A job worker must run (see
"Run the job workers"). What happens within a day:

1. `totals.plan` runs at its daily time, or at once when the workspace publishes. It plans totals
   only for figure and chart blocks on published pages, over record types with 40,000 live records or
   more. A workspace without them gets none.
2. `totals.sync` starts and builds them. A rollup goes from `building` to `live`. On the build
   machine one rollup over 2,000,000 records took about 7 minutes.
3. To not wait for the daily plan, store a definition by hand: `totalsRollups.create` with
   `{ tenantId, typeId, dateField, dims, measures }`.

**Read the state.** `totalsRollups.tenant` with `{ tenantId }` answers `feature` and one entry per
rollup: `id`, `typeKey`, `dateField`, `grain`, `dims`, `measures`, `source`, `state`, `reason`,
`rowCount`, `memberCount`, `syncedAt`, `checkedAt`, `createdAt`. A healthy rollup is `live` and its
`syncedAt` is at most about 10 minutes old. After one hour without a pass its totals are computed
live: check the workers.

| `state`, `reason` | Meaning | What to do |
| --- | --- | --- |
| `building` | being filled | wait |
| `live` | used | nothing |
| `disabled`, `no_saving` | it would hold more than 1 row per 4 records | nothing; the plan does not make it again |
| `disabled`, `unused` | no page asked for it for 7 days | nothing |
| `disabled`, `config`, `epoch`, `horizon`, `mismatch`, `restore`, `rebuild` | replaced or given up; a newer entry usually stands beside it | nothing |
| `disabled`, `staff` | a staff member switched it off | `setEnabled` to switch it on again |
| `disabled`, `feature_off` | the feature was off | the plan brings it back with the feature |
| `failed`, `data` | the database refused a record's value | find the record (log line `totals.data_error` has the error code), correct it, then `totalsRollups.rebuild` |

**The log line `totals.mismatch`** holds `tenantId`, `rollupId` and `kind` (`rows`, `members` or
`apply`). The stored totals did not fit the records. The rollup was already replaced by a new one, and
answers are computed live until it is `live`. Nothing needs repair by hand. Note the line: if it comes
again for the same workspace, switch the feature off for it and report it as a defect. The line holds
ids only, so it can be passed on.

**Replace one rollup.** `totalsRollups.rebuild` with `{ tenantId, rollupId }` (permission
`totals.manage`, role `owner`). It answers the id of the new rollup.

**Switch one rollup off or on.** `totalsRollups.setEnabled` with `{ tenantId, rollupId, enabled }`.
"Off" from staff is the last word: the plan does not make the definition again, also when you asked
it of an older row. Switching off or on can change a rollup's id, so read `totalsRollups.tenant`
again after it.

**Switch the feature off.** Set the override back to off or "none". Stored totals are ignored at once.
The stored copies of record values are deleted by the daily job `totals.check`, so within a day.

**After a database restore or failover** run `pnpm feed:reset -- --all`, as in "Live updates: after a
restore or failover". The raised epoch also makes every rollup rebuild; until then its totals are
computed live.

**After `pnpm standby:switch`** the new primary has no stored totals at all: they are not copied to a
standby. Every total is computed live. The daily `totals.plan` (or the next publish) makes the
planned ones again; store the ones made by hand again with `totalsRollups.create`, and switch off
again what staff had switched off.

**Totals that are too low.** Two operations make records visible without a change-log row: the step
`0250_records_split` adopting a workspace that had no state row yet, and `pnpm db:storage revert
--tenant <workspace id>` for such a workspace. Upkeep cannot see those records. The daily comparison
reaches them only after up to (live records of the type / 2,000) days per rollup. After a revert of a
workspace with `totals.rollups`, call `totalsRollups.rebuild` for each of its `building` and `live`
rollups, or run `pnpm feed:reset -- --tenant <workspace id>`, which makes all of them rebuild.

## Delete a tenant (track T11F)

Staff delete a closed tenant with `tenants.delete { tenantId, confirmSubdomain }` (permission `tenants.write`; the existing button on the tenant's Overview tab calls it). It refuses a tenant that is not `closed`, a wrong subdomain, an open restore run (`restore_open`: end the run first) and a running deletion (`operation_open`). **A tenant with posted financial documents** answers `CONFLICT` `posted_documents` with their number in `fields`: ask again with `confirmPostedDocuments` set to that number (in the dialog: tick the box). When its database cannot say how many there are, the answer is `posted_unreadable` and nothing is asked for: see why the database does not answer. A queued automatic deletion is taken over and made due now. Without the storage for retained files it ends `no_store` before anything is cancelled or removed. A small tenant is deleted while the request waits, at most 8 seconds (`deleted: true`); otherwise the answer is `deleted: false` with `operationId`, and the staff worker and the cron route finish it. `background_off`: no host reaches the tenant's database, so nothing was asked for: start the staff worker with its addresses of `erp_ops`. **`LIFECYCLE_TICKS=off` does not stop a deletion or an export that a staff member asked for**: only the scheduled tick is off then. To keep one from running, cancel it while it is `queued` (`lifecycle.cancel`), or open the workspace again.

**What each phase does** (`progress.phase` of the operation):

1. `check`: the tenant is still closed, the ops store exists, no restore is open, an export that is running is waited for (one minute at a time), and then the Stripe subscriptions are cancelled; of a workspace that was only shut none is, what it left behind is cancelled once its rows are gone. Nothing has been removed yet.
2. `retain`: the audit log is written to files in the ops store, one per month, and registered.
3. `documents`: the posted financial documents are written to files in the ops store, with their lines and stored files, and registered ("Posted documents of a deleted tenant" below). If anything of them is missing, the deletion ends here and nothing has been removed.
4. `objects`: first the last look, whether the tenant may still be deleted (below); then the tenant's uploaded files and its export files are removed.
5. `purge`: the rows are deleted table by table, in small batches, the audit tables last (after a `-tail` file with the rows written since step 2; `-tail-2` and so on when the list of tables was started again).
6. `platform`: the platform and sign-in rows go, and in the same transaction the certificate is written and the operation ends `done`.

**The line after which nothing stops a deletion.** A deletion looks at the tenant when it starts, again while it writes the audit log and the documents to files, and a last time right before it removes the first file. During the last look nobody else can change the tenant. If the tenant is open again, or was closed anew since the deletion was asked for, the deletion ends `cancelled` with `not_closed`, and every row and file is still there. If the last look finds nothing against it, the deletion has crossed the line: it goes on to its end, whatever anyone changes afterwards. Reopening, switching the feature off or giving more time no longer helps, and there is no undo. Its mark is `removalStartedAt` in the operation's `progress`. One exception: right after the line, before it removes the first file, a deletion ends the tenant's writes and asks once more for posted financial documents. When they are not exactly those it wrote to the ops store, it takes the mark back and writes them all again (at most 3 times, then it ends `failed` with `documents_incomplete`); one the system started by itself ends `cancelled` with `posted_documents` when there is any. When the tenant's writes could not be ended and its database shows that it is still open, it takes the mark back and tries again.

A later end for the workspace is refused from the line on, and the staff page says why. The staff audit log has `lifecycle.line_closed` when the deletion itself closed a workspace that was only shut, and `lifecycle.given_back` when it opened it again.

From the line on the tenant's database takes no write of the tenant any more, from no process: its row in `hosting.tenants` of the tenant database is `read_only` (reads go on). So no row and no line of the audit log can come after the deletion looked. The row stays, also after the deletion failed or is done, and nothing in the product takes it away. A deletion that ends before the line never sets it.

**Before you reopen a tenant,** read `lifecycle.operations { tenantId, kind: "delete" }`. The button and its steps are in "Open a closed tenant again" above; never do it by hand in the database, which does not refuse it. One deletion in the list that says "do not reopen" is enough.

- No deletion, or only `cancelled` ones: reopen it.
- `queued`: stop it first with `lifecycle.cancel { operationId, reason }`, then reopen.
- `running` or `failed`, with `progress.removalStartedAt`, or with `progress.phase` `purge`, `names` or `platform`: do not reopen. The data is gone or going. The same holds for a deletion of an earlier release whose `progress.filesRemoved` is set, also when it is 0.
- `running`, `progress.phase` `check`, `retain`, `documents` or `objects`, without that mark: reopen at once, then read the operation again. `cancelled` with `not_closed` means that it stopped in time. If it shows `removalStartedAt` instead, the deletion came first: the data is going, and the tenant cannot be kept. A deletion may still take the mark back within minutes (above): read the operation again until it is no longer `running` in `objects`. `cancelled`, or `failed` without the mark, means that nothing was removed.
- `failed` without that mark, in `check`, `retain`, `documents` or `objects`: nothing was removed; reopen it.

**After reopening, look at the advertising money.** In a closed workspace the daily job ends the collection of prepaid advertising money, also when it was closed by mistake and for an hour only. Open the money of the workspace in the staff app (`/money/<tenant id>`). When collection has ended, tell the customer to set the advertising budget again within 7 days; else what is left goes back to the card. The same holds for a workspace that was cancelled and that its customer buys again after access had ended: while nobody could use it, the daily job ended the collection there too, though the workspace was only shut and not closed. What is left goes back 7 days after that, also when the plan runs again, unless a budget is set before. A refund that is already on its way goes on; a budget set after it is charged anew. A workspace that is shut for a debt keeps its collection as long as it has the feature `advertising.funds`.

**After reopening, look at Stripe.** The subscriptions are cancelled in `check`, before the line. So a tenant whose deletion stopped in time, or failed before the line, can be open again without its subscriptions. Look the customer up in Stripe; if the subscription is cancelled, the customer needs a new one.

**A request that meets a reopening.** A deletion belongs to the closing it was asked for. If the tenant is reopened in the moment you ask, the request is refused with `not_closed` and nothing is written. If the tenant was reopened and closed again since, the older request ends `not_closed`: ask again if you still mean it. A deletion asked for before this release may also end `not_closed` once; ask again.

**While a deletion runs** staff cannot open the tenant: `tenants.objectNames`, `recordStorage.tenant`, the links to its files and the others that write to its log answer `CONFLICT` `deletion_running` (`upgrades.plan`, `upgrades.apply` and `rollouts.rollback` name this tenant as refused and go on with the others).

After a deletion that failed past the line the same calls answer `CONFLICT` `deletion_begun`, because each would write a row in the tenant's log. Delete the tenant again (below).

**Following it.** `lifecycle.operations { tenantId }` lists the operations, newest first, with `state`, `progress` (phase, rows, tables done of tables) and `errorCode`. A slice that fails is retried from where it stopped, up to 5 times.

**A failed deletion** (`state` `failed`; also the alert `lifecycle_failed`). Read `errorCode`: `restore_open` (end the restore run), `stripe_cancel_failed` (`progress.stripeSubscriptionId` names it: cancel it in Stripe; nothing was deleted), `no_store` (set `OPS_S3_BUCKET` in the admin project and the staff worker; the Overview tab and the alert say it in words; no subscription was cancelled), `posted_unreadable` (an automatic one: the tenant's database could not be asked for posted financial documents; nothing was deleted), `document_file_missing`, `document_file_altered`, `no_file_store` and `documents_incomplete` ("Posted documents of a deleted tenant" below; nothing was deleted, unless `progress.removalStartedAt` is there), `PostgresError` in phase `objects` without `progress.removalStartedAt` (the tenant's writes could not be ended, for example because one of them took longer than 2 seconds; nothing was deleted, and the alert shows the code as `other`), `not_closed_for_deletion` ("A tenant that its database does not let go" below), `unknown_phase` (a newer release had begun it and this one does not know how far it is; its cursor was left as it is and the workspace stays closed: put the newer release back before a new deletion of it begins), `tenant_gone`, `purge_refused` or `rows_left` (something kept writing rows of the tenant while they were removed, however often the removal started again; the platform rows still stand: find the writer in the retained files of the run that end in `-tail`, `-tail-2` and so on: the audit log itself is emptied by then), anything else: read the error report (`lifecycle tick: operation.delete:<code>`) and fix the cause. What comes then depends on who asked for the deletion that failed (`requestedBy` in `lifecycle.operations`):

- **Nobody, the system started it (`requestedBy` is empty, `reason` is `automatic`).** Do not start it again by hand. With the cause gone a new one is made after 24 hours, with a new email and 7 full days, as long as the feature is on for the tenant, and it asks again for posted financial documents. If the feature has been switched off for the tenant since, no new one comes: go on as for a deletion by staff.
- **Staff.** Look for invoices of the customer's own record types (next paragraph), then run `tenants.delete` again: it asks for the number of posted documents anew and makes a new operation, which deletes what is left. What an earlier run removed is not removed or counted twice.

**To look for posted documents without asking for a deletion.** `tenants.delete` counts them itself and says the number before it does anything. To look without it: `select database_id from platform.tenants where id = '<tenant id>'` in the platform database names the tenant's database. There, as `erp_admin`:

```sql
begin read only;
select hosting.enter('<tenant id>', '<database_id>', false);
select count(*) as invoices, count(*) filter (where status <> 'draft') as posted
  from tenant.rt_invoice where tenant_id = '<tenant id>';
rollback;
```

Take `<database_id>` from the first answer. Run the lines together, and read the numbers only when the second line gave no error: it opens the tenant's rows for this look, and it refuses a database that is not the tenant's (`DATABASE_MISMATCH`, `TENANT_MOVED`, `TENANT_NOT_HOSTED`); then find the right one first. It does not notice a mistyped tenant id, nor the database of another environment or a copy, for every main database is called `main`: both numbers are 0 then too. So take the address from the environment the customer is in, copy the id, never type it, and if `invoices` is 0 for a customer who wrote invoices here, stop and look again. `rt_invoice` holds the invoices and the credit notes; it is the only table of financial documents today. `posted` counts the reversed ones too. A tenant may also keep invoices as records of a type of its own, which nothing counts: look at its record types. When the tenant keeps invoices of its own type, follow "Kept for its posted documents" below, step 2, before you delete: those are not kept. When the database gives no answer you do not know: do not delete.

Retained files of the failed run stay registered (`lifecycle.archives` lists them). If the failed run had begun to remove data, the new certificate also counts its rows and files and names the files it kept; else it names only the files of the run that finished.

**A deletion that failed half-way** (`failed` with `progress.removalStartedAt`, or with `progress.phase` `purge`, `names` or `platform`). Part of the data may be gone. This tenant can never be reopened, not even after a restore: the record that a removal began stays. The only way out is that it is deleted again. When the system started the failed one and the feature is still on for the tenant, it makes the new one itself after 24 hours: leave it to that. Otherwise:

1. Read `errorCode` and fix the cause, as above.
2. Look for invoices of the customer's own record types, as above. If there are any, follow "Kept for its posted documents", step 2, first.
3. Run `tenants.delete` again. It counts the posted documents that are still there and asks for that number; those the failed deletion wrote to the ops store stay there, and the new certificate names their files too. The new deletion first asks everything anew (is the tenant closed, is a restore run open), then deletes what is left.
4. Check that it ended `done` and that `lifecycle.certificate { tenantId }` answers.

Nobody else finishes it: with the automatic deletion off for the tenant nothing starts by itself. The alert `lifecycle_failed` stays open until a later deletion is done, whoever asked for it.

**A tenant that its database does not let go** (`errorCode` `not_closed_for_deletion`). The tenant's database lets rows go only of a tenant that a deletion closed there. Its row says something else. Nothing was removed, unless `progress.removalStartedAt` is there. Read the row as `erp_migrator` on that tenant database:

```
select set_config('app.tenant_id', '<tenant id>', false);
select state, closed_for, changed_at from hosting.tenants where tenant_id = '<tenant id>';
```

- `read_only` with an empty `closed_for`, or `incoming`: a move is under way, or somebody set it by hand. Wait until the move has ended and ask for the deletion again. Is none under way, take the row away with `select hosting.set_state('<tenant id>', null, null);` and ask again: the deletion closes the tenant anew by itself.
- `moved`: the tenant left this database. Never take the row away: it refuses requests that still come here. Compare `platform.tenants.database_id` with `moved_to`, correct what the platform says, and ask again.
- `restored`: this is a restored copy, not the database the tenant works in. Correct `platform.tenants.database_id` and ask again.
- `active`, no row, or `read_only` with `deletion`: the tenant was opened while the deletion ran. Ask again.

Never write `closed_for` by hand.

**The certificate.** `lifecycle.certificate { tenantId }` answers the name, subdomain, dates, rows per table, files removed, the retained files and the Stripe ids. It is the proof of the deletion and stays after the tenant is gone.

**A deletion waits for Stripe** (alert `deletion_subscription`, or `progress.stripeSince` is there). The data of the workspace is deleted, but a subscription it left behind, `progress.stripeSubscriptionId`, could not be cancelled at Stripe since that time, so the deletion does not finish. It tries again every minute, never fails by it, and brings nothing back.

1. Look at Stripe's status page and in the log for `lifecycle: subscription.not_ended`: it names the subscription and Stripe's code. A code about the key means that the staff application's key for Stripe is wrong or may not cancel: set it right.
2. Otherwise cancel the subscription in Stripe by hand, at once and without a final invoice. The next try finds it cancelled and goes on.

**A deletion waits for domains** (alert `deletion_names`, or `progress.waitingFor` is `names`). The data of the workspace is deleted, but the workspace is not reported as deleted yet: domains it had connected still stand at the hosting provider. The client project takes them off once a minute and the deletion goes on by itself; it never gives up and nobody can cancel it. After 6 hours you are told. Nothing of the workspace answers on them but the page "closed".

1. See which: `lifecycle.operations` shows the operation's `progress.names`.
2. See why: the client project's log says "the hosting still holds a name of the deleted tenant" with the reason. Usual ones: the provider is down (wait); `HOSTING_API_TOKEN` is no longer valid, or `HOSTING_PROJECT_ID`, `HOSTING_PORTAL_PROJECT_ID` or (for a website's name) `HOSTING_SITE_PROJECT_ID` is missing on the client project (set it and deploy); the scheduled call of the client project does not run; the client project runs an older release than the staff project (deploy it).
3. By hand, when the provider refuses the removal: take the name off the domains of the project in the provider's own dashboard (the client project for a workspace's name, the portal project for a portal's, the websites' project for a website's). Change nothing in the database. The next run finds the name gone, writes the note that keeps it from a stranger, and removes the row (within about six minutes: after a try that failed a name rests for five).

**Releasing and rolling back while a deletion waits for domains.** A staff process of a release before this phase does not know it and would begin the deletion anew and finish it with the domains still at the hosting. So both staff processes (the admin project and the staff worker) get this release together; while one is older, set `LIFECYCLE_TICKS=off` on it. The staff worker needs `APP_ENV=production` like the admin project; without it a deletion it runs does not wait for the domains, and its log says `deletion.domains_not_awaited`. Do not roll the staff project back while `lifecycle.operations` shows a deletion with `progress.phase` `names`.

**Releasing T12HS09b.** From this release on the first slice of an export writes the row in the customer's own log, not the request. A staff process of an older release that takes that slice writes none. So both staff processes get the release together; while one is older, set `LIFECYCLE_TICKS=off` on it. The same before a rollback of one of them alone. Nor does an older release know what a preview, a start or a cancel of a restore leaves to a pass: such a run stays `requested` (or its log lacks the cancel) until a staff process of this release runs, and `tenants.delete` answers `restore_open` meanwhile. After a rollback cancel the runs that `tenantRestore.list` shows as `requested`, and ask for them again.

**With `LIFECYCLE_TICKS=off` on the staff worker and no cron call** nobody runs the scheduled tick. The passes still run what staff asked for, and the cleanup it owes. What they do not: automatic deletions with their cleanup, the hourly parts, and the events of a workspace that an automatic deletion gave back. Those stay noted (`cursor.waitingEvents` of the deletion) and go out with the next tick; to send them sooner run `pnpm jobs:rebuild --tenant <id>` and then the same with `--staff`.

**What else is kept of its domains.** For each domain of its own that was connected, and for the free address of each of its websites, `platform.hostname_holds` keeps a keyed hash of the name and the time, without the tenant's id and with no end: a DNS record the customer forgot must not give the domain to somebody else, and a website address people know must not show somebody else's website ("Give a held website address to another company"). The name cannot be read from it without the key.

**A deleted workspace's name stays taken.** Nobody gets the subdomain of a deleted workspace: links, bookmarks and messages with its address go on existing. A signup and the staff application both answer that it is taken, as for a workspace that is there. The certificate holds the name, with no end. Without a certificate it is free: a workspace deleted before certificates were kept, or one that a restore of the platform database left without ("After a restore: deleted workspaces that stand again").

To give it free, for the same customer who comes back or when you know that nobody uses the old address any more:

1. Look at who had it, as `erp_migrator` in the platform database: `select tenant_id, name, deleted_at, name_freed_at from platform.deletion_certificates where subdomain = '<subdomain>' order by deleted_at;`
2. Somebody else asks for it: do not, unless the earlier customer agreed.
3. Look for a signup that still waits for the name, or it gets it: `select id, email, status, created_at from platform.signups where subdomain = '<subdomain>' and tenant_id is null and status in ('paid', 'trial');`. Somebody began it before the earlier workspace had the name. Settle each first: pay a `paid` one back at Stripe (the alert `billing_unprovisioned`), tell the person, and then remove it: `delete from platform.funnel_events where signup_id = '<id>' and tenant_id is null;` and `delete from platform.signups where id = '<id>' and tenant_id is null;`.
4. `update platform.deletion_certificates set name_freed_at = now() where subdomain = '<subdomain>' and name_freed_at is null;`
5. Write down who asked and why, where you keep the customer's file: the row says only when. From now on anybody who signs up can take the name, so make the workspace at once.

When the next workspace of that name is deleted, the name is taken again. After a restore of the platform database to a moment before step 4, repeat it.

**Posted documents of a deleted tenant.** Every posted and reversed invoice and credit note stands in the ops store before anything of the tenant is removed, in files per month of posting:

- `retained/<tenant>/documents/<YYYY-MM>-<table>-deletion-<operation>.jsonl.gz`: gzip, one JSON object per line. The first line is about the file: the tenant's companies whole and, under `types`, what each field is called (a value under `extra` is keyed by the id of its field). Every other line is one document: `document` (the row), `children` (its lines and tax rows by table) and `files` (kind, name, size, SHA-256 and `entry`, the name in the bundle).
- `retained/<tenant>/documentfiles/<YYYY-MM>-<table>-deletion-<operation>.tar.gz`: the stored files, `<document id>/<kind>.pdf` and so on. An entry `<kind>.earlier.json` says that an earlier deletion, which failed later, has the file in its own bundle; the certificate names both. `lost` in such an entry: the earlier deletions gave up that many files, so look in their bundles for the notes of the next line.
- `<document id>/<kind>.missing.json` in place of a file: it was lost for good, and staff gave it up. `<kind>.altered.json` beside a file: the file is kept as it was found, but it is not the one that was stored. Both say the size and SHA-256 the file had when it was stored and the reason staff gave; the second also those that were found. `lost` with a bundle in the certificate is how many such files that bundle has; a bundle that was written anew (next line) stands there beside the one it replaces, so do not add them up: `documentFilesLost` of the operation is the number.
- `-p2`, `-p3` is a next part of a large month. `-pass2`, `-pass3` was written anew because a document changed meanwhile, or because a later request with another reason or number for lost files (or none) took the deletion over: of a deletion that ended `done`, the last pass is the one that counts, and it is whole. The files of a deletion that failed or was cancelled before its line prove nothing: they may be only a part.

The payments of the invoices, voided ones too, are kept beside them (track T15I): `retained/<tenant>/payments/<YYYY-MM>-deletion-<operation>-rows-<pass>.jsonl.gz`, one file per month in which a payment was recorded, gzip with one JSON object per line. Of a deletion that ended `done` the last pass counts, and it is whole. **A workspace gets posting only when S5a of T15D and the retention of the payments (T15IS17b) are in `main` and released on every server** (see "Invoices (track T15I)").

**To read them without the app.** Staff with `audit.read` list them with `lifecycle.archives { tenantId }` (it works for a deleted tenant too); staff with `tenants.write` get a link of 15 minutes with `lifecycle.archiveLink { archiveId }` (audited). Then, in the folder of the downloads:

```
sha256sum documents-<name>.jsonl.gz documentfiles-<name>.tar.gz   # as in the certificate, under "retained"
gunzip -c documents-<name>.jsonl.gz | head -n 1                   # the companies and the names of the fields
gunzip -c documents-<name>.jsonl.gz | grep '<number or id>'       # one document, with its lines and "files"
tar -tzf documentfiles-<name>.tar.gz                              # what is in the bundle
tar -xzf documentfiles-<name>.tar.gz '<document id>/'             # the files of one document
sha256sum '<document id>/pdf.pdf'                                 # as the document says under "files"
```

They are removed 7 years after the end of the year that follows the posting (posted in March 2026: after 1 January 2035); for a payment the day it was recorded counts. **When a customer has to keep its documents longer, set `auditKeepYears` with `lifecycle.setRetention` before you delete the tenant;** afterwards nothing changes the years.

Drafts are not kept, nor are files attached to an invoice by hand, nor invoices that are records of a type of the customer's own. When the documents cannot be kept whole, the deletion ends `failed`, nothing has been removed, and `progress.documentIds` names up to 20 of them. For a missing or altered file the deletion first looks through all stored files of the posted documents (`progress.documentFilesLookedAt` meanwhile) and then says how many are missing, how many altered and of how many: `progress.documentFilesMissing`, `documentFilesAltered` and `documentFilesInAll`, also in the answer (`fields`, after the operation) and in the dialog. When the look takes longer than the request (8 seconds) the dialog never shows them: read them in the operation's progress once it is `failed`. Files that an earlier deletion has in its bundles are not counted. When both numbers are 0 the file was there again when it was looked for: ask again.

| Code | What it means | What staff do |
| --- | --- | --- |
| `document_file_missing` | a stored file is not in the file storage | find its file id with the query below, put the file back from a copy of the bucket (`t/<tenant>/<file id>`), then run `tenants.delete` again; lost for good: below |
| `document_file_altered` | a stored file has another size or SHA-256 than when it was stored | the same, with the file whose SHA-256 is right; lost for good: below |
| `no_file_store` | there are stored files, but no file storage is set up here | set `FILES_S3_BUCKET` in the admin project and the staff worker |
| `documents_incomplete` | the documents were not those written, three times over; or a finished file was not the one that was written, or a posted document has no time of posting (`progress.documentIds`); or the deletion was begun by a release that did not keep them | run `tenants.delete` again; when it comes back, look for who writes them; when `progress.removalStartedAt` is there, export what is left of them before you go on |

The file ids of a document, in the tenant's database as `erp_admin`, the lines together and `<database_id>` found as for the count of posted documents above:

```
begin read only;
select hosting.enter('<tenant id>', '<database_id>', false);
select document_id, kind, file_id, bytes, sha256 from tenant.document_renders
  where tenant_id = '<tenant id>' and document_id = any('{<document id>}');
rollback;
```

Without the second line nobody is shown a row, the owner of the table neither, so an empty answer then says nothing. After a second line without an error it means that the document has no stored files.

**When a file is lost for good.** A deletion can go on without it, with a reason that stays on record. This cannot be undone. So first:

1. See that the deletion looks into the right storage. It does not use the client project's settings: the request runs in the admin project, and what it leaves runs in the admin project's cron or in the staff worker, each with a `FILES_S3_BUCKET` of its own. So opening a file in the customer's app proves nothing here.
   - Always, whatever the numbers are: compare `FILES_S3_BUCKET` and `FILES_S3_REGION` in the settings of the admin project and of the staff worker, at the places where they are hosted, with those of the client project; all three have to be the same. That some files were found with the right SHA-256 (`documentFilesInAll` less the missing and the altered ones) does not show that it is the right bucket: an older copy of it has the older files and lacks the newer ones, which looks just like single lost files. Then open that bucket at the storage provider and look for the missing files under `t/<tenant id>/` by the file ids of the query above. Is a setting wrong, repair it, start that server again and ask for the deletion without a reason. Is a file there under its id, the settings are still wrong somewhere: do not go on.
   - All missing (also when it is one of one): take the storage for the wrong one until you know better.
2. Look for the files in the copies of the bucket, and ask the customer for theirs. A file with the right SHA-256 can always be put back.
3. Ask for the deletion with the reason, 10 to 500 characters (name no person in it), and with the number you were told, missing and altered together. It gives up no more than that many: when more are lost by then, or the staff worker looks into another storage, it stops again with the new numbers and nothing removed. Fewer is fine. The number is not tied to certain files: when one came back and another was lost since, the number still covers it, so ask soon after you were told. There is no field for it in the dialog: call `tenants.delete` in the browser console of the admin app, signed in with `tenants.write`:

```
await (await fetch('/api/rpc/tenants/delete', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ json: { tenantId: '<tenant id>', confirmSubdomain: '<subdomain>', confirmPostedDocuments: <number>, acceptLostFiles: { reason: '<why the files are lost>', files: <missing and altered> } } }) })).json()
```

The reason counts for that one request. It stands in the staff audit row of `tenants.delete` with the number (written before anything runs, so also when the deletion fails later) and in the notes in the bundles; the row of the operation in `platform.tenant_operations` keeps it too, in `cursor`, which no page and no procedure shows; `progress.documentFilesLost` and `lost` in the certificate count the files; on a deletion that failed without `progress.removalStartedAt` that number only says what its bundles were written without: nothing was given up. When the deletion fails or is asked for again, give both again: without them a lost file stops the deletion as before, also one that had been waiting and is taken over. It does not help with `no_file_store`, `documents_incomplete` or a file storage that does not answer (the deletion is tried again, then fails with the code of the error).

**Before the first tenant may post documents, this release has to run on every server** (the admin project and the staff worker): an older one that takes over a deletion does not know of the documents and removes them. So no account gets a feature that posts (track T15I) before both show a release that has `packages/server-admin/src/lifecycle/documents.ts`.

**The books after a restore.** A deletion locks no period: it ends the tenant's writes in the database instead ("A deleted workspace put back" below), so nothing has to be unlocked afterwards. The other way round needs a look. "Restore one tenant to a past moment" never touches the period locks, so those that a half-done deletion had already removed do not come back with the rows, and every period is open then. Before anybody posts in such a workspace again, read the locks in its audit log (the kept file of it, for what the deletion had removed) and set them again with `finance.periods.lock`, as in "Reopen a locked period". When a whole database is put back from a backup the locks are those of that moment.

**A deleted workspace put back.** When rows of a workspace whose deletion passed the line are to be used again (its data is put back from a backup, or "Restore one tenant to a past moment" is run on it to save data for the customer), its database still refuses every write: people read `TENANT_MOVING` (the workspace is being moved), and a restore run answers `CONFLICT` `deletion_begun`. After the rows are back, and only by decision of the owner, open it as `erp_migrator` on that workspace's tenant database, for this one id:

```
psql "<direct address, erp_migrator, tenant database>" -c "select hosting.set_state('<tenant id>', null, null)"
```

The first write makes the row `active` again. Do not do it while a deletion of the workspace is `running` or `queued`. It changes nothing else: a workspace whose deletion failed past the line still cannot be reopened, and the next deletion closes it again by itself. A workspace that only stands in the list again, because the platform database was put back, is not opened but deleted again.

## Public links after a restore of a whole database

A restored database, a nightly copy and a standby that was behind hold the public links of the portal as they were then. One that was revoked since, because its address leaked say, would open again. Only the portal project opens links, so end them before that project gets the address of the database. It is done by hand: nothing runs it by itself. All open links end, those of closed workspaces too, for nobody can tell which had been revoked. A restore of one tenant ("Restore one tenant to a past moment") does this itself.

1. In a clone with `pnpm install` done, name the two databases by their direct addresses, as `erp_migrator`. For a tenant database with another id than `main` the second name ends in it (`MIGRATOR_TENANT_DATABASE_URL_<ID>`):

   ```
   export MIGRATOR_PLATFORM_DATABASE_URL="<direct address, erp_migrator, restored or new database>"
   export MIGRATOR_TENANT_DATABASE_URL="<direct address, erp_migrator, restored or new database>"
   ```
   Since track TS6B a database made by `pnpm db:create` on a hosted server has a migrator password that nobody was shown; it stands only sealed in the registry, and this command does not read it. On the restored copy, never on the live server, give `erp_migrator` a new password as the owner, build the direct address with it for the variable above, and, before the restored database is used, store that address in the restored platform's registry: `pnpm db:databases set-credential --id <id> --role migrator` (address on standard input, `DATABASE_SECRET_KEYS` in the shell). When the copy stands at another host, its other stored credentials (`client`, `admin` and the rest) still name the old one: store each again in the same way, after the migrator's.
2. Count. This changes nothing; it prints the open links per workspace and, in its last line, what to confirm:

   ```
   pnpm portal:end-links --database main
   ```

   Read `<host>/<database>` in the first line: it must be the restored database, or after a switch the new primary; never the database customers keep using.
3. End them, with your own staff email address:

   ```
   pnpm portal:end-links --database main --confirm <host>/<database> --staff <email>
   ```

   Each workspace is one transaction with one audit row `portal.link.revoke` (the number of links, and you). When the run stops or the last line says that workspaces failed (exit 1), mend the cause and run the same command again: what ended stays ended.
4. Do steps 2 and 3 for every tenant database (`--database <id>`); the second line of the output names all that hold workspaces. If a workspace was being moved between two databases at the restored moment, finish or undo that move first: until then its links stand in both, and the command ends only those of the database the platform names for it. Go on only when each ended with exit 0 and step 2 counts 0 links.
5. Tell the companies the command named that shared addresses must be made anew.

What else was revoked since that moment works again as well and has no such command: API keys, secrets of webhooks and workflow hooks, sessions, directory tokens. Ask the companies to look through theirs and revoke again what they had revoked (finding T20D-F11).

## After a restore: deleted workspaces that stand again

A restore puts the platform database back to an earlier moment. A workspace deleted after that moment is in it again, as it was then: open or closed, with its people. The certificate of its deletion is gone, for it was written later. Its records are back too when its tenant database was restored with it. The law and the customer's wish still ask for the deletion, so it has to be done again.

The list of finished deletions outlives a restore: each deletion writes a copy of its certificate (without the Stripe ids) to the ops store, `deletions/<workspace id>/<operation id>.json.gz`, right before its last step. Nothing removes these files. Deletions done before 25 December 2026 have no entry; for those, compare the restored list of workspaces with the folders `retained/<workspace id>/audit/` that hold a `-deletion-` file.

1. **Find them.** `pnpm deletions:check [--url "<platform database>"]` compares the list with the database and changes nothing. It prints one line per workspace that stands again, how many deletions have no certificate in this database, and the counts. It ends with 1 when it found one, 2 when it could not compare (then nothing is known: mend the cause and run it again), else 0. If the step was forgotten, the alert `deletion_undone` (critical, by email like the others) names each one within the hour after the restored database serves.
2. **Shut them before anybody signs in.** When the restored copy serves nobody yet and a workspace on the list is `active`, close it there as `erp_migrator`: `update platform.tenants set status = 'closed', closed_at = now() where id = '<workspace id>' and status <> 'closed';`. In a database that serves already, choose Close in the admin app.
3. **Delete them again.** Look at the name and the day in the entry, then delete the workspace in the admin app as ever ("Delete a tenant"): a person decides it. One exception: a deletion that the backup itself holds as waiting and due, or as running, goes on by itself once the restored database serves; `lifecycle.retention` of the workspace shows it as `pending`. That is right for a workspace on this list, which had been deleted already: let it finish, then look at step 4. It runs through also when the records are gone already. The new certificate counts what the second deletion removed (and any failed one before it that this database knows); the entry of the first one keeps its counts.
4. Run the command once more: it names nobody. Deletions "without a certificate in this database" may remain, for workspaces that did not come back; their proof is the entry in the store. Files that the first deletion kept (`retained/<workspace id>/`) are not known to the restored database, so they are not removed by themselves when their years are over: note the workspace ids and the year with the restore.

## A workspace whose subscription ended

Track TUI26. A customer who cancels keeps the whole workspace until his last paid day. Then it is **shut**: nobody works
in it, and the person responsible for payment still reaches `/billing`. Buying a plan there opens it at once with everything in
it. Its data is kept at least 90 days; a workspace that owes money follows the stages of non-payment instead.

**The staff list "closed" does not show it.** Such a workspace is only shut, so `tenants.list` with `status: "closed"` and the
filter "Closed" of the page Tenants leave it out. Use the list below.

### The list

On the platform database, as `erp_admin` or its owner. It only reads. Run it right after the release, a day later, and then
once a week: nothing else names the workspaces that may be deleted by hand.

```sql
begin transaction read only;
set local timezone = 'UTC';
with ws as materialized (
  select t.id, t.subdomain, t.status, e.*
    from platform.tenants t
   cross join lateral platform_api.workspace_end(t.id) e
   where exists (select 1 from auth.subscription s
                  where s.reference_id = t.id and s.status not in ('incomplete', 'incomplete_expired')
                    and (s.status = 'canceled' or s.cancel_at_period_end
                         or s.cancel_at is not null or s.canceled_at is not null))
), named as (
  select w.*, b.end_hold_until, greatest(o.grace_until, o.shut_until) as staff_day,
         case when w.status = 'closed' then 'closed'
              when w.pay_opens_days is not null then 'over, owes'
              when w.day_unknown then 'ended, no day known'
              when w.held then 'ended, open until told'
              when w.gone_at is not null then 'ended, shut'
              when w.ended_at is not null then 'ended, open until a day'
              when w.ends_at <= now() then 'cancelled, end not confirmed'
              when w.ends_at is not null then 'cancelled, day to come'
              when exists (select 1 from auth.subscription s
                            where s.reference_id = w.id and s.canceled_at is not null
                              and not coalesce(s.cancel_at_period_end, false)
                              and s.status in ('active', 'trialing', 'past_due'))
                then 'cancelled, day not stored' end as sort,
         exists (select 1 from auth.member m join auth."user" u on u.id = m.user_id
                  where m.organization_id = w.id and u.id = b.billing_user_id and u.email like '%@%') as payer_has_mail,
         n.key as notice, n.sent_at, n.attempts,
         (select max(c.answered_at) from auth.subscription s
            join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
           where s.reference_id = w.id) as stripe_answered,
         w.ended_at is not null and exists (
           select 1 from auth.subscription s
             join platform.billing_notices f on f.tenant_id = w.id and f.kind = 'payment_failed'
                                            and f.claimed_at >= s.period_start
             left join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
            where s.reference_id = w.id and s.status = 'canceled' and not coalesce(c.period_unpaid, false)
              and not exists (select 1 from platform.revenue_entries r
                               where r.tenant_id = w.id and r.source = 'invoice' and r.amount_minor > 0
                                 and r.period_to >= s.period_end)) as look_if_paid
    from ws w
    left join platform.tenant_billing b on b.tenant_id = w.id
    left join platform.tenant_overrides o on o.tenant_id = w.id
    -- (Only a mail about this end: the last day in its key is not before the last paid one.)
    left join lateral (select x.key, x.sent_at, x.attempts from platform.billing_notices x
                        where x.tenant_id = w.id
                          and (x.kind in ('ending', 'ended') or (x.kind = 'trial_ending' and w.ends_at is not null))
                          and substring(x.key from '.*([0-9]{4}-[0-9]{2}-[0-9]{2})')
                                >= to_char(coalesce(w.ended_at, w.ends_at), 'YYYY-MM-DD')
                        order by x.claimed_at desc, x.key desc limit 1) n on true
)
select sort, id as tenant_id, subdomain, coalesce(ended_at, ends_at)::date as last_day,
       open_until::date, end_hold_until::date, staff_day::date, notice,
       case when notice is null then 'not yet'
            when sent_at is null and attempts >= 3 then 'failed three times'
            when sent_at is null then 'on its way'
            when held and notice like '%:held' then 'nobody to mail'
            when not payer_has_mail then 'administrators, if any, ' || sent_at::date
            else 'sent ' || sent_at::date end as told,
       payer_has_mail, look_if_paid, stripe_answered::date, gone_at::date, keep_until::date
  from named
 where sort is not null
 order by sort, coalesce(ended_at, ends_at), id;
commit;
```

`open_until` is the day access ends or ended, `last_day` the last paid one. `end_hold_until` `infinity` means
that the customer was not told yet; it keeps the workspace open only where the `sort` says so. `told` says what became of the newest mail about this end. What to do, by `sort`:

| `sort` | What it means | Do |
| --- | --- | --- |
| `ended, open until told` | It was over when the release came. It stays open until the customer got a mail that names a day at least 14 days ahead | Nothing while `told` is `not yet` or `on its way`. `nobody to mail` or `failed three times`: see "Nobody was told" |
| `ended, open until a day` | Over, and open until `open_until`: he was told, paid an old debt, or staff gave a date (`staff_day`) | Look at `told` (below). Once the day is past it is shut, told or not |
| `ended, no day known` | Over, but neither Stripe's end nor a period is stored. It stays open for good | Look at the customer in Stripe. Is he gone? Tell him, then close the workspace by hand |
| `ended, shut` | Access has ended since `gone_at` | Nothing until the day `keep_until` is over; then it may be deleted, see "Delete it by hand" |
| `cancelled, day to come` | He cancelled and still uses it | Look at `told` (below). Once the day is past and Stripe has confirmed the end it is shut, told or not |
| `cancelled, end not confirmed` | The day is past by our clock and Stripe has not said that it is over | See "An end that is not confirmed" |
| `cancelled, day not stored` | Cancelled at Stripe to a day that our row does not hold | Nothing: the pass over Stripe's list finds the day |
| `over, owes` | No subscription runs, and a debt decides | As with every debt. When he pays, it opens for 14 days, or to the end of the period he paid for; after that he needs a new plan |
| `closed` | Closed by staff. `keep_until` counts from the closing or the last paid day | "Delete one tenant" |

- **`told` is `failed three times`, `nobody to mail` or `administrators, if any`:** only `ended, open until told` waits for the mail. With every
  other `sort` access ends on its day although nobody read about it. So find out whether somebody was reached, and if not tell him another way, and give
  a later end when the day is near ("Nobody was told").
- **`look_if_paid` is true:** a payment of the last period failed and none is on record. Open that invoice in Stripe. Is it paid there,
  do nothing. One that was voided or forgiven counts as paid, because our row holds only the period. Leave it so, or, when the customer is not
  to have that time, tell him and close the workspace by hand.
- **`payer_has_mail` is false:** nobody in the workspace is entered as responsible for payment, or without an address. The mail then goes
  to its administrators. `administrators, if any` is also what stands there when it has none with an address, so look at the members.

**Nobody was told.** One that is `ended, open until told` stays open until somebody is. `failed three times`: repair the cause (the mail provider's log)
first. Then reach the customer another way and give a later end, at least 14 days ahead. A mail with that day goes out by itself
when there is an address by then, and the day holds also when there is none.

**Give a later end.** Staff application, the tenant, tab Billing, "Change the rules": set "Fixed shut date", type a reason, save
(`overrides.setStage`, the right `billing.override`; it is in the staff audit log). The later one of the two fixed dates counts.
A day before the last paid one changes nothing: he paid. For one that is open until told, the new date ends that wait,
never sooner than 14 days after the release. Clear the date to go back to the workspace's own day. To shut a workspace at once, close it.
Once its deletion has begun the page refuses a later end.

**Send the customer his data.** He cannot download it himself; `/billing` and the mails say that we send it on request. Make the
export as for any other customer ("Export one tenant"); it works while the workspace is shut. Make sure that the request comes from the
person responsible for payment or an administrator.

**Delete it by hand**, while `lifecycle.auto_delete` is off:

1. Read "Kept until" on the tab Billing and note it. Delete nothing before that day is over: the customer was told at least those days. After the next step
   the page shows a later day, since a closing begins the days anew; the one you noted counts.
2. Ask the customer about invoices and other documents he has to keep, and export the workspace ("Delete one tenant").
3. Right before you close it, open the tab Billing anew. It must still say "Ended on" and the "Kept until" you noted. Does it say anything else,
   stop: he may have bought a plan since, and neither **Close tenant** nor **Delete** refuses a customer who pays.
   Then choose **Close tenant**, and **Delete**. Only a closed tenant can be deleted.
4. An old invoice whose link somebody kept can still be paid afterwards: cancelling a subscription voids nothing. Refund such a payment by
   hand in Stripe. Better: void the open invoices in Stripe before you delete.

**An end that is not confirmed.** Nobody is shut because our clock says so: the workspace stays open until Stripe says that the
subscription is over. Every ten minutes the sweep asks Stripe about such a one; `stripe_answered` is the day of its last answer. Without an
answer for a day an error report comes, once a day, and no alert. Look at Stripe's status page and at `STRIPE_SECRET_KEY` of the client
project. When Stripe answers, the row is corrected: over, or still running when somebody took the cancellation back in Stripe.

**Is the pass over Stripe's list through?** Rows from before the release can lack the day of a cancellation. So the sweep goes once
through Stripe's list, 100 subscriptions every ten minutes, beginning an hour after the migration:

```sql
select cursor, updated_at from platform.job_cursors where name = 'billing.ends_pass';
```

| `cursor` | Meaning |
| --- | --- |
| no row, or `done` | Through, or there was nothing to look at |
| `from:<time>` | It begins at that time |
| `sub_...` | It is under way; the last one it dealt with |
| `<place> again:sub_...` | One failed and is asked for once more; a second failure sends an error report and the pass goes on |

Until it is `done`, a subscription that ends at Stripe without a day in our row gets 14 days from the moment we hear of it. When the
cursor stands still for an hour, look at the key and at Stripe's status. Nobody is shut meanwhile.

**What the workspace's log and the alerts say.** The customer's own presses are `billing.cancel` and `billing.resume` in the workspace's audit
log. When the automatic deletion closes a shut workspace, the staff audit log has `lifecycle.line_closed`, and `lifecycle.given_back` when it opened it
again. The alert `deletion_subscription`: "A deletion waits for Stripe" in "Delete a tenant". The alert `billing_end_refused`: above, with the payment alerts.

### At the release of this track

**This whole part goes once the release is over**, with its two queries.

The migrations are 5990 to 5999, 6002, 6005 and 6009. They run **before** the servers and **in one go**: one `pnpm db:migrate` with all of them in the
folder. Between 5999 and 6002 no job may run that sends mail, since 6002 would bring forward a day that was told in between. When the
migration stops between the two, switch the cron of the client project off ("Cron off" in the part on backups says what that is) until it has gone through. The new servers
follow within the hour: an old one claims the new kinds of mail and cannot send them, and after three tries nobody is told.

**A database that already has 5999 and not 6002** (a release made from `main` between the two landings of 1 January 2027). `select name from meta.schema_migrations where kind = 'platform'` on the platform database
says which files it has. Do not wait for the next release: (1) switch the cron of the client project off and let a running job end; (2) `pnpm db:migrate`, which brings
6002 and 6005; (3) run the query of step 4 below and give each workspace it names its days; (4) switch the cron on again. Step 1, the list for before, is not
needed there: the hold began with 5990.

1. **Before the migration**, run this list and keep its answer. It needs nothing that the release brings. `open_after_release` says what the
   migration will do. No workspace changes its state in that moment.

```sql
begin transaction read only;
set local timezone = 'UTC';
with subs as (
  select s.reference_id as tenant_id, s.status, s.period_start, s.period_end, s.canceled_at,
         s.status in ('active', 'trialing', 'past_due') as runs,
         coalesce(s.cancel_at_period_end, false) as at_period_end,
         coalesce(s.cancel_at_period_end, false) or s.cancel_at is not null as planned,
         case when s.status = 'canceled' then greatest(coalesce(s.ended_at, s.cancel_at), s.period_end)
              when s.status not in ('active', 'trialing', 'past_due') then null
              when s.cancel_at_period_end then s.period_end
              else greatest(s.cancel_at, s.period_end) end as day
    from auth.subscription s
   where s.status not in ('incomplete', 'incomplete_expired')
), ws as (
  select tenant_id,
         not bool_or(runs) and bool_or(status = 'canceled')
           and bool_and(status in ('canceled', 'unpaid', 'paused')) as is_over,
         coalesce(bool_and(planned) filter (where runs), false) as planned,
         bool_or(runs and canceled_at is not null and not at_period_end) as cancelled_somehow,
         case when not coalesce(bool_or(runs and day is null), false) then max(day) end as last_day
    from subs group by tenant_id
), named as (
  select t.id, t.subdomain, t.status, w.last_day,
         greatest(o.grace_until, o.shut_until) as staff_day,
         case when w.is_over and b.past_due_since is not null then 'over, owes'
              when w.is_over and w.last_day is null then 'ended, no day known'
              when w.is_over then 'ended'
              when w.planned and w.last_day <= now() then 'cancelled, end not confirmed'
              when w.planned then 'cancelled, day to come'
              when w.cancelled_somehow then 'cancelled, day not stored' end as sort,
         exists (select 1 from auth.member m join auth."user" u on u.id = m.user_id
                  where m.organization_id = t.id and u.id = b.billing_user_id and u.email like '%@%') as payer_has_mail,
         w.is_over and b.past_due_since is null and exists (
           select 1 from subs s
             join platform.billing_notices n on n.tenant_id = s.tenant_id and n.kind = 'payment_failed'
                                            and n.claimed_at >= s.period_start
            where s.tenant_id = t.id and s.status = 'canceled'
              and not exists (select 1 from platform.revenue_entries r
                               where r.tenant_id = t.id and r.source = 'invoice' and r.amount_minor > 0
                                 and r.period_to >= s.period_end)) as look_if_paid
    from ws w
    join platform.tenants t on t.id = w.tenant_id
    left join platform.tenant_billing b on b.tenant_id = t.id
    left join platform.tenant_overrides o on o.tenant_id = t.id
)
select sort, id as tenant_id, subdomain, status, last_day::date, staff_day::date,
       case when status = 'closed' then 'closed'
            when sort = 'over, owes' then 'as now, by the debt'
            when sort = 'ended, no day known' then 'open, no end'
            when sort = 'ended' and coalesce(staff_day <= now(), true) then 'until told, and 14 days more'
            when sort = 'cancelled, day not stored' then 'until Stripe names the day, at least 14 days'
            else greatest(last_day, staff_day, now() + interval '14 days')::date::text end as open_after_release,
       payer_has_mail, look_if_paid
  from named
 where sort is not null
 order by sort, named.last_day, id;
commit;
```

   Look at each with `payer_has_mail` false, with `look_if_paid` true, and at `ended, no day known`. Reach a customer whom no mail will
   reach before the release.
2. Migrate, then deploy the servers. `lifecycle.auto_delete` stays off.
3. **After it**, run the list above. The same workspaces stand there. An hour later most of `ended, open until told` have become `ended, open until a day`, with `told` `sent`.
4. Run this one. It finds a workspace that was told twice that its access ended, because mail went out between 5999 and 6002. **It is expected to be empty.**

```sql
begin transaction read only;
set local timezone = 'UTC';
select b.tenant_id, t.subdomain, b.state_since,
       (select array_agg(n.key order by n.claimed_at) from platform.billing_notices n
         where n.tenant_id = b.tenant_id and n.kind = 'ended' and n.claimed_at > b.state_since) as told
  from platform.tenant_billing b
  join platform.tenants t on t.id = b.tenant_id
 where b.state in ('shut', 'closed')
   and (select count(*) from platform.billing_notices n
         where n.tenant_id = b.tenant_id and n.kind = 'ended' and n.claimed_at > b.state_since) >= 2
   and exists (select 1 from auth.subscription s
                 join platform.billing_end_checks c on c.stripe_subscription_id = s.stripe_subscription_id
                 join platform.billing_notices n on n.tenant_id = b.tenant_id and n.kind = 'ended'
                where s.reference_id = b.tenant_id and s.status = 'canceled' and c.period_unpaid
                  and n.claimed_at > coalesce(s.ended_at, s.cancel_at));
commit;
```

   For each one it names: give it enough days with `lifecycle.setRetention` that its day is not before the one in the second mail.

## Automatic deletion of closed tenants, and how to hold it

**It is off for every tenant, and it stays off for now.** A closed tenant is deleted by itself only when the feature `lifecycle.auto_delete` is on for it. **Do not switch it on for any tenant yet.** What the software needed for it is built: the check for posted documents (step S4 of chain-f-lifecycle-1), the documents a deletion keeps (T15D) and the wait for owed refunds, so a tenant with rows in `tenant.payments` needs no rule of its own any more (TWS9-F1). What is left is the owner's word and the look at each tenant that follows here. The law makes a customer keep its invoices (`docs/REQUIREMENTS.md` section 9: at least 7 years). A tenant with at least one posted or reversed document in the app's own invoice tables is never deleted by itself (below, "Kept for its posted documents"). **That check does not see everything:** an invoice kept as an ordinary record of a type the customer made is not recognised and would be deleted with the tenant. So a person looks at each tenant before the feature is ever switched on for it.

**Until then staff delete by hand.** Nothing reminds you: look through the closed tenants regularly (`tenants.list` with `status: "closed"`), and through those that are only shut, which that list leaves out ("A workspace whose subscription ended", "The list"), and delete those whose day has passed: `deleteAt` of `lifecycle.retention { tenantId }`, at least 90 days after the closing or the last paid day for a customer, 30 days after the closing for a trial that never paid ("Delete one tenant", "When to delete"). Keep a tenant that holds such documents as records of a type of its own, or may hold them: they are deleted. The app's own posted invoices are kept in the ops store ("Delete a tenant", "Posted documents of a deleted tenant").

**Only for single tenants, also later.** It counts only under Overrides of the tenant itself. The page of a plan in the staff application may show a switch for this feature like for any other: it deletes nothing and mails nobody. Leave it off all the same.

**What happens where it is on.** The tenant's day is `deleteAt` of `lifecycle.retention`. A customer's: 90 days after it was closed (`tenants.close` sets the date), or after its last paid day or a later date staff gave it, whichever is latest. A trial that never paid: 30 days after it was closed. Later when staff gave more time. While its subscription runs on at Stripe the day moves on with each period, so nothing is deleted by itself; the closing, or the hourly job after it, sets it to end. Seven days before, an hourly job makes the deletion and emails the person responsible for payment, naming the day. The deletion never comes sooner than 7 days after that email, counted on the database's clock from the moment the email had been handed over, so a tenant that was closed long ago gets its email first. A tenant that has not paid is never deleted by itself, however long it is shut.

**A workspace that is only shut counts too (since TUI26S04b).** Where the switch is on, a workspace whose subscription ended is deleted 90 days after its access ended, without anybody having closed it; `closed` in this section then reads "closed, or shut because its subscription ended". One that owes money is still never deleted by itself. Its email has words of its own: buying a plan on `/billing` before the day keeps everything. When somebody pays, the deletion ends `cancelled` with `not_closed`. The deletion closes the workspace itself right before the first removal and opens it again when something holds it there. As long as nothing was removed, each new try there asks Stripe again whether a subscription left `unpaid` runs by now; when Stripe does not answer, the workspace is opened again and the deletion waits an hour. One that ends `failed` there, before it closed the tenant's database, opens it again too, within minutes also when the platform database fails just then: `progress.removalStartedAt` is gone, and a new deletion with a new email comes after 24 hours. With that mark still there an hour later the workspace stays closed, for its data may be going: look first whether it has a current subscription, for then somebody paid at that moment.

**What is not closed yet for a workspace that is only shut. Settle it before the first switch goes on:**

- An old invoice of a subscription left `unpaid` that is paid in the customer's portal between the last question to Stripe and the first removal, and whose event has not come, is not seen: the workspace is deleted although that debt was just paid. Both lie in one try of the deletion, and every further try asks anew, so it is mostly seconds; but nothing ends a try that hangs, for example while the tenant's database is slow, so it can be a minute or more. To close it, cancel such a subscription and void its open invoices in Stripe before the day. Cancelling alone voids nothing: also once the deletion has ended the subscription, an old invoice whose link somebody kept can still be paid, and that money has to be refunded by hand.
- When a try may have closed the tenant's database for good and Stripe gives no answer at the next ones, the workspace stays closed and the deletion `running`, asking at every tick, until Stripe answers. After a day the alert `deletion_stuck` names it while its switch is on; the log says `lifecycle: subscription.unanswered` with the tenant. When somebody paid, it ends `failed` with `not_closed_for_deletion` and the workspace is open, but its database takes no writes ("A tenant that its database does not let go").
- When its tries are used up after that closing, or after one that nobody could prove undone, the deletion is `failed` with the mark and the workspace stays closed. A new deletion is made after 24 hours, with its email and 7 days, and it asks Stripe whether an old debt was paid before it cancels what is left: when a subscription runs it ends `cancelled` with `extended` and deletes nothing, and without an answer it waits an hour. The workspace stays closed all the same, also for somebody who paid: look in Stripe whether one of its subscriptions runs, and if so go by "A tenant that its database does not let go". A deletion that staff ask for does not ask: look before you do.
- Every server of the release before TUI26S04b must be gone. An older runner that takes over a deletion at its line forgets that the deletion closed the workspace, which then stays closed.
- After a deletion gave a workspace back (`cancelled`, `failed` or waiting again after `removalStartedAt` was there), and the process died in that moment, run `pnpm jobs:rebuild` for it: events that waited in those seconds are not sent by themselves.
- `billing_closed_charged` can name a workspace with a subscription left `unpaid` while its deletion runs. Do nothing: the deletion cancels it as soon as the rows are gone; if Stripe does not let it for 6 hours, `deletion_subscription` says so.

**Switch it on for one tenant (only once the review above is done).**

1. `pnpm seed:platform` has run after the release (`docs/HUMAN_TODO.md`, item 6.2); before that the feature is refused with `unknown_feature`. The bucket of item 2.T11F-1 exists.
2. The tenant is closed. Not before: whatever the customer writes after your check would be missed.
3. Ask the customer in writing whether they wrote invoices, credit notes, receipts or other documents here that they must keep, and keep the answer. Export the tenant ("Export one tenant") and look for them yourself. If there are any, or you are not sure, stop here.
4. In the staff application open the tenant, then Overrides, set `lifecycle.auto_delete` to on and save. Do this also when the page already shows it as on: that may come from the plan, and only the switch of the tenant itself counts.
5. Check it: in `lifecycle.retention { tenantId }`, `pending` is the waiting deletion and its `notBefore` the day that holds; with `progress.paused` it waits and that day does not hold. It appears within the hour when the day is at most 7 days away or past, else 7 days before the day. If it stays empty, read on.
6. Check the email in the mail provider's log (idempotency key `lifecycle-notice:<operation id>`). The app only knows that the mail was handed over. If it came back, stop the deletion (below) and reach the customer another way.

**Switched off, and on again.** Off: nothing new is made or mailed; a waiting deletion stays `queued`, removes nothing and is marked `progress.paused` within the hour. One that is `running` is put back to wait in phase `check`; later, but before the line ("Delete a tenant"), it ends `cancelled` with `switched_off`. On again: the old deletion never goes on. The customer gets a new one, with a new email and 7 full days, also when you switched off and on within the same hour. A deletion that staff asked for does not look at the switch at all.

**Nobody could be told (the alert `deletion_untold`).** Without an email that went out nothing is deleted by itself. The alert comes once the tenant's day has passed and names the tenant and the day. Either nobody is entered as responsible for payment, or that person has no usable email address, or the email could not be sent.

1. Look in the server's log for `lifecycle: notice.send_failed`. If it is there, the address exists but the mail provider refuses it or does not answer: repair that. If `lifecycle: posted_documents.unreadable` or `posted_documents.database_failed` is there instead, the tenant's database gives no answer and the address is not the cause ("An automatic deletion that does not go on" below). The next hour sends the email, and the deletion follows at least 7 days later.
2. If there is no address: reach the customer another way, ask about the documents they must keep, and delete the tenant by hand ("Delete one tenant").
3. No screen and no staff command enters the person responsible for payment. If it has to be done, Claude Code does it in the database (`platform.tenant_billing.billing_user_id`).

**Kept for its posted documents (the alert `deletion_withheld`).** The tenant has a posted or reversed invoice or credit note. The hourly job asks for them before it makes a deletion and again before it sends the email, and the deletion asks at each of its looks. With one, no deletion waits and no email goes out; `lifecycle.operations` shows a `cancelled` one with `posted_documents`. When it was posted only after the email went out, the deletion ends with the same code: tell the customer that the day in the email does not hold. Two things such a late end does not take back: the Stripe subscriptions may already be cancelled (they are in `check`, the first phase), and the files with the audit log that `retain` wrote stay registered (`lifecycle.archives`). No other data was touched. The tenant is left alone until it is closed again; a draft holds nothing off.

1. Leave the tenant closed and switch `lifecycle.auto_delete` off for it: that says you have seen it, and the alert closes.
2. Deleting it by hand (`tenants.delete`) writes these documents to the ops store first and then removes the tenant. Invoices that are records of a type of its own are not kept: with any, delete it only when the customer has confirmed in writing that they keep them elsewhere (`docs/OPEN_QUESTIONS.md`, C11F-1).

A tenant whose database was already `read_only` before (an earlier deletion of it passed the line, or staff moved it) stays so when a posted document is found: only a closing of the deletion's own is undone. Its people then read `TENANT_MOVING` after a reopening; see "A deleted workspace put back" above for how it is opened, and why that is the owner's decision.

**An automatic deletion that does not go on (the alert `deletion_stuck`).** When the tenant's own database gives no answer to the question, nothing is deleted. The hourly job writes `lifecycle: auto_deletion.create_failed` or `posted_documents.unreadable` to the log and tries again the next hour. When the database hangs or cannot be reached it also writes `posted_documents.database_failed` with the database's id and leaves the other tenants of that database for the next hour too; the error report names the database as well (`an automatic deletion could not be made (database ...)`). A deletion that is due and has not begun (phase `check`) waits and looks again after an hour; the email it sent stays good. When one was not made, or is not carried out, for more than a day, the alert `deletion_stuck` names the tenant; one that waits for refunds or for advertising money is not meant ("A deletion waits for refunds", alert `deletion_refunds`; "A deletion waits for advertising money", alert `deletion_advertising`), unless its database gives no answer either; one whose email waits stands under `deletion_untold`. See in the log which of these lines names it, and why its database does not answer; without such a line look for `auto_deletion.skipped` (next paragraph) and whether the lifecycle tick runs. A deletion under way in a later phase is tried 5 times, then ends `failed` with `posted_unreadable` and the alert `lifecycle_failed`. When the failure comes only at the very last question, while the tenant's writes are being ended, the code is another one, mostly `PostgresError` (the alert says `other`). Do not delete the tenant by hand instead ("A failed deletion").

**No bucket, or no mail provider.** Without `OPS_S3_BUCKET`, or without a key for the mail provider, no deletion is made and no email goes out, for any tenant. After a day `deletion_stuck` names each tenant that waits for it. While a tenant waits for it, the log says `lifecycle: auto_deletion.skipped no_store` or `no_mail` and an error report is made. Set what is missing; the next hour goes on by itself, each tenant with its email and 7 full days.

**The clock.** All days are judged on the clock of the database. The 7 days begin when the email has gone; an email sent around midnight UTC names the later day. When the clock of the server that runs the hourly job is more than 5 minutes away from it, that job makes no deletion, sends no email and writes `autoDeletions skipped, this clock and the database are apart` to the log. Set the server's clock right; the next hour goes on by itself.

**A restore run left open.** While a restore of the tenant is open ("Restore one tenant to a past moment") nothing is deleted: the deletion ends `failed` with `restore_open`, and the alert `lifecycle_failed` names it. Find the run with `tenantRestore.list` and end it with `tenantRestore.cancel { runId }`, or let it finish. Do not leave it open: 24 hours after each such failure a new deletion is made, and the customer gets one more email. A finished restore does not move the day; if the customer needs time to look at the result, give more time (below).

- See it: `lifecycle.retention { tenantId }` answers `deleteAt` and the waiting operation; the alert `deletion_due` names each deletion within 7 days, but not one that is paused.
- Give more time: `lifecycle.setRetention { tenantId, closedKeepDays, reason }` (never less than the tenant has anyway: 90 days, or 30 for a trial that never paid, else `too_small`; also `auditKeepYears`, at least 7). A deletion more than 7 days away again is cancelled (`extended`) and made anew later, with a new email. This works until the deletion has crossed the line: one that is `running` past `check` ends `extended` as soon as its new day is not reached.
- Stop it: `lifecycle.cancel { operationId, reason }` while it is `queued`, also when it is paused. The hold lasts until the tenant is closed again, also when the feature is switched off and on. A deletion that is `running` cannot be cancelled; switch the feature off, which stops an automatic one that has not crossed the line.
- Delete at once: `tenants.delete` takes the waiting deletion over, paused or not. From then on it is a deletion by staff: no switch, no day and no email count any more.

**Why an automatic deletion ended without deleting** (`errorCode` in `lifecycle.operations`):

| Code | What it means | What staff do |
| --- | --- | --- |
| `not_closed` | the tenant was reopened, or closed anew | nothing; after a new closing the days start again, and the day is never earlier than before |
| `extended` | staff gave more time, or the tenant is kept longer than when it was made | nothing; a new one is made, at the earliest 7 days before the new day |
| `switched_off` | the feature was switched off | nothing; switched on again, a new one is made with a new email |
| `not_due` | the last look found the 7 days since the email not over | nothing; a new one is made. If it comes back, compare the clocks |
| `posted_documents` | the tenant has a posted financial document | "Kept for its posted documents" above; the hold lasts until the tenant is closed again |
| `staff`, or another text | staff cancelled it | the hold lasts until the tenant is closed again |
| `restore_open`, `no_store`, `stripe_cancel_failed`, `posted_unreadable`, `PostgresError` (state `failed`) | see "A failed deletion" above | end the cause and wait: a new one, which asks for posted documents again, is made after 24 hours. Do not start it by hand |

## Export a tenant (track T11F)

`tenants.export { tenantId }` (the Export button on the Overview tab) starts an operation and answers `{ operationId }`, at the latest after 8 seconds; the staff worker and the cron route go on with it. Its first slice writes the row `staff_access.export` in the customer's own log before it reads anything; while that fails the operation is tried again, 5 times at most, and then ends `failed`. When it is `done`, `lifecycle.exportLink { operationId }` gives a download link of 15 minutes, the size and the file name; before that it answers `not_ready`, after a failure `export_failed` with the code. The file is removed 7 days after it finished (`export_expired`): export again. The same answer comes for a file made before a release that took something out of the archive (`EXPORT_RULE`; first the release that left out the hashes of keys and tokens): it is not handed over. The archive is a `.tar.gz` of format 2; its `manifest.json` says `snapshot: branch` (read from a temporary copy of the database, one moment) or `live` (the live database in pages, so changes made meanwhile may be in part). It holds the customer's rows, but no secret, no hash of a token or code and no id of a staff member (the word `staff` stands there): `leftOut` in `manifest.json` names every table and column of the workspace's own tables (schema `tenant`) that the file has not, and the columns of its platform rows held back (the bytes of files are entries of their own, `files/<id>`), `replaced` the columns with values that were changed. A connection, an API key or a webhook read from an export therefore has to get its secret again. One export per tenant at a time, and none while the tenant is being deleted. A running export can be cancelled with `lifecycle.cancel`. A download link opens record data; it is audited.

## Archive runs of old audit months

Audit months that ended more than 13 months ago are archived. The lifecycle tick finds them hourly and copies them into files a slice per tick (a run goes `queued`, `running`, `copied`), and the daily `pnpm db:parts` of "Dated logs: the switch after a release and the daily parts (track T11A)" drops the copied part (`done`). Without that daily run the months stay in the database. `lifecycle.archiveRuns` lists the runs. The command prints `database <id>: archive <part>: dropped <n> rows`, or `waits for a deletion`, `waits for a lock`, `waits for another run` (nothing to do: the next run tries again), or `refused <code>` and exits 1. `stays copied, not dropped: no migrator URL of this database here` names a month of a database the command does not visit: it has no URL of it, and the registry does not know it or has it out of use (`disabled`, `retired`): run the command again with that database's `MIGRATOR_TENANT_DATABASE_URL_<ID>` too, or after it is in use again. The months of a database only the registry knows are dropped as well (TS6B), with `DATABASE_SECRET_KEYS`.

**The run needs the ops store.** Before a month is dropped, the command looks for each of its files in the ops store and compares the size with the registered one (`platform.retained_archives`). So it needs, beside the database URLs, the settings the admin app has: `OPS_S3_BUCKET`, `OPS_S3_REGION` (when it is not `eu-central-1`), `VANYRE_AWS_ACCESS_KEY_ID` and `VANYRE_AWS_SECRET_ACCESS_KEY`. The key must be allowed `s3:GetObject` and `s3:ListBucket` on the bucket; without the second one S3 answers 403 for a file that is missing, and the command cannot tell. For a local target set `OPS_DIR` to the folder the admin app writes to (an absolute path); the command never guesses a folder. It downloads no archive. Making and dropping the other parts needs none of this and goes on in every case.

| Line after `archive <part>:` (exit 1) | Meaning | What to do |
| --- | --- | --- |
| `not dropped: no ops store here to look for its files in (set OPS_S3_BUCKET)` | the command has no ops store; the month stays in the database and its run stays `copied` | set the variables above in the daily schedule; the next run drops the month |
| `not dropped: its files could not be looked for (<reason>)` | the store did not answer: a wrong key or bucket (`403`, `NoSuchBucket`), or it is away; the run stays `copied` | repair the access; the next run drops the month |
| `refused archive_file_missing (<file> is not in the ops store)`, or `(no file with the <n> rows of tenant <id> is registered)` | the month is whole in the database, a file of it is not where it should be; the run is `failed` | check first that the bucket is the one the admin app writes to, and find out what removed the file; then `--retry-archive` as in step 4 below |
| `refused archive_file_size (<file> has <n> bytes in the ops store, <m> are registered)` | the file is not the one that was written | the same |

The tick looks in the same way before it sets a run `copied`; a run it ends `failed` with one of these two codes is in `lifecycle.archiveRuns` and raises the alert `archive_refused`.

**A refused drop `unexpected_rows`** (also the critical alert `archive_refused`) means the part does not hold exactly the rows that were copied; the detail names each tenant with `expected <n>, found <m>`. The part stays attached, whole and protected; nothing is lost. Investigate:

1. Download that tenant's archived month: `lifecycle.archives { tenantId }`, then `lifecycle.archiveLink { archiveId }`.
2. Read the tenant's rows of the month (as `erp_admin`, with `app.tenant_id` set, through `tenant.audit_log_v2` with `id` between `tenant_fn.uuid7_floor` of the month's start and end) and compare the ids with the file.
3. Find why they differ: a row written into an old month after the copy (a late or mis-dated write, a restore, a change by hand), or rows removed.
4. Once the cause is fixed, run `pnpm db:parts --retry-archive <database id>:<part>` with the same variables (the part is `tenant_time.<name>`, as printed). It only puts the run back to `queued`; the next ticks copy the month again and the next `pnpm db:parts` drops it. Each such copy writes files with its number in the name (`<YYYY-MM>-archive-2.jsonl.gz`, then `-3`); the earlier file of a tenant is taken away once the new one is registered, so `lifecycle.archives` lists one per month. An earlier file with more rows than the new one is kept and stays in the list: compare the two before you rely on either.

After the release that brought the numbered file names, let `pnpm db:parts` run only once no process of the release before it is alive any more (the admin app and
its crons, the staff worker). A month that was put back with `--retry-archive` before that release and is still `copied` is copied once more first. `--retry-archive`
takes only a `failed` run, so a developer sets that one row of `platform.archive_runs` (state `copied`) to `failed` as `erp_migrator` before it.

**Saves can wait while a month is dropped.** The target is that no save waits more than 500 ms (KPI `T11F-KL5`), and it is **missed**: readings of 2 January 2027 lie between 435 ms and 2.5 s, and in two runs, where the API fell behind its load, a save took 5.6 and 43.5 s. The cause is not the lock that the drop holds on the audit table for a moment: the API's one thread is nearly full at the 60 requests a second of the rehearsal (finding T11F-17-1). Nothing is lost. How long it takes on the hosting has not been measured.

## Retained data

The posted financial documents of a deleted tenant: "Delete a tenant", "Posted documents of a deleted tenant". The audit log of a deleted tenant and archived audit months are files of the ops store, `retained/<tenant>/audit/<YYYY-MM>-deletion-<operation>.jsonl.gz` (with `-tail`, `-tail-2` and so on for what came during the deletion) or `<YYYY-MM>-archive.jsonl.gz` (`<YYYY-MM>-archive-<n>.jsonl.gz` when the month was copied again): gzip files with one JSON row per line. They are kept 7 years from the end of the month (`audit_keep_years`; longer with `lifecycle.setRetention` while the tenant exists), then removed by the hourly `retainedExpiry`. To read an archived month, staff with `audit.read` list the files with `lifecycle.archives { tenantId }` (it works for a deleted tenant too), then staff with `tenants.write` call `lifecycle.archiveLink { archiveId }` for a link of 15 minutes (audited).

## The catalogue of businesses

Public data of places, one catalogue for all tenants. A new release is imported, then a person puts it into use.
The workflow `finder-catalogue` imports by itself on the 24th of each month once its secrets are set
(`docs/HUMAN_TODO.md`, 39.TLFC-1). It never puts a release into use. **Its secrets are secrets of the environment
`finder-import`, which only the branch `main` may use, never of the repository**: a secret of the repository is given to
a workflow of any branch, and whoever may push a branch can change the workflow there.

**Import by hand.** `gh workflow run finder-catalogue.yml -f release=latest` (from `main` only; also
`-f countries=SE,FI`; the workflow always adds `--if-new`). Or in a checkout after `pnpm install`, on a machine with
internet access, about 6 GB of memory and 12 GB of free disk: set `APP_ENV=production`, `FINDER_S3_BUCKET`,
`FINDER_S3_ACCESS_KEY_ID`, `FINDER_S3_SECRET_ACCESS_KEY` (and `FINDER_S3_REGION` outside `eu-central-1`), and
`FINDER_IMPORT_DATABASE_URL` to the direct address (no pooler) of the role `erp_finder_import` on the platform
database. That role may note a release and nothing else; the owner's address (`MIGRATOR_*`) is neither needed nor
read once that variable is set, in production, or with a bucket. Then:

`pnpm finder:import --release latest --if-new --report finder-report.md`

- **One bucket belongs to one database.** The first import writes the marker `p/finder/database.json` with the id of
  its database (`platform.finder_identity`); an import and a clean compare it before they touch a file. The command also
  refuses a bucket together with a local database, and (unless `--dry-run`) a hosted database without a bucket. Which
  one it is it takes from the host the driver will use: `?host=`, else the address, else `PGHOST`; of several hosts
  each counts. **What
  the marker does not see: a copy of a database has the same id.** Whoever restores or branches a database that is used
  beside the first runs on the copy, as `erp_migrator`: `update platform.finder_identity set id = gen_random_uuid();`
- `--dry-run` reads and counts and writes nothing. `--if-new` does nothing for a release that is already `ready`,
  in use or was. Without it a `ready` release is imported again and cannot be put into use until that ends; one that
  is in use, or was and has its files, is refused. `--countries SE,FI` imports some countries; runs add up.
- Stopped or failed: run the same command again. It goes on and skips the files already there.
- `another import or clean is running`: wait for it. `failed with 42P01` or `42883`: the database lacks migration
  `3900` or `3902`. `failed with 42501`: the role has not got its rights; as `erp_migrator` run
  `select platform.finder_import_grants();`, which must answer `granted` (`docs/HUMAN_TODO.md`, 39.TLFC-1).
- **Refusals before anything is written:**
  - `FINDER_IMPORT_DATABASE_URL is missing`: set it. With `APP_ENV=production` or a bucket there is no other way.
  - `signs in as another role than erp_finder_import`: another address was put there, perhaps the owner's. Replace it;
    if it stood in a secret of the workflow, change that role's password too.
  - `signs in as erp_finder_import, but that can do more than import: <what>`: the role is a superuser, has
    BYPASSRLS, CREATEROLE, CREATEDB or REPLICATION, is a member of another role (one made in a host's console often is),
    or may read `platform.tenants`. For the last take the grant back; else drop the role and make it by SQL (39.TLFC-1).
  - `the key may list the names of tenants' files`, `may read tenants' files, or list them`, `may list the old versions
    of tenants' files`, `may write among tenants' files` or `may delete tenants' files`: the access key reaches
    more than `p/finder/`. Give it exactly the policy of 39.TLFC-1; do not go on with it. Asking changes no file: the
    write goes to the canary and only if nothing is there, the delete to a name that never was and only if something
    is. If the canary was missing, a key that may write has put it there by this.
  - `whether the key reaches the files of tenants could not be found out: <error>`: the bucket did not answer, or the
    key, the region or the clock is wrong. Repair that and run again. The check cannot see that the canary is missing:
    39.TLFC-1 looks for it once with the app's key, and the app asks each hour (alert `finder_canary_missing`: put the
    file back before the next run, and find out who removed it). Nor can it see a right to read or delete an old
    version by its id, to single tenants' folders, to other folders than `t/`, or to list with a delimiter only:
    compare the policy by eye.
  - `the files there belong to another database`: wrong bucket or wrong database. After a restore into a new database
    that has another id and takes the place of the first: make sure that nothing uses the first any more, then remove
    the marker by hand and put the new one: `{"database":"<select id from platform.finder_identity>"}`.
  - `there are files, but no marker says of which database`: the marker was removed. Find out which database the files
    are of (its `finder.catalogue.list` names the releases), then put the marker back as above.
  - `there is no file at all, but the database knows releases`: a clean at an empty bucket; it is the wrong one.
  - `what the import notes of the release is larger than the database takes (CATALOGUE_TOO_LARGE)`: more than 32 KiB
    about its countries or 512 KiB about what was left out, 16 and 100 times what a real release makes. The release or
    the import is broken: do not raise the bound, look at the release with `--dry-run`. This one can also come after
    files were written; the release then stays `importing`.
  - `the database holds as many releases as it takes, and this one is new (TOO_MANY_CATALOGUES)`: 120 rows, ten years of
    one a month. If they are not ten years old, find out who wrote them and change the password of `erp_finder_import`.
    Make room as `erp_migrator`, only with releases whose files are gone:
    `delete from platform.finder_catalogues where cleaned_at is not null and state <> 'active' and release < '<release>';`
  - `httpfs: the file fetched for <platform> is not the known one`: DuckDB's extension under that address is no longer
    the build whose hash `tools/finder/httpfs.mjs` holds. DuckDB itself checks the signature and the engine's version,
    not which build it is. Find out why it changed; a new hash is a change of code that is reviewed. A new version of
    `@duckdb/node-api` needs new hashes too (a test says so).
- A file of the release that DuckDB cannot read is tried 3 times; this can take about 52 minutes before the error
  names it. The workflow ends after 300 minutes.

**Read the report** (the command prints it; a workflow run shows it in its summary).

- `ready: it can be put in use`: done. `importing: ... not ready`: countries are missing, or files are not as they
  were written. Run again, without `--countries` or with the missing ones. **Missing countries alone end with exit
  code 0**, so read the report.
- `ATTENTION:` lines: `<country> is not finished` or `did not finish` (run again); `<country>: <file> is missing` or
  `changed` (run again; it sends them); `the import failed: <why>` (fix the cause, run again);
  `the dataset <name> is unknown` (its rows were left out, and the release can be `ready` all the same: do not put it
  into use before you know why; a dataset is taken only when `tools/finder/datasets.json` says so);
  `not the licence on the list (<dataset>: <licence>)`: rows whose own licence is not the one `datasets.json` has for
  that dataset were left out. Read the publisher's page: another spelling of the same licence is added by name to
  `tools/finder/place.mjs`, another licence is a decision.
- Dropped, `removed`: businesses staff took out, see below.
- Names of the release are shown shortened and without control characters and Markdown; at most 50 of each kind.
- A country without any place stops an import (`the import failed: ... has no place in ...`), and running it again
  does not help; a dry run only says `<country> has no place in this release`.

**Put it into use.** There is no page yet: call the staff procedures on the admin app's API with a staff session. Each
is a `POST` to `/api/rpc/` and its name with slashes, the input under `json`. Signed in to the admin app, in the
browser's console:

`await (await fetch('/api/rpc/finder/catalogue/list', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ json: {} }) })).json()`

`finder.catalogue.list` must show the release as `ready`. Then `finder.catalogue.activate` with `release`, the `content`
the list gives for it, and a `reason` of 3 to 500 characters (`advertising.manage`). `content` stands for what the
release holds, so that what is put into use is what was looked at. Every tenant reads it from the next call.
`not_ready`: it is still importing or its files are gone. `changed_since`: the release was imported again since the list
was read, or somebody else switched; list again and look.

**Go back to the one before.** Call `finder.catalogue.activate` with the earlier release (state `old`), or take the
switch's `id` from `finder.changes.list` and call `finder.changes.undo` with `id` and `reason` (3 to 500 characters;
it needs `advertising.manage` too). Undo answers `already_undone` the second time, `changed_since` when
another release is in use by now, `not_undoable` when the earlier one's files were removed.
Undoing the first switch ever leaves no release in use.

**Take a business out.** Call `finder.removals.add` (`advertising.manage`) with a `reason` and `placeId` (the id of the
place in the open data), or `source` and `recordId` (the dataset and its id there), best **all three**: a later release
may give the place another id, and then only the record finds it. No name, address or number goes into the reason.
The ids are in the release: with the DuckDB command line, `select id, names, addresses, sources,
geometry::varchar as position from read_parquet('https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/<release>/theme=places/type=place/<file>.parquet')
where addresses[1].country = 'SE' and names."primary" ilike '%<name>%'`, for each file of the release.

**What this does, all of it:**

- By `placeId` it is gone from every answer from the next call; the figure of a count still includes it. **Only with
  the right id**: an id that no place has is put on the list and hides nothing. So give `position` too (`country`,
  `latitude`, `longitude` of the place, exactly as the open data has them: the query's `position` is
  `POINT (<longitude> <latitude>)`; it is not stored) and read `inUse` in the
  answer: `true`, the release in use has it there and it is hidden now; `false`, it has no place of that id at that
  position, so look again; `null`, nobody looked (no `position`, or the files could not be read), which does **not**
  say that anything was hidden. Without `true`, search for the business afterwards.
- A business that is on the list by its id alone, or by its record alone, is completed by a later call with all three;
  the row keeps its first reason. `already_removed`: everything given is on the list. `cannot_join`: a part of it is
  there with another id or record; read `finder.removals.list`, then give what is missing alone, or undo the wrong row.
- By `source` and `recordId` alone nothing changes in the release in use: the next import leaves it out, and then only
  once that release is put into use. When it is urgent, give the `placeId`.
- Every import reads the list once at its start and leaves out what is on it. A business listed while an import runs is
  in that release; the reader hides it by its `placeId`, else run the import again before the release is put into use.
- When the list has grown, a country that an earlier run made no longer counts: the report says it is not finished,
  and a run without `--countries` makes it again.
- **Files keep it for a while.** The release in use, and the one before it, are never rewritten: their files hold the
  business, shown to nobody, until two newer releases were put into use and somebody ran a clean
  (about two months, plus the time until the clean: nothing runs it by itself). The bucket then keeps the old versions 30 days more
  (`docs/HUMAN_TODO.md`, item 2.11). A file that a stopped import wrote and that the later run no longer needs stays just
  as long.
- **The platform's record keeps the ids and the reason for good**, also after an undo. That is why no name, address or
  number goes into the reason.
- **Leads a company has saved are untouched**: they are that company's own data, and the business has to ask it.
- To take a removal back: `finder.changes.undo`. A place that no import left out yet is there again at once.

**Clean.** `pnpm finder:import --clean --dry-run` says what would go; without `--dry-run` it removes. By hand it
needs the same variables; or `gh workflow run finder-catalogue.yml -f clean=true`. The release in use, the one in
use before it and newer imports stay. A removed release can only be imported anew: by hand and without `--if-new`,
which skips it (so the workflow does too), and only while Overture still offers it (60 days).

**`catalogue_missing`** from the reader means: no release is in use, there is no file store, or a file of the release
in use is not there or is not the right one. Check `finder.catalogue.list`; go back to the one before if it has its
files, else import another release and put that into use (the one in use cannot be imported anew).
**In production a missing file usually shows as `store_failed` instead**: the app's key may not list, so S3
answers 403. It answers 404, and so `catalogue_missing`, only to a key with `ListBucket`. Do not give the app that
right for this.

## Open the North American region

Closed. Tracks TS6B and TS6C are in: a release migrates every database of the registry, and background jobs, staff jobs and the nightly copy reach it. Two conditions of that are the operator's, and the command checks neither:

- **The copy job** runs with `BACKUP_DATABASES=registry` (step 6). Without it nothing copies `na1`.
- **The queue of a hosted database needs its variable** `DISPATCH_TENANT_DATABASE_URL_<ID>` until step TS6BS14d gives the queue a key ring of its own: on the regional project and its worker (step 3), on the admin project and the staff worker (step 6). Without it no background work runs for the tenants there.
  - **This condition ended with step TS6BS14d.** Once the region's worker and the staff worker run and hold `DATABASE_DISPATCH_SECRET_KEYS`, `na1` gets a sealed `dispatch` credential in step 1 (`set-credential --id na1 --role dispatch`, the direct address, then `set --id na1 --state active`), and it takes the place of `DISPATCH_TENANT_DATABASE_URL_NA1` in steps 3 and 6. Only while no worker runs do the two projects need the variable.

`pnpm regions:set --id na --open true` refuses on a hosted platform database while the list `OPENING_WAITS_FOR` in `tools/regions/set.mjs` names anything: the findings `TS7B-F2` (Meta's webhook knows one address per app, so a tenant in `na` would receive no messages), `TS7B-F4` (the staff server cannot delete or export a workspace of another region), `TS6B-F6` (nor does the automatic deletion take one; and where the archive of a North American database lies is not decided), `TS6B-F15` (Stripe knows one event address for connected accounts, the EU's, which drops the events of a tenant in `na`: until step 4 gives North America an address of its own, a dispute or a refund made at Stripe for a payment older than three days would never be known here; the daily look does not find it, and no test shows the second address yet), `TS6B-F23` (when a customer there pays twice, the second subscription is cancelled at Stripe and the alert `billing_duplicate` says so, but the customer's own audit log never gets the row) and `TS6B-F26` (Stripe knows one event address for the platform's own account too, the EU's, which drops the events about prepaid advertising money of a tenant in `na`: a refund made in Stripe's dashboard or a first dispute of an invoice older than 150 days would never be booked, and nobody would hear of a paid advertising invoice that no charge holds) of `autobuild/FINDINGS.md` (each goes out with its repair). With `TS6B-F15` the events about the account itself are dropped too: a workspace there that takes our access away at Stripe would never be marked `closed` here. The security review of the track also asks that a workspace name left on the North American project cannot block a new EU workspace (part of the repair of `TS7B-F4`). The command takes a platform URL whose host is `localhost`, `127.0.0.1` or `::1` for a local one: never run `--open true` through a tunnel or a proxy to the hosted database, where nothing refuses it. With a standby configured (`STANDBY_URLS`), track TS7C is needed too.

Still in `OPENING_WAITS_FOR`: `TS7B-F2`, `TS7B-F4`, `TS6B-F6`, `TS6B-F15`, `TS6B-F23`, `TS6B-F26`. `TS6B-F22` is not in the list on purpose: it only delays (see "What does not work there yet" below). Gone from the list: `TS6B` (the track is in), `TS6C` (the track is in), `TS7B-F3` (closed by step TS6BS09b) and `TS6B-F7` (repaired by track TS7B).

Opened by the operator, on the owner's word, when the first North American customer signs (D9). In this order:

1. **The database.** Create the shared database `na1` of region `na` at the database host, register it, migrate it and store its `client`, `admin` and `migrator` credentials.
   - The commands come with track TS6B, which completes this step.
   - With `DATABASE_SECRET_KEYS` and `NEON_API_KEY` in the shell beside the migrator's addresses: `pnpm db:create --id na1 --kind shared --region na --host neon` (Neon's `aws-us-east-1`). It ends with `na1` `active` and closed to new tenants; `pnpm db:versions --gate` exits 0; `pnpm db:databases list` shows `client`, `admin` and `migrator`. It is opened only in step 7 (`pnpm db:databases set --id na1 --accepts-new true`). Read "Create a dedicated database" first: it holds what applies to every database made by the command.
   - Check: `pnpm db:databases list` shows `na1` with region `na`, state `active` and the three roles; `pnpm db:versions --gate` (comes with track TS6B) exits 0.
   - Run the migrations (`pnpm db:migrate`, "Run migrations and online steps") before the region's first worker or first deployment of a release: a schedule claimed while a function is missing loses that turn.
2. **The hosting project.** A second Vercel project from `apps/client`. The CI step "Deploy the North American client app" deploys it.
3. **Its variables.**
   - Its own: `APP_REGION=na`; `DISPATCH_TENANT_DATABASE_URL_NA1` (the pooled address of `na1` as `erp_dispatch`): the queue code would also read a sealed `dispatch` credential from the registry, but none is stored for a hosted database until the queue has a key ring of its own (finding TS6C-L2-1). A job worker of this region gets the variables of this project, with the direct address; `HOSTING_PROJECT_ID` with this project's own id; its own files bucket (`FILES_S3_BUCKET`, `FILES_S3_REGION=us-east-1`, `FILES_S3_ACCESS_KEY_ID`, `FILES_S3_SECRET_ACCESS_KEY`); `FILES_SCAN=guardduty` once the bucket is scanned (empty: only the stand-in scanner runs); `EMAIL_REGION=us-east-1` with the email provider's keys, and `EMAIL_WEBHOOK_SECRET` of the webhook that sends this host its delivery events (step 4; unset, every event is refused); the AI key (`ANTHROPIC_API_KEY`); its own `CRON_SECRET`.
   - Since step TS6BS14d finding TS6C-L2-1 is settled: with the region's worker holding `DATABASE_DISPATCH_SECRET_KEYS` and a sealed `dispatch` credential of `na1`, no `DISPATCH_TENANT_DATABASE_URL_NA1` is needed, here or at the worker. That ring never goes to this project: the deploy (`region-env.mjs`) refuses it.
   - Equal to the EU's: `PLATFORM_DATABASE_URL` (the EU platform database as `erp_client`); `DATABASE_SECRET_KEYS`, the same key ring as in the shell that stored the credentials of step 1 (with a ring of its own no credential opens and no workspace answers); `AUTH_SECRET`, `HOSTNAME_HASH_KEY` (when the EU has one), `TENANT_SECRETS_KEYS`, `APP_DOMAIN`, `TENANT_DOMAIN`, the Stripe variables, `SIGNIN_METHODS` with `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`. `STRIPE_CONNECT_WEBHOOK_SECRET` alone is its own (step 4). Where a sign-in method is missing here, members who use it get a 403 at the redeem.
   - As on the EU client project too: `APP_ENV=production`, `HOSTING_API_TOKEN`, `HOSTING_TEAM_ID` and `HOSTING_CNAME_TARGET`. Without the token a mock answers for the workspaces' own domains, so none is ever connected; with the token and without the target the project answers 503 `hosting-cname-missing`. Go through the EU project's list for the rest (`.env.example` says what each variable does).
   - `/api/health/ready` names the job queue as missing only while there is **neither** a `DISPATCH_TENANT_DATABASE_URL_<ID>` **nor** a worker seen in the last 24 hours on the databases this region serves. Once the region's worker runs, take the variable out of this project ("Run the job workers", item 5).
   - None: `TENANT_DATABASE_URL` (nor `CLIENT_TENANT_DATABASE_URL` or `DISPATCH_TENANT_DATABASE_URL`), and no dispatch URL of an EU database.
   - Store `APP_REGION` and `HOSTING_PROJECT_ID` as readable variables, not sensitive ones: between `vercel pull` and `vercel build` the deploy runs `node tools/deploy/region-env.mjs --region na` and refuses the project unless `APP_REGION=na`, `HOSTING_PROJECT_ID` is its own id and none of the three database names above is there. The steps of the EU client project and of the admin project (`--region eu`) refuse only an `APP_REGION` that names another region. Every one of the three refuses `DATABASE_DISPATCH_SECRET_KEYS`: take it out of the project, rotate that ring, and run the release again.
4. **The host `na.<APP_DOMAIN>`** on this project. Point the providers' webhooks for North American tenants at it, the email provider's delivery events too (else their bounces are not recorded). For tenant payments make a second webhook for connected accounts at Stripe, `https://na.<APP_DOMAIN>/api/hooks/payments`, with its own `STRIPE_CONNECT_WEBHOOK_SECRET` on this project: Stripe sends the events of every account to both addresses, and each deployment drops those of the other's tenants. Check, once step 5 has deployed the project: `https://na.<APP_DOMAIN>/api/health` answers `{"ok":true,"region":"na"}`.
5. **GitHub and the switch-over.** Set the secret `VERCEL_CLIENT_NA_PROJECT_ID`; the next run of the CI job `deploy` deploys the project. Keep the same project id as `VERCEL_CLIENT_NA_PROJECT_ID`, and `SWITCH_CLIENT_NA_PLATFORM_DATABASE_URL`, with the other `SWITCH_` values of the switch-over; then `pnpm standby:check`. Check: the deploy log says `region-env: the production variables fit region na`.
6. **The EU projects.** On the EU client project: `HOSTING_PROJECT_ID_NA` and `DATABASE_SECRET_KEYS`. On the admin project: both, and `HOSTING_API_TOKEN` and `HOSTING_TEAM_ID`, which it does not have today (staff create tenants there). On the staff worker the same four, and `APP_ENV=production`; restart it. Since T12HS09a it makes the workspaces that staff ask for as well: without the project or the token a North American one fails (log: `staff task: tenants.provision failed: HostingUnavailableError`; nothing is made and the name stays free), and without `APP_ENV=production` and the token a mock answers, so the workspace has no address.
   - **The staff side needs the queue of `na1` too**: `DISPATCH_TENANT_DATABASE_URL_NA1` on the admin project (pooled address) and on the staff worker (direct address; restart it). Without it no staff job runs for a tenant there, and the alert `worker_down` opens for `na1`. Never on the EU client project or its worker.
   - Since step TS6BS14d: with the sealed `dispatch` credential the staff worker needs `DATABASE_DISPATCH_SECRET_KEYS` instead of that variable, and the admin project neither.
   - **The nightly copy**: the copy job runs with `BACKUP_DATABASES=registry` ("The nightly copy over the registry"), and `na1` has a `backup` credential (`pnpm db:databases set-credential --id na1 --role backup`) or the job has `BACKUP_DATABASE_URL_NA1`. Check the next day: `pnpm backup:verify --registry` names no `na1`.
7. **The database takes tenants.** `pnpm db:databases set --id na1 --accepts-new true`, then `pnpm db:databases list`: the row has `client`, `admin` and `migrator` (`regions:set` does not look at the credentials).
8. **Open.** First look at the two conditions once more: the copy of the night before holds `na1` (step 6), and the alert `worker_down` is not open for it. And a third one, which nothing here looks at: Stripe lists the endpoint `https://na.<APP_DOMAIN>/api/hooks/payments` (step 4) for connected accounts, with the event types of "The event address", and a test event sent there was answered `200`. When it is missing, every event of a tenant there is dropped at the EU's address with `200`, and Stripe shows no failure. Then `pnpm regions:set --id na --open true` (as the migrator, with `MIGRATOR_PLATFORM_DATABASE_URL` or `PLATFORM_DATABASE_URL`). Check: `pnpm regions:set --list` shows `na` with `open=yes` and `accepting_databases=na1`.

**Closing again.** `pnpm regions:set --id na --open false`. It stops new signups only: tenants there go on working, and a signup that chose the region while it was open still gets its workspace there; the command prints how many, and `--list` shows `waiting_signups=<n>`. Always close the region before its last accepting database is closed or drained (`pnpm db:databases set` makes the change and only then warns, on standard error, that an open region has no database left), else those signups fail with `NO_DATABASE`.
Since track TS6B `pnpm db:databases set` now warns when it closes the last database of an open region: one line on standard error names the region and, for a region other than `eu`, the command that closes it (`pnpm regions:set --id <region> --open false`). For `eu` it says that every sign-up there now ends in `NO_DATABASE`.

**What does not work there yet:** the customer portal (no North American portal project), and every request still reads the EU platform database until track TS7E (slower, and down when the EU is down).

And one act of staff is only half done there (finding `TS6B-F22`): after **"Open tenant again"** of a closed workspace the customer's events that waited (mails, webhooks, automations) are not sent by themselves. The page says the workspace is open, and the staff server logs `tenants.reopen_events_failed` with `"role":"client"` and `"code":"WRONG_REGION"`. Nothing is lost: run `pnpm jobs:rebuild --tenant <id>` with the variables of the North American project (`APP_REGION=na`, `PLATFORM_DATABASE_URL`, `DATABASE_SECRET_KEYS`) after every such opening. The staff events are sent. **Since T12HS09a** this is repaired: a staff task sends both halves by the reach of the database, in every region. The command is needed only when the log has `tenants.reopen_events_failed`, whatever its `code` (`background_off`: no host reached the database; `task_without_answer`: none ran the task in 10 minutes).

## A request reached the wrong region

**The log line** `region.misrouted` (`console.warn`, at most once a minute per tenant or database and process, never with the hostname):

- `{"tenantId","tenantRegion","appRegion"}`: a hostname of a tenant of another region reached this deployment. The visitor sees the 404 of an unknown host. Causes: the name is on the wrong hosting project, or `APP_REGION` of the project is wrong. Move the name to the project of the tenant's region, or correct the variable and deploy again.
- `{"databaseId","databaseRegion","appRegion"}`: client code asked for a database of another region, most often through a provider's webhook at the wrong address. It answers 404 (Meta's: 200, that part dropped; the payments provider's: 200, and normal once both regions have an address there). Point the webhook at the deployment of the tenant's region.
- An event of Stripe about prepaid advertising money of a tenant of another region writes the second line too, answers 200 and is dropped: Stripe has one address for the platform's own account, and it does not send the event again. Each such event also has a line of its own, never held back: `advertising.funds.event_dropped {"invoiceId","eventType"}`. Look the invoice up in Stripe (its metadata names `tenantId` and `chargeId`):
  - A charge of the tenant holds the invoice, and it is unpaid or younger than 150 days: do nothing. The jobs of the tenant's region read it themselves, an unfinished one within about 30 minutes (once a day for a closed workspace or one without the key; later when more than ten are due), a paid one once a day.
  - It was paid and is older than 150 days (a refund of ours or an earlier dispute makes that longer): no job reads it, so a refund made in Stripe's dashboard or a first dispute is not booked. Answer a dispute in Stripe before its deadline, and ask a developer to have the invoice read once in the tenant's region (`syncInvoice`), which books it. Do not take the amount out with `funds.adjust`: paying back reads the invoice again first and would then take it out twice.
  - No charge of the tenant holds it: nobody else is told, and the alarm `invoice_mismatch` does not come. If the customer paid it, pay it back in Stripe, as under "Alarms of prepaid advertising money".

  The last two are finding `TS6B-F26`, which must be repaired before North America is opened.

**`app-region-invalid`** (`/api/health`, 503 on every route): `APP_REGION` is set to something other than `eu` or `na`. Correct it on that project and deploy again. **`database-keys-missing`**: a regional deployment has no usable `DATABASE_SECRET_KEYS`.

**A North American signup that stays `paid`** with `provision: resuming signup <id> failed` in the log: look at the hosting project first (`HOSTING_PROJECT_ID_NA`, `HOSTING_API_TOKEN` on the EU client and admin projects), then at the database. With `NO_DATABASE` no shared database of the region takes tenants (`pnpm regions:set --list`: `accepting_databases=-`): open one with `pnpm db:databases set`; `signup.status` then runs the provisioning again.

**Other log lines of the regions:**

| Line | Meaning | What to do |
| --- | --- | --- |
| `regions.hosting_missing {"region"}` | The region is open but this deployment cannot use its hosting project, so nobody can choose it. | Set `HOSTING_PROJECT_ID_<REGION>` and `HOSTING_API_TOKEN`. |
| `regions.no_database {"region"}` | An open region has no shared, active, accepting database, or the registry could not be read; it is not offered. | Open a database, or close the region. |
| `regions.host_unverified {"host"}` | The region's project holds the name; DNS or ownership is not verified. | Check the domain at the provider. |
| `regions.credential_unopened {"id","role"}` | A sealed credential does not open; that database alone is left out. | Seal its credential again (`pnpm db:databases set-credential`). |
| `regions.list_failed {"role","code","message"}` | The registry's list could not be read; only the databases known to be this deployment's own are served. With `code` `NO_ANSWER` the list, or a credential in it, did not come within 10 s: the role check then refuses the process too, because nobody knows what was not looked at. | Check the platform database and `DATABASE_SECRET_KEYS`. |
| `regions.unfit` | `APP_REGION` is unfit; no database is served. | As `app-region-invalid`. |
| `region.sweep_fallback` | The platform migrations have not run; until they do, the EU deployment visits the tenants of every region. | `pnpm db:migrate`. |
| `db.role_unchecked {"id","code","message"}` | A database did not answer the role check in 3 s, or within 2 s once another one had failed; its role was not checked. The databases of the registry are checked side by side. | Check that database. An idle dedicated database is not asked at all, so that it can sleep: it is checked once somebody writes to it. |
| `db.role_unsafe {"id","reason"}` | The login role that a sealed credential of this database names may see too much (the reasons: "refuses to start: unsafe database role"). It is said by client and staff processes; they refuse to start, and `/api/health` answers 503. | Repair the role at that database, or take it out of service at once: `pnpm db:databases set --id <id> --state disabled` (refused while tenants are on it: then repair the role). Within a minute the check passes again. |
| `db.registry_skipped {"ids":["main"],"role":"client"}` | Normal in a regional deployment when the list is read without a region: it holds no credential of `main`. | Nothing. |

How soon it is noticed, and how soon it passes again, can be longer than the table says: up to two minutes, and up to five after a new `set-credential`. One unsafe role on one shared database of the registry refuses every client process of its region and every staff process.

A `DATABASE_SECRET_KEYS` that is well formed but not the ring the credentials were sealed with is not seen by `/api/health`, which answers 200: each database is left out with `regions.credential_unopened`, and requests fail with `SealError`, "the sealed value cannot be opened". A missing or malformed one is `database-keys-missing`.

**Environment rules.** Register a database before the environment of a regional deployment names it (a dispatch URL whose id has no registry row is left out; the workers, the cron passes and the staff pages log `queue.database_unlisted` with the id, once per process). The environment of a client project or client worker names no dispatch or tenant URL of another region; the staff side has the dispatch URLs of every region. Take the variables of a retired database out of every project. A running worker finds a newly registered database within a minute when its variable was there at the start or its `dispatch` credential is sealed; a variable that is added later needs a restart. A database registered in the wrong region cannot be corrected (`DATABASE_REGION_FIXED`, `DATABASE_ID_FIXED`): set its state to `retired` with `pnpm db:databases set` and add it under a new id.

**Rows of a region nobody knows** (as the migrator on the platform database; both answer no row):

```sql
select id, region from platform.databases d
 where not exists (select 1 from platform.regions r where r.id = d.region);
select region, count(*) from platform.tenants t
 where not exists (select 1 from platform.regions r where r.id = t.region) group by region;
```

**Known limits.** A staff tenant creation that fails twice in a row (storing the region and then removing the signup) leaves a `paid` signup with region `eu` that holds the name. One refused because the region closed in between leaves the owner's user. A custom domain whose request ran into the 10 s limit of the hosting provider can stay on the project, and the next request is a conflict.

## Plans, trials and presets on the staff pages (track TUI08)

The procedures and their rules are in "Plans, trial offers, stage overrides and the billing sweep (track T06B)". Reading needs `tenants.read`.

**Give a trial.** `/trials`, make an offer (`plans.write`): a code for a campaign (the visitor opens `/signup?offer=<code>`), one e-mail address (a prospect) or a plan. Set the days, whether a card is needed, the features that are off, the limits, the uses and the last day. An offer counts from signup only: there is no button that gives a running workspace a trial.

**Extend it.** `/tenants/<id>?tab=billing`, "Extend the trial" (`billing.override`): days to add, or the new end, and a reason. Only a trial without a card can be extended, to at most 365 days from now (`too_far`), and never to an earlier end than it has (`before_end`): there is no button yet that ends a trial early.

**Change a stage, with a reason.** The same tab, "Change the rules" (`billing.override`): the billing policy, the days until read-only and until shut, the two fixed dates, or "Days to add" to the lock date of an overdue payment. Every change needs a reason. When the new values make the customer read-only or shut at once, the page asks a second time. A change reaches the workspace within 30 seconds.

**Give a preset.** First make a named preset on `/setting-presets` (`plans.write`) and give it at least one value. Then `/tenants/<id>?tab=plan`, "Preset", "Change preset": the named preset replaces the preset of its plan; choosing the plan's preset takes it back. A value the workspace set itself still wins.

**What a change of a live plan does.** A plan is one row that all its workspaces read. A change on `/plans/<key>` reaches every workspace on it at once; the page asks first and says how many. To leave them as they are, make a new plan. There are no versions of a plan. Its prices are a section of the same page ("Change the price of a plan (track TOF2)"): who holds a price keeps it, also through a change of seats.

## Tax setup and VAT checks (track T15K)

Migrations `1500`, `1501` and `1502` add the three tax tables. They run with the other migrations and there is nothing else to run. There is no screen yet (`autobuild/UI_DEFERRED.md`): call the procedures through the API.

**To make a workspace ready**, in this order:

1. Switch `money.entities` on.
2. A workspace admin sets the company's country, and its VAT number, with `money.entities.update`.
3. Switch `money.packs` on.
4. The admin calls `money.packs.apply` with the company's `legalEntityId`.
5. Switch `finance.tax` on.

**`pack_not_applied` after this release.** A company whose pack was applied before this release lacks the part `tax`. Call `money.packs.apply` once for each company.

**A changed rate** comes with a new pack version. It is live from its `validFrom` day, with no apply. A code that the new version no longer has is named in `dropped` of `finance.tax.settings.get`. New codes of a company with a limited list are offered after `money.packs.apply`.

**VIES answers `unavailable`.** Nothing is stored and the call counts against the day's cap. Ask again later. What posting does then: "Invoices (track T15I)" (a valid check up to 365 days old is accepted, otherwise posting is refused).

**`VIES_SOURCE`** is `vies`, `fixture` or `off`. Unset, a hosted environment asks VIES. `off` asks nobody; stored answers still serve. A wrong value fails the VAT check call, never the start of a server.

**`too_many`.** The workspace has used the day's `finance.vatChecksPerDay` calls (default 200). `finance.vat.check` needs no grant, so any member can use them up; each call names the member in the audit log. Stored answers still serve. The count starts again at midnight UTC. Staff can raise `finance.vatChecksPerDay` for a tenant or a plan.

## Review an offered profile (track TIMPL1)

A workspace can offer how the columns of a known system's file map to fields. Staff decide whether that
becomes a profile every workspace may read (`docs/ARCHITECTURE.md`, "The shelf of learned import profiles
(track TIMPL1)"). There is no screen yet: these are procedures of the staff API, and they need the staff
permission `intake.profiles`, which only the role `owner` has. Until track TIMPL is built no workspace can
make an offer, so the list is empty.

The name of a profile is the name of the system, for example `Known CRM contacts export`, and
**never a customer**, a person or a workspace: every workspace that uses the profile reads it, and the
staff audit keeps the name as you typed it.

**Find the offers.** `staff.intakeProfiles.offers {}` lists the open ones, oldest first, 50 a page
(`nextCursor` goes into `cursor` for the next page). `state` can be `offered`, `published`, `rejected` or
`withdrawn`. No answer says which workspace an offer came from: judge the columns, not the customer.

**Read one.** `staff.intakeProfiles.offer { offerId }` gives:

- `body`: the tables, each header with the field it goes to. `readable: false` on an open offer means that
  its text does not fit the format; it cannot be published, so reject it.
- `unfamiliar`: the headers that are in no dictionary and are no word of the template.
- `hidden`: how many entries of the offer's own list look like data or are not written as a header is
  stored. They are not shown. Above 0 the offer cannot be published: reject it with `looks_like_data`.
- `profiles`: the published profiles that share a table with this offer.

**What `confirmHeaders` means.** With it you say, for each word in `unfamiliar`, "this is the name of a
column in that system". It must be exactly that list, no word missing and none added. Do **not** confirm a word
that is the name of a person, a customer, a company, a product or a place, a street, a number in words, or a word
you cannot explain. This is the only thing that stops such a word: the format refuses e-mail addresses, web addresses,
phone numbers, dates and long numbers, but not a name. If one word is wrong, reject the whole offer; a
single header cannot be taken out.

**Publish.** `staff.intakeProfiles.publish { offerId, name, confirmHeaders }` makes a new profile and answers
with its `profileId` and `version` 1.

**Join a profile that is there.** When `profiles` shows the same system, add `profileId`:

- without `replace` the profile keeps its text and its name; the offer only stands behind it. `name` may be
  empty. Do this when both texts are the same: the profile then stays when one of the two workspaces withdraws. With
  a different text the offer does not keep it.
- with `replace: true` the offer's text, signatures and `name` take the place of the old ones, and `version` goes up by
  one. The offers that stood behind it before keep the state `published`.

**When `publish` refuses.** `VALIDATION` lists where and a code:

| Code | Meaning |
| --- | --- |
| `header_not_confirmed`, `header_not_in_offer` | `confirmHeaders` is not exactly the list: read the offer again |
| `unknown_template`, `unknown_type`, `unknown_field` | there is no published template of that key, or its newest published version has no such type or field |
| `signatures_differ`, or any other code at a path that starts with `unfamiliar` or `body` | the offer itself is wrong: reject it |
| `required`, `too_long`, `invalid_character`, `email`, `url`, `phone` at `name` | choose another name (at most 80 characters; `monday.com` is written `monday`) |
| `profile_required`, `no_shared_signature` | `replace` without `profileId`; the profile and the offer share no table |

`CONFLICT` with `offer_not_open` means somebody else decided it or the workspace withdrew it, and
`profile_not_published` that the profile is retired or withdrawn.

**Reject.** `staff.intakeProfiles.reject { offerId, reason }` deletes the offer's text; the workspace can read the
reason. It cannot be undone. The four reasons:

- `not_a_known_system`: the table is a company's own list, not the export of a system others use;
- `looks_like_data`: a header is or may be somebody's data;
- `duplicate`: a published profile says the same already, and you do not let the offer join it;
- `wrong_mapping`: columns go to the wrong fields.

**Rename.** `staff.intakeProfiles.rename { profileId, name }` works in every state, also for a withdrawn
profile, because a workspace still sees the name beside its own offer.

**Retire.** `staff.intakeProfiles.retire { profileId }` takes a published profile off the shelf: no workspace gets
it any more. There is no way back for that profile, and its text stays in the table until its offer is withdrawn or the workspace that made it is deleted. Find
profiles with `staff.intakeProfiles.list { state }` and read one with `staff.intakeProfiles.get { profileId }`.

**When a workspace withdraws.** Its offer's text is gone at once, and staff have nothing to do. If the offer was
published, the profile is withdrawn too and its text deleted, unless a published offer of another workspace has the same
text. The other offers behind a withdrawn profile come back to the open list: judge and publish them again. Deleting
a workspace does the same for each offer it had published, and then removes all its offers. A restore of a workspace does not
bring an offer or a withdrawn text back, also not when a deleted workspace is put back from a backup.

**When the deletion of a workspace says `SHELF_BUSY`.** Another change of the shelf held its lock. While the
operation is `running` (`lifecycle.operations { tenantId }`, `errorCode` `SHELF_BUSY`, `progress.phase` `platform`) there is nothing to do: the
tick tries again after a minute, five times in all. When it is `failed` with `SHELF_BUSY` (also the alert `lifecycle_failed`), the subscriptions are cancelled and the
workspace's files and records are gone, and only its platform and sign-in rows are left, so it still stands in the list as closed. Do not
leave it at that: send `tenants.delete { tenantId, confirmSubdomain }` again. That makes a new operation, which finishes what is left. Its certificate counts the rows
and files that both operations removed; what each one did is in its `progress`. See "Delete a tenant".

Every publish, reject, rename and retire leaves a row in the staff audit. The audit does not keep the
confirmed headers.

## Reopen a locked period (track T15D)

A locked period refuses the posting of documents dated on or before the last closed day of a company and area. Reopening moves that day back. There is no screen yet (`autobuild/UI_DEFERRED.md`): call the procedures through the API, with `finance.periods` on for the workspace (it is in no plan).

1. Who: a member with the grant `customize`, in a workspace with the feature `finance.periods`.
2. Read the lock: `finance.periods.list` answers `legalEntityId`, `area`, `lockedThrough` and `version`.
3. Call `finance.periods.reopen` with `legalEntityId`, `area`, `through` (the last day of an earlier fiscal period), `expectedVersion` and a `reason` (up to 500 characters). A day that is not earlier than the lock is refused `not_earlier`; a stale version is `CONFLICT`; an area with no lock is `NOT_FOUND`.
4. What it lets happen: documents dated after `through` can be posted again, and dated rows written. Documents already posted stay as they are. A lock of the area `all` closes every area, so reopen it too if it covers the day.
5. Where it shows: the workspace's audit log, action `finance.period.reopen`, object `<company id>:<area>`, with the old and new day and reason.
6. To lock again: `finance.periods.lock` with the day to close through (the last day of a period that is over or ends today) and the current `expectedVersion`.

## Check typed tables after a release or a rollback (track T15D)

Run `pnpm exec tsx tools/documents/typed-check.mjs --target <target>` before and after a release that adds a typed table or changes the registry rule, and after a configuration rollback (a rollback does not check typed tables again). It lists each tenant whose published configuration the rule refuses; exit 0 means none.

## The public door's table grows, or a process stays closed (track TWS18)

The door of the public sites (`docs/ARCHITECTURE.md`, "The public door and safe pictures") keeps its counters and
used tickets in `platform.door_marks`. The job `door-clean` of the scheduled call deletes what is past its end.

**Alarm: the table is over 1 GB.** `select pg_total_relation_size('platform.door_marks')`, as `erp_migrator`. That is
some 6 million used tickets, 66 a second for 25 hours. Nothing in the door limits it, and nothing sends this alarm yet:
look when the database grows.

1. As `erp_migrator`, the table's owner (no other role may read it):
   `select length(key) = 36 as used_ticket, expires_at <= now() as expired, count(*) from platform.door_marks group by 1, 2`.
2. Many expired rows: the scheduled call does not run `door-clean`. See "When the scheduled job stops"; a failed run
   writes the line `door.clean_failed`.
3. Many rows that are not expired: a flood. Block its networks at the host's firewall, or lower `perAddress.max` of the
   endpoint in `DOOR_RULES` (`packages/server/src/sites/door/rules.ts`) and release. Taking `SITES_SIGNING_KEY` away
   closes every door (`door_closed`).
4. Never empty the table while the key stays: used tickets would open again. After a new `SITES_SIGNING_KEY` is live in
   every process the old tickets hold no more and the table may be emptied. Every count then starts again, those of the
   client app too, and a sending repeated after a lost answer can be noted twice.
5. The size does not fall after a clean; the room is used again.

**A process still answers `DoorUnavailable` after the database is back: start it again.** When a network swallowed
packets without closing the connections, both turns of the door stay taken until the kernel gives the connections up
(by Linux's defaults about a quarter of an hour, not measured), and that process lets no sending through until then.

## Large record types: prepare, confirm, cancel, retry (track TS10S)

A very large record type can be moved to a table of its own. Staff handle this through the admin
API (`recordTypeMoves.*`, `docs/ARCHITECTURE.md`, "Large record types: the staff side"); there is no
page yet. **A request is only recorded until the jobs of track TS10B are in place.** Afterwards it
starts within about 10 minutes (the refusal of an unknown or small type can take an hour). What the
rows do after a click, described below, is those jobs' work.

**Who.** `owner` and `support` can look (`recordTypeMoves.list`, `recordTypeMoves.settings`). Only
`owner` can change anything. A change without the permission is refused with 403.

**See what is flagged.** `recordTypeMoves.list`, with `states: ["flagged"]`, `["ready"]`,
`["failed"]` or a `tenantId`. It shows at most 50 rows a page (up to 200 with `limit`), last changed
first; pass `next` back as `cursor`. The list moves while you page it, because every report sets
`updatedAt`, so filter by state or workspace.

**Ask for and steer a move.** Each takes `{ tenantId, typeId }`.

- `recordTypeMoves.prepare`: asks for the move of one type. Allowed when the type has no row, or
  its row is `cancelled` or `reverted`. The table itself is made by the generated migrations, which
  run every hour.
- `recordTypeMoves.confirm`: in `ready`, switches the type. It does not wait for quiet hours.
- `recordTypeMoves.cancel`: stops a move that has not switched.
- `recordTypeMoves.retry`: tries a `failed` move again. The type has to be confirmed again when it
  is `ready`.

A wrong state answers `invalid_state` (also `confirm`, `cancel` or `retry` for a type with no row).

**What you see, and what to do.**

- *The row did not change after your click.* The job answers later. After a request the row also
  shows the old `lastError` and counts until the next report.
- *A cancel is waiting* (`cancelRequestedAt` set, state still one that allows a cancel). The cancel
  wins: a later confirm or retry does not undo it. Wait for `cancelled`, then `prepare` again.
- *You cancelled and the row ends `moved`.* The switch had already begun; a cancel cannot stop it.
- *`retryRequestedAt` is set on a row that is `failed` again.* It is only the time of the last
  click. Fix the cause and click `retry` again.
- *After `prepare` or `retry`, `confirmedAt` is empty.* The old confirmation no longer counts;
  confirm again when the row is `ready`. `prepare` also clears the old cancel and retry.
- *A row stays `requested` with no error.* The workspace is not in the split record layout yet
  (`recordStorage.tenant`, `records` is not `split`; see `pnpm db:storage status`). It waits until
  it is, or `cancel` it.
- *`NOT_FOUND`.* The workspace does not exist or is not active. All four requests are refused. A
  request made before it was closed stays, and is acted on if the workspace is opened again.
- *An error after about 3 seconds.* The row was held by a report, or the workspace was being
  changed. Nothing was changed: click again.
- *A 503 ("try again").* Look at the list first: the change may have been made (finding
  `TS10S-05-1` in `autobuild/FINDINGS.md`).

**`lastError` codes.**

| Code | What it means | What to do |
| --- | --- | --- |
| `value_not_castable` | A value of the record and field named does not fit its column; nothing was changed or dropped | Have that value corrected in the workspace, then `retry` |
| `check_failed` | The copy could not be made to match (full check, or a third abandoned switch) | `retry`; if it fails again, a developer has to look at the job's log |
| `index_failed` | An index build failed three times; the table works without the index | `docs/RUNBOOK.md`, "Generated tables of large record types", "An index request is `failed`" |
| `table_cap` | The database already holds the most generated tables allowed; the row stays `flagged` | Raise `maxTablesPerDatabase` with `recordTypeMoves.settingsSet` |
| `too_small` | A staff request for a type with fewer than 25,000 records | Nothing; `prepare` again when it has grown |
| `unknown_type` | The workspace has no such type | Check the type id and `prepare` again |

**The settings** (`recordTypeMoves.settings`, changed with `recordTypeMoves.settingsSet`, all four
values together).

| Setting | Default | Meaning |
| --- | --- | --- |
| `autoSwitch` | off | A `ready` type switches by itself in the quiet hours, without a confirm |
| `quietFrom`, `quietTo` | 2 and 5 | Hours in **UTC**, from the start hour up to, not including, the end hour, also across midnight. The same start and end mean **never switch**, not all day |
| `maxTablesPerDatabase` | 200 | Most generated tables per database (1 to 1000) |

For the number of generated tables use `pnpm db:typemoves status`. The `tablesInDatabase` that
`platform_api.record_type_moves_for` returns counts reported rows, refused requests included, not
tables.

## Revenue from Stripe (track TAB2)

What each company paid is kept in `platform.revenue_entries`: one row for each line of a paid invoice, and rows with the other sign for refunds and disputes. The amounts are **without tax** and in whole minor units of the invoice's currency. Only money that went through Stripe for a subscription counts: an invoice marked as paid outside Stripe, one paid by a credit, and invoices that are not of a subscription give no row. A row is written once and never changed.

**How rows get there.** The webhook stores them at once. The first invoice of a new company arrives before the company exists, so the daily reading stores it. The part `revenue` of the staff tick does that reading once a day (UTC): it goes over the payment events of Stripe of the last 3 days (30 days the first time, and further back than 3 days when an event is still open or the worker was away) and stores what is missing. When the webhook misses something, the figures are complete a day later.

**See that it ran.** As the migrator, on the platform database:

```sql
select updated_at, cursor from platform.job_cursors where name = 'fleet.revenue';
```

`day` is the day of the last pass and `done` says that it reached its end; a pass that ran out of time goes on with the next tick. The counts are those of that pass: `read` events gone over, `added` rows that are new, `givenUp` events given up, `cleared` rows the person was taken off (400 days after the payment), `signupsCleared` times of signups of deleted companies that are older than the 180 days the baseline of a test reads, and `gap` days nobody read, when no worker ran for more than 30 days: then run the command below from the first of those days. `open` lists, by event type and code, the times (seconds since 1970) of events that could not be stored yet; each pass tries them again. In the report of a tick (`detail` of the part) `open` is their number, and `stopped: budget` means that the time was up. `skipped: no_stripe` means that `STRIPE_SECRET_KEY` is not set in the staff process.

**The codes.** `unknown_company`: no company has the subscription yet (a signup under way, or a company that was deleted). `not_final`: a refund is still under way, or no money of a dispute has moved. A charge whose refunds were all cancelled answers `canceled` and is not kept open. Any other code is that of an error of Stripe or of the database.

**"Given up".** An error report `revenue: <event type> could not be stored for 30 days (<code>)` means that Stripe no longer has the event. With `unknown_company` or `not_final` there is usually nothing to do: the company never came to be, or no money moved. With another code, repair its cause (the key, the database), then run the command from a day before that time.

**Run the command for the past.** Events are gone after 30 days, so what was paid before this was built is read from Stripe's lists, once:

```sh
pnpm billing:revenue --from 2026-01-01
```

It needs the environment of the staff process: `PLATFORM_DATABASE_URL` and `TENANT_DATABASE_URL` of the admin role, and `STRIPE_SECRET_KEY`. (`--target dev` runs it against a local database.) `--from` is a day in UTC: invoices paid, and refunds made, on that day or later count; disputes are read from 120 days before it. An invoice made more than 90 days before the day is not found. It may be run again at any time and stores nothing twice; that is also the way to go on after it was stopped.

It prints one line: `read` (invoices, refunds and disputes gone over), `added` (rows that are new), `skipped` (nothing to store: no subscription, a company that is not known or was deleted, no money moved) and `failed`, a list of ids of Stripe (`in_…`, `re_…`, `du_…`) with a code. The exit code is 1 when `failed` is not empty or the command could not run (`error`: `bad_arguments`, `db_env_missing`, `stripe_key_missing`, or the code of the error). After a `failed`, run it again: `rate_limit` and connection errors pass by themselves. When the same id fails again, look the object up in the Stripe dashboard. The code `Error` on a refund or dispute can mean that its charge paid several invoices, which the product does not divide up.

**Deleting a company.** After its subscriptions are cancelled, and right before its platform and sign-in rows go (phase `platform` of the deletion, "Delete a tenant"), its paid invoices that have no rows yet are read once more, by staff's deletion and by the automatic one. Its rows then stay without the company's id, so what it paid still counts for the person who signed up. This reading has 10 seconds in all, over one or more ticks, and never stops a deletion. When it did not finish, an error report says `revenue: the last reading before a tenant was deleted did not finish (<code>), subscriptions left: <n>`; `out_of_time` means that Stripe was slow, `cut_off` that the process died twice during the reading. That report is sent once per code in 10 minutes; which deletions went without a whole reading is in the operations themselves (`lifecycle.operations`, `result.revenue`, also in the staff audit row `lifecycle.delete`):

```sql
select tenant_id, finished_at, result->'revenue' as revenue from platform.tenant_operations
 where kind = 'delete' and result->'revenue'->>'complete' = 'false' order by finished_at desc;
```

What was not stored then stays out of the figures: once the company is gone, neither the daily reading nor the command can tell whose money it was. Of the signups that go with the company only their times stay (`platform.deleted_signups`), so that who paid nothing still counts in the baseline of a test. The table holds no id, name or address; whoever has staff rights on the database could still join a row to the deletion's certificate and audit row through the transaction number the database keeps beside each row, so it is not anonymous in the strict sense. Rows older than 180 days are cleared, except the newest of them, which stays.

## Billed AI use beyond the allowance

A tenant with `ai.overage` = 1 and an `ai.tokens_month` allowance is not stopped at the allowance:
the use above it is reported to Stripe once an hour and billed (`docs/ARCHITECTURE.md`, "Billed AI
use (track T06D)"). Nothing is on until staff set the limit. There is no screen; call the staff API
procedures named here with a staff session.
Setting a limit needs `plans.write` (the owner role). The existing plan tab of a tenant in the staff
application also sets an override limit, with the key typed by hand.

An allowance of 0 allows none, with `ai.overage` too: the meter bills only above an allowance of at
least 1, so the use is refused.

**Before switching on** (in Stripe; `docs/HUMAN_TODO.md` item 5.3, the "from T06D" bullet):

1. The meter: event name `ai_tokens`, aggregation sum, customer key `stripe_customer_id`, value key
   `value`, active. One unit is one AI token. A meter set up in another way is not used.
2. The price: for each plan that will have `ai.overage`, a metered price on that meter, in the
   currency and with the interval (month or year) of the plan's seat price, with the lookup key
   `<plan key>.ai`. Price it per token (decimal unit amount) or per package of tokens.
3. The grace period: finalization of invoices with a metered price waits 72 hours.
4. Seats: see (j) below.

**Yearly plans.** The metered price has the interval of the plan's seat price; one with another
interval is refused, nothing is added to the subscription and nothing billed (`meter.wrong_interval`).

- So a yearly plan needs a yearly metered price. As Stripe describes it, use is invoiced at the end of
  the billing period: the customer gets the AI use of the whole year on the invoice of the renewal, up
  to 12 months after it was used. Until then it is not paid, and lost when the tenant is deleted (l).
  Is that not wanted, leave `ai.overage` off for the plan (0 or no value): with it on and no usable
  price the tenant is neither stopped nor billed, see (f).
- Invoicing the use monthly beside yearly seats is not supported. Stripe can do it (mixed intervals), but
  only with flexible billing mode, and the preview in the app would be wrong: in 11 of 12 months the
  next invoice holds the AI use only, and the app would show 0 at the end of the month in place of the
  yearly amount at the end of the year. Never make such a subscription by hand. It would need: the
  preview reckoned from the seat item's own period, flexible billing mode made sure of at Checkout, a
  cancellation date of its own (Stripe's "at period end" takes the earliest item), a change of plan
  that changes both items at once, and a stand-in that bills each item by its period.
- With both items by the year the preview was checked on the stand-in only, never against Stripe itself:
  take it as unproven until one was looked at in test mode (`docs/HUMAN_TODO.md` item 5.3).
- A customer with a metered item cannot change in the app between a monthly and a yearly plan
  (`metered_interval`), because the old metered item would stay behind. Staff do it in Stripe: in one
  update of the subscription give the seat item and the metered item their prices of the new plan. Do not
  remove the metered item: Stripe then drops its use that is not invoiced yet. The app takes the plan over
  from the seat item.

**Switch it on.**

1. For a plan: `plans.setLimit { key, limitKey: "ai.tokens_month", value }` (the allowance, a whole
   number above zero), then `plans.setLimit { key, limitKey: "ai.overage", value: 1 }`. Here `key` is
   the plan key. For one tenant: `overrides.setLimit { tenantId, key, value }` with the same two keys.
   Only the number 1 switches it on. A trial offer's limits are not read by the meter: use of a trial
   is never billed, see (g).
2. It can be done at any time: the use of the running month so far is free, it is not billed and takes
   nothing of the allowance. Only use after the change counts. The same holds when overage was
   switched off and comes back: the use in between is free.
3. To switch one tenant off, `overrides.setLimit` with `ai.overage` and `value: 0` (`null` returns it
   to the plan's value). What was used until then is still billed.

Billing does not wait for `LIMITS_ENFORCE`. A tenant with no current subscription, or whose newest one
has no Stripe customer or subscription id in `auth.subscription`, is not billed (and in `enforce` is
stopped at the allowance).

**What counts.** All AI use of the tenant, also that of workflows, the inbox and the reading of
knowledge files. Those never ask the quota: they are not stopped at the allowance, with or without
`ai.overage`, and beyond it they are billed, in `past_due` too, where the chat is refused. Questions
that staff ask in a support session count as the tenant's use.

**Allowance changed in mid-month.** The database notes the use of the tenant (for a plan's limit: of every
tenant on the plan) at the moment of the change, so it does not matter when the hourly pass runs.
Lowered, also by a plan change: only use made after it
is billed beyond the new allowance; use that was inside the old one is not, and what was already owed
stays owed (allowance 1,000, use 700, lowered to 100: nothing; at a use of 900: 200).
Raised: it counts at once, also for a pass that is under way; what was reported stays reported,
nothing is credited. Lowered and raised again (a plan changed and changed back): the use made inside
the old allowance fills the new one first, so nothing is given away and nothing billed that was inside
(allowance 1,000, use 1,000, to 100 and back to 1,000: a use of 1,100 owes 100). A past month is never worked out anew: it is billed by the allowance noted last.
Do not raise an allowance for a short time unless that is meant: a raise counts at once (T06D-O2). To move a tenant from an override to a plan of
the same size, change the plan first and remove the override after it. Changing a limit of a plan with
thousands of tenants takes seconds (about 2 s for 5,000).
The noting takes one lock for all tenants and keeps it until the transaction of the change ends
(T06DR03 review). So a change made by hand (`psql`) is committed at once: while such a transaction stays
open, every change of a plan, a limit, a trial or a subscription of a tenant that is billed beyond its
allowance waits for it, the Stripe webhook and the hourly pass included, and an app process with four
such calls waiting serves nothing else. A call that ended with `40P01` is done again.
After a failed webhook event compare the tenant's subscription, plan and overdue date with Stripe.

**Restricted tenants.** While a tenant's state is `restricted` (or anything but `active` or
`past_due`) nothing is sent, a pending total included. It is reported when the tenant is `active` or
`past_due` again, in that month or the next one; after that it is not billed. The same holds while a
tenant has no current subscription.

**Read what was reported.** `usage.daily { tenantId, from, to }` returns `meter`: `reported` per
month. Compare it with Stripe: the meter `ai_tokens`, filtered to the tenant's customer, the same
UTC month. The customer is
`select distinct stripe_customer_id from auth.subscription where reference_id = '<tenant id>';`
(platform database, staff role). The sum itself:

```
curl -G https://api.stripe.com/v1/billing/meters/<meter id>/event_summaries -u "$STRIPE_SECRET_KEY:" \
  -d customer=<cus_...> -d start_time=$(date -u -d 2027-01-01 +%s) -d end_time=$(date -u -d 2027-02-01 +%s)
```

The sum is `aggregated_value` of the entry in `data` (no entry: 0). When the first query answers more
than one customer, read each and add the sums: `reported` is per tenant, not per customer.

The meter id is in `GET /v1/billing/meters?status=active`. Stripe counts a little after it takes an
event, and while a total is pending Stripe may already hold it; wait an hour before calling a
difference real. `select platform_api.job_cursor_get('billing.meter');` shows when the last pass
began. If it is old, see "When the scheduled job stops".

**Log codes** (client project; a line carries at most the plan key, tenant id, month or error code):

| Code | Meaning | What to do |
| --- | --- | --- |
| `meter.no_price` | No active price `<plan key>.ai`; the tenants of that plan that need one are skipped | Create the price; the next pass adds the item and reports. See (e) and (f) |
| `meter.wrong_interval` | The metered price of the plan is not billed for the same interval as the tenant's seats; no item is added and nothing reported for the tenant | Create the price with the seats' interval and move the lookup key to it, see "Yearly plans". Only one tenant of the plan: compare its subscription in Stripe with the plan |
| `meter.wrong_meter` | The price with that lookup key is not metered, or on another meter | Create a metered price on `ai_tokens` and move the lookup key to it |
| `meter.no_meter` | No active meter `ai_tokens` that can be used; the pass ends, nothing is claimed, no tenant is billed | Create or reactivate the meter; after `meter.wrong_setup` see there |
| `meter.wrong_setup` | The active meter `ai_tokens` does not sum `value` per `stripe_customer_id`; it is not used (`meter.no_meter` follows) | Stripe cannot change it: deactivate it, create one as above and give each metered price a successor on it (move the lookup key) |
| `meter.wrong_customer` | The subscription at Stripe belongs to another customer than `auth.subscription` says; nothing is reported for the tenant | Check the row against Stripe and that the key is the right account and mode. A new change of the subscription at Stripe (`customer.subscription.updated`) rewrites the row |
| `meter.failed` | A Stripe request failed (`code`). Without a tenant id the meter could not be read and the pass is tried again within a minute; with one, the tenant is tried again in the next pass | `two_metered_items`: the subscription has two items of the meter, each billing all use; remove one in Stripe and check the invoices. `no_metered_item`: an item removed in Stripe within the minute it was added; nothing, unless it stays. `call_timeout`: Stripe did not answer in 4 s; nothing, unless it stays. `idempotency_key_in_use`: nothing, unless it stays. Otherwise check `STRIPE_SECRET_KEY` and Stripe's status |
| `meter.slow` | A slice of the job ended before it finished any tenant (the tenant id is where it stands); the next minute goes on there | Nothing when it is rare: the job gets on also with a slow Stripe. When it comes every minute for an hour, check Stripe's status and the time the cron call has left |
| `meter.unresolved` | A total has been pending for 23 hours and Stripe's sum is neither it nor `reported`, or part of `reported` went to another customer (`reported_customer` is not `pending_customer`), so the sum does not tell; the row is left as it is | See below. Until it is settled nothing more is reported for that tenant and month |

A database function that fails is reported by the cron route like any failed job.

**Settle `meter.unresolved`.** Read `reported`, `pending` and `pending_customer` of the row
(`select * from platform.meter_reports where tenant_id = '<tenant id>' and month = '<YYYY-MM-01>';`)
and the Stripe sum S of that customer for that month.

The points on S hold only for a tenant with one customer. With more than one (query above)
`reported` counts all of them, so the job never sends such a total again by itself, and an event of
`reported - S` would bill use twice. Then take T, the sum of all its customers for that month:

- T equals `pending`: the event arrived. Call `meter_reported` (form below) with `pending`.
- T equals `reported`: it did not arrive. Send one event of `pending - reported` for
  `pending_customer` by hand (form below); when T equals `pending`, call `meter_reported` with it.
- Anything else: find out why first.

With one customer:

- S equals `pending` or `reported`: do nothing; the next pass settles it. Only when
  `reported_customer` is empty although `reported` is above 0 (it was set by hand after a restore)
  does the pass leave it: then act as under T above.
- S is above `reported` but not `pending`: find out why first (an event sent by hand, two items, a
  second process of another environment on the same account). Then
  `select platform_api.meter_reported('<tenant id>', 'ai_tokens', '<YYYY-MM-01>', <S>);`. If S is
  below `pending`, the next pass sends the rest.
- S is below `reported`: Stripe rejected or cancelled an earlier event (see (c)). `meter_reported`
  never lowers, so it cannot help. To bill that use, send one meter event of `reported - S` for the
  customer by hand (`POST /v1/billing/meter_events`, `event_name=ai_tokens`, an identifier of your
  own, a `timestamp` inside that month); once S equals `reported` the job sends the pending total. To
  waive it, leave the row: that month's pending use is then not billed.
  Send a hand-made event once, and read S again before you ever repeat it. Its `timestamp` may be at
  most 35 days old and not in the future; for a period whose invoice is final it is on no invoice,
  see (a). Leaving the row waives more than the pending use: no later use of that month is billed
  either, and `meter.unresolved` is logged every hour until the month is no longer the previous one.

**What cannot be guaranteed.**

- (a) An event that arrives after Stripe finalised the invoice of its period is in Stripe's sum and
  on no invoice: set the grace period to 72 hours.
- (b) Use older than the previous month, when the job stood still for a whole month, is not billed.
- (c) Stripe checks events after taking them; one it later rejects counts as reported here
  (`v1.billing.meter.error_report_triggered` tells).
- (d) Settling a stale total relies on Stripe's summary showing an event within a day.
- (e) Use of a period that ended before the metered item existed, and with classic billing mode any
  use before the item was added or its price swapped, is on no invoice. The item is added at the
  first pass after overage is switched on, so this needs a tenant that passes its allowance within
  that hour, or a price made later.
- (f) A tenant with a subscription and `ai.overage` = 1 but no `<plan key>.ai` price, or one of another
  interval than its seats, is not stopped and not billed; `meter.no_price` or `meter.wrong_interval`
  says so every hour. Without a usable meter, or without Stripe, that holds for every tenant. Only the
  log tells (`meter.no_meter`, `meter.failed`): look at it after switching on.
- (g) Use of a trial is never billed and takes nothing of the plan's allowance; neither does the use
  between the end of the trial and the next pass (up to an hour).
- (h) Use is judged when it is stored, at the end of the request that made it: a request under way while
  the limits change counts as made after the change. A change counts from its own moment, also in the
  last minutes of a month and while cron stands still. A change made with the triggers switched off
  (`alter table ... disable trigger`, a restore of single tables) is seen only by the next pass: call
  `select platform_api.meter_open();` before and after it.
- (i) After a restore of the platform database `reported` and `pending` are older than what Stripe
  holds: before cron runs again, `reported` must be set from Stripe's sum (below), or use is lost or
  billed twice. A switch to the standby after a lost region and a database made from the nightly
  copy are such a restore too: the rows are as old as the standby's data-up-to time or the copy.
  From older rows the job sends an event under an identifier Stripe has already taken: for at least
  a day Stripe drops it, and the use it should have carried is lost; later Stripe may count it, and
  the use reported before is billed a second time.
- (j) Seats of a subscription with a metered item are changed in the app: Stripe's customer portal
  does not offer it. In the app that needs the feature `billing.self_service`, which no plan has by
  default; give it to the plans with `ai.overage` (`plans.setFeature`), or change the seats for the
  customer in the Stripe dashboard.
- (k) A tenant whose overage was just switched on is billed only for use after that moment; a new one
  from its first token. Free until the job's next pass, also beyond the allowance, stay: the first month of
  a tenant that had `ai.overage` before migration 0670, the use after a trial that ended by its date, and
  the first use of a month when the job ran not once in the month before. A raise
  counts at once, bounded by the highest allowance of the month (T06D-O2).
- (l) Use that is on no invoice yet when a tenant is deleted is dropped: the subscription ends at once
  and no last invoice is made, so nobody gets a charge after the deletion. To bill it, cancel the
  subscription through Stripe's API with `invoice_now=true` before you delete the tenant.
- (m) With a yearly plan the use is invoiced once a year, see "Yearly plans".
- (n) The app reads seats, plan and period from the one item that is not metered. Never add a second
  one (an add-on) in Stripe, and never remove the seat item: the seats would then be read from the
  wrong item, or as 1.

**After a restore of the platform database** (see "Restore a backup or a point in time").
The same steps after "Switch to the standby (lost region)" with `--disaster` and after "Come back
at another host from the nightly copy"; "the restored database" is then the standby that was opened
or the database made from the copy, and "the restore point" its data-up-to or `takenAt` time.

1. Cron stays off: disable the Cron Jobs of the client project in Vercel before the apps are pointed
   at the restored database, and do not call `/api/internal/cron` by hand.
   With `CRON_MODE=external` Vercel has no cron to disable: pause the external monitor that calls the
   route. Check after the redeploy that nothing calls it. Do step 4 only when cron has been off for
   an hour: Stripe counts an event a little after it takes it, and a sum read too early bills the
   missing part twice.
2. Set again any `ai.tokens_month` or `ai.overage` limit changed after the restore point. Then, on
   the restored database with the staff role: `select platform_api.meter_open();`
3. List the rows:
   `select tenant_id, month, reported, pending from platform.meter_reports where month >= date_trunc('month', now() at time zone 'utc') - interval '1 month' order by 1, 2;`
4. For every row of the running and the previous month read the customer's sum of that month at
   Stripe (above) and call
   `select platform_api.meter_reported(tenant_id, 'ai_tokens', month, sum);` with the row's values
   and that sum.
   For a tenant with more than one customer it is the sum of all of them. A sum at or below
   `reported` changes nothing, and that is right.
5. Switch cron on again.

Use recorded after the restore point is gone from `platform.usage_daily`, so such a tenant is billed
again only once its recorded use passes what Stripe already holds.

## Payments by a tenant's own customers (track TWS9)

The money is the tenant's: it goes to the tenant's own Stripe account and Stripe carries the losses. Nothing here was run against the real Stripe yet (`docs/HUMAN_TODO.md`, 12.TWS9-1).

**The event address** at Stripe is `https://app.<domain>/api/hooks/payments`, an endpoint for events of **connected accounts** (not the billing endpoint). Its signing secret is `STRIPE_CONNECT_WEBHOOK_SECRET`. Event types: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`, `refund.created`, `refund.updated`, `refund.failed`, `charge.dispute.created`, `charge.dispute.closed`, `account.updated`, `account.application.deauthorized`. The answers: 400 wrong signature; 404 the key or secret is missing; 500 nothing was stored and Stripe sends it again (log line `payments hook: <type> {ids}`).

**Alarms.** A log line `payments: <code> {"tenantId":...,"paymentId":...}` (account alarms: `tenant payments: <code>`, without ids) and, with `SENTRY_DSN`, an error report with the code. Look the payment up in the tenant's Stripe account: its id is in the metadata `erp_payment`.

| Code | Means | Do |
| --- | --- | --- |
| `session_mismatch` | Stripe shows a page for this payment that is not ours (another page, sum or name) | Nothing was changed. Compare in Stripe; somebody with access to the account may have made a page with our id |
| `session_refused` | Stripe will never make the page; the payer got a sentence and the way back | The customer orders again. If many: check the tenant's account, and that the platform's key may act on it |
| `amount_mismatch` | a paid page later shows another sum | Nothing was changed. Compare in Stripe |
| `payment_stuck` | no end is known after 14 days; the look job stops | See in Stripe what happened and tell the tenant. An event of it that was never worked off (Stripe lists failed deliveries; send it again) causes a look; one we have stored does nothing when repeated |
| `refund_stuck` | for 7 days nobody could find out whether a refund was made; it is tried once a day | Look for the refund in Stripe. Fix what stops the call (key, account, outage) |
| `refund_double` | Stripe has two live refunds for one of ours: money left twice | Tell the tenant; only the tenant and the payer can settle it |
| `refund_excess` | more was given back than came in | Tell the tenant; see the charge in Stripe |
| `account_revoked` | Stripe refuses our access to an account, without the event that says the tenant removed us | If it is many tenants, the platform's key is wrong. If one, the tenant disconnects and connects again |
| `account_taken` | Stripe gave an account id that another tenant holds | Do not change rows by hand. Stop and look: this should be impossible |
| `mail_not_configured` | the admins could not be told: the worker cannot send mail | Set `RESEND_API_KEY` and `EMAIL_FROM` in the worker, and tell the tenant yourself |
| `no_admin` | the tenant has no admin who can be told | Find a person of the tenant |

A key that Stripe does not know (mistyped, replaced or expired) raises **no** alarm: every payer without a page reads that the payment page cannot be reached (503), and looks and refunds are tried again later. The log says why: `/api/pay/:token: request <id>: ... payment provider: openCheckout: http_401`, and `payments look: ... http_401` in the worker. Set the right key in the client app and the worker.

**Notices to the tenant's admins** (in the notification centre with `notifications.inbox`, else by mail):

| Notice | Means | The tenant does |
| --- | --- | --- |
| `payments.differs` | money came that is not the agreed sum; nothing was delivered | gives it back (`payments.refund`, or in Stripe's dashboard), or accepts it (same currency only) once a module offers that; no screen exists yet |
| `payments.dispute` | the payer's bank asks the money back; the last day to answer is named | answers in Stripe's dashboard before that day |
| `payments.dispute_closed` | the bank decided | nothing; a lost one cannot be refunded here |
| `payments.refund_failed` | a refund did not reach the payer, or nobody can find out | looks in Stripe and pays the customer another way if needed |

**A payment hangs** (`started` or `waiting`). A look comes 31 minutes after the start, after the page ends, then daily for 14 days, and the daily run `payments.daily` queues overdue looks again. A payment nobody opened ends by itself after 65 minutes. `waiting` can take days (a method that pays later). In the tenant's database: `select state, look_at, looked_at, alarm_code, session_id from tenant.payments where tenant_id = '<tenant>' and id = '<payment>';`. If `look_at` is long past, see that the worker runs. An event we have not worked off, sent again from Stripe's dashboard, causes a look; one that was stored is ignored. Never set a state by hand.

**A refund hangs** (`asked`). It is tried every hour, after 7 days once a day, and holds its amount until it is known what became of it: `select state, error_code, updated_at from tenant.payment_refunds where tenant_id = '<tenant>' and payment_id = '<payment>';`. With `error_code` `account_closed` there is no further try: the tenant looks in Stripe.

**Switch off.**

- One tenant: set the override `payments.tenant` to off ("Turn a feature on or off for one customer").
- All tenants: override the tenants that have it, or remove `STRIPE_CONNECT_SECRET_KEY` from the client app and the worker. Removing the key also stops the event address (404) and every look. It does not stop new orders: `preparePayment` asks for the feature and the stored account, not for the key, so an order still begins, its payer reads that the payment cannot be made at the moment, and the payment ends unpaid after 65 minutes. To stop orders too, use the override.
- What happens to running payments. With the feature off: no new payment starts and a pay address that has no page yet shows a sentence; a page made before can still be paid, and events and looks work as before. Without the key: a page made before can still be paid at Stripe, but we do not hear of it until the key is back. A payment that is still open here (`started` or `waiting`) is then looked at within six hours, however old it is. For one that was paid before, a refund or dispute made meanwhile can be missed: Stripe sends a refused event again for some days only, and the daily run compares only payments of the last three days, payments refunded in the last 30 days and refunds under way. Anything older has to be checked in Stripe.
- Refunds then. `payments.refund` works while the feature is off, and while the workspace is read-only or shut for not paying us. Without the key, or when the tenant took the platform's access away (`account_closed`), give money back in Stripe's dashboard. In the first case the events bring those refunds here once the key is back, with the limits above.

**A tenant removed the platform at Stripe.** The account becomes `closed`; open payments end as `expired` a day later, at the next look. A refund is refused with `account_closed`; Stripe's dashboard is the way.

**A workspace that took payments is closed or deleted.** Closed, it goes on settling: events about its payments are worked off, open payments are looked at, and a refund that was asked for is sent; the admins are told by mail. Nothing has to be done before a closing, and a workspace opened again carries on as if it had never been closed. No new payment begins and no refund can be asked for while it is closed; the tenant gives money back in Stripe's dashboard, and the events bring it here.

**A deletion waits for refunds** (alert `deletion_refunds`, or `progress.waitingFor` is `refunds`). A deletion, automatic or of staff, does nothing while a refund of the workspace was asked for and nobody knows what became of it. It asks again every hour and goes on by itself; it never gives up, and after 30 days you are told. Nothing is lost by waiting. A refund cannot be settled or cancelled while the workspace's database is held closed by something else (a move): when refunds do not go on, look at the row of `hosting.tenants` as well ("A tenant that its database does not let go" above) and end that first.

1. In the staff application open the workspace, Overview, "Show open refunds". You need the permission "End refunds of closed workspaces", which only `owner` has. Each look leaves a row in the workspace's own log.
2. Without a code, or with `refund_stuck`: see that the worker runs and that Stripe answers; the refund is tried every hour, an old one once a day.
3. With `account_closed` it can never be settled here: Stripe no longer lets us see the account. Ask the customer to look in their Stripe dashboard whether the money went back.
4. "Cancel refund" ends one, with a reason, after a sign-in of at most 15 minutes. Stripe is asked first: a refund it has is recorded and not cancelled. When Stripe cannot be asked, the page says so; tick the box only after somebody looked in Stripe's dashboard. The same answer comes (`cannot_settle` in `fields`) when Stripe has the refund but an earlier deletion of the workspace had begun to remove its rows: then no job can record it any more. The money went back; tick the box to let the deletion go on, and write in the reason that Stripe made the refund. In such a workspace no job runs, the mail to its admins neither: tell the customer yourself, also when you cancel a refund that Stripe does not have. A cancelled refund sends no money any more: if the payer is still owed it, the customer pays them in another way.
5. The deletion goes on at its next hourly look, at the earliest 15 minutes after a cancel.
6. While the workspace's database takes no write, because it is being moved, nothing can be settled or cancelled and the deletion waits: that ends with the move. If no move is under way and people there still read `TENANT_MOVING`, the owner decides whether it is opened ("A deleted workspace put back"); after that it can be settled.

The staff application asks Stripe with `STRIPE_CONNECT_SECRET_KEY`: set it in the project `admin` too, or every cancel needs the box. A deletion that ends with `refundsUnsettled` in its result had to leave that many refunds unsettled, because an earlier deletion had already closed the database for good: look them up in Stripe by the audit log that was kept.

**`refunds_unreadable`**: the workspace's database gave no answer about its refunds; nothing was removed, the next run asks again. **`kept_rows_changed`**: rows that have to be kept changed three times while the deletion wrote them; nothing was removed. The rows are those of advertising money and the payments of invoices (`invoicing_payments`). Find out what still writes in the closed workspace, then delete it again.

This ends when the deletion of the workspace begins to remove rows, and stays ended when that deletion fails there. The deletion waits for refunds that are still open (next paragraph), so nothing has to be looked up before it, and an automatic deletion may meet a workspace with payments. What still holds for the automatic deletion is "Kept for its posted documents".

**`SITES_SIGNING_KEY` changed.** Addresses given out before go on working. Repeating an order made before the change answers `pay_key_missing` instead of its address. It matters for one hour, as long as the old address makes a page.

## Stop the assistant for everybody (track TAS8)

One mode for all tenants, in `platform.assistant_switch`.

The switch stops what asks it: `runAction`, and since track TAS1 the turns of the assistant, a press on a
proposal of a turn and `assistantFiles.add` (refused in `off` only). It does **not** stop the old AI chat
(`ai.ask`, `ai.converse` and the proposals of that chat). **In an emergency do both:** set the mode, and take `ai.chat`
away from each tenant concerned (`overrides.setFeature`, permission `plans.write`, within 30 seconds). Without `ai.chat`
the chat answers nothing and none of its proposals can be confirmed; the assistant of that tenant stops too, as it
needs the key.

| Mode | Effect | Use it |
| --- | --- | --- |
| `on` | as each user chose | normally |
| `ask_always` | every save is asked; no permit is requested and none saves. A press on a proposal still saves | unasked saves are wrong |
| `read_only` | turns read and answer; nothing is proposed, and a press on a turn's proposal is refused | the assistant changes things it should not |
| `off` | `assistant.send` is refused, a running turn stops before its next request, a press on a turn's proposal is refused | it must do nothing |

**Set it.** Staff call `assistantSwitch.set` with `mode` and a `reason` (3 to 500 characters); there
is no screen yet. It needs the staff permission `jobs.manage`, which of the seeded roles only the
owner holds. Send `expected` (the mode you saw) when you loosen it: another stored mode then answers
`CONFLICT` and nothing changes. Each call writes a staff audit row with the reason. It holds in every
process within 10 seconds.

**See it.** `assistantSwitch.get` gives the mode, reason, who and when.

**One tenant only:** take the feature key `assistant.core` away from the tenant (within 30 seconds). Its turns
stop, and a press on a proposal of a turn is refused at once, because the key is read again for it. The old chat
goes on here too.

**When the database cannot be read:** a process answers the last value it read for up to 5 minutes,
then `off`; a process that never read answers `off`. The failure is reported as `assistant-mode`, at
most once a minute. A missing row reads `off`.

**What the switch does not stop.** These AI features of the assistant's neighbourhood do not ask it, and each
has its own key:

| Feature | Key | Procedures |
| --- | --- | --- |
| Questions to the AI (the old chat) | `ai.chat` (`ai.converse` through `ai.history`, which needs it) | `ai.ask`, `ai.converse` |
| Confirming a proposal of the old chat | `ai.actions` (or `ai.chat` or `ai.history`: it needs all three) | `ai.actionConfirm` |
| Files already given (all but `add`) | `assistant.files` | `assistantFiles.*` |
| Screens made of blocks | `assistant.screens` | `screens.check` |

**What can still be confirmed after the stop.** In `off` and `read_only`:

- **a proposal of the old chat: yes**, each for 60 minutes after it was made. That holds for those open at the stop
  and for new ones, because the chat goes on proposing. Waiting an hour therefore stops nothing: take `ai.chat` away
  (or only `ai.actions`: the chat then still answers but proposes nothing; the tenant's assistant stops too);
- **a proposal of a turn of the assistant: no**, whatever its kind and whether its save had begun.
  `ai.actionConfirm` asks the mode and `assistant.core` for it (`refuseWhileStopped` in
  `packages/server/src/ai/actions.ts`). It is not thrown away: it can be dismissed, and when the mode is `on` or
  `ask_always` again within its 60 minutes it can be confirmed (one whose save had begun also later).

A save or a workflow that was started before the stop runs to its end. No other AI feature of the product (builder help, inbox replies, AI steps of workflows, the mapping of a file, ad texts and so on) asks
the switch.

**`assistant.autosave`** stays off outside the test tenant until a live report of TAS1 has KAS4, KAS11
and KAS16 at their targets.

## Is the reporting copy used?

Staff call `reporting.status` on the staff API (permission `jobs.read`; no screen yet). It answers one
entry per tenant database: `id`, `configured`, `usable`, `lagSeconds`, `asOf`, `reason`. `usable`
means reads go to the copy now. `asOf` is how far the copy's data reaches; it is `null` when the lag is
not known.

| `reason` | Meaning | What to do |
| --- | --- | --- |
| `null`, `usable` true | reads use the copy | nothing |
| `not_configured` | this process has no reporting URL for the database | nothing, if there is no copy; else set the variables below |
| `lag` | the copy is further behind than `REPORTING_MAX_LAG_SECONDS`, or behind with no replay time | look at the replica's health and replication delay at the provider |
| `error` | the copy cannot be reached or is slower than 2 s, or it is not proven to be this database as `erp_client` | check both URLs, as in "Reporting copy"; also the cause below |

While `usable` is false, exports still work: they read the database itself.

**The staff process tells what it sees itself.** In the admin project set, for each database:

- `REPORTING_TENANT_DATABASE_URL` and `CLIENT_TENANT_DATABASE_URL`;
- for a further tenant database both with `_<ID>`;
- `REPORTING_MAX_LAG_SECONDS`, where the client has it set. Each process judges the lag by its own
  value, so without it `usable` can be wrong.

A cause of `error`: without the client URL of that database the staff process compares the copy with
its own admin URL, and a healthy copy reads `error`.

From a shell, `pnpm db:reporting status` shows the same state ("Reporting copy").

**Keep `synchronous_commit` on at the primary** (added by track TS9C, finding TS9C-M3). It is
PostgreSQL's default. With it off, a commit returns before its record is in the log, and the copy can
count as caught up without it: "Data as of" can then be later than the data, by up to about 0.6 s.
`show synchronous_commit` on the primary tells the value.

**What reads the copy** (added by track TS9C). The older section "Reporting copy" says: "The CSV export
(`records.exportCsv`) only". Report exports (`reports.export`) read the copy too. Their files say "Data
as of". When the copy is slow or hangs, the export is made from the database itself after 5 of its 15
seconds. Only an export that needs more than the other 10 there ends as `report_too_large`. If people
report that while `usable` is true, look at the copy, or switch it off as in "Reporting copy"
(`docs/ARCHITECTURE.md`, "Report pages and exports on stored totals (track TS9C)").

**What is planned** (added by track TS9C). The older section "Stored totals: switching on, reading,
repairing (track TS9B)" says: "It plans totals only for figure and chart blocks on published pages,
over record types with 40,000 live records or more." `totals.plan` now plans for `report.table`,
`report.pivot`, `report.chart` and `report.compare` too. Report exports then answer from those totals,
and say "Figures as of".

## Switch an automation to the version of the code

Use this when an automation does something wrong and a version other than the code's is in use, or you cannot tell.
Where the list says "from the code" under "Version in use", it is as a rule the same text: the switch then repairs nothing, and the fault needs a deployment.

**Where.** The admin app, `/automations`; you need the permission `automations.manage` (role `owner`). The switch is "Use the version of the code":
- for every automation: on the card "All automations";
- for one automation: in its row, "Switches", then "For this automation";
- for one tenant: "For one tenant" (on the card, or in the row's menu), pick the tenant and the automation ("All automations" is every one of this tenant).

It asks before it is turned on. In the drawers, save.
(For one automation or one tenant a drawer opens: turn the switch, save, then answer the question.)

**What it does.** Every run it covers uses the version built into the build that runs it, from the next run on; a run already under way finishes with its version.
Stored versions and the version in use stay as they are, and nothing is recorded for these runs. It does not stop the automation. Switch it off to go back.
The other switch, "Nothing new is tried", does not change which version does the work today.

**How to see that it works.** For all or one automation the list shows "On the code's version", and the version page says that every run uses the version of the code.
A tenant's switch does not show in the list: open "For one tenant" again. "Last events" shows that a switch was changed. After the next run of
`knowledge.extract` the tenant's audit entry `knowledge.item.extract` reads `automation: 'knowledge.extract@0'`.

**When the admin app cannot be opened.** Nothing about the automations changes by that: runs go on with the version in use. A process that cannot read the state from the
platform database uses what it read in the last 5 minutes, else its own base, the code's version. There is no other switch: no variable and no command.

## Public links (track T20D)

A member shares one record by an address that anybody who has it can open, read-only, until a date
(`docs/ARCHITECTURE.md`, "Public links (track T20D)"). The member does this on Settings, "Public links"
(`/settings/portal/links`); the steps below name the API procedures, for staff and for support.

**Switch on for one tenant.** `overrides.setFeature` for `portal` first, then `portal.links` (staff, permission
`plans.write`). The portal itself must be switched on by the tenant (`portalSettings.set`, `enabled: true`).

**Limits.** `overrides.setLimit { tenantId, key, value }`; it takes effect within 30 s, `value: null` goes back.

| Key | Default | What it bounds |
| --- | --- | --- |
| `portal.links` | 1,000 | links neither expired nor revoked; refuses only while limits are enforced |
| `portal.linkMaxDays` | 90 | longest life of a new link; 0 allows no new link; older links keep their end |
| `rate.links` | 600 | link requests a minute from one client address |
| `rate.linksTenant` | 6,000 | link requests a minute for all links of the tenant |
| `rate.perLink` | 120 | requests a minute of one link |

The three `rate.*` limits and `portal.linkMaxDays` act also while limits only observe. 0 in a `rate.*` key refuses
every link request of the tenant; 0 in `portal.links` allows no new link while limits are enforced. The `rate.*`
limits count per process.

**A link must end now.** `portalLinks.revoke { id }`, by its creator or by a member with `manageMembers`
(the id is in `portalLinks.list`). It answers in every payment stage and with `portal` or `portal.links` off.
It cannot be undone. To stop all links of a tenant at once, switch the portal or `portal.links` off: that ends
none, and all open again when it is on. Prefer `portal.links` (it acts within 30 s): switching the portal off acts
at the next request, but also signs every portal user of the tenant out. While the feature is off, `list` answers `NOT_FOUND`, so note the ids
first if single links must be revoked.

**A customer says the link "has ended".** Ask the sharing member for `portalLinks.list` with
`includeEnded: true` and read `state` and `suspendedBy`.

| `state` / `suspendedBy` | Cause | What brings it back |
| --- | --- | --- |
| `expired` | its date passed | nothing; make a new link |
| `revoked` | revoked, its creator was removed from the workspace, or staff restored the workspace to a past moment | nothing; make a new link |
| `suspended` / `portal_off` | the portal is off or has no address | switch the portal on, set `PORTAL_DOMAIN` |
| `suspended` / `not_portal_role` | the role was deleted or is no portal role | publish the role again |
| `suspended` / `role_cannot_read` | the role no longer reads this record | restore the role's read rule |
| `suspended` / `exceeds_own_rights` | the creator's rights no longer cover the role | give the creator the rights back, or let another member make a new link |
| `suspended` / `unknown_page` | the page is gone, hidden from the role, or nothing of it is left for a link | publish the page again for the role |
| `suspended` / `page_has_no_record_param` | the page lost its `id` parameter | add the parameter again |
| `suspended` / `record_gone` | the record was deleted or the role's rule no longer admits it | restore the record or the rule |
| `active` | the address is incomplete or of another host, or a feature was switched off in the last 30 s | send the address again (it cannot be shown twice: make a new link), check the features |

When `portalLinks.list` itself answers `NOT_FOUND`, the feature `portal` or `portal.links` is off for the tenant and
no link opens: `overrides.setFeature` opens again those that neither ended nor have another cause above.

A shut workspace answers `TENANT_LOCKED`, a moving one `TENANT_MOVING` and a limit `RATE_LIMITED`; none of
these means the link ended.

## A person says "my conversation is gone" or "I cannot confirm" (track TUI16)

**The conversation.** Ask which sentence the chat shows.

| Sentence | Cause | Where to look |
| --- | --- | --- |
| "This conversation no longer exists. Start a new one." | the person deleted it, or it expired (`ai.conversationDays`, 90 days by default) | audit `ai.conversation_remove`, `ai.conversations_expire` (a count only) |
| "This conversation ended because your access changed. Start a new one." | the person's roles, units or field rights changed; it cannot be opened again | audit `ai.conversation_close`; `closed_at`, `closed_reason` in `tenant.ai_conversations` |
| "This answer uses records you may no longer read, so it is not shown." | a record the answer rests on was removed or is out of reach, or it rests on more than 200 | the person's rights; `docs/ARCHITECTURE.md`, section 28 |
| "This conversation is not kept: ..." | no `ai.history`, a preview or a support session: nothing was stored | the workspace's features |
| "This conversation is full. Start a new one." | it has 40 messages, the most one takes | nothing; the old one stays in the list |
| the chat is empty after a reload | it starts a new conversation; the kept one is in the list | nothing |

**Confirm.** The card says why. Every write of a proposal is in the audit log: `ai.action_start`, `ai.action_confirm`,
`ai.action_fail`, `ai.action_dismiss` (object `ai_proposal`). `tenant.ai_proposals` holds `state`, `decided_at` (Confirm
was pressed, or it is decided), `expires_at` and `result`, which for a failed one is `{ "code": ... }`. `expired` is never
stored: such a row says `proposed` with an `expires_at` that has passed.

| What the person sees | Meaning | What to do |
| --- | --- | --- |
| no Confirm, and "This proposal cannot be shown in full, so it cannot be confirmed here. ..." | a value or a name cannot be said: files, a unit, a record or person the person cannot read, an option that is gone, a field the person may not change, a workflow that was switched off or is another role's | make the change on the record |
| "The record could not be loaded." | the reading failed, so there is no Confirm yet | "Try again" on the card |
| "Show the whole text first. Then you can confirm." | a text of more than 300 characters was not opened | press "Show all" |
| "Expired. Ask again." | a proposal can be confirmed for one hour | ask again |
| "This record changed after the proposal was made." | somebody changed a proposed field while the card was open | ask again |
| "Failed." with a reason | the server refused the change and did not make it: the record changed, no right or the record is gone, not valid, the workflow runs of the month are used up | the code in `result`; ask again once the cause is gone |
| "A limit of this workspace is reached, so this cannot be done now." without "Failed." | no room for a new record (quota `records.count`); the proposal stays open for its hour | make room or raise the limit, then Confirm |
| "This workspace is locked.", "... is read-only until the payment is made. ..." | the state of the workspace; nothing was done, the proposal stays open for its hour | the workspace's billing state |
| "This proposal can no longer be confirmed or dismissed." | it was decided elsewhere (another tab), it failed before, or the chat went on in a preview, which keeps nothing | the audit actions above |
| "This answer uses records you may no longer read. Ask again." | a record the answer rests on was removed or is out of reach, or it rests on more than 200 | the person's rights; ask again |
| "Confirm was pressed and the result is not known." | `ai.action_start` without an end | "Confirm again" finds out, and does it once at most; where the card offers only "Check again", read the record and the audit log |
| "It is not known whether this was done." | no answer came, or the workspace was being moved | the card reads the conversation again by itself, and offers "Check again" when that fails. When Confirm is back, pressing it does the change once at most. After a reload open the conversation from the list |
| "Not confirmed. Nothing was changed." | the card cannot be shown in full, or the workspace has no `ai.actions` any more | the workspace's features; else make the change on the record |
| "This did not work. Try again." | the proposal itself was refused, as a rule because `ai.actions` was switched off a moment ago | the workspace's features |

## Inbox leads: an interrupted merge

Use this when two leads stay apart after a member accepted a suggestion, or a suggestion stays in state `merging`.

1. Read the row in `tenant.inbox_merge_suggestions` (of the tenant): `state` `merging`, `keep_lead_id`,
   `updated_at` and `merge_cursor`. `merge_cursor.step` is the next step to run: 1 checks, 2 identities, keys and
   bookings, 3 conversations, 4 the assessment row, 5 unread state, 6 the two lead records, 7 nothing points at
   the merged lead, 8 the suggestion is marked `merged`. It holds only step names, ids and command ids.
2. The sweeper (`inbox.sweep`) queues `job.inbox.leads.merge` again for a `merging` row not updated for 5 minutes,
   and the job resumes from the cursor; nothing is written twice.
3. A row that stays: no lead binding, or a stale one (bind again, `docs/HOWTO.md`, "Bind the assessment map"); an
   assessment write open on the merged lead (`tenant.inbox_lead_assessments.writing_seq`), which the sweep
   finishes first, in an account that is not open only after it opened; a rule of the workspace that refuses the
   mark of the merged lead (put the record or the rule right); or a failing job (`jobs.failures`).
4. A merge cannot be undone yet. Do not edit the rows by hand. A pair that must not merge is dismissed with
   `inbox.leads.suggestions.dismiss` while it is `open`.

## Inbox leads: an assessment that does not appear

1. Is `inbox.ai.leads` on for the tenant, the tenant active and its account open (`inbox.leads.assess` drops the
   events of an account that is not open), and is there a model on its route?
2. Is the lead binding there and not stale (`docs/HOWTO.md`, "Bind the assessment map")?
3. The daily AI limit of the plan (`limits.aiRequests`, "Inbox AI: the daily limit") and the month's AI tokens
   (`ai.tokens_month`): past either the model is not asked and the turn is `limit`.
4. Read the turn rows: `tenant.inbox_ai_turns` with `task` `inbox.leads` (`assessed`, `limit`, `failed`), and the
   row of the lead in `tenant.inbox_lead_assessments`: `requested_at`, `last_run_at`, `assessed_seq`, `error_code`
   and `writing_seq`. A set `writing_seq` not updated for 5 minutes is a run that died; the sweeper queues the job
   again and its run finishes the stored write. Without the feature, a model on the route or a fitting lead binding
   the sweeper drops the stored write instead (or confirms it when the record already has it); in an account that
   is not open the write stays until it opens.
5. No assessment is expected for a lead that is won, lost or merged, for a website visitor's words on the lead of
   the person whose address they typed, for an email that proved no sender on the lead of a verified person, or for
   a message marked `automated`. An assessment that changes nothing within an hour writes no new record version
   (the time is exact on the row). `inbox.leads.assessNow` asks for one.

## Invoices (track T15I)

**Hard rule: a workspace gets posting only when S5a of T15D and the retention of the payments (T15IS17b) are in `main` and released on every server.** Before that a deleted workspace would lose its posted invoices or their payments. What is built: `docs/ARCHITECTURE.md`, "Invoices (track T15I)". There is no screen yet (`autobuild/UI_DEFERRED.md`): call the procedures through the API.

### Switch it on

In this order:

1. Staff run `upgrades.plan` for the tenant and read what it says:
   - `duplicate_key` with `reserved_key`: a stored document holds a bare key (`product`, `country`, `vat_number`). Nothing can be applied. Rename the key to `x_...` in the stored document by hand (values hang on the field's id, none is lost), then plan again.
   - A workspace's own fields such as `x_country` or `x_vat_number` do not clash. They stay beside the new, empty ones, and their values are not copied. After the upgrade the admin fills the new fields, by import for many. The template's company forms list their fields one by one and do not show the new ones until TUI12 adds them. The new country field takes a two-letter code (`SE`).
   - An object the tenant changed as a whole (the company, a role; storage 1) is listed as `kept`: the new rules do not come in. After the upgrade an admin adds the country rule on the company and the rules on the new types on the role. Until then `admin` cannot make a product or an invoice.
2. With `ok: true` and no issues, staff run `upgrades.apply`. Pages and navigation do not change and every `invoicing.*` procedure is `NOT_FOUND`. The new types and company fields exist, and drafts can be made through `records.*`.
3. Staff switch on `money.entities` and `money.packs` (`overrides.setFeature`; a client server may take up to 30 seconds). The admin gives the company its country and its VAT number (`money.entities.update`; a further company: `money.entities.create`) and applies its pack (`money.packs.apply`).
4. Staff switch on `finance.tax`, `finance.periods` and `invoicing.core`. An invoice in another currency takes the company's rate of the day (feature `money.currencies`) or an `exchangeRate` sent with the posting.
5. An admin assigns the role `finance`. Of the template's roles only `admin` can post before that.

**Rollback.** `upgrades.rollback` is refused (`not_upgraded`) once anything was published after the upgrade: then staff switch `invoicing.core` off, which hides every invoicing procedure and keeps every document. A rollback before that loses nothing: the types and procedures go out of sight, every row stays, and the next upgrade shows the same documents, numbers and payments.

### A posting is refused `vat_check_unavailable`

Nothing was written. A check of the last 30 days was not there, VIES could not be asked now, and there is no `valid` check of the last 365 days for this company (or a newer one said `invalid`). Call `finance.vat.check` with the buyer's `vatNumber` and the company's `legalEntityId`:

| It answers | Cause | What to try |
| --- | --- | --- |
| `unavailable`, `source` `null` | `VIES_SOURCE` is `off` | set it (`docs/HUMAN_TODO.md`, item 5.T15V-1) |
| `unavailable`, and the call without `legalEntityId` answers `valid` or `invalid` with a `checkedAt` of this moment (an older one is a stored answer and says nothing about VIES now) | the company's own VAT number is not accepted by VIES | correct the company's VAT number (`money.entities.update`) |
| `unavailable` both ways | VIES or the member state gives no answer | wait and post again |
| the refusal `VALIDATION` with `too_many` | the day's `finance.vatChecksPerDay` calls (default 200) are used up | wait for midnight UTC, or raise the limit |

The posting is accepted once a check of the company's own request answers `valid`, or a `valid` one of the last 365 days counts. A `valid` check asked without `legalEntityId` does not count. When VIES answers `invalid`, the posting goes by that: a line that needs a valid number is then refused `vat_number_invalid`. Never change the buyer's VAT number or country to get a posting through, and never edit stored checks.

### A gap or a counter

A number is taken in the same change as the posting, so a refused posting uses none. To show that a company's series is whole, list its invoices and credit notes with `status` `posted` or `reversed` through `records.list` and sort by `number`: they share one series per company and financial year, and it has no hole up to the counter's next value (`money.numbering.list`, feature `money.numbering`). The series begins where `money.numbering.setNext` set it before the first document. After that `setNext` refuses a raise that would leave a gap (`gap_free`). A posting refused `number_taken` comes from a changed number pattern that prints numbers already used: raise the counter with `setNext` past the printed ones only.

### Totals of a draft do not follow

They are written by the job `invoicing.recalc`. Check that the worker runs and look for failed jobs ("Failed jobs"). `invoicing.documents.calculate` gives the figures at once, or the issues that stop them (a missing pack, a value a formula gives only when shown, more than 1,000 lines). A draft with such an issue has no stored figures. A change of a product starts no job: save the draft again.

### A payment was entered wrongly

A payment is never changed. Void it (`invoicing.payments.void`, with `id` and `reason`) and record it again. A locked period refuses the void and the new payment: reopen it first (`finance.periods.reopen`). `refund_exceeds` on a void means a refund counts against that money: void the refund first. After an answer that never came, look at `invoicing.payments.list` before recording again.

## The assistant

(Track TAS1. Not yet run against a real model; how it works is `docs/ARCHITECTURE.md`, "The assistant (track
TAS1)".)

**Costs run up.** Read the tokens in `usage.daily` of the staff API (table `platform.usage_daily`): the metric
`ai_tokens.assistant` for the turns and `ai_tokens.assistant.permit` for the permit requests; both are also in
`ai_tokens`. Per turn US$ 0.50 and 200,000 tokens, asked before each
request, so the last request can go a little over. Per day 200 turns a user (`assistant.user_day`) and
5,000 a workspace (`assistant.tenant_day`), refused in both modes of the limits; per month the tokens of
`ai.tokens_month`, which has no value unless a plan, an override or a trial offer sets it (a trial: 200,000 by default,
about five questions of the assistant) and is refused only where limits are
enforced (with `ai.overage` the use above it is billed instead). Change one with `overrides.setLimit` or `plans.setLimit`. Figures, calculated from
`packages/server/src/ai/prices.ts` (Opus 5.5: the assistant uses the model of `AI_MODEL`, which is to be
`claude-opus-5-5`; another model there, in `AI_FALLBACK_MODEL` or in `AI_TASK_OVERRIDES` has another price) and the token counts of `docs/design/part-46.md`, not measured: a
question of 3 steps about US$ 0.07, one that finds no cache (the first, or after 5 minutes' pause) about 0.045 more, a conversation of five about
0.40, a permit about 0.005; the model's own thinking may add half. At 10 questions on 21 days a user costs about
US$ 15 a month (up to 23 when every question stands alone), and about 8 million tokens of `ai_tokens` (about 38,000 a question, the part read from the cache
included).

**Stop or slow it down.** `assistantSwitch.set` with `off` ends the costs of the turns ("Stop the assistant for
everybody" above). `ask_always` is for wrong saves (nothing is saved unasked); of the costs it saves only the permit
requests. To slow one tenant down, lower its `assistant.user_day` or `assistant.tenant_day`. A process keeps the mode
for 5 seconds and waits at most 4 for a read, so both modes hold within 10 seconds. A running turn starts no request to
the model after that (all tenants), or after 30 seconds (one tenant whose `assistant.core` you take away); a request
under way ends by itself, within 25 seconds of the start of its call. Last measured (KAS10): last model request 4.91 s after `off` for all, 29.82 s
after the key was taken from one tenant. **`off` does not stop the old chat** (`ai.ask`, `ai.converse` and the
proposals of the chat, old and new): its stop is the key `ai.chat`.

**The provider is down.** `assistant.send` and `.continue` answer `AI_UNAVAILABLE` and the turn stays `working`
(a turn whose connection broke in its seventh and last call ends instead). The user goes on later. When the provider is only overloaded (429, 529, 503, 408, 409) the answer is `working`
with a wait; the browser waits up to 60 seconds in all and then cancels the turn. A turn left for 2 minutes is
ended by the user's next message, with what was saved told.

**Turns stuck in `working`.** The user can cancel. Otherwise the next message, the job of the turn (15 minutes
after its first proposal) or the daily job `assistant.turns.expire` ends it. Staff cannot read the table, by
design. A turn the job cannot end is logged as `assistant.turn_not_ended` with its id; it stays, and a save is
never deleted untold. Do not delete rows by hand.

**`assistant.autosave`** is switched on for nobody but the test tenant until a live report has KAS4, KAS11 and
KAS16 at their targets. KAS11 cannot reach its target with the closed forms of today, so this is its owner's
decision (`docs/HUMAN_TODO.md` 46.TAS1-2). The key goes to no account before track TAS1 is in `main`.

**Before limits are enforced** (`LIMITS_ENFORCE=1`), settle item 12.T06C-3: a thinking turn holds a place of the
requests in flight, so four turns at work keep a tenant's fifth request, also a cancel, waiting.


## A version went back (track TAB3)

A test tries a new version of something. The engine can put the winner into use and can bring the old one back by itself.
These alerts tell staff what happened. **Nothing has to be answered to stay safe.** The test is named by its id, a
tenant's test also by `tenantId` in the details. Look it up with `experiments.get` and `experiments.events`, and what was
put into use with `experiments.applies.list` (each with `tenantId` for a tenant's test; looking is recorded in the
tenant).

The seven alerts of this brake are named in the paragraph beside `experiment_figures_missing`, which has its own text.

- **A winner waits** (`experiment_waits`): the engine found a winner that only staff may put into use; the test goes on
  as before. Look at the figures (`experiments.report`), then `experiments.decide` with the challenger or `keep`, the
  `rev` you saw and a reason. Without an answer the test ends as declined after 30 days.
- **A winner is in use and watched** (`experiment_applied`): it is watched for 14 days and some still get the old version.
  For a test of the platform the alert stands only when the AI or a kind put it in. Do nothing, or take it back with `experiments.undo` and the id of the apply.
- **A winner was taken back** (`experiment_returned`): a limit refused it, it turned worse, or staff undid it; the old
  version is in use again. Read the events to see why. If it was a limit that is wrong, look at the list
  (`experiments.limits.get`, `experiments.limits.history`). The alert goes after 7 days.
- **A winner turned worse** (`experiment_worse`): staff put it into use, so it stays. Take it back with
  `experiments.undo` if you want the old one.
- **It could not be changed back or put into use** (`experiment_undo_blocked`): somebody changed the thing since, and
  that change stays. An undo refused this way answers `changed_since`. Look at what is in use now and set by hand what
  you want; the engine will not overwrite it. The alert goes after 7 days.
- **A limit refused the old version** (`experiment_none_allowed`, critical) means one of two things. Either nothing could
  be given out at all, or a watched winner stood in for the old version: people are served, but there is nothing to go
  back to. In both cases correct the list (`experiments.limits.save`, with the `rev` from `experiments.limits.get` and a
  reason), or change the thing itself so that it keeps the limit.
- **The watch is silent** (`experiment_watch_silent`, critical): no watch confirmed a test of the platform in time, so
  everybody has the old version. Check that the platform's tick runs (part `experiments`) and its error reports; a test
  that cannot get on can be ended with `experiments.stop`. A tenant's silent watch has no alert.

**Switch testing off.** `experiments.switch` with `scope` `all`, `kind:<key>` or `tenant:<id>`, `off: true` and a reason
(permission `experiments.manage`). Everybody then gets the old version (`a`), also of a test whose winner is watched; a
wanted return still happens; the days of a watch stand still. **Nothing can be started until it is on again**
(`off: false`).

## The first trial and the terms of a signup (track TOF1)

**Add the first trial offer.** Once per installation, after the migrations and after a staff owner exists ("Create the first staff owner, and recover staff access"). The command needs the platform database and a tenant database URL, both as `erp_admin`; without the third variable it stops with `ADMIN_TENANT_DATABASE_URL or TENANT_DATABASE_URL is not set`.

```sh
PLATFORM_DATABASE_URL='<erp_admin URL>' ADMIN_PLATFORM_DATABASE_URL='<erp_admin URL>' \
ADMIN_TENANT_DATABASE_URL='<erp_admin URL>' pnpm seed:platform --start-values
```

It runs the ordinary seed and the start offer in one transaction and prints:

- `seed:platform <n> features, plan standard, 2 staff roles`
- `seed:platform start values: trial of plan standard added`, or `... kept` when the plan `standard` already has a plan offer in any status, an ended one too. Running it again changes nothing.
- `seed:platform start values: plan limited added` and `... offer start-free of plan limited added as a draft`, or `... kept`: the plan stays as it is when there is one with that key, the offer when any offer has that code, in whatever status.

**The draft `start-free`.** It is the free version as a first proposal: no end, no card, 2 users, 500 records, contacts and tasks. A draft is given to nobody, neither by its code nor by its plan, until staff press "Publish" on `/trials` (`docs/HUMAN_TODO.md` 7.TOF1-2 says what belongs to it). Its plan `limited` is not public and has no price; whoever pays for such a company chooses a paid plan by themselves on `/billing`. If nobody wants a free version, the draft can stay or be ended; the command does not add it again while an offer has its code.

**It says that there is no staff owner** (`seed:platform: a staff owner is needed first, nothing was written: ...`, exit code 1): neither the offer nor the ordinary seed was written. Create the owner with `pnpm staff:owner` (on a new database run `pnpm seed:platform` without the option once before it), then run the command again. An owner who is banned does not count.

**Where staff change an offer.** The admin app, `/trials` (reading needs `tenants.read`, changing `plans.write`): change the values, or end the offer. An ended offer can only be read; for the same plan staff make a new one there, the command adds none. A change of what the offer gives (days, card, limits, what is left out) makes a new version for new visitors; a company that is on the offer keeps the version it took. An override does not change a company while it is on an offer ("Turn a feature on or off for one customer"). The days, limits and other values of the start offer are a first offer to test.

**A customer says that the signup answered that the terms have changed** (`terms_changed`). The price of the plan or the offer was no longer what the page had shown when the button was pressed: the plan got another price, the offer ended or was replaced, or another one now applies to them. Nothing was started and nothing was charged. The page has read the terms again and shows the new ones; the customer reads them and presses again. If it repeats, look at the plan's price at the payment service and at the offers of that plan on `/trials`.

## Trials, an offer's price and a company's price (track TOF3)

**Condition of the release.** The track's migrations are `4240` to `4249`, `6190`, `6191` and `6192` (`6192` on the tenant databases too; "Statements are not compiled"), run with `pnpm db:migrate` before the new servers (client, staff, worker) and before the new pages. No variable and no online step. `4240` to `4244` go out together with the server that holds places (`packages/server/src/billing/places.ts`), never without it, and no offer that needs a card and may be used a limited number of times should be open in the minutes between the migration and the new server. `6190` comes after `6009`, and the database of the step that built it without the step that names its refusals is never released: they go out only together. Name an offer after a plan only once the servers and the pages of this release are out. `6190` to `6199` belong to this track: no other file takes a number of them.

**A step back to servers from before this release.** The database stays as it is. Before the step:

- **Prices that were told and are still to come.** An older server puts none of them on a subscription and raises no alert about them. List them (reading only, platform database), and write to the company, or change the price on its subscription by hand at Stripe: without proration, and one with a day in `not_before` only shortly before the end of the first period that ends on or after that day. A price given to a company without a subscription is not in the list: it is shown and charged by an older server too.

  ```sql
  select p.tenant_id, t.name, p.stripe_subscription_id, l.stripe_price_id, l.amount_minor, l.currency, l."interval",
         p.told_at, p.not_before
    from platform.tenant_prices p
    join platform.tenants t on t.id = p.tenant_id
    join platform.plan_prices l on l.id = p.price_id
   where p.told_at is not null and p.applied_at is null and p.ended_at is null
     and p.stripe_subscription_id is not null
   order by p.told_at;
  ```
- **Offers after a plan.** An older server does not ask whether a late event is about a subscription the company left behind. Take the offers off the plans first ("What follows a cancellation", below), and look at the companies that are on one.
- **Offers with a price of their own.** Save no offer on the older staff pages: the new version they make has no price of its own and sells at the plan's price, which is what the customer is shown.
- **Deleting a workspace** that was given a price waits until the new staff server runs again.

### Read the figures

On `/trials` in the staff app: beside each offer who signed up, which companies there are and which pay, and "Used" with the places held; on the view "Running trials" every running trial with its last day, the nearest first, 50 a page, with a filter by offer and by card. Both need `tenants.read`. Through the API: `trials.running` (`offerFamily`, `cardRequired`, `cursor`) and `trials.offers.figures` (`families`, or nothing for all).

- **Signed up:** every signup begun with the offer, also one whose trial was refused.
- **Companies:** those that began on the offer or took it later. A company that went from one offer to another counts at both; a deleted one counts nowhere.
- **Paying:** those companies whose subscription is `active` or `past_due` now.
- An offer without an end has no running trials.

### How often an offer can be used

Set how often an offer may be used before you publish it: a payment page that is open already is counted only when it is paid, for at most 70 minutes.

**"The offer is gone" although fewer people have paid:** payment pages that are open hold places, each for at most 100 minutes. `/trials` in the admin app says it beside "Used": how many places are held by open payment pages, and how many paid signups wait for their workspace. Nothing stands there when there are none. Which signups they are, and until when, for no one outside the team:

```sql
select v.family, s.id, s.status, s.offer_held_until
  from platform.signups s join platform.trial_offers v on v.id = s.trial_offer_id
 where v.card_required and v.max_uses is not null
   and (s.status = 'paid' or (s.status = 'started' and s.offer_held_until > now()));
```

A row that is `paid` for more than a few minutes is a payment whose company could not be made: it keeps its place, and it needs the steps of "A customer paid and is still read-only" above. **"There are too many unfinished signups":** one person holds 3 unpaid places at most and one client address 10, and in 24 hours one person takes at most 6 places of one offer and one address 60 over all offers; who pays is not counted, nor is a try for which no payment page could be made. Who is refused keeps the payment page they have. All free themselves with time. The four numbers are functions of `4243`; another number is a new migration.

### Give an offer a price

**An offer with a price of its own.** On `/trials`, in the form of an offer, "Price": the plan's price in use, or one of the plan's finished prices; the sentence below says what whoever comes by the offer pays. The plan's page says how many offers name each price. Through the API: `trials.offers.save` with `priceId`, the id of a finished price of the plan (`plans.prices`), in use or not. Another price makes a new version: whoever was shown the earlier one keeps it. To change the price give another `priceId`, to go back to the plan's price give `null`; left out it stays. A refusal stands at `priceId`:

| Code | What to do |
| --- | --- |
| `unknown_price`, `other_plan`, `other_mode`, `not_ready` | take a finished price of this plan, made in this mode |
| `take_over_first` | the plan is still sold by its lookup key: take today's price over first (`plans.priceAdopt`) |
| `price_differs` | the price at Stripe is archived, gone or says something else: see `billing_price_differs` |
| `not_answered` | Stripe did not answer: try again |
| `payments_not_set_up` | this server has no `STRIPE_SECRET_KEY` |

**The price of a running offer is archived at Stripe.** Nobody can buy by this offer (`no_price`), the plan itself is sold as before, and the alert `billing_price_differs` names the plan. `/trials` says it under the offer's price and in its form. Activate the price again, give the offer another one, or end it. Its number of uses and its last day can be changed meanwhile. An ended offer is not opened again, and an earlier version not offered again (`trials.offers.reoffer`, the code stands at `id`), while its price cannot be sold.

### Give one company another price, and take it back

**Another price for one company.** On the billing tab of the customer, section "Price": what it pays and where that comes from, the open price with who gave it and why, and "Give another price" (also "Take back") with a reason and a question that says both amounts and from when. Once the mail is out, the billing user of a company with a subscription reads the new price and its day on `/billing`; not while the subscription is set to end, and not when `billing_price_refused` was raised for that price, also after that alert was closed by hand. A company without a subscription reads the price there as what it would pay. The same through the API: `tenants.price.get` with `tenantId` says which price of its plan the company holds and where it comes from (`heldBy`), the one given that is still open, the earlier ones, the prices that can be given (`choices`), and the day a mail sent now would name for a higher one (`higherFrom`). `tenants.price.give` with `tenantId`, `priceId`, `reason` and `expectedVersion` (the `version` just read) gives another one; every call is in the staff's log with the reason and both prices. Giving needs `billing.override` and `plans.write`, so `support` reads and may not give.

- A company **without a subscription** is shown the new price at once and pays it when it buys.
- A company **with a subscription** is charged nothing else for the period that runs. The sweep tells it by mail first, mostly within 10 minutes, and then changes its subscription: a price that is not higher right after that, for the next bill; a higher one for the first period that begins on or after `notBefore`, which is at least 14 days after the mail. The day in the mail is the one that counts: **tell no customer an earlier one.** `toldAt` says when the mail went out, `appliedAt` that the price is on the subscription. The person responsible for payment gets the mail, else the administrators; it names no reason.
- A company without a subscription gets the mail too: the price counts from the day it buys.
- **What a user costs that is added in the last 48 hours of a period** follows a higher price already, for the rest of that period; the preview says the amount before anybody confirms.
- **Take it back:** give the price the company holds (`priceId` is `held.id`, and null when that is null: a price at Stripe that is not on our list). The open one ends as `taken_back`, also when the price held is archived at Stripe. A company that was told of it gets one more mail that says what holds.
- **When the company changes its plan,** the open one ends by itself (`plan_changed`), also when staff change the plan, and does not come back with the old plan. Give one of the new plan if it was promised.
- A refusal stands at `priceId` with the codes of the table above, and `other_currency`, `other_interval` (the subscription has another one; the company changes that itself by changing its plan), `same_price` (it holds this price and none is open). `stale`: somebody changed something since; read again.

### The two alerts about a price you gave

`billing_price_untold` (the company could not be told: `nobody`, `mail_failed`) and `billing_price_refused` (the price is not on the subscription: `billed_before`, `free_now`, `other_terms`, `other_plan`, `price_moved`, `other_mode`, `taken_back_late`, or Stripe's own code). What a person does for each stands under "`billing_price_untold` and `billing_price_refused`" above; the query of the open payment alerts there lists them with it.

### What follows a cancellation

**Set it.** It belongs to a plan and is empty for every plan. It names an offer without an end that needs no card (make and publish it on `/trials`). Through the staff API, `plans.save` with the plan as `plans.get` answers it and `nextFamily`, the `family` of that offer (`trials.offers.list`); it needs `plans.write`. Refused at `nextFamily`: `unknown_offer`, `offer_not_offered` (a draft, ended or run out, or its own plan is retired), `offer_has_end`, `offer_needs_card`. The plan also needs the feature `billing.offers` (`/plans/<key>`), else no company sees the offer. On the page of a plan (`/plans/<key>`) the form has the field "After a cancellation"; the page then says what follows, and when the offer that is named cannot be taken any more or the plan lacks the feature.

**What a company sees.** Once its last paid day is over, and until the deletion of its data has begun, its billing user can go on with the offer (`billing.takeOffer`); nobody is moved onto it. Whoever ends the subscription reads of it before they confirm, as things stand then. While the company is cancelled and still open, `/billing` names the offer and the day it can be taken from, without a button. The mails before and at the end name it. On the customer's billing tab staff read which offer it is on and since when. Buying a plan again ends it for good.

**Switch it off.** `plans.save` with `nextFamily: null` for one plan; ending the offer stops all plans that name it; taking `billing.offers` away stops one company. A company that went on with the offer before keeps it. A plan goes on naming an offer that staff ended, and nothing is offered then.

### A company on the offer writes "we were deleted"

The automatic deletion never takes a company that is on the offer after its plan, with a debt neither. Look first whether the workspace is there (reading only, platform database):

```sql
select t.id, t.status, t.plan_key, platform.offer_after_plan(t.id) as on_the_offer, b.offer_taken_at,
       b.past_due_since
  from platform.tenants t left join platform.tenant_billing b on b.tenant_id = t.id
 where t.subdomain = 'the-subdomain';
```

- **A row with `on_the_offer` true:** nothing was deleted. With the status `closed` staff closed the workspace, and that counts first ("Open a closed tenant again"). With a debt (`past_due_since`) it can be read-only or shut until that is paid. Else it is open: records of kinds the offer does not include can be read, exported and deleted, not added or changed. Ask what is missing and look whether they are signed in at the right address.
- **A row with `on_the_offer` false:** they are not on the offer: they never took it, or a subscription that ran again ended it. The rules of the end count for them ("A workspace whose subscription ended").
- **No row:** the workspace is gone, and this cannot be undone. Who asked for it: `select at, action, target from platform.staff_audit where action = 'tenants.delete' and detail -> 'input' ->> 'confirmSubdomain' = 'the-subdomain';`, and "Automatic deletion of closed tenants, and how to hold it". A company whose deletion had begun could not take the offer any more (`deletion_started`). Do not promise data back: tell the owner.

## The key `intake.core` (imports)

`intake.core` is off and in no plan. It opens the import up to and including the load and its report; the load also needs `records.csv`. There is no screen yet, so an import runs through the API only.

**Undo is not part of it.** No `intake.undo` procedure exists, so nobody can reach an undo; a test (`packages/server/test/intake/undo-key.test.ts`) holds that it never opens under `intake.core`. When undo arrives it has a feature key of its own, off. **Do not switch that key on for anybody** until the step in `autobuild/handoff/TIMPS2/S11-undo-over-a-real-load.md` has run, green and reviewed, with both tracks in `main`.

**Switching imports off.** Without `records.csv` a running load ends `imports_off`; what it wrote stays, and a later import makes the rest.

## The website of a company that does not pay (track TWS1)

What happens to a company's websites when it does not pay is a setting of staff, `unpaid.website` of the module `sites`. The company neither sees nor changes it.

| Value | Access restricted (from day 14) | Access shut (from day 30) |
| --- | --- | --- |
| `until_shut` (without a choice) | online; takes no new orders or bookings | offline |
| `keep` | the same | online, to be looked at only: whatever is sent is refused, forms too; a withdrawal and a cancelling go on |
| `until_restricted` | offline | offline |

The days are those of the company's billing policy. Offline is the plain 404 for every address of the site. A company that is closed (by staff, or at the end of a trial nobody paid) or deleted, one that cancelled and whose paid time is over, a paused or stopped site and a switch or feature that is off win over every value. A change shows within 90 seconds.

**Set it.** In the admin app, `/setting-presets` (right `plans.write`), under the module `sites`: "Website of a company that does not pay", "Set".

- **For every company of a plan:** choose the plan's preset there. For all companies set it for each plan: there is no wider value. "Remove" takes it back.
- **For one company:** give it a named preset.
  1. See which preset it has now: `/tenants/<id>?tab=plan`, "Preset". A company has one named preset at most: if it has one, set the value there, and mind who else has it.
  2. Else open the plan's preset on `/setting-presets`, note its values, and set each in the new one too ("New named preset"). **A named preset takes the place of the plan's whole preset**, so what is not copied falls back to the default, and what the plan's preset gets later does not reach this company.
  3. Set the website's value in the new preset the same way.
  4. `/tenants/<id>?tab=plan`, "Preset", "Change preset". Choosing the plan's preset there takes it back.
- **The name of a named preset** (lower-case letters, digits, `_`, `-`, at most 40) stands in the company's own export (`tenant_overrides.setting_preset`). Give it one that says nothing about payment.

The staff audit says who set which setting in which preset, not the value.

**How long `keep` holds.** A failed payment never closes a company. So a site that is kept stays online until staff close the company, change the setting or stop the site, or until the company cancels and its paid time is over (`platform_api.workspace_end`, `cancelled`). A subscription that ended because nobody paid is no cancellation.

**A log line `settings.module.invalid_value`** with the module `sites`: the stored value is none of the three, and `until_shut` applies. Set it again.

## Switching websites off (track TWS1)

A website that is off is the plain 404 on every address; nothing is deleted. The times are the longest any recorded reading of KWS6 saw, rounded up (`docs/KPI_LOG.md`; measured behind a stand-in of the hosting network), all under the 90 seconds allowed.

| What | How | Seen for at most | Undo |
| --- | --- | --- | --- |
| **All websites** of all companies | admin app: **Websites**, "Switch all websites off" (right `sites.switch`); if the admin app is away, the row of `platform.site_switch` (below) | 67 s | "Switch all websites on" |
| **All websites of one company** | admin app: the company, tab **Plan**, "Features", `sites.core`, "Switch off" (right `plans.write`); note first what stands under "Source" | 78 s | as it was before: "Switch on" where "Source" said "Override on", "Use the plan" where it said "Plan" |
| **One website**, by its company | the API `sites.pause` (right `customize`; no screen yet); `sites.resume` brings it back | 68 s | `sites.resume` |
| **One website**, by staff | admin app: **Websites**, the website, "Stop the website" (right `sites.manage`) | 68 s | "End the stop": the website is paused then, and the company puts it online itself |
| A company that does not pay or has cancelled | happens by itself ("The website of a company that does not pay" above) | 80 s | payment |

**All websites, when the admin app is away.** With the platform database address of the **admin** project:

```
psql "$PLATFORM_DATABASE_URL" -c 'update platform.site_switch set "on" = false, changed_at = now() where id = 1'
```

Set `"on" = true` to bring them back. This statement leaves no line in the staff audit, as the button does: note who did it and why.

**When a company's database gives no answer,** pause and staff stop cannot be read, and the hosting network goes on showing the page it holds for up to about 11 minutes. The switch and `sites.core` stand in the platform's data and do not depend on that database: use these if it must be gone for sure. A visitor's browser keeps style sheets and pictures it has already loaded.

## Give a held website address to another company (track TWS1)

The free address of a website (`<label>.<SITES_DOMAIN>`) stays held for the company that had it, without an end and also after its deletion. Another company that wants the same label gets the next ending (`-2`). Staff can free one by hand.

**When:** the company that had it was deleted or has agreed in writing, no website stands at the address, and the other company has a good reason for exactly this label (it took over the business, say). **When not:** while the address is connected; when people may still look for the former company there (its address is printed or linked, or it took data by forms); for a company that only likes the label better. For a domain of a customer's own never: whoever has that domain proves it with the TXT record the screen shows.

1. In a clone with `pnpm install` done, set the key of the notes: the value of `HOSTNAME_HASH_KEY` of the client project, or, where that is empty there, of `AUTH_SECRET`. With another key the hash is another one and step 3 finds no row. Then the name, in lower case, and its hash:

   ```
   read -rs HOSTNAME_HASH_KEY && export HOSTNAME_HASH_KEY
   NAME=<label>.<SITES_DOMAIN>
   HASH=$(node --import tsx --input-type=module -e "const { hostnameHash } = await import('./packages/server/src/domain-proof.ts'); console.log(hostnameHash(process.argv[1]))" "$NAME")
   ```
2. Only `erp_migrator` may read and delete the notes; the roles of the product may not. Set `MIGRATOR_PLATFORM_DATABASE_URL` to its direct address.
3. Look who holds it. An empty `tenant_id`: that company was deleted. One row is expected; none: the label is not held, or the key is another one.

   ```
   psql "$MIGRATOR_PLATFORM_DATABASE_URL" -c "select h.tenant_id, t.name, t.status, h.held_at from platform.hostname_holds h left join platform.tenants t on t.id = h.tenant_id where h.name_hash = '$HASH'"
   ```
4. Free it. `DELETE 1` is right; `DELETE 0` with a row in step 3 means that a website still has the address: stop.

   ```
   psql "$MIGRATOR_PLATFORM_DATABASE_URL" -c "delete from platform.hostname_holds h where h.name_hash = '$HASH' and not exists (select from platform.site_domains d where d.hostname = '$NAME') returning h.tenant_id, h.held_at"
   ```
5. Have the other company make its website now, with the label as its name: an address is chosen when a website is made, and one that exists keeps the address it has. Until then anybody may take the label. From then on it is held for that company.
6. This leaves no line in the staff audit: note who did it, when, for whom and why. Then `unset HOSTNAME_HASH_KEY`.

## The website server answers 503 (track TWS1)

Ask `https://<any website address>/api/health`. `200` with `"ok":true` is healthy; `503` names what is wrong in `problems`. A page answers 503 for the first three words below and for an unsafe database role; the other words make only the health answer 503.

| In `problems` | Meaning | Do |
| --- | --- | --- |
| `sites_domain_missing` | `SITES_DOMAIN` is not set in the project `site` | set it (`docs/HUMAN_TODO.md` 12.TWS1-1) |
| `sites_domain_invalid` | it is no hostname, or, in production, not a domain apart from the app's, the workspaces' and the portals' | correct it |
| `app_region_invalid` | `APP_REGION` is no region with a deployment of its own | `eu`, empty or `na` |
| `database_keys_missing` | a deployment of another region than `eu` without `DATABASE_SECRET_KEYS`, or with keys that cannot be read | set the same keys as the client project of that region |
| `foreign_key` | one or more secrets or database addresses that must not be in this project. The answer is public, so the names are in the log of the project only, one line each, once after a process starts: `site app: <NAME> does not belong here` | remove each variable, then change the secret where it belongs, for this project could read it |
| `database` | the database gives no answer, or the role is unsafe | look in the log for `unsafe database role (<reason>)`: `superuser`, `bypassrls`, `owns-tenant-table` or `platform-privilege` means the address is not the one of `erp_client` (pages are served again at most about a minute after the role is right). A line `db.role_unsafe {"id":…}` beside it names a database of the registry. Once that one was found unsafe the 503 stays, also while the database gives no answer, until it was seen safe or is out of service: repair its role, or, when no tenant is on it, `pnpm db:databases set --id <id> --state disabled` (refused while tenants are on it). If its address or role was wrong and you store another credential (`pnpm db:databases set-credential`), a process may use the one before for up to 5 minutes more. Without any such line look at the database's own status at the hosting provider |

Besides `problems` the answer carries `door` (`door_closed`: `SITES_SIGNING_KEY` is missing or shorter than 32 characters, so every public form refuses; pages are served) and `assets.missing` (the script or a font is not in the build: build again).

**A single page answers 503 while health is fine:** with `Retry-After`, the company had no free database connection or its database is being moved; with `X-Request-Id`, the database did not answer. Nothing keeps such an answer, and the network shows the page it had.

**A website is a 404 and should not be:** that is every "off" at once. Look in this order: the switch above; `sites.core` (and `sites.domains` for an own domain); whether the company is closed, behind with payment or cancelled; whether the site is paused, stopped or was never approved.

## Change the price of a plan (track TOF2)

A price is a line of our own. Its amount never changes, no line is removed, and who holds a price keeps it:
a company that pays keeps the price on its subscription, also when it adds a user; one that began its trial
keeps the price its signup was shown. Everybody else gets the price in use: new customers, a company that changes
to this plan or comes back after its subscription ended, and a workspace that staff made after the takeover and
that has not paid yet. Another price for one company is given by
itself ("Another price for one company", above).

**Before the first change of a plan**
- The release that carries TOF2 is out, with migration `4220` run before the code. Nobody puts a second
  price in use before that, and once one is in use nobody goes back to a release before TOF2: that code knows
  no line, so it would sell at the price by lookup key again, also to somebody who was shown another one.
- A restricted Stripe key needs write for Products and Prices on the staff app (`docs/HUMAN_TODO.md` 1.TUI08-8).
- The staff app and the client app need `STRIPE_SECRET_KEY` of the same mode and the same Stripe account. A
  line made under a test key does not exist under a live key, and the other way round.
- Set today's price's tax behaviour at Stripe (Products, the price: "tax is added" is `exclusive`). A price
  whose tax nobody set cannot be taken over.
- **Take over today's price first**: staff app, `/plans/<key>`, section "Prices", "Take over this price".
  It stores the price the plan is sold at by its lookup key as it is. Nobody pays anything else by that; who
  began a trial at it keeps it. Without this step "Put in use" answers that today's price has to be taken
  over (`take_over_first`), because otherwise nothing would record what those before were shown. Do it once
  per plan, in test mode and again in live mode.

**Change it**
1. "Make a price": currency, amount per user, per month or year, whether tax is added. It is made at
   Stripe as a new price of the plan's product, and it is **not in use**: nobody sees it. A draft stops no
   sale. A price that says "Not finished" was cut short: "Finish" goes on with it.
2. Look at the line: amount, currency, interval, tax, and "Matches" under "At Stripe".
3. "Put in use". Read the question: the old amount, the new one, how many companies keep their price, and
   who gets the new one. A plan is sold in one currency and per month before per year, so a price of another
   currency or a yearly one beside a monthly one may reach nobody; the question says so.
4. **Stop** a price with "Stop". With no line in use the plan cannot be bought. It never goes back to the
   price by lookup key. Companies that have a price keep it.
5. **Go back to the old price**: "Put in use" on its line, which says "Stopped". Companies that got the new
   price in between keep the new one.

**What the refusals mean.** None of them put a price in use or took one out. After "Make a price" a line can stay
behind as "Not finished" (`price_differs`, `not_answered`, `stripe_refused`).

| The page says (code) | What it means, what to do |
| --- | --- |
| `stale` | The plan or its prices changed meanwhile. Look at the list and do it again |
| `take_over_first` | Today's price has to be taken over first |
| `seen_differs` | Today's price at Stripe is another one than the page showed. Look again |
| `taken_over` | Somebody put a price in use already |
| `no_price` | There is no price at Stripe under the plan's key that can be taken over |
| `tax_unspecified` | Set the tax behaviour at Stripe first |
| `price_differs` | Stripe's price is not what the line says, or a line cannot say it (by use, second currency, parts of the smallest unit) |
| `price_exists` | These values or this Stripe price are on a line already. Close the form and look |
| `not_answered` | Stripe did not answer. Try again |
| `stripe_refused` | Stripe will not take this price. Make another one |
| `not_ready` | The price is not finished: "Finish" |
| `other_mode` | A line of the other mode can only be read |
| `payments_not_set_up` | The server has no payment key |
| `currency_not_supported` | Stripe cannot charge that amount in that currency |

A price of nothing at Stripe cannot be taken over, and no other price can be put in use before it is
archived at Stripe. A line Stripe refuses for good stays "Not finished"; no line is removed.
A new price is sold by the one active row of `platform.sellers`. With none or two active, making and taking over
fail without a code, and the server's log says `prices: there is not exactly one active seller`.

**A customer** can see `terms_changed` at signup (the price changed between the page and the button; the page
shows the new one) and `amount_changed` at a change of plan (the same). A payment page is refused
(`no_price`) when the price at Stripe is not what the line says: staff get the alert
`billing_price_differs` ("`billing_price_differs`: a plan is not sold" above).

**What a customer on the old price is told** on `/billing`: "You keep this price. New customers pay another
one." When they choose another plan: "The price you have kept so far ends when you change to this plan." A
plan they leave and come back to costs the price of then. Their portal at Stripe offers no change of price or
plan: that goes through `/billing`.

**Never tried against Stripe itself** (the build used the stand-in only): that an idempotency key used again,
or forgotten after a day, behaves as the stand-in does (a first request that Stripe answered with a failure of
its own can be repeated as that failure until the key is forgotten); when a new price shows up in a list;
which currencies are refused, and with which error; that a change of users on an archived price is accepted;
that `currency_options` is answered when asked for. Try these in test mode before the first live change.

**Before a plan is sold by the year or in a second currency**: `salePrice` takes the plan's sale currency and
the month before the year, whatever a company pays now. And `plans.sale_currency` is one value for both modes: a
price put in use in test mode can change which of several live currencies is sold. That has to be settled first.

## Website visitors: switching off, marking own domains, forgetting a person (track TWS3)

The consent question and the visits of a company's websites are behind the feature `sites.tracking` (it needs `sites.core`; it is off until staff grant it, after `docs/HUMAN_TODO.md` 12.TWS3-1 and not before TWS3-F6 in `autobuild/FINDINGS.md` is settled: until then *Forget a visitor* finds nobody, and the page does not say what the person can do instead). How it works: `docs/ARCHITECTURE.md`, "Consent and visits (track TWS3)".

**Switch it off for one company.** Admin app: the company, tab **Plan**, "Features", `sites.tracking`, "Switch off" (right `plans.write`). Note first what stands under "Source"; undo as in "Switching websites off". Within about 90 seconds the websites stay online but ask nothing, show no "Cookie choices" link and count nothing new.
- What is kept already stays until its time is over: the hourly cleaning goes on while the feature is off. Page views not yet made into visits are deleted within 25 hours.
- The screen *Website visitors* is gone while it is off, and with it *Forget a visitor*. A request to be forgotten that arrives then needs the feature on again for the time it takes.
- A visitor can still refuse at `/_s/c` on the website while the website is online.

**Mark a company's own domains as reaching us directly.** Until a company's own domain is marked, every visitor on it is asked, wherever he or she is from. Mark it only after the live check of `docs/HUMAN_TODO.md` 12.TWS3-2, and only when **no proxy** (another server, a network in front) stands before any of the company's own domains. A wrong mark leaves people unasked whom the law wants asked.
- Admin app, `/setting-presets` (right `plans.write`), module `sites`, "The company's own domains reach us directly", "Set". For one company use a named preset, as under "The website of a company that does not pay". Staff only; the company does not see it. It takes effect within a minute.
- **No setting covers a proxy in front of the FREE address** (`<label>.<SITES_DOMAIN>`): we then see the proxy's country. Ask a company that has set one up to remove it and to use a domain of its own.

**A person asks the company to be forgotten.** A person of the **company** does this, with the right *Customize*. It is refused in a support session of platform staff, and to anybody while trying out another role.
1. Open **Website visitors** in the side menu, under *Administration* (`/websites/visitors`). The company needs `sites.core` and `sites.tracking` and at least one website. Without the right the menu has no such entry.
2. Press **Forget a visitor**.
3. Choose the **Kind of record** and the **Record** that came of the person's visit (a lead, for example). Only kinds whose records have a name, and only records you may see, can be chosen.
4. Press **Forget visitor**. A question names the record and shows its e-mail address and phone number, where you may see them; otherwise it says that none can be shown. Make sure it is the right person: two records can have one name, and a lead has no page to link to from here (a kind of record that has one gets a link **Open the record in a new tab**). Then press **Yes, forget**.
5. The page says how many visitors were forgotten, or "No visit belongs to this record, so there was nothing to delete." This cannot be undone.

What it does: every visitor whom that record leads to is deleted with all visits, on all websites of the company, and the answer is noted as asked for (`on_request`). The record itself stays, and so do the sums, which name nobody. The person's browser is treated as one that refused from the next page it opens: it is not asked again, and nothing new is kept unless the person says yes under **Cookie choices**.

**It works only for records the visitor left a trace on:** a form, booking, order or chat of the website that led to that record. **In this version no part of a website writes that trace yet** (it comes with the forms, track TWS8), so today the screen finds nobody: tried with a trace written into a test database by hand, which is the only way there is one now. A person without such a record can only take back the answer on the website, under **Cookie choices** at the foot of any page, in the browser that visited.

## Website visitors after a restore of a whole database (track TWS3)

A restore of **one company** leaves visitors and their answers as they are. A restore of a **whole** database puts them back to the earlier moment: people who refused, or asked to be forgotten, after that moment have their old visits back, and the proof of their answers since then is gone. Do this on the restored database **before it serves anybody and before its workers run**. With several tenant databases do it once for each, with its own two addresses, each in a folder of its own. A moment before the release of this track needs nothing: there are no visitors to bring back. All of this also goes for a nightly copy (the moment is its `taken` time) and for a standby that was behind (the moment is its "data up to"). A standby serves at once, so do it there as soon as the old primary can be read; until then it is the case "cannot be read" below.

What else the restore does, and no command mends: a browser that first said yes, or was first counted, after that moment finds no row any more. From its next page it is treated as one that refused, until the person says yes under **Cookie choices**.

1. **Write down every answer given since the moment you restore to**, from the database that is being replaced. Work in an empty folder outside the code. `PLATFORM_DATABASE_URL` is that of the admin project; `NEWER_URL` is the **direct** address (no `-pooler`) of the newer tenant database, as `erp_migrator`. In `MOMENT` put the point you restore to **less one hour**: an answer that the restored database holds already does no harm.

   ```
   export MOMENT='2027-01-01 11:00:00+00'
   mkdir consents-since
   for t in $(psql "$PLATFORM_DATABASE_URL" -At -c "select id from platform.tenants"); do
     psql "$NEWER_URL" -1qAt -v ON_ERROR_STOP=1 -c "set local app.tenant_id = '$t'" \
       -c "select coalesce(jsonb_agg(to_jsonb(c)), '[]') from tenant.site_consents c where at > '$MOMENT'" \
       > consents-since/$t.json || echo "NOT READ: $t"
     if [ "$(cat consents-since/$t.json)" = '[]' ]; then rm consents-since/$t.json; fi
   done
   ls consents-since
   ```

   One file for each company with answers since then. No file, no `NOT READ` and no error printed: nobody answered, and there is nothing to do. A line `NOT READ` is a company whose answers are not known: read the error above it, mend the cause and run the loop again before you go on.
2. Save this in the same folder as `forget-again.sql`. For each of those people it does what their answers since then asked, as a refusal on the website does, and puts the proof back. It makes no table, not even a temporary one: on a hosted database `erp_migrator` may make none (`docs/HUMAN_TODO.md` 3.1).

   ```sql
   begin;
   set local app.tenant_id = :'tenant';
   \set since `cat consents-since/:tenant.json`
   with since as (
     select * from jsonb_populate_recordset(null::tenant.site_consents, :'since'::jsonb)),
   -- who took something back: everything when one answer refused or asked to be forgotten,
   -- else advertising alone; `marketing` is what the newest answer allows, and below it only ever
   -- takes away: a row that says no stays so
   taken as (
     select site_id, visitor_id, bool_or(not statistics) as everything,
            (array_agg(marketing order by at desc, id desc))[1] as marketing
       from since where visitor_id is not null
      group by site_id, visitor_id
     having bool_or(not marketing)),
   beacons as (
     delete from tenant.site_beacons b using taken t
      where b.site_id = t.site_id and b.visitor_id = t.visitor_id),
   outcomes as (
     update tenant.site_outcomes o set consent = 'denied', landing = null,
            visitor_id = case when t.everything then null else o.visitor_id end
       from taken t where o.site_id = t.site_id and o.visitor_id = t.visitor_id),
   steps as (
     update tenant.site_steps s set visitor_id = null, visit_id = null from taken t
      where t.everything and s.site_id = t.site_id and s.visitor_id = t.visitor_id),
   visits_gone as (
     delete from tenant.site_visits v using taken t
      where t.everything and v.site_id = t.site_id and v.visitor_id = t.visitor_id),
   -- advertising alone: the whole address goes, and the marks made from click ids
   visits_cut as (
     update tenant.site_visits v set landing = null,
            counted = case when jsonb_typeof(v.counted -> 'once') = 'array' then
              jsonb_set(v.counted, '{once}', (
                select coalesce(jsonb_agg(regexp_replace(e, '^arrival \S+ ', 'arrival  ') order by i), '[]')
                  from jsonb_array_elements_text(v.counted -> 'once') with ordinality as x(e, i)))
              else v.counted end
       from taken t
      where not t.everything and v.site_id = t.site_id and v.visitor_id = t.visitor_id),
   gone as (
     delete from tenant.site_visitors v using taken t
      where t.everything and v.site_id = t.site_id and v.id = t.visitor_id
     returning 1),
   cut as (
     update tenant.site_visitors v set marketing = v.marketing and t.marketing, landing = null
       from taken t
      where not t.everything and v.site_id = t.site_id and v.id = t.visitor_id
        and ((v.marketing and not t.marketing) or v.landing is not null)
     returning 1),
   proofs as (
     insert into tenant.site_consents
     select n.* from since n
      where n.tenant_id = :'tenant' and exists (
        select from tenant.sites w where w.tenant_id = n.tenant_id and w.id = n.site_id)
     on conflict do nothing
     returning 1)
   select (select count(*) from gone) as visitors_deleted,
          (select count(*) from cut) as advertising_ended,
          (select count(*) from proofs) as answers_put_back;
   commit;
   ```
3. Run it in that folder, on the restored tenant database (`RESTORE_URL`: its direct address, as `erp_migrator`):

   ```
   for f in consents-since/*.json; do
     if [ -e "$f" ]; then
       psql "$RESTORE_URL" -v ON_ERROR_STOP=1 -v tenant="$(basename "$f" .json)" -f forget-again.sql || echo "NOT DONE: $f"
     fi
   done
   ```

   It prints three numbers for each company. Run it a second time: every number must be 0. A line `NOT DONE` is a company that is not mended (each company is one transaction): read the error above it, mend the cause and run the loop again.
4. **Did the replaced database go on serving after step 1?** Then answers were given that are not in the list. Right after the switch, when it takes no more, do steps 1 and 3 once more. That does no harm on a database that serves already: the file only takes away, it never allows anything.
5. Keep the folder with the note of the restore, not in the code repository: it holds answers of visitors.

It deletes a little more than a refusal on the website: page views not yet counted go also where only advertising ended, and the arrival address is emptied where the website would keep its campaign. The sums by day stay, as they do after any refusal.

**If the newer database cannot be read,** there is no list, and nobody can tell who refused. Tell the owner, who chooses: the old visits stay until their time is over, or **everything kept of every visitor is deleted**. After that every browser that had said yes, or was not asked, is treated as one that refused, until it says yes under **Cookie choices**. For the second, on the restored database, as `erp_migrator`, this file as `forget-all.sql`, run with `psql "$RESTORE_URL" -v ON_ERROR_STOP=1 -v tenant=<id> -f forget-all.sql` for every `id` of `platform.tenants`:

```sql
begin;
set local app.tenant_id = :'tenant';
delete from tenant.site_beacons;
update tenant.site_outcomes set consent = 'denied', landing = null, visitor_id = null
 where visitor_id is not null or landing is not null;
update tenant.site_steps set visitor_id = null, visit_id = null where visitor_id is not null;
delete from tenant.site_visits;
delete from tenant.site_visitors;
commit;
```
