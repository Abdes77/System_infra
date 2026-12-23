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
