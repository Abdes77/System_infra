# TADHS16c: review

No changes needed.

Verify: not run, nothing changed

`.tmp/verify-TADHS16c.log`, the builder's full run, ends with `exit 0`.

## What I checked

- **Results' pace key.** `paceKeyOf` is used where `sendForRow` builds the call, so `takeSlot` and `noteAnswer` get the same key; `noteRate` goes through it too. Of the calls built elsewhere, `page.ts` is Meta alone, and `discovery.ts` and `managed.ts` cannot reach the Data Manager's host. No row's account id can hold an `@`. The hold table takes keys of 100 characters: enough for Google's ids.
- **LinkedIn's `DELETE`.** The header passes with its own method only. For a managed row `LINKEDIN_DRAFT` takes the three kinds of `deleteDraft` (TADL2 Q41.1586), one id, no query, no body, and the row must have been vouched for. I ran 15 `DELETE` addresses of my own through the three looks: for a managed row only the two single drafts passed.
- **TikTok.** `call_to_action_id` is compared wherever it stands, as text, number, list or inner JSON, and is refused on a managed row without `objects`. `identity_authorized_bc_id` is still an identity; `/identity/get/` with our center is refused for a managed row also when the caller vouches for the center (`reach.test.ts`, an older test).
- **Reserve.** Read against `ads_pace_take` of migration 4100: a normal call and a `safety` call ask the same bucket with two limits, so both together stay within the rate. The cost is checked against the limit of its own priority before any database call.
- **Changed assertions.** Four in `pacing.test.ts`, each only in the number the reserve lowers and its title; all are named in the builder's report. No sample was changed or removed. No frozen contract file, migration or golden file changed.

## Left as it is

At the tenant's door, for a **connected** account, a `DELETE` of `/rest/adAccounts/<own>/%20`, `/rest/adAccounts/<own>/-` or `/rest/%20adAccounts/<own>` passes the account check. Not serious: these are not addresses of an account in LinkedIn's API as the wire knows it, no wire writes one, they name the tenant's own account with its own token, and they passed before this step. For a managed row all three are refused. I did not send any to LinkedIn.

## Commands I ran

- `pnpm test packages/server/test/advertising/transport packages/server/test/connectors/oauth-golden.test.ts packages/server/test/isolation/advertising-transport.test.ts`: 18 files, 1227 tests passed.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2668 cases, 0 failed; ...)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

I did not repeat the builder's six trials with broken source.
