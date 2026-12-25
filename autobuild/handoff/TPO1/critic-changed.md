# Track TPO1: read-only check of the changed briefs (HEAD 18b8578a3, S04 left out)

I found eight things: three MUST and five SHOULD, listed in order of building. I edited nothing and ran no test, server or database command. Nothing here was reproduced by running it. Briefs are in `/home/user/System_infra/autobuild/steps/`.

## Findings

**1. MUST · S08c + S18: the (F3) cases are promised to a step that does not know it.**
- **Where:** `TPO1S08c.md:33-34` and `:66`; `autobuild/RUN.md:23` ("TPO1S18 adds them"); `TPO1S18.md:14` (Owns), `:35` (last case), `:66`, `:82`.
- **What goes wrong:**
  1. S08c is built without chain F's repair, leaves out the (F3) cases and writes the open point.
  2. S18's builder reads a brief that never says "add them". `:82` also accepts an open point that is only listed "with the step or track that owns it".
  3. Q8 only asks the reviewer to mention it. No check looks, so S18 passes and the cases are silently missing.
- **New sentence**, S18 "The cases": "10. The cases of TPO1S08c marked (F3), when its report names them as owed: add them to packages/server/test/posts/tell.test.ts (yours for that). When `main`'s repair of TPO1-F3 is not in the branch: `STATUS: BLOCKED`." Add that file to Owns.
- **Basis:** read in the briefs and plan.json. On this branch `markRefreshFailed` (`packages/server/src/connectors/oauth/store.ts:392`) still hands all administrators to one `notify`.
- S08c itself can be built and pass its gate without the repair. For its own connector with an active channel, the failing notice is never called.

**2. MUST · S06b + S16: saving branches can open a closed channel, or be refused for ever.**
- **Where:** `TPO1S06b.md:37` (one id "unknown or gone refuses the whole call"; nothing about *archived*); `TPO1S16.md:33-34` (shows a missing branch, but does not say what is sent).
- **What goes wrong:**
  1. A channel is limited to branch B1. B1 is archived, and the picker offers only living branches.
  2. An administrator saves. If the page drops B1, it sends `[]`, and the channel is open to everybody.
  3. If the page sends B1 and the builder counts archived as gone, every save is refused with no way out.
- **New sentences:**
  - S06b: "An archived unit is not a gone one: `set` keeps it when the channel has it already and refuses it as a new one (the rule of `setMembership`, packages/permissions/src/server/org.ts); a refusal names the ids it is about."
  - S16: "An archived or gone branch stays in the list, marked. A gone one must be taken out before saving. When no branch is left, *Save* stays off until another branch or *Everybody* is chosen on purpose; `[]` is sent for *Everybody* alone."
- **Basis:** the gap is read in both briefs, and the `setMembership` rule is read in code. What the picker does is inferred. I found no code that deletes a unit, so archived is the common case.

**3. SHOULD · S09d: a wanted look is lost when its run commits through `ctx.commit`.**
- **Where:** `TPO1S09d.md:38` and `:40`; `packages/jobs/src/run.ts:232-262` (the first `ctx.commit` also records the event as done) and `:331-337` (a later run of that event ends `skipped`); `docs/HOWTO.md:773`, which S09d tells the builder to read, says to use `ctx.commit` for a database effect.
- **What goes wrong:**
  1. A run started by `wantCheck` turns a dead channel through `ctx.commit`.
  2. It then has no time to ask and answers `again`, or it throws and is repeated.
  3. The next run finds the event done and ends `skipped`. The look waits for the next tick, up to 10 hours. Scheduled runs are not affected, since they carry no event.
- **New sentence:** "Nothing in this job is written with `ctx.commit`: it records the event as done, and the `again` or the repeat of a wanted look would end as `skipped`. Each change is a `commitChange(ctx.db, …)` of its own, as connections-oauth-refresh.ts does."
- Add to "Done when": "a wanted look that turns a channel and then answers `again`: the next run asks".
- **Basis:** mechanism read in code. That a builder would use `ctx.commit` is inferred.

**4. MUST · S12: the two clocks may be read too late, so a row can outlive its entry unseen.**
- **Where:** `TPO1S12.md:28` ("more than 60 s since the put"); the test at `:90` ("stands still … after the put").
- **What goes wrong:**
  1. The put commits on the platform.
  2. The process is frozen for over 5 minutes before it handles the answer.
  3. A sweep finds the entry settled, finds no row in the company, and deletes the entry.
  4. The process wakes and reads its clocks only now. They show 0 s, so the row is written. It has no entry and is never swept.
- **New sentence:** "Both clocks are read **before the put is sent**, not when its answer arrives; `apply` compares them as its first step and again as its last."
- Add to "Done when": "the process stands still for 10 minutes between the commit of the put and its answer: a second put".
- **Basis:** inferred from the wording; the brief does not say when the clock starts.
- **The rest of the race holds.** With the clocks right, the row is committed or lost after 92 s, or 242 s at the highest limit allowed, both under 5 minutes. The `rev` and `settled` rule survives a frozen sweep and two sweeps at once. I found no way to delete something not due, except the intended feature-off path. The sleeping dedicated database is handled correctly.

**5. SHOULD · S12: a planted entry can turn other tests red, or S12's own.**
- **Where:** `TPO1S12.md:39-41`, `:48`, `:59`; `packages/server-admin/test/playbooks/work.test.ts:~514`. That test runs the default parts with no `tenantIds` and expects `errors` to be `[]`.
- **What goes wrong:**
  1. S12's test plants a due entry in the shared test database.
  2. `work.test.ts` ticks in another process, where no function is registered for that `what`.
  3. If the code for that goes into `errors`, `work.test.ts` is red. If the tick sets `looked_at`, S12's own tick passes the entry by for 10 minutes and its test is red.
- **New sentence:** "The part takes only entries whose `what` has a function in this process. The others are counted by a code in the part's own answer, never in `errors`, and their `looked_at` stays. The tests give their ticks their own `tenantIds` and `cursorPrefix`, and the part honours both."
- **Basis:** the test and the tick options are read in code. The collision is inferred.

**6. SHOULD · S10/S17: switching posting *on* does not match the contract.**
- **Where:** `TPO1S10.md:45` and `:48` (`reason` of 3-500 characters and `staffId` always required); `TPO1S17.md:25` (only *off* asks for a reason) and `:31` (`staffId` "taken when the typing begins").
- **What goes wrong:** staff press *On*. Nothing was typed, so there is no reason and no `staffId`, and the server answers `VALIDATION`. S17's browser flow includes "on again", so the builder will meet this. The likely way out is an invented fixed reason in the audit row.
- **New sentence**, S17: "*On* asks for a reason too, since the server takes none without. `staffId` is `knownStaffId()` taken when the question or form opens, else at the first key. On `other_staff` the page also reads `me` again, as email/page.tsx does, so that it learns who is signed in."
- **Basis:** mismatch read in the briefs and in `apps/admin/src/routes/{email,credits}/page.tsx`. The invented reason is inferred.
- `lockTenant`, the named conflicts and the pinned permission lists in S10 agree with the code.

**7. SHOULD · plan.json, S17: the gate passes without the component test.**
- **Where:** `autobuild/plan.json:2211` (checks only the page and the browser spec); `TPO1S17.md:16` (names no component test), `:35`, `:61`, `:64`.
- **What goes wrong:** `month_over`, and where seconds are short also the conflict and `support`, are proven "in the component test" only. If none is written, `pnpm test apps/admin` still passes.
- **New sentence**, Owns: "apps/admin/test/posts.test.tsx (the states, `month_over`, `stale`, `other_staff`)".
- **New check:** `test -f apps/admin/test/posts.test.tsx && grep -q month_over apps/admin/test/posts.test.tsx && grep -q other_staff apps/admin/test/posts.test.tsx`
- **Basis:** read.

**8. SHOULD · S18: no question covers S08c, S09, S09d or S09e.**
- **Where:** `TPO1S18.md:65` (Q8 names S08 and S08b only).
- **What goes wrong:** the only review on the strongest model never asks about the check job or the automatic deletion of unused sign-ins. The `Q1:` to `Q14:` gate still passes.
- **New sentence**, added to Q8, with S08c, S09, S09d and S09e in its bracket: "Can the check ask a network without end, or never (kill it at each await, let a vendor hang)? Can the deletion of unused sign-ins take one that a channel uses, is about to use, or that belongs to another module? Is anybody told whose sign-in lives, or nobody when it is dead?"
- **Basis:** read. The other questions cover what the reviews of S01b (Q9), S06b (Q4), S07 (Q1), S10 (Q6, Q10), S11 (Q10) and S14 (Q2) were to look at. I compared the old and new reviewer texts.

## Ready as they stand
- **Ready:** S06, S08b, S09c, S09e, S10, S13, S15.
- **S08c** is ready too; finding 1 is repaired in S18.
- **Need their sentence first:** S06b, S09d, S12, S16, S17, S18.

## Notes, not findings
- **Size:** S12 is the largest step. If it must be cut, build `withExpiry`, `EXPIRY_TABLES` and the scan first, then the sweep and `onFeatureOff`. S15 is large for sonnet at medium.
- **Merge:** `origin/claude/chain-f-bundle-2` changes the parameters of `markRefreshFailed` and adds `pauseRefresh`, which clears `refresh_failed_at`. It does not contain the F3 repair. S06, S08 and S08c read or change that place.

## Not read, not verified
- S04, and its uncommitted work in the tree.
- S20, S21 and S18b beyond a skim; S08 and S09 beyond their build sections.
- `removeConnection` in `connectors/store.ts`, and `revoke.ts`.
- The branches chain-f-repairs-7 and -16, which also touch `oauth/store.ts`. The F3 repair may be there.
- Migration 5804 (not written yet), and how long a suspended hosted database takes to wake.
