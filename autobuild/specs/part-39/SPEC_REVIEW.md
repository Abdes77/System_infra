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

## Critic 4: the specs of stages 2 to 4 (TLFE, TLFF, TLFG, TLFM, TLFL, TLFT)

Critic report: track specs TLFE, TLFF, TLFG, TLFM, TLFL and TLFT (part 39). I changed no file and ran no server or test suite. Each finding below was checked against the spec, the design, the code or leadrank at 0ac1c1e.

**1. MUST. TLFE Q39.213/Q39.214, TLFG Q39.246, TLFF Q39.226: shared lookups carry tenant-written inputs and a fetch time.**
- **Keys from tenant data.** Q39.213 keys every public tool by `{ tool, version, params, public key }` and stores "the ToolResult only". The page tools of Q39.214 are public, and `page_pattern` takes `patterns`. Custom facts' `collect` params are planner-written from the brief (design 4.1 `facts`). So a tenant's custom pattern decides a shared key and a shared object. Design 3.1 forbids this: "No key holds … a question written from a brief".
- **Same for TLFG.** The six off-site tools take `params: { patterns: 'regex', maxAgeDays }`, and custom signals (`SignalDef`) are planner-written too. The text says they are "keyed by the domain or registry id". If `patterns` is left out of the key, tenant B receives the ToolResult computed with tenant A's patterns: a wrong answer, and A's data reaching B.
- **Fetch time.** `ToolResult.observedAt` (design 4.5) is stored and handed back on reuse. That breaks R7 ("no fetch time") and attack case 5: a fresh and a reused answer differ.
- **Change TLFE Q39.213** to: "Only tools that make a request (cost `request` or `paid`) and whose params are fixed by the catalog use the shared store. Page tools never do: they read the shared digest and compute per tenant. The stored content is the ToolResult without `observedAt`; the reader sets `observedAt` to its own now."
- **Change TLFG Q39.246** to: "The shared lookup holds the stripped off-site items (date, url, text) keyed by `{ tool, version, public key, maxAgeDays }`. `patterns` never enter the key; matching runs per tenant after the read."
- **Design 3.1:** add "params that a plan may write (patterns, questions) never enter a key".

**2. MUST. TLFE Q39.211, TLFF Q39.226/Q39.229: a rendered site is handed out free and is written under the wrong kind.**
- **Free reuse.** Q39.211 says: "When the digest's state is `js_only` and the `'rendered-1'` key is `ready` … that digest is returned instead." Any tenant then gets a digest another tenant paid for, at no charge. This breaks R7 and attack case 5 ("costs B exactly what A's fresh one cost"), and it shows that someone rendered the site.
- **Wrong kind.** Q39.226 makes every `apify` tool call `claimShared('lookup', key, 600)` with TTL `ttlDays` (28). Q39.229 requires kind `site` with a `'rendered-1'` site key, and site entries are capped at 1,209,600 s (design 3.1).
- **Change Q39.211:** delete the "rendered-1 … returned instead" sentence. Replace it with: "a `js_only` digest is returned as is; TLFF's rendered-site tool replaces it for the run that bought it."
- **Change Q39.229:** add "`apify_rendered_site` claims kind `site` with key `{ host, digestVersion: 'rendered-1', maxPages }`, TTL at most 14 days. A `fresh` claim is reserved and settled at the stored `cost_minor` like any lookup."

**3. MUST. TLFL Q39.272: an opt-out can be lost for good.**
- The spec says: "An `opt_out` of a known business then calls the runner's `suppress`" after the `commitChange`. It also says a repeated event "returns `{ id, duplicate: true }` and changes nothing".
- A crash between the commit and `suppress` therefore loses the suppression permanently, because the retry is a duplicate. This is a legal do-not-contact obligation.
- **Change to:** "For an `opt_out` with a known business, `suppress(db, keys, 'opt_out')` is called after the commit also when the event is a duplicate (it is idempotent)." Add a test that kills the call between commit and `suppress`, then retries.

**4. MUST. TLFG Q39.250/Q39.251/Q39.255: country rules on names not enforced as in leadrank.**
- Where `storeNamedContacts` is false, TLFG nulls only `full_name`. It still stores the guessed address built from the name (`jan.devries@`, `mx_valid_guess`), and the purge blanks only `full_name`.
- leadrank `privacy.py` lines 7–10 also blank "a guessed address (`mx_valid_guess`: it is built from the name)". The owner's default is "country rules … enforced as in leadrank".
- **Add to Q39.251:** "where the pack's `storeNamedContacts` is false no guess is made or stored."
- **Q39.255:** "…blanks `full_name`, and `email` where `email_status = 'mx_valid_guess'`, where that pack's `storeNamedContacts` is false."
- Add a test of both to TLFGS11 and TLFGS15.

**5. MUST. TLFF Q39.231: a reader call can outlive its slice and be paid for repeatedly.**
- `timeoutMs: 15000` is fixed. The step works on 32 businesses for up to 18 s, and `RUN_LIMIT_MS` is 20,000 (`packages/jobs/src/run.ts:51`).
- A call started after about 4 s outlives the slice. The job is killed, the `started` row is settled at its estimate and marked `lost`, and per R10 a new call is started: money spent with no answer, possibly again and again.
- **Change to:** "`timeoutMs = min(15000, deadline − now − 1500)`; when that is below 8,000 no call starts (`{ pending }`, next slice)." Add a test with a call started 12 s into a slice.

**6. MUST. TLFF Q39.227, TLFM Q39.260/Q39.262, TLFE Q39.208/Q39.210: `pnpm check` (`no-crm-code`) fails as written.**
- `tools/checks/no-crm-code.mjs` refuses `company`, `contact` and `deal` as identifiers or as whole words in strings under `packages/*/src`.
- TLFF: the actor id `b2bsearch~domain-to-company` would sit in an entry under `packages/leadfinder/src/tools/entries/`.
- TLFM: the `apify_nationalevacaturebank_nl` fixture item's name is the field `company` (`item.company` is an identifier token).
- TLFE: page kind `contact` (Q39.208, and `contactPages` kinds in Q39.210). TLFA already renamed it `contact_page` (TLFA spec lines 82 and 393).
- **Change:**
  - TLFE: use `contact_page` everywhere.
  - TLFF and TLFM: "actor ids and vendor field names holding those words are read from a data file `packages/leadfinder/data/vendor-names.json` (outside `src`, as TLFA did for `renames.json`)".
  - Also in TLFM Q39.270: the catalog key `leadfinder.sources.<entry id>` disagrees with TLFA's `leadfinder.sources.source.<id>`; use TLFA's.

**7. MUST. TLFL Q39.290: KLF1 family `outcomes` cannot reach its target.**
- `outcomes_basic_expected.csv` has 40 attempts; 8 have no `snapshot_id` (arm `manual` 5, `historic` 3).
- Q39.276 opens attempts only "after a snapshot of that business in that plan", so at most 32/40 = 80 % can match. The spec says "an unexplained difference … fails".
- leadrank also has 12 `meeting_held` events; the conversion maps only "meeting booked".
- **Change:**
  - "The comparison covers the 32 rows with a `snapshot_id`. The 8 others (arms `manual`, `historic`) are one `differences.json` entry each and are left out of the denominator."
  - Add "`meeting_held` → `meeting`" to the conversion list.

**8. MUST. TLFL (and design "Tracks" TLFL): two jobs other specs hand to TLFL are built by nobody.**
- **Lost cooldowns.** TLFR's spec says: "Lost cooldowns are passed empty in stage 1; TLFL adds them from outcomes." TLFL has no requirement for them, so `LOST_COOLDOWN` (TLFI) never fires and `lostCooldownDays` of the plan is dead.
  - Add Q39.27x: "`lostOf(db, planId, businessIds) → [{ businessId, closedAt, reason }]` (latest `lost` attempt) in `learning/index.ts`, given to the runner's guard through one registration line, as `addFactProvider` does."
- **Learned signer roles.** TLFG ("Learned signer roles from won deals (TLFL)") and TLFF hand these to TLFL. TLFL lists `signer_role` as not computed, and design 4.9 has no member for it.
  - Either add `signerRole?: Key` to `OutcomeEvent` with the learned ranking in TLFL, or write it under design "What is not ported" and remove "(TLFL)" from TLFG and TLFF.

**9. MUST. TLFE Q39.206/TLFES02: the TKNW cases are not buildable as written, and case 2 makes a second crawler.**
- **Numbering.** Q39.206 numbers "1. TKNW late: the track does not start". TLFES02 then produces "Case 1: a test that pins `crawlSite`'s shape", and `PageRead` says "in case 1 TKNW's shape is used". The expected case (TKNW merged *with* `crawlSite`) has no number.
- **Second crawl loop.** Case 2 adds `crawlSite` while "TKNW's job `knowledge.crawl` and its tests are not changed". TKNW's spec Q37.5 has its own fetch loop in `knowledge/crawl.ts`, so this is a second crawl loop.
- **Frontier gaps.** TKNW's `frontier.ts` (Q37.1: "same-site links, depth 3, at most 60 pages") has no caller priority and no sitemap seeding, and the spec does not say where those go.
- **Change:**
  - Renumber: "0. TKNW merged with `crawlSite`: a test pins its shape".
  - Case 2: "`crawlSite` takes TKNW's loop out of `knowledge/crawl.ts` (that job then calls `crawlSite`, with its tests unchanged as the proof). `frontier.ts` gains an optional `priority` and a sitemap seed additively, its tests unchanged."

**10. MUST. TLFE Q39.207 (and design 3.2 row TLFE): money without a currency.**
- The spec has "money as `cost_minor bigint` (USD)" and no currency column.
- CLAUDE.md: "Money is stored in minor units with a currency code". Design section 3: "Money is `bigint` minor units with a `currency` column".
- **Add to `leadfinder_fact_candidates`:** `currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$')`. Correct design 3.2 the same way.

**11. SHOULD. TLFL Q39.272/Q39.274/Q39.283, TLFLS20: the daily job starts itself again and can skip changes.**
- **Starts itself.** The daily reader writes through `recordOutcomes`, which raises `leadfinder.numbers.due` when a plan reaches 50 closing events. The backfill therefore fires due events from inside the job. Each due event starts a concurrent job that reads the whole tenant again and publishes a second version that day (and TLFT retrains on it).
  - Change: "events written by the daily job raise no `numbers.due` (its own `publish` phase follows)".
  - Write "reach exactly 50" as "go from below 50 to 50 or more".
- **Skipped changes.** An `updatedAt` cursor misses a record whose transaction committed after the reader passed its `updated_at`.
  - Change: "list only records with `updatedAt` ≤ job start − 5 minutes; the cursor never passes that horizon".
- **Missing check.** TLFLS20 lacks `pnpm kpi:jobs --gate`, which design section 9 requires where a job is added; add it.

**12. SHOULD. TLFF Q39.226/Q39.227, TLFE Q39.221: paid lookups have no upper bound and are bought again.**
- **No result limit.** A `perResult` bound sets "result and charge limits" (design 4.5) from a result limit. No tool entry has one, so neither the estimate nor the charge limit can be computed.
  - Add to Q39.227: "each lookup entry has `resultLimit` (1 for company, northdata, tech stack, facebook; the digest's `maxPages` for the rendered site); estimate = `perRunMinor + ceil(resultLimit × perResultMicros / 10000)`".
- **Bought again.** Q39.221 asks each tool "once per business and run", so the next run buys the same lookup again (at stored cost) while the tenant holds an unexpired candidate.
  - Add: "a tool is skipped for a business that has an unexpired candidate with that `origin_id`".

**13. SHOULD. TLFF Q39.227/Q39.229: vendor fetches get around a site's block.**
- TLFE Q39.212 says "Nothing is evaded: no retry with another agent, no proxy". The owner's limits include "no block evasion".
- `apify_tech_stack` and `apify_rendered_site` fetch the business's own site through Apify's agents and proxies, with no check of the 7-day cooldown.
- **Add:** "tools that fetch the business's own host through a vendor answer `not_checked` (`site_blocked`) when its site key is blocked or its digest state is `blocked`".

**14. SHOULD. TLFE Q39.209 / TLFG Q39.248: both create the title matcher.**
- TLFE's person finder needs "a title the roles data knows" (leadrank `people.py` uses `TitleMatcher` from `roles.py`, which TLFE lists).
- TLFG then creates `people/roles.ts`, "leadrank's title matcher in its languages".
- **Change TLFE Q39.209:** "…ports `roles.py`'s title matcher to `packages/leadfinder/src/people/roles.ts`". **TLFG Q39.248:** "on TLFE's finder and title matcher (`people/roles.ts`)".

**15. SHOULD. TLFT Q39.299/TLFTS05: the "byte-equal to the code before this track" test has no reference.**
- After TLFTS05 changes TLFK's probability code, both sides of the comparison run the new code, so the test passes whatever was changed.
- **Add to TLFTS02** (before any change): "write `packages/leadfinder/test/stage-models/golden/{scoring_100,pilot_60,world_1000}.json` from main's code (outputs, draws digest, reasons)". `use.test.ts` compares against those files.

**Per spec:**
- TLFE: 1, 2, 6, 9, 10, 12, 14
- TLFF: 1, 2, 5, 6, 12, 13
- TLFG: 1, 4, 14
- TLFM: 6
- TLFL: 3, 7, 8, 11
- TLFT: 15

## Critic 3: the specs of the stage 1 flow and the template track (TLFS, TLFP, TLFR, TLFQ, TLFX)

I read TLFS, TLFP, TLFR, TLFQ and TLFX in full and checked them against the design, the review and the code. I found 15 problems: 10 MUST and 5 SHOULD. TLFX has none. I changed no file.

**1. MUST. TLFR Q39.168: a run's second pass, after `waiting_budget`, records CRM customers as leads.**
- Evidence: Q39.168 runs `cleanup` (deletes the run's exclusion keys), then moves the run to `waiting_budget` "with `resume_at` …, phase `sourcing`, `counts.pass` + 1" (line 327). `exclusions` is never run again, so pass 2's guard (Q39.161) sees no customer, open-deal or existing-lead keys.
- Change: replace "phase `sourcing`" with "phase `exclusions` (the CRM keys are copied afresh; `check` is not repeated)". Add to Q39.168: "every pass ends with `cleanup`". Add a test to `run.test.ts`: a customer that first appears in pass 2 is excluded.

**2. MUST. TLFP Q39.134 and design 4.12: the 300 s planner job sits on `automation`, which blocks every other job there.**
- Evidence: `packages/db/src/queue.ts:152-158` gives `automation` `perWorker: 4, perTenant: 1`. `send` sets `group: { id: clean.tenantId }` (line 994). The queue's jobs are all the workflow jobs (`workflows-trigger/step/fire/escalate/arm`) and the inbox jobs.
- Effect: one planning slice holds the tenant's only automation slot for up to 300 s, and an attempt is 3 to 9 such slices. Four tenants planning at once fill a worker's automation slots for everybody. The spec's "Jobs without the member are sent exactly as today" (line 83) misses this.
- Change (design 4.12 and TLFP): add a work queue `ai` to `WORK_QUEUES` and `QUEUE_SETTINGS` (`perWorker: 8`, `perTenant: 1`, `attempts: 5`, retry 30 s to 3,600 s, polling 2 s), handled by `ensureQueues` and the worker. Put `leadfinder.plan` on it. Add a KJ test that a workflow job of the same tenant runs while a planner slice is running. If the owner prefers no new queue, the spec must at least state the blocking and measure it.

**3. MUST. TLFS Q39.114: a vendor start that is not recorded is started again by the same claimant.**
- Evidence: "takes an `apify_runs` lease …, calls `markStarted`, `sharedStarted(startingRef(now))`, starts, and records the vendor run id … in `work`" (lines 139-141).
- The `findRun` lookup applies only to an `adoptRef` from a takeover. The same tenant's next slice is still within the 600 s claim, finds no run id in `work`, and starts again. That pays twice and can push the run over its cap.
- Change: insert before "starts": "in one `commitChange` it first stores in `work` the lease id, `startingAt` (the marker time) and `starts + 1`; a call that finds `startingAt` without a vendor run id first looks the run up with `findRun(actorId, input, startingAt − 2 minutes)` and adopts it, and starts only when none is found and `starts < 3`."
- Add the case "killed between start and record" to `advance-start.test.ts`.

**4. MUST. TLFS Q39.116 and Q39.113, and TLFR Q39.151: a search is reserved again under a key that a settled reservation still holds, and `failRun` leaves search rows inconsistent with the money.**
- Evidence:
  - Q39.116: "returns the search to `pending` with a new reservation" (line 158).
  - TLFB Q39.55: "A second call with the same `purposeKey` returns the reservation that is not released" (TLFB line 106). Q39.56: "another amount is `CONFLICT reservation_settled`" (line 116).
  - The suffix `#<attempt>` is defined only for FAILED retries (TLFS Decisions).
  - `failRun` settles or releases the run's reservations but never touches its `leadfinder_searches` rows. They stay `running` or `reading` with a settled reservation. Q39.107 and Decision line 257 ("A failed or `reading` search is not picked again") then lose them for the plan, and any later `advanceSearch` on them would settle again.
- Change in TLFS: "every reservation after the first of a search uses `purposeKey` `search:<planId>:<keyHash>#<n>`, with `n` = `work.reservations + 1`, kept in `work` (failed retry, lost generation, re-pick after a released or settled reservation)."
- Change in TLFR Q39.151: "`failRun` also sets each search row of the run in `pending` or `running` to `failed` (error `run_failed`) once its reservation is settled or released, and leaves `reading` rows `reading`."
- Change to TLFS Q39.107 and Decision line 257: "a `reading` row of an earlier run is continued by the next run with no reservation."

**5. MUST. TLFR Q39.166: recording cannot tell "ids stored, create not done" from "recorded".**
- Evidence: "the lead row first gets `record_id` … then … create …; a repeated slice replays the same command. A lead whose row has a `record_id` is updated with `store.get` then `update`" (lines 304-307). The state `recorded` is never set anywhere in the requirement.
- A slice killed after storing the ids takes the update path. `store.get` gives `NotFoundError`, so the lead is lost or the run fails.
- Change:
  - "After `create` returns, one `commitChange` sets the lead `recorded` (event `leadfinder.run.progress`)."
  - "A row in state `passed` with a `record_id` replays `create` with its stored ids; if the command log no longer holds it (14 days) and the id exists, it continues as an update."
  - "Only `recorded` rows take the update path. That path stores the new `command_id` together with `last_run_id` and `counts.pass`, and reuses it when those equal the current run's."
- Test: killed after each of the three commits.

**6. MUST. `sourcing.maxResultsPerRun` is enforced by no spec.**
- Evidence: TLFS Decisions say "`maxResultsPerRun` is enforced by the runner, not by the picker" (line 256). TLFR never mentions it.
- Design 4.1 (line 592) and "Scale" ("the results ceiling bounds the free work") require it. Free sources (`records`, adapters) have no other bound per run.
- Change to TLFR Q39.159: "No new pick is made once `counts.raw` reaches `sourcing.maxResultsPerRun`; searches already started are read to their end, so a run exceeds it by at most one search's `resultLimit`." Test in `sourcing.test.ts`.

**7. MUST. TLFP Q39.132 and TLFR Q39.151 ask for single transactions that TLFB's functions cannot join.**
- Evidence:
  - TLFP: "in one `commitChange` …: `reserve(…)`, `markStarted`, and the model-call row" (line 182ff).
  - TLFR: `failRun(tx, …)` "in the same transaction releases … and settles" (line 155).
  - TLFB's `reserve(db, …)`, `markStarted(db, id)`, `settle(db, …)` and `release(db, id)` each commit themselves (TLFB lines 98 and 110-112).
- With a fresh `callId`, a crash after `reserve` leaves `ai:<callId>` reserved forever (KLF6's "0 reservations left open").
- Change for TLFP: "The slice's lease commit stores `callId` (`newId()`) on the attempt (`report.callId`). Then `reserve` with `ai:<callId>` (repeat-safe by key). Then one `commitChange` inserts the `started` call row (on conflict do nothing). Then `markStarted`. Then the call. A repeated slice:
  - with a row and an unstarted reservation, starts the call;
  - with a started one, applies Q39.133;
  - with no row, resumes at `reserve`."
- Change for TLFR Q39.151: "`failRun` first settles or releases each reservation through TLFB (each repeat-safe, its own commit), then writes `failed` in one `commitChange`; a crash in between leaves the run active, and the next slice or the sweep repeats `failRun`."
- Same wording in Q39.159 for stop.

**8. MUST. TLFR Q39.162, TLFS Q39.120 and TLFP: three stand-ins for the steps menu collide, and TLFR's starting point is wrong.**
- Evidence:
  - TLFR line 89 says the track starts from an "empty `runner/index.ts` (TLFC)". But TLFD, which TLFR needs, appends `export function stepKinds(): Key[] { return ['filter']; }` there (TLFD lines 174-175).
  - TLFR then re-exports `stepKinds` from `steps/registry.ts`, a duplicate export that does not compile.
  - TLFS instead creates `runner/steps/index.ts` "as an empty registry" (line 187), which gives `steps: []` while publishing validates with `['filter']`.
  - TLFP appends TLFD's line too (Decision line 409).
- Change:
  - TLFS: delete "created as an empty registry …" and use `stepKinds()` of `runner/index.ts`, appending TLFD's exact line if absent. Do not create `runner/steps/index.ts`.
  - TLFR line 89: "`runner/index.ts` holds TLFD's stand-in `stepKinds()`".
  - TLFR Q39.162: "this track replaces that one line by `export { stepKinds, defineRunnerStep } from './steps/registry.ts'` (the only edit of another track's line, named here)". Delete the sentence about changing TLFS's and TLFP's lists.

**9. MUST. TLFS Q39.111 and Q39.105: a vendor run that never ends keeps a run alive forever.**
- Evidence:
  - `apifyRunOptions` sets `timeoutSecs` only for `compute` bounds (lines 66-69).
  - `poll` maps `RUNNING` to running with no age limit (line 119).
  - Each poll is a slice, so the sweep never sees a stall. R20 says "a run can neither hang".
- Change:
  - Q39.105: "`apifyRunOptions` always sets `timeoutSecs` (`entry.apify.bound.timeoutSecs` or 3,600)".
  - Q39.114: "a vendor run still running `timeoutSecs` + 600 s after `work.startedAt` is aborted as in Q39.118, settled at its real cost and then follows the FAILED retry path".
  - Add the case to `flow.test.ts`.

**10. MUST. TLFR Q39.157 and Q39.161, and TLFS Q39.119: the `records` source does not work as intended.**
- Problem 1: the source's own records exclude its leads.
  - Q39.157 exempts only "Records whose id is in the plan's own `leadfinder_leads`" (line 215). On a first run, `records_leads` reads `lead` records that `exclusions` already copied as `existing_lead`, so every one is excluded.
  - TLFR's own Decision ("it is not excluded as an existing lead by its own record") has no requirement behind it, and S21 (TLFQ Q39.182) would yield nothing.
  - Change to Q39.161: "an exclusion key whose `(type_id, record_id)` equals the business's own `record_type_id, record_id` is ignored for that business."
- Problem 2: a `records` search is read only once.
  - It becomes `complete`, and Q39.107 ("a pick only from a search that is new or `pending`") never picks it again. Records imported later are never read by later runs.
  - Change to Q39.119: "at each run's first pick a `records` search is set back to `pending` with its cursor cleared (it costs nothing)."

**11. SHOULD. TLFS Q39.113 and Q39.119: `advanceSearch` lacks the principal's store and the runner's clock.**
- Evidence:
  - The ctx is `{ tenantId, runId, planId, deadline, runCeilingMinor, stepCeilingMinor? }` (lines 131-132), yet Q39.119 reads "with the run's principal (`principalOf`)". The principal is stored only on TLFR's run row, which the `sources` folder may not read (R1, R2).
  - The `{ now }` that TLFR Q39.150 passes to the budget never reaches the `reserve` and `settle` calls TLFS makes, so the month-boundary controls of KLF3 and KLF6 test nothing. TLFQ line 117 plans a "repair in the runner's folder", which is the wrong folder.
- Change: the ctx gains `store: RecordStore` (the principal's) and `now?: () => Date`, forwarded to `reserve`, `settle` and `monthUsage`. TLFS never calls `principalOf`. TLFR passes `principal.store` and `runnerClock`.

**12. SHOULD. TLFR Q39.149 and Q39.150 with TLFQ Q39.180: the measure clock offset would stall every run.**
- Evidence:
  - TLFR: "The job's clock is `runnerClock()`" (line 143), and events are "written with `availableAt` = `notBefore`".
  - TLFQ: the clock is shifted by `LF_KPI_CLOCK_OFFSET_MS` (line 115), and "the database clock and leases are not shifted" (line 302).
  - So every `notBefore` lies about one offset in the future for the dispatcher, which compares against the database's now. KLF3 and KLF6 would wait for days.
- Change to TLFR Q39.150: "`runnerClock()` is used only for months (`reserve`, `settle`, `monthUsage`, the month of `resume_at`). `notBefore` and `availableAt` are `Date.now()` plus the wait; a `waiting_budget` resume is `Date.now() + (resume_at − runnerClock())`."

**13. SHOULD. TLFQ: the long measures and the stage 1 test cannot fit the time limits as written.**
- The gate's limit:
  - TLFQS21 runs KLF3 (1,500 s), KLF4a (limit 9,000 s), KLF4b (7,200 s) and KLF6 in one step.
  - `autobuild/ab.mjs` kills a check after `timeout_s`, default 1,800 (line 75), and reruns a failed check once.
  - CHAIN.md's hourly check-in treats a track with no commit for three hours as stuck.
  - Change: split TLFQS21 into four steps, one measure each, with `timeout_s` 1,800, 9,300, 7,500 and 600, each committing its reading.
- The stage 1 test:
  - Q39.181 caps `stage1.test.ts` at "at most 10 s" while the run polls every 30 s through `notBefore`.
  - `runJobsUntilIdle` does not wait for delayed jobs (`packages/jobs/src/testing.ts`: "A job queued with a delay … is not waited for").
  - Change: "the run half drives `runSlice` directly with a stepping clock (TLFR's `deps`), the planning half through `runJobsUntilIdle`." The same applies to the system cases' 120 s budget.

**14. SHOULD. TLFP Q39.134 and Q39.137: attempts have no sweep, and drain mode spends money for nothing.**
- No sweep:
  - Decisions line 392: "there is no sweep". A worker killed on the job's last attempt leaves the attempt `running` and its started reservation `reserved`, until somebody calls `plans.plan` on that plan again.
  - Meanwhile the month's `reserved_minor` holds cap, and a `leadfinderPlan` step with `wait` waits forever.
  - Change: add schedule `leadfinder.plan.sweep` (TLFP's own job, every 3,600 s, feature `core`). An attempt `running` with `updated_at` older than one hour becomes `failed` `stalled` and its started reservations are settled at their estimates.
- Drain mode:
  - Decisions lines 381-383 accept that drain mode (20 s) cuts every call. Each cut call is settled at its estimate, about 89 US cents for a 60 KB request.
  - Change: "a slice whose time left (the deadline, added to `JobContext`) is below `timeoutMs` + 10 s starts no call and returns `again` after 60 s".

**15. SHOULD. TLFR Q39.160 and Q39.163: "same plan, same data, same scores" depends on arrival order and on the version's date.**
- Identity key:
  - `identity_key = identityKey(keys)` is fixed when a business is first made (line 250). A later merged item with a stronger key, such as another place id or a registry id, does not change it.
  - So two delivery orders give different identity keys, groups and seeds, while Q39.169 and KLF3 compare by identity key.
  - Change: "on every merge, `identity_key` is recomputed from all of the business's keys, the least value within the strongest kind."
- `asOf`:
  - Line 282 sets "`asOf` … else the plan version's `created_at`". That differs between two databases, and it makes signal ages negative for runs months after the version (TLFK Q39.78, from stage 2).
  - TLFK line 72 says "the run's `asOf`".
  - Change: "`asOf` = the numbers version's `asOf`, else the UTC date of the run's `created_at`, stored in `counts.asOf`."

Specs read in full:
- TLFS: findings 3, 4, 6, 8, 9, 10, 11.
- TLFP: findings 2, 7, 8, 14.
- TLFR: findings 1, 4, 5, 6, 7, 8, 10, 11, 12, 15.
- TLFQ: findings 12, 13.
- TLFX: no finding.

## Critic 2: the specs of the stage 1 foundations (TLFA, TLFI, TLFK, TLFC, TLFD, TLFB)

Findings, most important first (read-only review; no file changed).

1. MUST: TLFB Q39.60, Q39.61, Q39.62 and TLFBS07, plus design 3.1. As written, the K1 isolation inputs for the new platform_api functions cannot work.
   Evidence:
   - TLFB/SPEC.md:198 says "A's tenant id rides in the text argument that each function refuses". But `leadfinder_shared_block(p_key bytea, p_until timestamptz)` and `leadfinder_shared_purge(p_limit int)` (lines 177–178) have no text argument. The "swapless" check in packages/server/test/isolation/platform-api.test.ts fails for an entry with no argument that carries a swapped id.
   - PlatformArg.type in packages/server/test/isolation/types.ts has no 'bytea'. The test casts each argument (`$n::<type>`), and a text value sent to a bytea parameter gives SQL error 42883. That test counts any SQL error as a refusal, so every bytea-keyed function passes without testing anything.
   - The spec never names packages/server/test/isolation/client-functions.test.ts SURFACE or the CF-8 row of docs/THREAT_MODEL.md. CF-1 fails as soon as the new erp_client functions are not in SURFACE.
   - `leadfinder_host_slot(p_host text, …)` (line 189) accepts any text, including a tenant UUID as a "host".
   Change:
   - Keys travel as `text` (64 lower-case hex; otherwise INVALID_KEY), decoded inside the function.
   - `leadfinder_shared_block(p_kind text, p_key text, p_until timestamptz)` and `leadfinder_shared_purge(p_kind text, p_limit int)`; the cron loops over the kinds.
   - `p_host` must contain a dot and match a host pattern (otherwise INVALID_HOST).
   - Add to Q39.62 and TLFBS07: "add every new function to SURFACE in client-functions.test.ts and to the CF-8 row of docs/THREAT_MODEL.md".
   - Change the same signatures in design 3.1.

2. MUST: TLFB Q39.70 and TLFBS15 (KLF6 ledger part), plus design Measures and §8 ("measures run at real time").
   - Evidence: `pnpm kpi:lf6 --part ledger --gate` runs 200 × 50 reservations (line 314) against the fake Apify. At default speed the fake makes a run ready after 120 s plus 0.2 s per result, so each sequential round takes at least 121 s. That is far beyond the gate's 300 s limit.
   - Change: Q39.70 runs the fake with its speed option (for example `speed: 500`, at most 1,000 results per run), or settles from the fake's billing record without waiting for readiness. State the expected wall time (≤ 300 s), and change the design's "real time" sentence to match.

3. MUST: TLFK Q39.89 and TLFKS07/TLFKS14, plus the design Measures "KLF1 scoring" row. The parity harness cannot run as written.
   - Evidence: TLFK/SPEC.md:212–213 says "The harness feeds … leadrank's numbers as a `NumbersVersion`". But leadrank's scoring_100.json and pilot_60.json hold hand-set per-lead p_reached, p_meeting, p_close, p_won, p_won_p10, p_won_p90, price and band. They hold no numbers or levels a NumbersVersion could carry, so `score()` cannot reproduce them.
   - The expected rph_p10 and rph_p90 there are deterministic functions of the given p_won_p10 and p_won_p90. So "within 2 % of leadrank's" (line 211; table line 229 "bands within 2 %") measures nothing about the Monte Carlo.
   - Change: Q39.81 exports a pure `economicsOf({ pReached, pMeeting, pClose, pWon, pWonP10, pWonP90, priceMinor, priors })` that returns hours, rph, rphP10 and rphP90.
   - The harness compares queued, place, price, rph, rphP10 and rphP90 exactly (±1 cent), using that function and `route` over ScoreResults built from the fixture values.
   - The Monte Carlo gets its own distribution test, not a parity comparison.
   - Replace "bands within 2 %" with "rphP10/rphP90 ±1 cent" in the spec table and in the design Measures.

4. MUST: TLFI Q39.38 and TLFIS09.
   - Evidence: TLFI/SPEC.md:194 names `tools/kpi/test/lf1.test.mjs`. vitest.config.ts collects only `*.test.{ts,tsx}` (and the existing tools/kpi/test files are .ts), so the step's proof finds no test and proves nothing.
   - Change: `tools/kpi/test/lf1.test.mjs` becomes `tools/kpi/test/lf1.test.ts` everywhere in TLFI.

5. MUST: TLFA Q39.10 against TLFD Q39.94. Two `planInputsSchema` definitions conflict.
   - TLFA/SPEC.md:170: "every planner member optional, `name` and `brief` required".
   - TLFD/SPEC.md:124–126 defines its own copy in store/inputs.ts: "without … `name`, every top-level member optional". createPlan stores `{ testing: { salt } }` (line 130), which TLFA's schema refuses.
   - TLFP's mergePlanned takes TLFA's `PlanInputs` and would receive rows that TLFD stored.
   - Change TLFA, the shared contract: "`planInputsSchema` / `PlanInputs`: the plan document without `schemaVersion`, `planId`, `version`, `basedOn`, `plannedBy` and `name`; every top-level member optional, each present member checked whole (a brief is needed only to plan, which TLFP checks)".
   - Change TLFD: "`planInputsSchema` is TLFA's, imported from `@erp/leadfinder`; store/inputs.ts only adds the 262,144-byte size check".

6. MUST: TLFB Q39.67, `findRun`.
   - Evidence: TLFB/SPEC.md:246 `findRun(actorId, input, since)` matches only the actor input. Q39.14 keeps the result limit out of the input as a run option, so two search keys can differ only in maxItems or maxTotalChargeUsd.
   - A takeover can then adopt a run started with a larger limit. Its cost exceeds the reservation (overrun, so the cap can be exceeded), or two claims settle one run (paid twice).
   - Change: `findRun(actorId, input, options: { maxItems; maxTotalChargeUsd; memoryMbytes; timeoutSecs }, since)` adopts only a run whose options match exactly. The apify.test.ts case list adds "a run with other options is not adopted".

7. SHOULD: TLFK "Needs" and decision 1, plus design Tracks/§11.
   - Evidence: TLFK/SPEC.md:18 says "TLFI is not a need: … the first step … waits for it". Decision 1 (lines 256–258) says those steps "close as blocked until TLFI merges". The two statements contradict each other, and a closed-as-blocked step stalls the track. TLFKS10 and TLFKS14 cannot be built without shareBucket and the lf1 frame.
   - Change: "Needs, all merged: TLFA, TLFI". Delete the "TLFI is not a need" sentence and decision 1. Add TLFI to TLFK's needs in the design's Tracks list and its §11 JSON.

8. SHOULD: TLFD Q39.98 publish (TLFDS07), and the same for TLFP.
   - Evidence: TLFD/SPEC.md:179 builds the document and calls `validatePlan(doc, …)`. The planId and version are set only later by `savePlanVersion` under its lock. TLFA's planDocSchema (Q39.8) requires `planId` and `version`, so every publish returns shape issues.
   - Change: "publish sets `planId` and `version: <latest + 1>` before `validatePlan`; `savePlanVersion` overwrites `version` under its lock".

9. SHOULD: TLFD Q39.102.
   - Evidence: TLFD/SPEC.md:235–236 says "the four `read` procedures … and the six `change` ones". The procedures listed are settings.get, plans.list, plans.get, plans.versions and plans.version (5 reads), and 5 changes.
   - Change: "the five `read` procedures … and the five `change` ones". Also check the billing-stage matrix lines.

10. SHOULD: TLFC Q39.49.
   - Evidence: TLFC/SPEC.md:185 adds `leadfinder.store.*` keys to packages/i18n/locales/en.json. It does not add `leadfinder` to NAMESPACES in packages/i18n/src/init.ts or to the ordered top-level key list asserted in packages/i18n/test/i18n.test.ts, so `pnpm verify` fails if TLFC merges before TLFA.
   - Change: add the sentence TLFA Q39.23 has: "adds `leadfinder` to NAMESPACES (packages/i18n/src/init.ts) and to the ordered list in i18n.test.ts unless TLFA has merged".

11. SHOULD (least code): TLFI Q39.30/Q39.39 and TLFIS05, plus design Measures.
   - Evidence: TLFI/SPEC.md:63, 199–200 and 275 add `claimPlans` and src/identity/claims.ts only to replay leadrank's `claims_20`. Decision 11 admits this is "only the rule leadrank's claims_20 measures". No requirement in REQUIREMENTS §15 or the design's plan model uses it.
   - Change: drop `claimPlans`, claims.ts, the claims_20 copy and its KLF1 rows. In the design's KLF1 matching row, delete "per row of claims_20, the claim".

12. SHOULD: TLFA step order.
   - Evidence: TLFA/SPEC.md:425–426 runs "TLFAS06 and TLFAS07 after TLFAS05". But TLFAS05 (line 410) writes priors.json keyed by `PRIOR_QUANTITIES`, and TLFAS06 (contracts/plan.ts, `score` with `leadrankParamsSchema` and Offer.priors) needs contracts/score.ts, which TLFAS07 builds.
   - Change: TLFAS07 is limited to contracts/score.ts and ordered "TLFAS07 after TLFAS04; TLFAS05 and TLFAS06 after TLFAS07". `MEMBER_WRITERS` and `planInputsSchema` move into TLFAS06 (contracts/plan.ts, Q39.10).

13. SHOULD: TLFB, the cost of a `compute` bound, plus design 4.5.
   - Evidence: TLFB/SPEC.md:370 settles "`ceil(usageTotalUsd × 100)` cents". Apify's usageTotalUsd includes proxy traffic, dataset and storage operations as well as compute units. The estimate (memory × timeout) does not bound those, so a settlement can exceed its reservation and the cap. The fake's max mode does not model them.
   - Change: the estimate for a compute entry adds a per-entry `extraUsdMax` (from the source catalog) to memory × timeout. Settlement above the reservation is refused and marked `overrun`, and the fake's max mode bills extra usage up to that bound. State this in design 4.5.

14. SHOULD: TLFI Q39.32.
   - Evidence: TLFI/SPEC.md:128 says the 1,000-bucket fixture is "computed by leadrank's `sampling.py` and stored as a fixture". That needs Python to produce the fixture.
   - Change: prove `shareBucket` and `inShare` against the `random_group` flags already in leadrank's scoring_100.json and pilot_60.json (leadrank output, already copied by TLFK), plus a small set of SHA-256 vectors written in the test. Drop the sampling.py-computed fixture.

15. SHOULD: TLFB Q39.60/Q39.61 and the decision at line 351.
   - Evidence: TLFB/SPEC.md:164, 186 and 351 make generation and lease ids with `gen_random_uuid()` inside definer functions. CLAUDE.md: "Ids come from `newId()`; never build ids by hand". There is precedent in platform/0003, but the spec adds new id kinds.
   - Change: the callers pass `p_generation uuid` and `p_lease uuid` from `newId()`; the functions refuse a NULL id. Alternatively, record the exception and its reason in docs/DECISIONS.md.

Per spec:
TLFA: 5, 12
TLFI: 4, 11, 14
TLFK: 3, 7
TLFC: 10
TLFD: 5, 8, 9
TLFB: 1, 2, 6, 13, 15

## Rulings

Every finding of the four critics is applied as the critic wrote it, except where a line below
refines it. A finding is named by its critic and number (C1.4 is finding 4 of critic 1).

**Refinements**

- **C1.1 (groups, reachability, capacity, cutoff).** Applied, but `groupOf` does not gain the plan
  id: a plan id comes from `newId()` and would differ between two databases (ruling 1.7 of the
  first round: seeds and buckets come from content). The plan's own `testing.salt` plays the part
  of leadrank's campaign. Signature: `groupOf(testing, identityKey, offerId)`; TLFK's test that
  passes a campaign value is corrected to match; the caller passes the plan's first offer for the
  single `ScoringInput.group`. This is one written difference in `differences.json`.
- **C1.4 with C3.8 (`stepKinds()`).** One owner for the stand-in: TLFC, which creates the six
  folders' `index.ts`, writes `export function stepKinds(): string[] { return ['filter']; }` in
  `packages/server/src/leadfinder/runner/index.ts`. TLFD, TLFS and TLFP read it and add nothing
  (TLFC is a need of each, directly or through TLFB or TLFD). TLFR replaces that one line with
  `export { defineRunnerStep, stepKinds } from './steps/registry.ts'` and creates
  `runner/steps/index.ts`. No spec keeps an "adds it if absent" for `stepKinds`.
- **C1.12 with C3.11 and C3.12 (the clock and the principal's store).** One change: TLFB's
  `reserve`, `settle` and `monthUsage` take `opts?: { now?: Date }`, honoured only under
  `APP_ENV=test`; the `ctx` of `advanceSearch` gains `store: RecordStore` (the run principal's)
  and `now?: () => Date`, forwarded to every budget call, and TLFS never calls `principalOf`;
  `runnerClock()` is used only for months (`reserve`, `settle`, `monthUsage`, the month of
  `resume_at`); `notBefore` and `availableAt` use the real clock.
- **C1.15j (the `leadfinder` entry of the contract index files).** TLFC creates the entry in both
  index files (an empty member, or with a first member if the contract code refuses an empty one);
  TLFB and TLFD add their members. Neither creates it.
- **C1.13 (TLFS needs TLFI).** Applied; with C1.7 and C1.6 the needs become TLFK: TLFA, TLFI;
  TLFS: TLFA, TLFB, TLFI; TLFL: TLFQ.
- **C3.2 (the planner's job blocks the `automation` queue).** Applied with the new work queue
  `ai` (`perWorker: 8`, `perTenant: 1`, `attempts: 5`, retries 30 s to 3,600 s, polling 2 s) in
  `WORK_QUEUES` and `QUEUE_SETTINGS`; `leadfinder.plan` runs there, with the per-job expiry the
  writer of TLFP found necessary (`expireInSeconds` = the job's time limit plus 10 s; every other
  job is sent exactly as today). `bulk` is not used: a planning slice would hold a tenant's only
  bulk slot, and half of a worker's, for up to 300 s. TLFP records the queue-table clause it
  changes and has it independently reviewed.
- **C3.13 (time limits of the long measures).** Applied: TLFQ's measure step becomes four steps,
  one measure each, each with its own `timeout_s` and committing its reading; the stage 1 test
  drives `runSlice` with a stepping clock.
- **C3.14 (attempts never stuck).** Applied: schedule `leadfinder.plan.sweep` in TLFP (hourly,
  feature `core`), and no model call is started in a slice that cannot finish it.
- **C4.6 (the check `no-crm-code`).** Applied: vendor actor ids and vendor field names that hold
  those words are data (`packages/leadfinder/data/vendor-names.json`), as TLFA did for
  `renames.json`; the check is not changed.
- **C4.8 (work handed to TLFL that nobody builds).** Lost cooldowns: applied; TLFR offers
  `addLostProvider((db, planId, businessIds) => Promise<{ businessId, closedAt, reason }[]>)`
  beside `addFactProvider`, and TLFL registers `lostOf`. Learned signer roles: ported, small (the
  owner asked for all of leadrank), as leadrank does it (`steps/s01_outcomes.py` `signer_rows`,
  `library/roles.py` `RolePriority`, `LEARN_FROM_WON = 10`): TLFA's contracts gain
  `OutcomeEvent.signerRole?: Key` (a role of the roles data) and
  `NumbersVersion.signerRoles?: Record<offerId, { role: Key; won: number; share: number }[]>`
  (per offer, every won attempt with a signer, most won first, then by role key; shares sum to
  1); TLFL fills it in the daily publish; TLFG's role order for an offer uses it in place of the
  plan's target roles when the offer has at least 10 won attempts with a signer.
- **C4.9 (TKNW).** Applied; the cases are numbered 0 (merged with `crawlSite`), 1 (late), 2
  (merged without it), 3 (never built).

- **C2.1 (the new platform functions and the isolation suite).** Applied. The TypeScript wrappers
  other tracks call follow the same shapes: `getShared(kind, keyHash)`,
  `blockShared(kind, keyHash, until)`, `purgeShared(kind, limit)`, `keyHash` as 64 lower-case hex
  characters everywhere.
- **C2.6 with C3.3 (`findRun`).** One signature:
  `findRun(actorId, input, options: { maxItems, maxTotalChargeUsd, memoryMbytes, timeoutSecs }, since)`;
  TLFS passes the options of `apifyRunOptions` and adopts only an exact match.
- **C2.7 and C2.10** are C1.7 and C1.15i.
- **C2.11 (`claimPlans`).** Applied: dropped with `claims_20`; the design's "What is not ported"
  gains the line that leadrank's claim between campaigns is replaced by `other_plan_active` (the
  first plan to queue a business keeps it) and the plans' capacity shares.
- **C2.14 (the bucket fixture).** Applied: `shareBucket` and `inShare` are proven equal to
  leadrank's function on leadrank's own parts (the `random_group` flags of its fixtures) and on
  SHA-256 vectors written in the test; which parts `groupOf` passes is C1.1.
- **C2.15 (ids made inside the definer functions).** Not changed, and recorded: a generation or
  lease token made inside the function cannot be chosen by its caller, which is the safer side
  for a store every tenant shares, and the platform already does this
  (`platform/0003_platform_api.sql`, `handoff_create`). TLFB adds the line to `docs/DECISIONS.md`
  ("tokens of the shared store are made in SQL; every row id still comes from `newId()`").

**What the writers reported and no critic raised** (from `spec-crosscheck.md`; the spec stands,
the design is corrected to match): `EXP` and `LN` return `bad_number`; the renames
(`NOT_A_BUSINESS`, `contact_page`) and `data/renames.json`; `samples/README.md`; `LeadrankParams`
written in TLFA; `tldts` in TLFI; `leadfinder_searches.work`; `savePlanVersion` does not validate
(callers do) and makes the new version active; the settings table built even with TSET; TLFX's
`planMove` rewrites the old template id on every inheriting entry; the test paths
(`packages/config/test/templates/crm-lead-fields.test.ts`, `packages/server/test/signup`);
KLF4b on `tools/rehearse/load.mjs`; deal events as history only in TLFL; the hourly sweep.
The fixed template ids follow what the platform already does (`templates/crm/template.json`).

## Result

60 findings (15 from each critic; critic 1's last one groups thirteen small naming mismatches):
36 MUST and 24 SHOULD. All are applied, the ones above with a refinement; one is
answered by a recorded exception instead of a change (C2.15). Each writer applies the findings
that name its own specs; the design is corrected to match, with the needs (TLFK, TLFS, TLFL) and
the step counts of the final specs. This was the second and last round.

## After the fix pass: what was settled last

The six writers and the design fixer applied every finding (their reports named none as wrong
for the code). Three were applied with a change, accepted:

- **C2.13.** Money already billed cannot be refused. A settlement above its reservation is stored
  at the real cost with `overrun = true` and reported, and every later `reserve` of that run is
  refused `run_cap`; the estimate of a `compute` bound adds the entry's `extraUsdMax`.
- **C4.15.** TLFT's golden files are `golden/{leads_5,world_1000}.json`: the two fixtures the
  critic named no longer reach the probability code after C2.3.
- **C4.2 in TLFE.** After it, TLFE reads no shared lookup, so it names only `blockShared`.

Names one writer chose that another spec or the design must carry, each with its one owner:

1. `extraUsdMax`: a member of the `compute` bound of a source or tool entry. Owner: TLFA's entry
   contract (design 4.5); TLFB and TLFS use it.
2. The workflow error code `leadfinder_not_included` (`RUN_ERROR_CODES` in
   `packages/server/src/workflows/codes.ts`, with its catalog text). Owner: TLFC, a need of both
   TLFP and TLFR, which run in parallel; each of those adds only its own codes.
3. `JobContext.deadline`: added by TLFP in the jobs package. TLFF, which needs TLFP, uses it for
   the reader's `timeoutMs`; TLFR and TLFS, which run beside TLFP, keep their own slice deadline.
4. `vendorName(alias)` in `packages/leadfinder/src/port/vendor-names.ts` and the file
   `packages/leadfinder/data/vendor-names.json` (created empty). Owner: TLFA; TLFF and TLFM append
   aliases of the form `<entry id>_<role>`.
5. `identityKey` also accepts key rows and takes the least value within the strongest kind
   (TLFI); `prepare` uses the caller's `opts.asOf` (TLFK); `economicsOf` also takes
   `valueIfWonMinor`, `valueLowMinor`, `valueHighMinor` and `telephonyCostMinorPerMin` (TLFK).
6. `stageParts` in `packages/leadfinder/src/model/leadrank/probability.ts`. Owner: TLFT; TLFK
   does not define it.
7. The runner's four hooks (`addFactProvider`, `addSignalProvider`, `addReachabilityProvider`,
   `addLostProvider`) live in `runner/facts-hook.ts` and are exported from `runner/index.ts`
   (TLFR); `RunCounts` has `asOf: string` and `queueCutoffMinor?: number`.
8. The needs after the review: TLFK: TLFA, TLFI. TLFS: TLFA, TLFB, TLFI. TLFD: TLFA, TLFC, TLFB.
   TLFL: TLFQ. TLFG: TLFE, TLFF (it uses TLFF's page-speed tool, AI question and reader, so it
   no longer runs beside TLFF).
9. The one "when absent" that stays inside the part: `'leadfinder'` in `NAMESPACES` and the i18n
   test's list, in TLFA and TLFC, which have no need on each other.

10. AI use is counted once: TLFB's `settle` is the only writer of `leadfinder_ai_requests` and
    `leadfinder_ai_tokens`; the planner (TLFP) and the reader (TLFF) pass `{ tokens }` to it and
    write no meter themselves.
11. The load measure's workers start the scheduler exactly as `apps/worker/src/main.ts` does
    (TLFQ), so the sweep, the purge and later the daily job fire during the measure; TLFL only
    makes the daily job due.

A last script check of the final documents: the track list of design section 11 is valid JSON with
17 entries; each `steps_estimate` equals the rows of the spec's step table; the needs name only
tracks of the part, TVSP and TKNW, and have no cycle; the 300 requirements `Q39.1` to `Q39.300`
are each defined once, with no gap; each migration number (3900, 3901, 3910, 3920, 3930, 3940,
3950, 3960, 3980) belongs to one track.

Steps after the review: TLFA 18, TLFI 14, TLFC 12, TLFB 20, TLFK 18, TLFD 14, TLFS 18, TLFP 25,
TLFR 24, TLFQ 25, TLFX 14, TLFE 22, TLFF 18, TLFG 21, TLFM 11, TLFL 21, TLFT 8: 303 in all.
