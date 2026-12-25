# TADRS04 · [after TADS, TADM] Check what was merged, and correct the plan

The first step after the pause. `main` with TADS and TADM is merged into this branch before it starts. It changes documents and at most the import lines of the free half; it builds nothing.

## Outcome

It is known, name by name and behaviour by behaviour, what the merged core gives this track and the five bindings; every later brief is corrected where the code came out otherwise; the free half runs in the merged tree.

## Read

- `autobuild/steps/TADR-common.md`; `C req Q41.1103 Q41.1519 Q41.2201 Q41.2208 Q41.2209 Q41.2210 Q41.2211`; B1 of `autobuild/SPEC.md` (`grep -n "^### B1"`)
- `grep -n "names that differ" docs/DECISIONS.md`; the lines `Provides:` and "Ready message" in `autobuild/archive/{TADK,TADS,TADM}/reports/` (`grep -rn`); TADKS19.md's ready message whole
- the merged `packages/server/src/advertising/{binding.ts,core,changes/claim.ts,accounts/connect.ts,managed}`, `packages/server/test/advertising/{sim,managed/sim}`, `tools/kpi/ads-server.mjs`, `tools/kpi/ads-managed.mjs`, the migrations 4110 to 4126; by `grep` first, never whole
- the table "Interfaces the waiting steps need" of `autobuild/PLAN_NOTES.md`; then `grep` the briefs TADRS05b to TADRS19 only for the names that came out differently. Never read them all

## Owns

- `docs/DECISIONS.md`
- `PS/*.ts`, `P/*.ts`, `CAP/*.ts` (import lines, and a type that must follow the merged one)

## Settled

Answer each point with file and line, "there", "there as <name>" or "missing":

1. **Q41.1519 part by part**: each member of `AdsBinding`, `ApplyStep`, `ApplyFacts`, `ErrorVerdict`, `refuse`, points 1 to 11; and that `owned` answers by kind **and** id. A missing part goes under `Missing behaviour:` with the exact need. **The step still ends `STATUS: DONE`**: finding what is missing is its work; the track session holds the run and asks.
2. **The claim**: its list of checks that may only refuse, after `guardChanges`; the reason `account`; `next_at`; whether pauses, `endPlan`, the stop switch and the watchdog pass through the same list. The export of point 7 against `claim.json` for every kind of `ChangeAction`.
3. **The simulated platforms**: `startSim`, `startWorld`, `startManagerSim`: what they take and give; that objects and accounts can be listed without a marker, archived ones too; where the real spending of an account without a cap is; how a person's change, a fee on top and a second tenant are made; what the traits of Meta's cap are.
4. **What the frame needs** (`PS/cases.ts`): **the row a request was sent for**: how a test reads what is in flight (the journal row in `sending`, its open step with `objectIds`, or the procedure's account); then, for each word of `World`, `Doing`, `Expected`, `End` how it is done with the merged code. A word that cannot be played: the correction of the case, for the chain session.
5. **Where places stand** (N1 to N8 of TADRS05a): `facts.campaign.targeting.places` before the first step; `targeting.places` in the input of `createCampaign`, `createAdGroup` and Microsoft's extra, and whether the core leaves them out of a create on a platform that keeps places on the ad group (then that create is not judged, the other is, and TADRS05b says so); `facts.account.origin`. **Where the label in a step's input comes from**: it must be the platform's own stored answer (`findTargets`, `findPlace`) for that id; name the row and how the wrapper reads it by id. A label from the plan, or an empty one: a missing behaviour.
6. **A step in doubt**: how the core finds it again (`nextStep`, by its key), that it reads back by `readBack`, `after` and `objectIds` **without calling `build` of the step in doubt**, and that a step whose `build` throws a refusal ends the change with that code.
7. **A change lowers**: the export of `@erp/ads` that `guard.ts` uses itself: name, arguments, and how the claim and the pure `nextStep` get its answer (a function over `facts`, or a member such as `facts.lowers`).
8. **TADM**: `settingSchemas` (its form against `capacitySchema`), `managedSettings.set`, `reasons.ts` and its order, `create.ts` (the place under the locks, before `ads_slot_take`), the task list (a task without a tenant, one for a platform), `choose-rules.ts` (24 hours), and the one named place in `deposit-job.ts` before money in is claimed.
9. **`platform.ads_routes`**: columns, `released_at`, `kept_closed`, that managed and connected accounts both have one, the kind `form`; the right name of "live"; the primary key.
10. **The start of the apps**: who calls `registerAdsBinding` today, and a way for a test to replace or remove a registered binding; `createApp`, `registerServerJobs`, `createAdminApp`; that a second registration throws. Also the feature keys and `LEAD_RULES`.
11. **The commands** in `autobuild/plan.json` from TADRS05b on: that each exists with these arguments, and how long KAD2, KAD3 and KAD17 take in full here.
12. **The rule of the United States** still stands: whether TADS holds a dated table of rates now (then the chain session decides; the constant is not lifted here).

The table of "Asks of the bindings" in `autobuild/PLAN_NOTES.md` is right as far as it names a form; what the merged code changes in it is said.

## Done when

- `docs/DECISIONS.md` has the section "TADR: names that differ from the specs", one line for each difference
- the report answers points 1 to 12 one by one (`Checked:`) and has `Missing behaviour:`, `Plan changes needed:` (step, old sentence, new sentence; "none" if none), `Cases to correct:` (file, case, old, new, reason; or "none"), `For the chain session:`
- `C needs`, `C types`, `C scope TADRS04` pass; `C apart PS/ CT/ packages/server/test/advertising/transport packages/server-admin/test/fleet tools/kpi/test/ads-bindings.test.ts tools/test/ads-live-run.test.ts` passes in the merged tree
- the full verify ended with exit 0: the first one over the merged `main`; the report has `Verify: exit 0`

## Out of scope

- Repairing or adding behaviour of another track; editing the plan or a brief (the orchestrator does it from the report, then replans); a stand-in for something missing.

## Review

By an agent that did not see the work: look up points 1, 2, 5, 6, 7 and 9 again in the code by yourself.
