# Changes to briefs that wait for the next replan (after TADIS00)

Kept here because the script freezes briefs while a step is open. TADIS10a gets its line in the prompt.

```diff
diff --git a/autobuild/steps/TADIS01.md b/autobuild/steps/TADIS01.md
index 7e2232a93..d52cd90b5 100644
--- a/autobuild/steps/TADIS01.md
+++ b/autobuild/steps/TADIS01.md
@@ -110,3 +110,10 @@ TADS builds these itself; check each in the merged code and build only what is m
 (its step TADSS05a, migration `4115`); the alarm code `scope_lost` with all other alarm codes (TADSS05d, `4118`, not
 `4115`); `p_lost` on `ads_route_remove`, with a new hold afterwards also for the same tenant (TADSS05c, `4119`);
 `tidyRoutes` never claims back the Page of a managed account or a route of an account in `lost_access` (TADSS11a).
+
+## What TADS answered (chain session, 22 December 2026, 23:16 UTC)
+
+TADS builds these itself; check each in the merged code and build only what is missing: `ads_due_tenants` up to 1,000
+(its step TADSS05a, migration `4115`); the alarm code `scope_lost` with all other alarm codes (TADSS05d, `4118`, not
+`4115`); `p_lost` on `ads_route_remove`, with a new hold afterwards also for the same tenant (TADSS05c, `4119`);
+`tidyRoutes` never claims back the Page of a managed account or a route of an account in `lost_access` (TADSS11a).
diff --git a/autobuild/steps/TADIS04a.md b/autobuild/steps/TADIS04a.md
index 560feec67..5666927bc 100644
--- a/autobuild/steps/TADIS04a.md
+++ b/autobuild/steps/TADIS04a.md
@@ -121,3 +121,10 @@ TADS builds these itself; check each in the merged code and build only what is m
 (its step TADSS05a, migration `4115`); the alarm code `scope_lost` with all other alarm codes (TADSS05d, `4118`, not
 `4115`); `p_lost` on `ads_route_remove`, with a new hold afterwards also for the same tenant (TADSS05c, `4119`);
 `tidyRoutes` never claims back the Page of a managed account or a route of an account in `lost_access` (TADSS11a).
+
+## What TADS answered (chain session, 22 December 2026, 23:16 UTC)
+
+TADS builds these itself; check each in the merged code and build only what is missing: `ads_due_tenants` up to 1,000
+(its step TADSS05a, migration `4115`); the alarm code `scope_lost` with all other alarm codes (TADSS05d, `4118`, not
+`4115`); `p_lost` on `ads_route_remove`, with a new hold afterwards also for the same tenant (TADSS05c, `4119`);
+`tidyRoutes` never claims back the Page of a managed account or a route of an account in `lost_access` (TADSS11a).
diff --git a/autobuild/steps/TADIS10a.md b/autobuild/steps/TADIS10a.md
index 2d1b5c5d6..442961aa6 100644
--- a/autobuild/steps/TADIS10a.md
+++ b/autobuild/steps/TADIS10a.md
@@ -104,3 +104,8 @@ twice, 60 minutes apart.
 By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
 Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
 under `Changed after the full run:`; the next step's full run covers them.
+
+## Added after the review of TADIS02a
+
+"After every `until`" means every `until` of a **sign-in** proof: a later staff proof does not count (`page-proof-153`, a
+frozen case; rule 6 speaks of a sign-in proof). The frozen case decides.
diff --git a/autobuild/steps/TADIS10c.md b/autobuild/steps/TADIS10c.md
index d170f87a7..7473ac67b 100644
--- a/autobuild/steps/TADIS10c.md
+++ b/autobuild/steps/TADIS10c.md
@@ -137,3 +137,8 @@ its brief |`.
 By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
 Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
 under `Changed after the full run:`; the next step's full run covers them.
+
+## Added after the review of TADIS02a
+
+"`at` before `held_from`: not taken" holds for a Page too, not for accounts only (Q41.1622 point 4; frozen case
+`page-proof-49`: a port gives a proof from before the present hold; nothing older than the hold is taken).
```

- **TADIS07b** (from TADIS07a's report): `LEAD_SPEC` of the automatic rule requires `name`, `email` and `phone`; a binding set by
  staff (Q41.1651, `leads.setBinding`) requires only `name`. So a staff binding without `email` or `phone` is not stale: the
  check for "stale" judges the fields that are bound, plus `name`. Test: such a binding is stored, read back and used.
- **TADIS04b, TADIS11c, TADIS01** (chain session, 23 December 2026, 00:01 UTC): TADS builds the schedule option `dueLimit`
  (default 200, at most 1,000) itself (TADSS06), and `ads_due_tenants` hands out in the order of `due_at`. TADIS04b does not
  add `dueLimit` and does not touch `packages/jobs/src/{registry,schedules}.ts`; TADIS01 checks it in the merged code;
  TADIS11c uses it.
- **TADIS09c** (chain session, 23 December 2026, 00:24 UTC): TADS's routes (`4119`) get a further kind `target` for TADC. `matchRoutes`
  works on a closed list of kinds (`account`, `page`, `form`, `hook`) and leaves every other kind alone, `target` and later ones
  too. Test: a route `target` older than an hour that no account, Page or form uses stays.
- **TADIS09c** (chain session, 23 December 2026, 00:48 UTC; `origin/claude/specs-bindings` f985cb64d, TADT2 and TADL2, Q41.1519 point 10):
  the core claims a route `page` for the identity at TikTok and LinkedIn too, not at Meta only. Giving routes back when an
  identity or form goes (`beforeClose`, a changed identity, `giveUpPage`, `matchRoutes`) covers every platform whose identity has
  a route, by what the core claimed and not by a platform's name. TADIS01 checks what TADS built. A lead's scope at TikTok and
  LinkedIn stays the account (Q41.1622); only the giving back grows.
- **TADIS10c, TADIS11b** (same message; Q41.1519 point 1, Q41.1509): every `listLeads` request hands the door `objectIds` with the
  form's id where one form is asked for. Exception TikTok (its Q41.1579, 4): the polls of its lead file name no form, so
  `objectIds` is `[]` and the reader itself asks `owned` for the form's id before **each** request and sends nothing on a no.
  Tests: a form of another tenant in the cursor row at each platform: no request leaves.
- **TADIS12a, TADIS12b** (review of TADIS07a): a bound `name` that a tenant made computed or numbered: the store silently drops
  the sent value. The value then goes to `left_box`, as every value not in the record.
- **TADIS09a** (review of TADIS10a): only `chainFrom` says whether a chain exists. While `chainFrom` is null, `chainUntil` holds the
  last complete round of lists without the Page. `lookForPage` stores all three members (`chain_from`, `chain_until`,
  `missing_since`) after every round without the Page; `giveUpPage` clears all three.
- **TADIS10c**: `page-time.ts` and `page-time.test.ts` stand on its Fable list (check that they do), with the review of TADIS10a.
- **TADIS04a** (review of TADIS03): `4153` also adds `refused_since timestamptz` (null) to `tenant.ads_lead_scopes`, with its Drizzle
  column: since when the scope has answered `auth`, `permission` or `no_account` without a good answer between. **TADIS11c** sets and
  clears it; the alarm `scope_lost` comes at 7 days of it.
- **TADIS13a**: the limit of 1,000 `expected` ids is kept by the writer; the database checks only bytes.
- **TADIS14a** and every writer of a receipt: set `updated_at` on every write (no trigger does it).
- **TADIS20**, runbook: after a tenant is restored, a lead that arrived after the snapshot has a `done` receipt but no record and is
  not read again (restore kind `keep`); say how staff find these receipts.
- **TADIS11b** (TADIS10b): `takeRead` needs `lastCompleteAt`, the value `from` was worked out from; null means the row moved on: read
  it again with `findRead` and work `from` out again. `storePage` renews the lease; every step that moves the row returns a new
  `read`, the old one is stale. `endRead` with `to_at` never puts `last_complete_at` past that end.
- **TADIS08, TADIS09b** (TADIS10b): `rereadFromHold` is called after the form's row is written, in the same transaction.
- **TADIS05c** (TADIS05a): `writeOrigin` refuses and never shortens: `recordOrigin` cuts and cleans values, passes null for an
  unreadable zone, and sets `counted_day` after `moveCount`.
- **TADIS11b, TADIS11c** (review of TADIS10b): look the list of readable forms up **after** `takeRead`, never before. A main read cut at
  skipped places is one read with `to` null that keeps its range in `narrow`, never a chain of reads with ends. Store a page before
  `endRead`: a null cursor does not prove that the last page was stored. The end of LinkedIn's range is `env.now` (Q41.1621 point 2).
- **TADIS11b** (review of TADIS11a): bound the narrowing when LinkedIn fails every request (about 17 requests per minute of range);
  once a narrowing has begun, one `unknown` failure per range is enough; only the wire gets `to` as its `now`, a lead's time is still
  judged against the real time.
- **TADIS05c** (TADIS05b): `writeOrigin` does not check that the record still exists; an origin written after the deletion and the
  cleaning stays up to 25 months. `docs/HOWTO.md` (recipe) says: write the origin in the transaction right after the create.
- **TADIS12b** (TADIS12a): it owns the paragraph of `docs/HOWTO.md` on the order of `record.created` and `advertising.lead.received`
  (Q41.1627, last paragraph): a workflow at `record.created` can run before the origin is written.
- **TADIS12b** (review of TADIS12a): the job's time limit is under 10 minutes; a failing receipt is not repeated for ever at intervals
  under 10 minutes (it would hold up others of the same person); minor: the mark that an answer was cut is not in `left_box`.
