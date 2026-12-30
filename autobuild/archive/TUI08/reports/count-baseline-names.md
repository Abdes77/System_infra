# The 226 names that left the count of tests on 30 December 2026

The baseline of commit 4117a99956 against a complete green run on 5cc3702deb.

179 ONLY CHANGED PLACES: isolation cases between packages/server/test/isolation/procedures.test.ts (90) and procedures-2.test.ts (89). Same title, in the other file.

47 HAVE ANOTHER TITLE. Old title, then what stands in for it:

apps/admin/src/views/shell.test.tsx (2)
1. offers Plans and Design to a role that holds tenants.read (...) -> offers Plans, Billing policies, Trials and Design to a role that holds tenants.read (...)
2. does not offer Plans or Design to a role without tenants.read -> does not offer Plans, Billing policies, Trials or Design ...

apps/admin/test/overview-refusals.test.tsx (4: two titles, each in en and ar-XB)
3-4. deletion refused without a storage -> deletion refused with CONFLICT { reason: 'no_store', ... }: no_store
5-6. deletion refused for another reason -> one case per reason: restore_open, operation_open, not_closed (two), stripe_cancel_failed, tenant_gone (two); and "nothing happened", "it stopped somewhere", "there was no answer"

apps/admin/test/page-data.test.tsx (13): one case per page now, in place of a loop
7-12. keeps the previous page visible until the next page's data has loaded: staff-roles / staff-users / tenant / tenant-plan / tenant-billing / template -> the same with " > " in place of ": " (and two more pages)
13. draws each page with its data on first paint, never empty -> 8 cases, one per page
14. fetches no page data for a user who is sent to the sign-in page -> 8 cases
15. shows the page's own error state when its data cannot be loaded -> 8 cases
16. asks the API once for each query of a navigation -> 8 cases
17. waits again for the data on a second visit -> 8 cases
18. asks again when a tab is reopened after an error -> 2 cases, one per tab (as before: tabs only)
19. sends a cold start to the sign-in page when the page's data call answers UNAUTHENTICATED -> 6 cases, one per route (as before: without the tabs)

apps/client/test/page-data-chunks.test.tsx (8): each is 11 cases now, the title followed by ": <page>"
20. keeps the previous page visible until the next page's chunk and data have loaded
21. draws each settings page with its data on first paint, without a loading text
22. fetches no page data for a user the page refuses, and still shows NotFound
23. fetches no page data for a signed-out user, on the app host or for a locked workspace
24. shows the page's own error state when its data cannot be loaded
25. asks the API once for each query of a navigation
26. waits again for the data on a second visit
27. sends a cold start to the sign-in page when the page's data call answers UNAUTHENTICATED

packages/api-contract-admin/test/contract.test.ts (1)
28. has the groups staff, staffRoles, ... isolation -> the same list with "and automations" at its end
packages/api-contract/test/contract.test.ts (1)
29. feature keys > has core, builder, ... -> the same list and automations.trials, automations.replay
packages/blocks/test/board/definition.test.ts (1)
30. migrates a stored version 1 node by validating it -> QU05.40: is version 2 and opens what version 1 stored, unchanged
packages/blocks/test/fields/org-unit.test.tsx (2): the behaviour was changed on purpose
31. FieldValue shows the id, left to right, without a name lookup -> FieldValue says that units are switched off, never the id, without a name lookup
32. FieldInput is a plain text input that stores the lower-case id -> FieldInput is read-only with the same words and reports no change
packages/db/test/tenant-tables.test.ts (2)
33. keeps the change log and the feed epoch, 74 keep in all (...) -> 75 keep in all (..., TSI1)
34. has 65 restore, 69 keep, ... -> has 65 restore, 70 keep, ...
packages/runtime/test/views.test.ts (1)
35. turns a totals view into its records.totals query, without thenBy -> ..., with both groupings; and: sends thenBy only beside groupBy, and never in a list
packages/server-admin/test/coverage.test.ts (1)
36. the procedures outside its permissions are the write side -> ... are the write side and the automations
packages/server-admin/test/fleet/permissions.test.ts (2)
37. names fleet.read on the four reads and alerts.manage on the two writes -> ... on the three writes
38. a role with fleet.read only reads and is refused the two writes ... -> ... the three writes ...
packages/server/test/assistant/screens.test.ts (2)
39. refuses a page variable and leaves the ids of tabs to the server -> two cases: refuses a saved view, a page variable, a delete button and the feature of a tab, and nothing else; leaves the ids of tabs to the server
40. settings-rules.json: ... every case but the five cross-checks -> ... but the six cross-checks
packages/server/test/billing/webhooks.test.ts (2)
41. a payment asks Stripe nothing while no clock runs, and clears nothing when more is open than was read -> a payment asks Stripe nothing while no clock runs, and an invoice that is owed holds the clock from whichever page of the list it is on
42. an invoice that names no subscription changes no clock -> ..., owed or paid
packages/server/test/isolation/cross-cutting.test.ts (4): only the cut between two groups of procedures moved
43. signin: 11. 401 ...: print.render to signin.scimTokens -> print.render to signin.scimTokenRevoke
44. signin: 11. 401 ...: signin.sessionsEnd to workflows.start -> signin.scimTokens to workflows.start
45. signin: 12. SIGNIN_REQUIRED ...: print.render to signin.scimTokens -> print.render to signin.scimTokenRevoke
46. signin: 12. SIGNIN_REQUIRED ...: signin.sessionsEnd to workflows.start -> signin.scimTokens to workflows.start
packages/server/test/signup/signup-code.test.ts (1)
47. is the HMAC under AUTH_SECRET of the first forwarded address, never the address -> ... of the address our proxy wrote, never the address

HOW CHECKED: by title and by the number of cases, and by reading the tests where the title alone left a doubt; not every one of the 47 was read line by line.

## Five more, by main's later work (track T20D, public links)

The baseline was written on main c504fa1d67 (bundle 14). Against main's baseline before it 231 names were gone: the 226 above and these.

- `packages/config/test/fair-use.test.ts`: names the nineteen keys of the design with their defaults -> names the twenty-two keys ...
- `packages/server/test/isolation/cross-cutting.test.ts` (2, signin 11 and 12): money.numbering.setNext to print.preview -> the groups of procedures are cut anew: ... to print.outputAttach, print.outputDownload to signin.policyGet, signin.policyLoosen to workflows.start
- `packages/server/test/isolation/portal.test.ts`: every member procedure of portalSettings and portalUsers as A ... -> ... of portalSettings, portalUsers and portalLinks as A ...
- `packages/server/test/portal/quota.test.ts`: lists portal.users with the count and portal.links as not measured ... -> lists portal.users and portal.links with their count, ended links left out ...
