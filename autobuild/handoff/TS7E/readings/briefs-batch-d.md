# Batch D: TS7ES06a, 06b, 07a, 07b - where the briefs mislead

Code read at HEAD 782f41ec6 and origin/main 6dac108cf (as fetched); briefs read in planfix/steps. Nothing was run.
"Read" = seen in the text or code. "Inferred" = follows from what was read, never run.
S = packages/server/src, D = packages/db/src.

## MUST

**M1. 06b:24 - a run killed half-way counts as done for ever.** `none` with an organization and an owner "counts as done".
A process that dies after the platform half and before `region_setup_put` leaves exactly that. `resumeProvision` runs only for
`unfinished` (S/provision.ts:141-145). A paid customer then never gets a configuration, and `signup.status` says ready.
Read: the order in 06b:22 and the resume rule; inferred: the sequence.
Change 06b:24, second sentence: "`none` is `unfinished` while the owner is a member or no member exists: the run notes the setup
and sends it, and a region that already has the configuration answers `done` and changes nothing. `none` is `done` only when the
organization has members and the owner is not among them (a founder who left an old workspace). A tenant that is not active stays
`closed` (provision.ts:239-243)." Add to 06b:41: "killed between the organization and `region_setup_put`, then finished".

**M2. 06b:22 - with the hosting down the address is lost for ever.** `region_setup_put` stands before `attachWorkspaceHost`.
The setup is a mark (trigger `region_mark_region_setups`, platform/3120:259), so the sweep delivers it and the region finishes.
The state is then `done`, nobody runs `provision` again (provision.ts:141-145), and the address is never attached. Today's code
warns of this at provision.ts:207-208. Read: both orders; inferred: the sequence.
Change 06b:22: "platform half (organization and owner included), `attachWorkspaceHost`, `region_setup_put`, `regionSyncNow`".
This needs M1, else the failed attach leaves `none` with an owner. The organization must stay before the attach, because
06b:23 and 06b:42 keep the subscription only where it exists.
Add to 06b:41: "hosting down, one sweep, hosting up: the next poll attaches the address, then `provisioned`".
Follow-on: 06b:41 "killed after each part ... until then `region.resolve_host` finds nothing" cannot hold for a kill before
the setup is noted: a `tenant` body without `setup` gives the address out (03a:40-41). Say "from the noted setup until `setup_done`".

**M3. 06b:26 - a late body can make a workspace for a deleted tenant.** The receiver runs the body's setup "also when `result` is
`stale`". By 03a rule 7 (03a:38) an old `tenant` body that arrives after `removed` is `stale` too. Then `provisionTenantDatabase`
writes roles, a legal entity and a configuration for a tenant that was deleted. Read: both rules; inferred: the result.
Change: "The setup run is that of the copy (`tenant_get`, never a removed tenant), not the body's. No copy: nothing is run and the
answer has no `setup`." Add to 06b:41: "`removed`, then the older body with a setup: no row of the tenant in the database".

**M4. 07a:12, 20 - the seats copy would decide about money.** `subscriptionSeats` is not only the limit. It also decides whether
there is a subscription: `createTenantCheckout` refuses a second one by it alone (S/billing/checkout.ts:192), and so do
`currentSubscription` (S/billing/change.ts:72) and events.ts:212; procedures/billing.ts:132 shows it. Copies have no age limit
(C27). With a late copy a customer can pay twice, or is told there is no subscription. 07a:46 asks the reviewer about this, but
07a:17 forbids the callers and 07a:12 owns none of them. Read; inferred: the double payment.
Change 07a:12 and 20: "`subscriptionSeats` stays on the platform. Only `tenantLimits` (billing/index.ts:114, owned) reads the seats
of the copy, by a function of its own." Case in 07a:38: "a copy without the subscription: the limit follows the copy,
`billing.checkout` still says `has_subscription`".

**M5. 07a:20 - the ban on calling our own hosts is lost for workspaces of other regions.** `isOwnHost` (S/domain.ts:277-279) goes
through `resolve_host`, and the region's copy knows only its own tenants. A webhook or connector in North America may then name an EU
workspace's address or custom domain. Callers: webhooks/deliver.ts:116, procedures/webhooks.ts:114, connectors/call.ts:336,
connectors/store.ts:352. The alias check of middleware/host.ts:68 has the same gap. Read; no brief names it (searched).
Change: own S/domain.ts in 07a:12 and add to 07a:20: "`isOwnHost`: any name under `tenantDomain()` is ours without a lookup; another
name is asked of the copy, then of the platform (`source: 'platform'`). With the platform away, saving an endpoint or connection
is refused; a delivery goes on, since its host was checked when it was saved. The alias check of host.ts asks the platform too."
Case: in `na`, an EU workspace's address and its custom domain are `self_host`, when saved and when delivered.

**M6. 07a:22 - switching one tenant off does not help when its copy is the problem.** "A host is found in the copy first and then
read again there". If the copy lacks the host (missing, damaged, or held back by a setup) the tenant stays `404`, and that is when
an operator switches it off. Read.
Change: "While any tenant is switched off, a host the copy does not have is asked of the platform, and the answer counts only for a
switched-off tenant." Case in 07a:36: "a tenant without a copy, switched off: served".

## SHOULD

**S1. 06b:22 - the event `payment_completed` is lost.** It is tracked last (provision.ts:216-219), after the point where
`region_waiting` is thrown; once the sweep finishes, no run follows. Tracking is idempotent (platform/0643:201-239).
Add: "`payment_completed` is tracked before the region is called." Read; inferred: the loss.

**S2. 06b:22, 41 - an existing test says the opposite.** provision.test.ts:211-216 wants no organization while the hosting is down.
The new order makes one first. 06b owns the file, but the brief does not say an assertion changes. Add: "that one assertion changes:
the organization exists, no setup is noted, nothing is in `na1`". 06a keeps the old order (06a:15 protects the test): say so in 06a:21.

**S3. 06b:27 - the summary has no tenant to read.** `ProvisionError` carries only `reason` (provision.ts:64-69); `tenantsCreate` reads
the row by `provisioned.tenantId` (packages/server-admin/src/procedures/tenants.ts:379-391). Add: "`region_waiting` carries `tenantId`". Read.

**S4. 06b:22 - finished without its members.** Done depends on the setup alone. `tenant` can arrive and `members` not (one time limit
for all). In copies mode, once members are read from copies, the founder would be refused until the next sweep. Say it is accepted
(at most one sweep), or require `delivered` too. Inferred.

**S5. 07a:20 - `jobs.sleep` in the region's own store has no writer.** The operator's command writes that switch on the platform
(origin/main tools/db/databases.mjs:540-555) and lists the notes from there (:235). The region would read its own empty cursor:
no database there ever sleeps, whatever the operator sets. Safe, since off is the default, but wrong. Change: "`jobs.sleep` (the
switch) is read from the platform, as off when it is away; `jobs.serves:*` and `jobs.sleep:<kind>:<id>` are the region's own", and
say that `pnpm db:databases list` does not show the region's notes. Read; adjust 07a:35 to match.

**S6. 07b:19 - the job that writes exchange rates would read old ones.** S/money/fx-fetch.ts:194 and :250 read `fx_rates_on` to choose
the feed and to find rates that differ from those stored; a copy may be 10 minutes old, or older with the cron late. Add: "fx-fetch.ts
names `source: 'platform'`" and own the file (07b:16 forbids callers). Read; inferred: a missed `fx.mismatch`.

**S7. 07b:20 - `shared` only grows.** Every asked day of `fx_rates_on` is a key; users choose the day; `housekeeping` (03b:26) removes
none, and all are renewed every 10 minutes within one budget, oldest first. Old days can delay the design pack and playbooks.
Add: "exchange rates of a day more than 7 days back are renewed once a day". Read; inferred: the delay.

**S8. 07b:19 - an empty answer.** `knowledge_playbook_published` may be null (D/contract.ts:727). The brief does not say whether null
is stored. If not, every such turn asks the platform and fails while it is away. Add: "a null answer is stored too, told apart
from no row; `template_version` null is not stored". Case in 07b:35. Read.

**S9. 07b:19 - a published playbook no longer counts at once.** Today it does (server-admin procedures/playbooks.ts:7). In a region it
takes 10 minutes plus the wait for the cron. Say so in 07b and in `For docs:`. Read.

## Sound
- 06a: sound apart from the sentence in S2. Its order for the EU is today's order.
- EU tenants: found no change of behaviour in the four briefs. `readsCopies` is false for the control plane (07a:21), and
  eu-statements.test.ts guards it (07a:37).
- Grants: `region_setup_put/state/done` and the snapshot without `databases` are enough for staff provisioning (02b:29-30, 06b:22).
- 06b:23 (webhook): covers a throw in `onPaid` before events.ts:252-256. It does not cover a failing Stripe read in those lines;
  the wider repair of webhook-finding.md is not in this track.
- 07b:22 (`--all --to copies`): fits `region.parts` of 03a:25. TS7ESVD: nothing found.
- The gate paths of the four briefs that I looked up exist; the new files are named as new.

## Earlier findings
- In the text: briefs-server 4 (06b:23), 5 (06b:27), 6 (06b:14, 28), 7 (07a:35), 8 (07a:21), 12 (07a:22), 13 (now 07c:36), 14 (07b:22),
  15 (06b:22); briefs-migrations 3 (06b:22), 4 (07b:20); forecast: `database_tenants`, `jobs.*` cursors (07a:20, 35),
  `database_touch`, `dispatch_endpoint` (07a:42).
- briefs-sessions.md and s01-reading.md: searched for the four step numbers, no hit; not read in full.

## Not checked
- Whether tools/seed/index.mjs:349 (`provision`) is ever used for a regional tenant.
- Two runs of 06a at once: the brief wants a test (06a:32) but names no lock for the audit rows.
