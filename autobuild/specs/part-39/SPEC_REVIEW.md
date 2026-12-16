# Part 39: review of the track specs (second and last round)

Four independent critics read the 17 track specs on 16 December 2026 (brief:
`spec-critic-brief.md`; all on `opus` at `high`, a Fable pass is owed). Their reports are below as
they were returned. The rulings are at the end of this file, under "Rulings". The first round,
on the design, is `DESIGN_REVIEW.md`.

## Critic 1: the seams between the 17 specs

### Seam review of the 17 part-39 track specs

I worked by search across the 17 specs, the design, `spec-crosscheck.md` and the code, and changed no file. There are 14 findings, most important first. Small naming mismatches are grouped into finding 15.

#### 1. MUST: TLFR does not use what TLFK offers for groups, reachability, capacity and the cutoff (TLFR Q39.163, Q39.164, Q39.148; TLFK Q39.77, Q39.84, Q39.85; TLFF Q39.235, Q39.236)

- **What TLFK offers.** `src/index.ts` "appends `modelKinds`, `groupOf`, `capacityOf`, `reachabilityOf`" (TLFK:64).
  - `groupOf` is per offer: `inShare(testing.randomShare, identityKey, offerId, testing.salt)` (TLFK:158-160).
  - `reachabilityOf` gives `none` with `mobileRestricted` for a mobile number where the country pack forbids cold calls (TLFK:99-106).
  - `route` needs `ScoredLead` with `parentGroup`, `languages`, `reachability: {level, mobileRestricted}`, `excluded`, and `Capacity` with `usedHours`, `queuedElsewhere`, `pilotReached` (TLFK:162-167).
  - TLFK says "TLFR stores `cutoffRankValue` as the run's `counts.queueCutoffMinor`" (TLFK:267).
- **What TLFR does instead.**
  - It computes the group itself: "`random` when `shareBucket` of the plan's `testing.salt`, the identity key and `random` falls in `testing.randomShare`" (TLFR:286-288). The parts differ from TLFK's, so the two disagree on which leads are in the random group.
  - Reachability is "`verified_switchboard` when the listing phone normalises, else `none`" (TLFR:284-285), which ignores the mobile rule.
  - Capacity is "the settings' `capacity` times the plan's `capacityShare`" (TLFR:294).
  - TLFR names none of `groupOf`, `capacityOf`, `reachabilityOf` or a cutoff (grep finds 0 hits).
  - `RunCounts` (TLFR:116-121) has no `queueCutoffMinor`. TLFF reads it and says it will add it "to TLFR's routing report if missing" (TLFF:263, TLFFS12), which means editing TLFR's code.
- **Change.**
  - In TLFR Q39.163, replace the group sentence with: "`group` = `audit` for a lead with `decision.audit`, else `groupOf(plan.testing, identityKey, plan.offers[0].id)` (TLFK)".
  - Replace the reachability with: "`reachabilityOf({ phone: normalizePhone(listing phone) }, pack)` (TLFK) for every offer".
  - In Q39.164, state that `capacity` is `capacityOf(settings, plan, used)` and `scored` is `ScoredLead[]` with the members of TLFK Q39.85. Add: "`counts.queueCutoffMinor` = `Routing.cutoffRankValue`".
  - Add `queueCutoffMinor?: number` to `RunCounts` in Q39.148.
  - Remove "added to TLFR's routing report if missing" from TLFF:263 and TLFFS12.
  - TLFK Q39.84 should state which `offerId` the caller passes for the single `ScoringInput.group` (suggested: the plan's first offer).
  - Separately, leadrank's `in_group(share, campaign, company_id, offer, salt)` (`leadrank/tests/scoring_fixtures.py:140`) includes the plan. TLFK's `groupOf` leaves it out, yet its own test passes `'sc'`. TLFK should add the plan id: `groupOf(testing, planId, identityKey, offerId)`.

#### 2. MUST: the stored `name_city` key and the exclusion kinds differ between TLFI and TLFR (TLFI Q39.30, Q39.33; TLFR Q39.157, Q39.158, Q39.160)

- TLFI stores `nameCity` as `<country>:<cityKey>:<nameStd>` "exactly as stored in `leadfinder_business_keys.value`" (TLFI:102-106).
- TLFR looks up "`name_city` = `<country>|<normalised city>|<normalised name>`" (TLFR:246-247). With the two formats, no stored key would ever match.
- TLFI's `ExclusionEntry.kind` is `'business'|'place'|'registry'|'domain'|'phone'|'name'|'email'` (TLFI:135-136). TLFR's exclusion keys and suppressions use kinds `place, registry, domain, phone, name_city` (TLFR:218-220).
- **Change.**
  - TLFR:247: replace "`<country>|<normalised city>|<normalised name>`" with "TLFI's `nameCity` (`<country>:<cityKey>:<nameStd>`)".
  - TLFR Q39.157 and Q39.158: say the key rows are made with TLFI's `keysOf` and `businessKeyRows`.
  - TLFI Q39.33 and Q39.34: add kind `name_city` (compared with `keys.nameCity`) to `ExclusionEntry.kind`.

#### 3. MUST: the stage-2 hooks into the runner do not match (TLFE Q39.220, Q39.221; TLFG Q39.245, Q39.247, Q39.252; TLFR Q39.162)

- **Facts.** TLFE says "`factsOf(db, businessIds)` (in `runner/facts.ts`, exported from `runner/index.ts`) … the runner's `ScoringInput.facts` and filter environment take them" (TLFE:258-260). It never says how. TLFR takes facts only "from the listing overlaid by every provider added with `addFactProvider(...)` (`runner/facts-hook.ts`)" (TLFR:273-276).
- **Cursor.** TLFR has `{ step, after, state }` (TLFR:271). TLFE writes "cursor `{ step, after, crawls }`" (TLFE:246) and TLFG writes "`{ step, after, pending }`" (TLFG:129).
- **Signals and reachability.** TLFR offers no hook for these (`signals: []`, TLFR:284). TLFG says it "changes the one place where TLFR builds the input" (TLFG:272-273). TLFF and TLFG run in parallel and both change TLFR files.
- **Change.**
  - TLFE Q39.221: append "and is registered with `addFactProvider(factsOf)` (one line)".
  - TLFE:246: "the crawl states stay in the step's `state` (`{ crawls }`) of the cursor `{ step, after, state }`". Likewise TLFG:129 with `state: { pending }`.
  - TLFR Q39.162: also export `addSignalProvider((db, ids) => Promise<Record<id, SignalHit[]>>)` and `addReachabilityProvider((db, ids) => Promise<Record<id, Record<offerId, {level, mobileRestricted}>>>)`, used in Q39.163.
  - TLFG Q39.245 and Q39.252: register `signalHitsOf` and the people-based reachability through them. Rename TLFG's runner `reachabilityOf` (it collides with TLFK's pure `reachabilityOf`) to `reachabilityRowsOf`.
  - Delete TLFG:272-273.

#### 4. MUST: `stepKinds()` gets two definitions and three readers (TLFD Q39.98; TLFS Q39.120; TLFP Decisions; TLFR Q39.162)

- TLFD (merged before TLFP and TLFR) "appends `export function stepKinds(): Key[] { return ['filter']; }`" to `runner/index.ts` (TLFD:174-176).
- TLFR defines `stepKinds()` in `runner/steps/registry.ts`, "re-exported from `runner/index.ts`" (TLFR:265-266). That gives two exports of one name, a compile error. TLFR only plans to switch the stand-ins of TLFS and TLFP (TLFR:462-463) and does not know TLFD's.
- TLFS's `menus.get` uses "the steps of `runner/steps/index.ts` (created as an empty registry if TLFR has not made it)" (TLFS:186-188). TLFR's `steps/index.ts` only "imports one file per kind" and exports no list.
- TLFP's "if that export is absent, this track appends it" (TLFP:409-411) can never run, because TLFD is its need.
- **Change.**
  - TLFR Q39.162: "replaces TLFD's stand-in line in `runner/index.ts` with `export { defineRunnerStep, stepKinds } from './steps/registry.ts'`, and creates `runner/steps/index.ts`".
  - TLFS Q39.120: "with the stand-in list `['filter']` (TLFR switches it to `stepKinds()`)". Drop "created as an empty registry …" from TLFS:186-188, TLFS:259, TLFSS12 and the files list.
  - TLFP: replace TLFP:409-411 and the `runner/index.ts` file line with "reads TLFD's `stepKinds()`".

#### 5. MUST: TLFR's snapshot `features` is narrower than what TLFL and TLFT read (TLFR Q39.165; TLFL Decisions; TLFT needs)

- TLFR: "`features` (the facts used; for a `records` business only presence booleans of copied fields)" (TLFR:299-300).
- TLFL reads "features with `origins`, `source`, `segment`, the facts the levels use" (TLFL:349-351). TLFT reads "snapshots whose `features` hold the `ScoringInput` a score used" (TLFT:21).
- **Change** TLFR:299-300 to: "`features` = the `ScoringInput` the score used (`identityKey`, `facts` with each value's origin, `signals`, `reachability`, `segment`, `group`) plus `source` (the source entry id of the business's first raw row); for a `records` business, copied values are replaced by presence booleans".

#### 6. MUST: TLFL's acceptance runs a tool from a track it does not need (TLFL needs; TLFLS15, TLFLS20; design JSON)

- TLFL needs TLFR and TLFP and uses "TLFQ's `tools/kpi/lf4.mjs` if merged" (TLFL:18-19).
- TLFLS15 and TLFLS20 are proven unconditionally by `pnpm kpi:lf4 --tenants 100` (TLFL:381, 386).
- TLFQ also needs only TLFP and TLFR, so the two run in parallel and TLFL can reach acceptance with no `lf4.mjs`.
- **Change.**
  - TLFL needs: "TLFQ (and through it TLFR and TLFP)".
  - Delete "if merged" at TLFL:19.
  - Design:1739: `"needs": ["TLFQ"]`. Design:1526: "TLFL waits for TLFQ".

#### 7. MUST: TLFK uses TLFI without needing it (TLFK needs; TLFKS10, TLFKS14; design:1728, 1522)

- TLFK uses `shareBucket`, `inShare` and `tools/kpi/lf1.mjs` but says "TLFI is not a need: if it is not on `main`, the first step … waits for it" (TLFK:17-20, 255-258).
- A step cannot wait inside the chain. TLFI and TLFK both start after TLFA.
- **Change.**
  - TLFK needs: "TLFA, TLFI".
  - Delete TLFK:18-20 ("TLFI is not a need …") and Decision 1's waiting text.
  - Design:1728 `"needs": ["TLFA", "TLFI"]`; design:1522 "after TLFA: TLFI; after TLFI: TLFK".

#### 8. MUST: `lead.status` on create (TLFR Q39.167; TLFC Q39.44 and Decision 1; design 3.4 and section 11)

- TLFC: "`status` is not `required` … The field body has no default member … every part-39 writer sets `new` on create" (TLFC:94, 250-254). This is right on `main`: the inbox creates `lead` records without it.
- TLFR writes "`status` only by its default on create" (TLFR:321-322). No such default exists, so run-created leads would have no status, and TLFL's outcome map reads `lead.status`.
- **Change.**
  - TLFR:321-322: "`status` = `new` on create, never on update".
  - Design:533: "not required (no default member exists; every part-39 writer sets `new` on create)".
  - Design:1747, the ask to TINB4: replace "(required, default `new`, indexed)" with "(indexed; not required until TINB4's inbox writes `new`)".

#### 9. MUST: K2 permission rows go to one shared file in two specs (TLFP Q39.144; TLFL Q39.291; design:1052)

- TLFP:300 and TLFL:270 append to `packages/permissions/test/matrix/part-39.test.ts`.
- TLFB, TLFD, TLFR and TLFS each use `part-39-<track>.test.ts`. `tools/kpi/k2.mjs:7` loads every `packages/permissions/test/matrix/*.test.ts`, so per-track files work.
- **Change.**
  - TLFP:300 and TLFPS13: `part-39-tlfp.test.ts`. TLFL:270, 286 and TLFLS13: `part-39-tlfl.test.ts`.
  - Design:1052: "K2 matrix (one file per track, `packages/permissions/test/matrix/part-39-<track>.test.ts`)".

#### 10. SHOULD: wrong call signature and dead "adds it if absent" branches (TLFR Q39.156, Q39.170, Decisions, TLFRS14; TLFP Decisions)

- TLFD offers `acceptPlanVersion(tx: TenantWriteTx, planId, versionId)`, "run inside the caller's `commitChange`" (TLFD:160-162, 285-286).
- TLFR calls "`acceptPlanVersion(db, planId, versionId)` … (this track adds it in `store/accept.ts` when TLFD did not)" (TLFR:205-206). TLFD is TLFR's need, so the branch is dead and the call is wrong.
- `runUsage(db, runId)` is in TLFB (TLFB:121), yet TLFR:348-349 "adds it … when TLFB did not".
- TLFP's `activateVersion` "if TLFD's `savePlanVersion` does not set `active_version_id`" (TLFP:406-408) is dead: TLFD sets it (TLFD:154).
- **Change.**
  - TLFR:205-206: "calls `acceptPlanVersion(tx, planId, versionId)` (TLFD) inside the `commitChange` that writes the event that continues the run".
  - TLFR:348-349: "`runUsage(db, runId)` (TLFB)".
  - Delete TLFR:460-461, the `acceptPlanVersion`/`runUsage` items of TLFRS14, and TLFR:527 ("one export each, only if missing").
  - Delete TLFP:406-408 and TLFP:331's `store/index.ts` line.

#### 11. SHOULD: TLFL calls TLFR functions in forms TLFR does not define (TLFL Q39.272, Decisions; TLFR Q39.158, Q39.166)

- TLFL calls `suppress(db, keys, 'opt_out')` "where `keys` may name the business (`{ businessId }`)" and `leadOf(db, recordId) → { planId, businessId } | null` (TLFL:351-353, 95).
- TLFR's `suppress` takes only identity-kind keys (TLFR:218-221), and TLFR gives no return shape for `leadOf` (TLFR:311-312).
- **Change** TLFR Q39.158: "`suppress(db, keys: { kind, value }[] | { businessId }, list)`; with `businessId` the rows are that business's own key rows". TLFR Q39.166: "`leadOf(db, recordId): Promise<{ planId, businessId } | null>`".

#### 12. SHOULD: the runner's clock does not reach every budget call (TLFB Q39.55, Q39.56, Decisions; TLFS Q39.117; TLFR Q39.150; TLFQ)

- TLFR passes `runnerClock()` "as `{ now }` to `reserve`, `settle` and `monthUsage`" (TLFR:145). TLFQ relies on this for the KLF3 and KLF6 month-boundary runs (TLFQ:22-23, 115-118).
- TLFB gives `monthUsage(db)` with no options and only says in prose that "`reserve` and `settle` take `{ now }`" (TLFB:119, 349-350). The signatures at TLFB:96 and TLFB:112 have no slot for it.
- TLFS's `advanceSearch` reserves with no clock: its `ctx` has no `now` (TLFS:130-134). Sourcing reservations would land in the database-clock month while the runner reads the shifted month.
- **Change.**
  - TLFB: `reserve(db, input, opts?: { now?: Date })`, `settle(db, id, actualMinor, meters?, opts?: { now?: Date })`, `monthUsage(db, opts?: { now?: Date })`, each with `now` honoured only under `APP_ENV=test`.
  - TLFS `ctx` gains `now?: Date`, passed to every `reserve` and `settle`. TLFR passes `runnerClock()` in `ctx`.

#### 13. SHOULD: TLFS ships a stand-in that no track switches back (TLFS Q39.112, Decisions; design:1730)

- TLFS: "The role-email test is `normalizeEmail(email).role` … when merged; until then `stripForShare` removes every email" (TLFS:43, 250-251).
- No track is told to switch it back. Shared search results would lose role emails for every tenant, and TLFR's R23 record `email` (the listing's role address) comes from those items.
- **Change.**
  - TLFS needs: "TLFA, TLFB, TLFI".
  - Delete "if TLFI is merged" (TLFS:43) and TLFS:250-251's "until then …".
  - Design:1730 `"needs": ["TLFA", "TLFB", "TLFI"]`; design:1522 "after TLFA, TLFB and TLFI: TLFS".

#### 14. MUST: KLF1's `--db` path is built two incompatible ways (TLFR Q39.173; TLFI Q39.38)

- TLFI's frame loads `tools/kpi/lf1/<family>.mjs`, "all files of the folder when none is named". A family file exports `family`, `run` and "optionally, `runDb({ root })` for `--db` (TLFR adds it)" (TLFI:182-187).
- TLFR instead creates `tools/kpi/lf1/db.mjs`, "loaded by the frame when `--db` is given (this track adds that branch to the frame if TLFI did not)" (TLFR:380-381, TLFRS15).
- `db.mjs` in the families folder would be loaded as a family by every plain `pnpm kpi:lf1`, and TLFR would edit TLFI's frame.
- **Change** TLFR Q39.173: "adds `runDb` to `lf1/matching.mjs`, `lf1/filters.mjs` and `lf1/scoring.mjs` (shared helpers in `tools/kpi/lf-db.mjs`, outside the families folder); the frame is not changed". Fix TLFRS15 and the files list the same way.

#### 15. SHOULD: smaller naming and ownership mismatches

| # | Specs | Mismatch (evidence) | Change |
|---|---|---|---|
| a | TLFR, TLFT vs TLFK | Score reason text: TLFK `leadfinder.model.reason.<code>` (TLFK:148, 280); TLFR `leadfinder.runner.reason.` (TLFR:318-319, TLFRS12); TLFT `leadfinder.reasons.stage_model` (TLFT:128) | TLFR and TLFT use `leadfinder.model.reason.<code>`. TLFR writes no second copy of TLFK's texts. |
| b | TLFP vs TLFR | Workflow error code: TLFP fails every refusal as `leadfinder_refused` "unless TLFR added it first" (TLFP:260-262); TLFR never adds it and uses `leadfinder_not_included`, `leadfinder_run_active` (TLFR:375-376) | TLFP: refusal code = the refusal's reason (`leadfinder_not_included`, …). Drop "unless TLFR added it first". |
| c | Design 4.12 vs TLFR, TLFQ | Design:982 "Jobs … all feature `leadfinder.core`". The specs use `core` for `leadfinder.sweep` and `leadfinder.purge` (TLFR:446-449, TLFQ:281-283), correctly: `packages/jobs/src/schedules.ts:111` queues only for tenants with the job's feature. | Design:982: "feature `leadfinder.core`, except `leadfinder.sweep` and `leadfinder.purge` (`core`)". |
| d | TLFF vs TLFK | `optimisticRevenue?(prepared, input)` (TLFF:172) vs TLFK's `optimisticRevenue?(prepared, input, cutoffMinor?)` (TLFK:61); TLFK is always merged before TLFF | TLFF:171-173, 262 and TLFFS10: use TLFK's member and signature; delete "adds … if missing". |
| e | TLFE vs TLFF, TLFG | `askGate` placeholder has no signature (TLFE:255-257); TLFF fixes `askGate(db, { run, plan, prepared, business, stepId, tool, costMinor })` (TLFF:179); TLFG (parallel to TLFF) calls it | TLFE Q39.221 states that exact signature for the placeholder. |
| f | TLFE vs TLFB | TLFE uses the SQL functions `leadfinder_shared_block` and `leadfinder_shared_get` (TLFE:21-22, 164, 172) where TLFB offers `blockShared(keyHash, until)` and `getShared(kind, keyHash)` (TLFB:218-219) | TLFE uses `blockShared` and `getShared`. |
| g | TLFE, TLFG vs TLFQ | "the purge … also deletes" with no seam named (TLFE:261, TLFG:188) | Name TLFQ's `definePurgeEntry` (expiry parts) and `onBusinessesPurged` (per-business rows). |
| h | TLFP vs TLFF | `leadfinder_model_calls` checks `stage in ('filters','enrichment','scoring')` (TLFP:131); design 3.2 marks `stage` not null; TLFF's reader rows have no stage (TLFF:136) | TLFP Q39.127: "`stage` null for purpose `reader`, check `(purpose = 'plan') = (stage is not null)`". |
| i | TLFC vs TLFA | TLFA: namespace `leadfinder` in `NAMESPACES` "added by this track or by TLFC, whichever merges first" (TLFA:308-309). TLFC adds `leadfinder.store.errors.not_included` (TLFC:185) but never mentions `NAMESPACES`; `packages/i18n/test/i18n.test.ts:21` fails without it | TLFC Q39.48 and TLFCS07: add `'leadfinder'` to `NAMESPACES` (`packages/i18n/src/init.ts`) and to the list in `i18n.test.ts` when absent. |
| j | TLFB, TLFD | Both parallel tracks create the `leadfinder` entry of both contract index files "if the other has not" (TLFB:380-382, TLFD:214-216) | Give it to TLFB (it creates `leadfinder: { budget }`); TLFD adds its two members. |
| k | TLFR vs TLFS | TLFR does not name the ledger calls it must make: `recordPicks(tx, …)` and `markChunkRead(tx, {…})` "inside the `commitChange` that takes the chunk's leads in" (TLFS:98-104); TLFR says only "checked against TLFS's code" (TLFR:252-253) | TLFR Q39.159 and Q39.160 name both calls and their transaction. |
| l | TLFE, TLFG vs TLFQ | "adds the `--stage 2` mode … if TLFQ did not" (TLFE:269-270, TLFG:203-204); TLFQ already parses `--stage 2` and refuses it (TLFQ:201, 207) | "replaces TLFQ's `--stage 2` refusal in `lf3.mjs` / `lf4.mjs`". TLFE also names TLFQ's `WORLD_PARTS` and `LF_FAKES` for its sites and fake egress. |
| m | TLFB vs TLFQ | The KLF6 ledger reading id is unnamed (TLFB:280); TLFQ guesses "`KLF6-ledger`, or whatever id its frame …" (TLFQ:228, 307) | TLFB Q39.70: reading id `KLF6-ledger`. |

#### Asked about, checked, no change needed

- **`gen_random_uuid()` in TLFB's definer functions** follows platform precedent (`packages/db/migrations/platform/0003_platform_api.sql:259`, `handoff_create`). They are claim tokens, not row ids.
- **Fixed template ids** (TLFC `…039901`, TLFX `…000000000002`) follow `templates/crm/template.json:2` (`…000000000001`); no other spec uses those ids.
- **Uniqueness:**
  - Requirement ranges `Q39.1` to `Q39.300` are contiguous with no overlap.
  - Migration numbers 3900, 3901, 3910, 3920, 3930, 3940, 3950, 3960 and 3980 are each used by one track.
  - Each table is created by one track.
  - `kpi:lf1` to `lf6` and the lf1 family names are unique.
  - `optimisticRevenue` is offered by TLFK (see 15d).

#### Per spec

None of the specs was read in full; I worked by search. Finding numbers per spec:

- TLFA: 15i
- TLFI: 2, 7, 14
- TLFC: 8, 15i
- TLFB: 12, 15j, 15m
- TLFK: 1, 7, 15a, 15d
- TLFD: 4, 10, 15j
- TLFS: 4, 12, 13, 15k
- TLFP: 4, 9, 10, 15b, 15h
- TLFR: 1, 2, 3, 4, 5, 8, 10, 11, 12, 14, 15a, 15b, 15k
- TLFQ: 15l, 15m
- TLFX: no finding
- TLFE: 3, 15e, 15f, 15g, 15l
- TLFF: 1, 15d, 15h
- TLFG: 3, 15g, 15l
- TLFM: no finding
- TLFL: 5, 6, 9, 11
- TLFT: 5, 15a
- Design `docs/design/part-39.md`: 6, 7, 8, 9, 13, 15c
