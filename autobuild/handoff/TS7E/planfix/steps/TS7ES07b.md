# TS7ES07b · Shared platform data in the region, and pnpm region:switch

## Outcome
Templates, presets, the design pack, exchange rates and playbooks are answered from the home database, and an operator can switch a region or one tenant to its copies and back, stop deliveries, or ask for a whole round, with one command that refuses what would be unsafe (Q31.66, Q31.63; design 2.27).

## Read
- autobuild/SPEC.md "Corrections" C6, C16, C25, C26; docs/design/part-31.md 2.27
- packages/db/src/{region-reads,region-store,platform-api}.ts; packages/server/src/design.ts, money/rates.ts, and the callers of the methods below
- packages/server/src/regions/sync-sweep.ts (the cursors it reads); tools/regions/set.mjs and its test (the pattern of a command)

## Owns
- packages/db/src/{region-reads,index}.ts, platform-api.ts (the methods below); tools/regions/switch.mjs (new), tools/regions/test/switch.test.ts, package.json (`region:switch`)
- packages/db/test/regions/shared-reads.test.ts; docs/DECISIONS.md; packages/server/src/money/fx-fetch.ts (its two reads)

## Do not change
- the other callers of `platformApi()`; packages/db/migrations/**; packages/server/test/regions/eu-statements.test.ts

## Interfaces
- By the rule of TS7ES07a also from the region store: `template_version, module_setting_presets_of, design_default, fx_rates_on, knowledge_playbook_published`. A miss reads the platform once and stores it (`template_put`, `shared_put`); a null answer of `knowledge_playbook_published` is stored too, one of `template_version` is not. The job that writes the rates (fx-fetch.ts) names `source: 'platform'`, since it compares with what is stored there. For these only `all` of the switch counts.
- `sharedRefresh(budgetMs)` asks `shared_due` what is old and renews entries of `shared` older than 10 minutes, called by the regional cron (TS7ES09), never by a request. Published templates never change; their copies are read again once a day, so a forged or damaged one does not stay; exchange rates of a day more than 7 days back too (`shared_due`). So a playbook published by staff counts in a region after about 11 minutes, not at once: say so in `For docs:`. With the platform away it leaves everything as it is.
- `pnpm region:switch`, as the migrator, prints before and after, exit 1 with the reason when it refuses:
  - `reads --region na (--all | --tenant <id>) --to copies|platform` writes `region.state` key `reads`. `--all --to copies` refuses until both sides hold the same tenants, `region.parts` has a complete `tenant`, `members` and `sessions` set of each, nothing for the region has failed, and nothing has waited longer than 5 minutes (with many tenants something always waits). `--to copies`, for all or for one tenant, also refuses while a session could be live that no set has judged: while a touch is open (rule 2 of TS7ES03a: not pushed, or pushed less than 10 minutes ago), and while a live session has a `seen` below the version of its tenant's last complete `sessions` set, which left it out for its touch. This is looked at only for the tenants this command moves from `platform` to `copies`; one already read from its copy is not looked at. The reason names the tenant's id and says: wait 10 minutes, then a round. Else a session revoked just before the home database was put back would be live again, and each use would keep it so. `--to platform` also sets `pushed` = `value` for the `set` rows of the tenants it switches, in the same transaction, so that no older count goes out over one the platform takes from now on. The migrator is bound by the forced policies too and would read 0 rows: it walks `region.directory` and sets `app.tenant_id` for each tenant
  - `deliveries --to on|off` writes the cursor `regions.deliveries`
  - `round --region na` marks every tenant of the region and its databases now (`region_reconcile_mark` with the region, in pages): after a restore or a switch-over of the home database, or a restore of the platform database (usage: rule 9 of TS7ES03a)

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES07b: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- A missing, empty or unfit variable never stops a hosted app from starting. Each new variable goes into .env.example with one sentence. No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch, each once, nothing heavy beside it, output in `.tmp/`: `pnpm test:contract packages/server/test/regions packages/db/test tools/regions/test packages/server/test/money/fx-fetch.test.ts packages/server/test/money/fx-fetch-hardening.test.ts packages/server/test/contract packages/records/test/contract packages/permissions/test/contract packages/config/test/contract packages/server-admin/test/contract packages/blocks/test/contract`, `pnpm test packages/server/test/isolation`, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0. A folder of these that is named again below needs no second run. The full `pnpm verify` is owed by batch D and proven by TS7ESVD: do not run it (this stands in place of builder rule 7). The report has the line `Full verify: owed by batch D` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then run the red command once more; when it is red again, stop and report BLOCKED
- shared-reads.test.ts: each method, first asked (one platform statement), asked again (none), after `sharedRefresh`, and with the platform's port closed; a forged template copy is replaced by the refresh a day later; a segment without a playbook is asked of the platform once and answered with its port closed; the rates job sees a rate changed on the platform behind an older copy (`fx.mismatch`)
- switch.test.ts: each form, twice; the refusal with one set missing, with a failed row, with one waiting 6 minutes (one of 1 minute is no reason), and with a tenant only one side has; accepted with two complete tenants (red when `app.tenant_id` is not set); a region and a tenant that do not exist; one tenant switched off while the rest reads copies; `--to copies`, for one tenant and for all: refused with a touch not pushed, with one pushed 9 minutes ago, and at 11 minutes with a session the last set left out, accepted after the next set (each red without its half of the refusal); another tenant on copies with an open touch: accepted, as is a second `--all --to copies` while people work; a count of seats not yet pushed, `--to platform`, 12 counted on the platform, a push: 12 stays
- `pnpm test packages/db/test/regions packages/server/test/regions tools/regions/test` exits 0

## Out of scope
The regional cron that calls `sharedRefresh` (TS7ES09); `pnpm region:status` (TS7ES10a); the runbook (TS7ES13).

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not the folders of the first "Done when" line, a `kpi:` command or the full `pnpm verify` (the gate runs the first two again after you, the batch's last step the third); instead `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- Can the command leave a region half switched when it dies between two statements? Is any of the five methods asked for something a tenant may not see (a playbook that is not published, another tenant's preset)?
