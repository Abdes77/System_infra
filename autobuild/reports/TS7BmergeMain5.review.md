# TS7BmergeMain5: independent review of `docs/contracts/tenancy.md` as track TS7B joined it with `main`

Verdict: **the joined text is accepted, in both states.** Neither merge lost, changed or doubled a
line of either side, no clause of one side contradicts a clause of the other, and the code at
ca9bbc4966 does what the track's six changed places say. Three remarks below are not contradictions
and need no change of the file.

The reviewer built nothing of track TS7B and did not see the work. Model: Claude Fable 5.2
(`claude-fable-5-2`). Nothing was changed but this file and the security review beside it
(`autobuild/archive/TS7B/reports/TS7B-security-review-5.md`); nothing is committed.

## The file and its two joined states

The one frozen file the track changes against `main` is `docs/contracts/tenancy.md`
(`git diff 5067f0a710 HEAD --stat -- 'packages/*/test/contract' docs/contracts`: that file alone,
7 lines added, 2 removed). No file under `packages/*/test/contract/` differs from `main`.

| State | sha256 of `docs/contracts/tenancy.md` | Where |
| --- | --- | --- |
| base of the third merge | 3551e7cfea44ad49d3e517780fc85d1372e16a52e3e06d025b5e35f001ddc18d | 9139aec1b |
| the track before it | ed72bde0dc67245020d23b691706ad305e18a36c8769c9d705ad16df0a451445 | 42cf304c08 |
| `main` at the third merge, and the base of the fifth | 371461f1d9f74478ac83b6878f31fdb27548ba32ec282701a3af22ee5714cc1a | 70fff32fea, cc4631227 |
| **joined on 24 December** | **acfed14424f2719c4021e8dfa9ce75d59735d84b0457ad1fb383eff8e10451fd** | merge 899284d9d, and b0c04a8bf0 |
| `main` at the fifth merge | 3c7bd47354d5fecbd0a1686aebb9c5d922d04e7055f4c0a6eadd195672dac9fe | 5067f0a710 |
| **joined on 29 December, as it stands** | **1e698245d63e529dca059d2073788f09f07eca15206769c79a6df1cc9bcdb3c4** | merge b57e42c367, HEAD ca9bbc4966 |

I hashed all six myself from git. The record lines are `docs/DECISIONS.md` line 11275 (acfed144…,
a change record that names this report) and line 15885 (1e698245…, a merge line of acfed144… and
3c7bd473…). Line 11275 names the clauses rightly: the track's in §3, §4.1 and §6.3, `main`'s in §1,
§6.1, §6.5, §6.6, §6.8 and §6.9.

## What was compared

1. **Nothing lost, nothing changed twice, by lines.** For each merge the lines one side changed
   against the base were compared with the lines by which the joined file differs from the other
   side. Third merge: `diff base track` equals `diff main joined`, and `diff base main` equals
   `diff track joined`. Fifth merge (base 371461f1…): `diff base main` equals `diff acfed144 now`,
   and `diff base acfed144` equals `diff main now`. All four comparisons are empty, so each joined
   text is exactly one side plus the other side's changes, and no line was changed by both.
2. **Each side's changes, read.** The track's, the same six in both states: the row
   `provision_tenant` of §3 (the signup's region, `NO_DATABASE`), the new rows `regions_open`,
   `signup_set_region`, `sweep_region_tenants` and `billing_notices_claim_region` of §3, one
   sentence in §4.1 (the region guard of the role `client`, `withCrossRegion`), one sentence at the
   end of §6.3 (the founder at the redeem in a regional deployment). `main`'s before the third
   merge: the sign-in rows of §1.3, §6.1, §6.5, §6.6 and the new §6.8 and §6.9 (company sign-on,
   the public API). `main`'s before the fifth: "Five login roles" and the new §1.10
   (`erp_finder_import`), §1.4 and §1.7 (grants, `door_*`, the totals functions, the purge
   functions, `dispatch_endpoint`), §2.1, §2.5, the new rows `database_tenants`, `meter_*`,
   `database_touch`, `dispatch_endpoint`, `experiment*` and `door_*` of §3, §6.2 and §6.5 (a saved
   network list and a saved sign-in policy hold whatever feature keys the tenant has), §6.9, and two
   test helpers of §9.
3. **The track's six places against the code at HEAD**: migrations 3110 and 3111 (the bodies of
   `regions_open`, `signup_set_region`, `sweep_region_tenants`, the insert of `provision_tenant`),
   `packages/db/src/tenant-db.ts` (`assertServedRegion`, `guardRegion`, the reporting copy),
   `packages/db/src/registry.ts` (`databaseRegion`), `packages/server/src/auth/handoff.ts`
   (`founderAtRedeem`, `handoffPolicyFor`), `packages/server/src/routes/handoff.ts` (`redeemSelf`),
   `packages/server/src/auth/signin-policy.ts` (`policyOf`).

## Where the two sides meet, and why they do not contradict

| Place | The track says | `main` says | Judged |
| --- | --- | --- | --- |
| §6.3 and §6.5 | the founder is judged once more only while "no stored sign-in policy of the tenant is in force (policy version 0, §6.5)" | since the fifth merge a saved row holds whatever feature keys the tenant has | Agree, and closer than before: `policyOf` now always reads the row and answers `version` 0 only without one, so "version 0" and "no stored policy in force" are the same thing. `founderAtRedeem` ends at any other version. |
| §6.3 and §6.9 | the redeem of another region counts the emailed code as proven for a passkey, Google or Microsoft | a carried sign-in holding `sso` is refused at `tenants.handoff`, at the redemption and by the session hook | Agree at the redemption and the hook: `handoffRefusal` refuses `sso` first, also in the second judgement, and `founderProof` only adds a method. See remark 1 for `tenants.handoff`. |
| §6.2 and §6.3 | (nothing) | a saved network list holds whatever keys | `redeemSelf` asks `networkRefuses` before the policy and before the founder's rule, in every region. |
| §4.1 | the role `client` is refused a database of another serving region before any connection | the pool's URL comes from the environment, else the sealed credential; the reporting copy of TS9A in the paragraph after | Agree: `guardRegion` stands before the environment's URL, before the sealed credential and before the copy's URL. The EU deployment counting `main` as its own while the list cannot be read (the fifth merge's repair) stays inside the sentence: `main` is `eu` by migration 0002 and its region and id are fixed by trigger (3111, 3114). |
| §3 and §1.7 | `regions_open`: `erp_admin` may only read `platform.regions` | `erp_admin` has table privileges on `platform`; `EXECUTE` on every function "except those that are `erp_client`'s alone" | The row is a stated exception, as §1.7 itself makes one for `platform.database_credentials`; migration 3110 revokes insert, update and delete. The track's four functions are granted to both app roles, so the new exception of §1.7 does not touch them. |
| §3 `sweep_tenants`, §1.3, §5.4, §8 | `sweep_region_tenants` beside it | `sweep_tenants` stays granted to `erp_client`, `processOutbox` and the online steps walk by it | Agree with the code: the grant is still needed (the EU's fall-back while the new function is missing), `processOutbox` without a tenant and `forEachTenant` still call `sweep_tenants`. |

## Remarks (no change asked)

1. §6.9 says a carried company sign-in is refused "at `tenants.handoff`". For a workspace of another
   region `tenants.handoff` judges nothing (`handoffPolicyFor` answers null) and leaves it to the
   redeem. No such hand-off can be asked for: the procedure is served on the platform address only
   and §6.9's own first sentence says no session with `sso` exists there. The sentence is true of
   every reachable case; it is the redeem and the session hook that hold in the other region.
2. The founder's sentence of §6.3 does not say that the person must still be a member; the code
   asks it (`isMember` in `founderAtRedeem`), so the code lets in fewer than the text, never more.
3. The contract speaks of regions only for the pools of the role `client` (§4.1). That a worker's
   lanes, the drain pass and the dispatch credentials it opens are those of the deployment's region
   (`queueDatabases`, since the fifth merge) stands in `docs/design/part-31.md` 2.19 and
   `docs/ARCHITECTURE.md`, not here; §1.7 and the row `dispatch_endpoint` grant the read of any
   database's `dispatch` credential to both app roles, as `database_endpoint` does for the client's
   own. That is the known rest of one shared platform database (`docs/THREAT_MODEL.md`, RG-2), and
   no clause of either side says otherwise.

## Commands

- `git show <commit>:docs/contracts/tenancy.md | sha256sum` for the six states; `diff` of the six
  texts as described under "What was compared"; a word-level diff of both of `main`'s changes.
- `git log -p --follow` was not needed beyond these states: the track's side did not change between
  899284d9d and b0c04a8bf0 (same hash), `main`'s side is one diff from 371461f1… to 3c7bd473….
- `pnpm test packages/db/test/regions/guard.test.ts packages/server/test/regions/handoff.test.ts`
  with seven other files of the regions: 9 files, 149 cases, all passed.
- `node tools/checks/frozen.mjs --reviewed`, before this file: its one error was that this file did
  not exist.
