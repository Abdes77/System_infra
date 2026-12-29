STATUS: DONE

# TADHS16e: a pause leaves at every billing stage

Verify: exit 0

One gap stays open and needs a decision: **a connected account whose token has run out cannot be paused once the plan has no
advertising** (below, "The credential"). Two samples of `requests.ts` are deliberately not let through ("Deviations").

`onlyReduces(platform, request)` in the new `transport/reduces.ts` reads the finished request alone. When it says yes, `sendWire` and
`sendWireAsPage` skip the feature check and nothing else.

## Done when

1. `pnpm test packages/server/test/advertising/transport packages/server/test/connectors/oauth-golden.test.ts packages/server/test/isolation/advertising-transport.test.ts`:
   exit 0, `Test Files 20 passed (20)`, `Tests 1519 passed (1519)`.
2. `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2673 cases, 0 failed; tenant tables covered 96 of 96; ...)`.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
4. Full `pnpm verify`: `.tmp/verify-TADHS16e.log` ends with `verify: ok in 1469.1 s` and `exit 0`; 1,608 files and 64,302 tests passed,
   48 skipped. This was the second full run. No source or test file changed after it.

**The first full run failed** on one test: `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff, and the long
cutoffs differ from the short one (d)", timed out at 120 s. The other 64,301 passed. Run alone afterwards, the file passed (40 of 40).
The test deletes every closed test workspace in `erp_test`; about 2,500 had piled up there from earlier runs, which I take for the
cause (`docs/DECISIONS.md` has the same timeout from T18P). My tests add ten workspaces a run. **What I did to the test database:** I
dropped `erp_test`, the local one only, with no connection open, made it again with `pnpm db:setup`, ran `pnpm test
tools/seed/platform.test.ts` (8 passed) and repeated the full run. No limit, test or check was changed. The first log is
`.tmp/verify-TADHS16e.first.log`.

## What the tests show

- **Five stages, both origins, five platforms:** every pause and removal in the list reaches the local server (`send-wire.test.ts`,
  `managed.test.ts`). The stages are real: features come from a plan; dates of `tenant_billing`, a `billing_policy` with
  `readonly_features`, a closed workspace or a change of plan do the rest. The helper reads the state back and throws when it is another.
  By today's rules only two of the five take the features away: read-only under such a policy, and a plan without advertising.
- **Attacks, workspace without the features, both origins:** status to active; budget, cap, bid or end day beside the pause; one object to
  pause and one to start; status twice in both orders, in another case, in the query; every creation. All `feature_off`, nothing sent.
- **What still refuses a pause:** another tenant's object or account (`wrong_account`, with its alarm), a stopped platform, a platform that
  is not available, `sendDiscovery`, `sendManager`.
- **The tests bite:** without the exception 45 of 320 cases fail; with the feature check gone for every request 10 fail.
- **Against the wires:** the fixtures of Meta, TikTok and LinkedIn are read by `reduces.test.ts`. Those of Google (231 requests) and
  Microsoft (142) are not on this branch; I copied them in from `final-build-tadg` and `-tadb` for one run and removed them. Exactly their
  pauses and removals passed (10 and 8), Google's keywords excepted. The test reads them by itself once those wires are merged.

## For the chain session:

**TADHS16e: the list.** Exact method, address, query, header names and body; every object of a request must be of the kind.

| Platform | Pauses | Ends |
| --- | --- | --- |
| Google, `googleAds:mutate`: campaign, ad group, ad, asset group | `status: PAUSED` with `updateMask: status` | `remove` |
| Meta, `POST /v27.0/<id>` | `PAUSED` | `ARCHIVED` |
| Microsoft: Campaigns, AdGroups, Ads, Keywords | `PUT` with `Paused` | `DELETE` |
| TikTok, `smart_plus/{campaign,adgroup,ad}/status/update/` | `DISABLE` | `DELETE` |
| LinkedIn: campaign group, campaign, creative | `PAUSED` | `PENDING_DELETION`; `DELETE` of a draft |

**Not in it, and why**

- **A lower budget, cap or bid, and an earlier end day.** A stop pauses; lowering an amount keeps the feature check. The request does not show
  the value it replaces, and the door cannot prove it without a new read or the caller's word.
- **Google's keywords, paused or removed.** An excluded keyword, audience or age group has the same resource name as a wanted one. Ending an
  exclusion shows ads to more people.
- **The end of a Microsoft insertion order.** It is an amount, and the next order may begin when this one ends.
- **Meta's `DELETED`.** No wire sends it, and it could also delete an automatic rule that stops ads.
- **LinkedIn's batch.** No wire sends a status with it.

No platform needs a removal through the manager's table to end spending: a pause of the campaign does it everywhere.

**The credential.** It opens at every stage. Renewing it is what fails. `refreshConnection` (`connectors/oauth/refresh.ts`, step 2,
`oauthFlowUsable`) asks for `connectors.core`, `connectors.oauth` and the connector's own feature, even for a token that is still good.

- While the token lives, a pause leaves with it, also in its last five minutes (`firstToken` in `connected.ts`). Tested.
- Once it has run out, or the platform answers `401`, the pause is `feature_off`. Tested. Google's and Microsoft's tokens last about an hour.
- The schedule `connections.oauth.refresh` does not renew it either when the plan lacks the features. It reads the plan and not the billing
  policy, so under a read-only policy it should go on renewing. Both are from reading the code, not from a test.
- Accounts under our manager are not affected.
- To close the gap, `connectors/` must let a refresh through for a request that only reduces. That folder was frozen for this step, and I did
  not hand it a false list of features.

**What TADS must do**

- Stop with `setStatus` `paused` on campaigns, ad groups or ads, as the wires build it, and nothing else in the request. Not with an amount, an
  end day or a Google keyword. Give `objects`, as for every change.
- Pause a connected account **before or as** the plan loses the features, not hours later. Treat `feature_off` on a pause as "not
  stopped: the sign-in has run out", and tell the customer to pause it at the platform.
- Do not read the object first or after: a read keeps the feature check. The platform's answer to the pause is all there is.
- Unpaid, locked and closed workspaces keep their features today, so there the door also lets a start through. Stopping that is TADS's.

## Deviations:

- **Two samples of `requests.ts` stay behind the feature check:** the removal of a Google keyword, and `endOrder` at Microsoft if it counts as
  a removal. The brief says each plain removal leaves, and also that the list holds only what the request itself proves; here the two
  disagree, and I took the side that cannot raise spending. To let Google's keyword through, add `adGroupCriterionOperation` to
  `GOOGLE_OBJECTS` and change the cases that expect the refusal.
- `support.ts` in the tests is not under "Owns": it got the shared helper that builds the five stages.
- The header names are compared too, which the brief does not ask for.
- No existing assertion was changed. No file under `packages/*/test/contract/` or `docs/contracts/` and no golden file changed.
- Vendor pages cannot be read from here: the forms are those of the wires and their fixtures.
- Reuse (rule 14): no search, all of it is specific to this contract. No screen was left out.

Skipped: none. The step has no live check.
