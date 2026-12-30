# TUI08S12d: the contract of `alerts.resolve` (packages/api-contract-admin/src/contract.ts)
alerts.resolve({ id: string, note: string }) -> AlertEntry (closed: `resolvedAt` set). Grant `alerts.manage`, feature `admin.core`, POST.
Exported: ALERT_NOTE_MIN = 3, ALERT_NOTE_MAX = 500 (characters after trimming; the server trims).
New on every alert (`alerts.list`, `acknowledge`, `resolve`), additive: `resolvable?: boolean`. true = resolve closes it as it stands now; false or absent = show no button.
true only for an OPEN alert that is: billing_duplicate or billing_duplicate_late with params.state 'cancelled'; billing_unattached; billing_unmatched (every reason); billing_unprovisioned with params.reason 'address_taken'.
Closed by hand, the alert carries params.resolvedBy = 'staff' (absent when the system closed it). Who and the note: in `alerts.list` only, additive: `closedBy?: { staffId: string, name: string | null, note: string }`. Present for an alert closed by hand when the caller has `audit.read` (both seeded roles do); absent for an open alert, one that ended by itself, and a caller without that right: then show "closed by staff". `name` null: that staff member no longer exists.
Refusals (form as alerts.acknowledge); every refusal leaves the alert open and writes no audit row:
- 422 { code: 'VALIDATION', data: { issues: [{ path: 'id', code: 'invalid_id' }] } }       id is no uuid
- 422 { code: 'VALIDATION', data: { issues: [{ path: 'note', code: 'required' }] } }       empty or only blanks
- 422 { code: 'VALIDATION', data: { issues: [{ path: 'note', code: 'too_short' }] } }      1 or 2 characters
- 422 { code: 'VALIDATION', data: { issues: [{ path: 'note', code: 'too_long' }] } }       over 500 (id and note issues come together)
- 404 { code: 'NOT_FOUND' }                                                                no such alert
- 409 { code: 'CONFLICT', data: { reason: 'already_resolved' } }                           closed already, by anyone (asked before not_allowed)
- 409 { code: 'CONFLICT', data: { reason: 'not_allowed' } }                                open, but no alert a person closes (also when its state changed meanwhile)
- 403 { code: 'FORBIDDEN' }                                                                no `alerts.manage`; 401 { code: 'UNAUTHENTICATED' } no session
Note: alerts.acknowledge is unchanged and still answers reason 'alert_resolved' for a closed alert.
After a 409: load the list again; the alert's state is not in the refusal.
State: built, reviewed and in `unfinished.patch.gz` (apply on main cc4631227). Codes and params (all ids are Stripe's or ours, 'none' when unknown):
- billing_duplicate, billing_duplicate_late: tenantId, keptSubscriptionId, duplicateSubscriptionId, invoiceId, kind (second_checkout | late_payment), state (cancelled | not_cancelled_yet)
- billing_unattached: tenantId, subscriptionId, invoiceId, reason (workspace_closed | other_customer | customer_of_another_workspace)
- billing_unmatched: sessionId, signupId, subscriptionId, invoiceId, reason (other_reference | unknown_signup | other_subscription | other_purchase)
- billing_unprovisioned: signupId, subscriptionId, invoiceId, reason (address_taken | failed)
