# Paid signup whose webhook fails: the subscription is not stored

Read from `origin/main` (b069e20) with `git show origin/main:<path>`. Nothing was run; no file of the repository was changed.

## Verdict

**Confirmed, with one correction and one widening.**

- Correction: "never stored" is too strong. No code of ours repairs it, but the next `customer.subscription.updated` or `customer.subscription.deleted` event for that subscription stores the row, through the `signupId` in the subscription's metadata. In practice that is the first renewal (a month or a year later) or the end of a card trial.
- Widening: the organization does not matter. Any throw after the event id is recorded loses the event: provisioning failing before or after the organization exists, the Stripe `subscriptions.retrieve`, or the save itself.
- It is a recorded decision, not an unknown: `docs/DECISIONS.md:389` (S064) and `:404` (S068: "A subscription row that a failed run did not write arrives with the next subscription event; until then the plan's seat limit applies"). That decision predates tenant deletion cancelling by row and `billing.checkout`, which make the gap cost money.

## The chain, by line (all paths under `origin/main:`)

| Link | Lines |
|---|---|
| Route: the `before` hook answers the webhook; a non-`WebhookError` is rethrown, so Stripe gets a non-2xx (500; 503 when the database is unavailable) | `packages/server/src/auth/instance.ts:690-697` |
| `receiveWebhook` verifies, then `onBillingEvent` | `packages/server/src/billing/webhook.ts:44-50` |
| The event id is recorded first, before any work | `packages/server/src/billing/events.ts:316-318` |
| That record is one autocommit statement on the pool, in no transaction with what follows | `packages/db/src/platform-api.ts:400-408`, `:584-585`; SQL `packages/db/migrations/platform/0090_functions_search_path_pg_temp.sql:493-505` (insert `on conflict do nothing; return found`) |
| Paid Checkout: `signup_mark_paid` (249), `onPaid` (251), only then `tenantOfSignup` (253), `subscriptions.retrieve` (255), `keepSubscription` (256) | `packages/server/src/billing/events.ts:247-256` |
| `onPaid` is `provision(signupId)`, errors not caught | `packages/server/src/billing/hooks.ts:6-8` |
| `provision` can throw before the organization: refusals (148-158), `signup_mark_paid` (162), `provision_tenant` (164), `provisionOrganization` (218-225) | `packages/server/src/provision.ts:144-185`, `:218-225` |
| The file says so itself: "Stripe's retry of the webhook would not run it again" | `packages/server/src/provision.ts:13-16` |
| The repeat: `billing_event_once` false, `return false`, answered 200 `{received:true, processed:false}` | `packages/server/src/billing/events.ts:318`, `webhook.ts:49` |
| Later workspace: `signup.status` calls `resumeProvision`, which calls `provision` only. No Stripe call, no subscription write (the only billing import of `provision.ts` is `organizationExists`, line 33) | `packages/server/src/procedures/signup.ts:270-277`; `packages/server/src/provision.ts:112-137` |
| Other makers of a workspace do the same: `signup.verify` (card-less, no Stripe object) and staff `tenants.create` | `packages/server/src/procedures/signup.ts:238`; `packages/server-admin/src/procedures/tenants.ts:348` |
| The only later link: a subscription event finds the tenant by row, then by the signup in the subscription's metadata, then by customer | `packages/server/src/billing/events.ts:113-127`, `:293-306`; metadata written at `packages/server/src/billing/checkout.ts:73-93` |
| Only writers of `auth.subscription`: `events.ts:224`, `:256`, `:305` and `change.ts:256` (which needs an existing row, `change.ts:72`) | `packages/server/src/billing/store.ts:107-141` |
| No reconciliation: `subscriptions.list` is called only by `currentSubscription`, which returns null without a row | `packages/server/src/billing/change.ts:68-90` |

What a failure rolls back: nothing. The event id (318), the signup's `paid` status (249) and whatever `provision` wrote before it threw are each committed on their own.

## Sequence

1. The customer pays at Checkout. Stripe sends `checkout.session.completed` (evt_X).
2. `events.ts:318` records evt_X. `:249` makes the signup `paid`. `:251` `provision` throws.
3. The route answers non-2xx. Lines 252-256 never run.
4. Stripe repeats evt_X. `:318` returns false. We answer 200, `processed:false`. Stripe stops.
5. The owner's `/signup/done` page polls `signup.status`. After 15 s (`RESUME_AFTER_MS`, `provision.ts:99`) `resumeProvision` makes the workspace and the hand-off works.
6. Stripe holds an active, charging subscription. `auth.subscription` has no row for the tenant and `auth.organization.stripe_customer_id` is empty.

Stripe's own `customer.subscription.created` (not handled) and `invoice.paid` (only clears the past-due clock, `events.ts:274-291`) arrive at payment time and store nothing.

## What the customer and we see

- Charged once, correctly, by Stripe. No second charge from this fault alone.
- The workspace works: `billing_state` gives `active` with no row (`packages/db/migrations/platform/0641_billing_state.sql:143`, `:159-166`).
- The seat limit is the plan's, not the quantity paid for (`packages/server/src/billing/index.ts:99-106`, `store.ts:147-154`): a plan without a seat cap gives unlimited members for one paid quantity.
- "Manage payment" fails: `billing.portal` answers `NOT_FOUND` because the tenant has no customer (`packages/server/src/procedures/billing.ts:96-105`, `checkout.ts:232-233`). `billing.change` answers `no_subscription` (`change.ts:117-120`).
- A card trial reads `active`, not `trialing`, so the offer's trial limits do not apply (`0641:159-173`).
- Charged twice is possible through the API only: `billing.checkout` (feature `core`) accepts a tenant without a current subscription and makes a second subscription under a new customer (`checkout.ts:192-194`, `:210`; `procedures/billing.ts:107-125`). The client in main never calls it (`apps/client/src/views/billing/billing.tsx:32` calls only the portal).
- Charged after deletion: `deleteTenant` cancels only subscriptions that have a row (`packages/server-admin/src/auth/tenant-data.ts:57-69`, `packages/server-admin/src/lifecycle/delete.ts:137-148`, `:168`), so this one keeps charging a customer whose workspace is gone.
- We see one failed webhook in the log and at Stripe, then a 200. Nothing in the product marks the tenant; it looks like a workspace made by staff.

## Does anything repair it later

No job, sweep or procedure does. The repair is the next `customer.subscription.updated` or `.deleted` for that subscription once the organization exists (`events.ts:124-125`, `:158`, `:305`): the renewal, the trial's end, or a change made at Stripe. I did not verify against Stripe when it sends `updated`; the stand-in sends none at payment (`packages/server/test/billing/webhooks.test.ts:105-109`).

## Second fault on the same path (verified by line)

The signup can stay `started` forever: paid, no workspace at all. If `signup_mark_paid` at `events.ts:249` throws (a lost connection), or the process dies between `:318` and `:249`, the event id is already spent. `resumeProvision` refuses a `started` signup (`provision.ts:117`), so `signup.status` answers `started` for ever (`signup.ts:272-273`). The only other `signup_mark_paid` is `provision.ts:162`, reached only through `provision`. Later subscription events find no tenant (`events.ts:107-110`). Only a hand repair helps.

## Existing tests

- `packages/server/test/signup/resume.test.ts:57-82`: a paid signup with no workspace is finished by `signup.status`. It asserts the tenant, domain, organization, member and funnel event, and nothing about a subscription.
- `packages/server/test/signup/provision-resume.test.ts:38-63`: a second `provision` completes the tenant. No billing.
- `packages/server/test/billing/webhooks.test.ts:293-340`: asserts that a repeat is ignored (`processed:false`, `onPaid` once).
- No test makes `onPaid` throw. No test covers the row arriving by the signup metadata of a later subscription event (line 211-221 clears the metadata and uses an existing row).

## Smallest repair

Release the event id when the handler throws, so Stripe's repeat applies it. The handlers are already written to be safe to repeat (`docs/ARCHITECTURE.md:3166-3168`).

1. An additive platform migration: `platform_api.billing_event_forget(p_event_id text)` deletes the row of `platform.billing_events`; security definer, granted to `erp_client` and `erp_admin` by name like `billing_event_once`.
2. `packages/db/src/contract.ts` (by line 401) and `packages/db/src/platform-api.ts` (by line 584): the method.
3. `packages/server/src/billing/events.ts:319-334`: wrap the `switch` in `try`; in `catch` call `api.billing_event_forget(event.id)` (its own failure swallowed), then rethrow.
4. Lists that name every client-role function: `packages/db/test/client-role.extras.json`, `packages/db/test/contract/client-role.allow.json`, `packages/server/test/isolation-inputs/platform-api.ts:268`, `packages/server/test/isolation/client-functions.test.ts:110`. The contract list is frozen: record the clause in `docs/DECISIONS.md` and have it reviewed (CLAUDE.md). Correct `DECISIONS.md:389`/`:404`, `ARCHITECTURE.md:3166-3168` and the comment at `provision.ts:13-16`.

This one change also repairs the second fault when `signup_mark_paid` throws. It does not cover a process that dies mid-handler (no `catch` runs). That needs a lease instead: a `done_at` column, `billing_event_once` true again for a row not done after some minutes, and a `billing_event_done` call after the `switch`. It is the fuller repair and about twice the size.

Not chosen: finding the subscription from `resumeProvision`. The signup stores no session or subscription id, so it needs a Stripe search or a new column, and it leaves the second fault.

## The test (red before, green after)

In `packages/server/test/billing/webhooks.test.ts`, block "once-only processing", using what the file already imports plus `onBillingEvent` and `provisionForTest`:

```ts
it("a paid Checkout whose provisioning failed is applied by Stripe's retry", async () => {
  const signup = await startSignup(2);
  const checkout = await createCheckout(
    { signupId: signup.id, seats: 2, ...urls, cancelUrl },
    { stripe: rig.stripe },
  );
  const id = checkout.url.split('/').at(-1) as string;
  const from = rig.held.length;
  await rig.hold(() =>
    fetch(`${rig.mock.url}/checkout/${id}/pay`, { method: 'POST', redirect: 'manual' }),
  );
  const event = rig.held
    .slice(from)
    .map((p) => JSON.parse(p))
    .find((e) => e.type === 'checkout.session.completed');
  let fail = true;
  const deps = {
    stripe: rig.stripe,
    onPaid: async (signupId: string) => {
      if (fail) {
        fail = false;
        throw new Error('the database went away');
      }
      await provisionForTest(signupId, rig.auth);
    },
  };
  await expect(onBillingEvent(event, deps)).rejects.toThrow('the database went away');
  expect(await platformApi().signup_get(signup.id)).toMatchObject({ status: 'paid', tenantId: null });
  // What `signup.status` does after 15 s.
  const tenantId = await provisionForTest(signup.id, rig.auth);
  expect(await subscriptionsOf(tenantId)).toEqual([]);
  // Stripe's repeat of the same event.
  expect(await onBillingEvent(event, deps)).toBe(true); // red today: false
  expect(await subscriptionsOf(tenantId)).toMatchObject([{ status: 'active', seats: 2 }]); // red today: []
  expect(await seatsOf(tenantId)).toBe(2); // red today: undefined
});
```

Run on 25 December 2026, 04:54 UTC (claude/final-build-ts7e, a temporary copy of webhooks.test.ts, not committed): RED as predicted. The repeat of the event returns `false`, the workspace has no subscription row and its seat limit is undefined. It needs the imports `onBillingEvent` from `../../src/billing/events.ts` and `provisionForTest` from `./support.ts`. The second fault (`signup_mark_paid` itself fails) has not been run. The helpers exist as used: `rig.hold`/`rig.held` (`packages/server/test/billing/support.ts:163-229`), `provisionForTest` (`:138`), `subscriptionsOf` (`:233`). For the second fault add a case where `deps.platform.signup_mark_paid` throws once: the repeat must leave the signup `provisioned`, not `started`.
