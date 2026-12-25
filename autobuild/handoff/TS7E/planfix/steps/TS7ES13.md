# TS7ES13 · Documents of track TS7E, added lines only

## Outcome
Someone who did not build this can switch a region to its copies, see that deliveries are late and act, and knows what waits for the owner (Q31.72).

## Read
- autobuild/SPEC.md Q31.72 and "Corrections"; the lines `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:` of autobuild/reports/TS7ES*.md
- docs/RUNBOOK.md "Open the North American region"; docs/ARCHITECTURE.md sections 3, 4, 11, 12, 18; docs/HOWTO.md "Add a region", "Loop over tenants or databases in client code"; the S7 lines of docs/HUMAN_TODO.md; tools/checks/runbook.mjs (what a runbook section must hold)

## Owns
- docs/{ARCHITECTURE,RUNBOOK,HOWTO,HUMAN_TODO,THREAT_MODEL,BUILD_REPORT}.md, docs/DECISIONS.md: added lines only

## Do not change
- everything else; no sentence of another track

## Interfaces
- **ARCHITECTURE**: section 3 "Regional copies" (schema and functions as built, with the six tables and the marking triggers of 3120; tenancy §1.4 points here); 4 the regional request path, the one place where the source is chosen, and what still asks the platform; 11 sessions checked in the region; 12 usage pushed; 18 each new variable with who sets it, and that a missing one never stops a start.
- **RUNBOOK**: "Switch a region to its copies" (keys, `REGION_HOME_DATABASE` with its URL, `REGION_READS=copies`, one full round, `pnpm region:status` clean, then `pnpm region:switch reads --region na --all --to copies`, which refuses before that; back for one tenant or all with `pnpm region:switch`); "Deliveries to a region are late"; "The EU is unreachable: what North American customers can do"; "Change a signing key" (the formats of regions/endpoints.ts; two public keys at once, then the private one; a key pair belongs to one environment: production, staging and preview never share one, since an envelope names only the region); "The home database was restored or switched over" (before traffic returns: `region:switch reads … --to platform`, `region:switch round`, `region:status` clean, then `--to copies`; with the EU away too, what was revoked since the backup is open again until it is back: say so).
- **HOWTO**: "Read platform data on the request path" (through `platformApi`, add it to the copy and a trigger, or say `source: 'platform'`; the test that fails otherwise). Who makes `tenant_runtime`, `resolve_host`, `billing_state` or `auth_subscription_seats` read a new table or column adds its trigger or its column to a `when`; `triggers.test.ts` names what is missing.
- **HUMAN_TODO**, items `9.TS7E-1` on, plain words: the key pairs (one per environment), the addresses and the home database, the heartbeats (one for the EU, one for the region), `REGION_READS` last; and, before a Canadian customer is taken: names, email addresses and session marks of their members are also kept in the region's database in the United States. All wait until North America is opened; nothing is needed before. Accounts the owner already gave are not asked for.
- **THREAT_MODEL**: what the reports' lines `For THREAT_MODEL:` name and TS7ES11 has not written yet; among them must stand that any SQL of the application roles can set `erp.region_quiet` and so leave no mark (report TS7ES01), with the verdict of TS7ES11.
- **BUILD_REPORT** `## Final build, track TS7E`: what customers notice (the spec's paragraph), readings, what is not verified: nothing hosted.

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES13: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- No hosted service is touched. Long output goes to `.tmp/`. Stop every server you start.
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- no line of another track is removed (`git diff --numstat` against the merge base with origin/main)
- each heading above is there; `node tools/checks/report.mjs` and `node tools/checks/runbook.mjs` exit 0
- every variable, command and function named in the documents exists in the code (the report lists the commands that looked)
- `node tools/verify.mjs --only check` exits 0

## Out of scope
Code; docs/plan, docs/design, docs/contracts.

## For the reviewer
- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:` command (the gate runs what it needs); instead `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- Compare each sentence with the code. Follow "Switch a region to its copies" on the local target `regions` step by step.
