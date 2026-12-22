# TADP: what every step shares

Written by the planning agent. Every brief lists this file under "Read". When texts disagree: the merged code; then
`autobuild/specs/part-41/NOTES.md` section 8, "From the running tracks"; then a brief or `TADP-types.md` where it says "settled by the
plan"; then `autobuild/SPEC.md`; then `docs/design/part-41.md`. `node autobuild/steps/tadp-checks.mjs req Q41.1304 …` prints
requirements from the spec: read the ones your brief names in full, not the whole file.

## 1. The gate, and what you run

A full `pnpm verify` takes longer here than a gate may (1,000 s; `autobuild/CHAIN_C.md`, difference 8). So the gate of a step runs the
step's own checks, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for proof of one full run that
the **builder** made:

- `pg_ctlcluster 16 main start` first (an error "already running" is fine), `pnpm db:setup` if a database is missing.
- **Once, last**, when every other "Done when" item holds:
  `mkdir -p .tmp; nohup node autobuild/steps/tadp-checks.mjs save <step id> > .tmp/save.log 2>&1 &`. Wait for it in calls of under ten
  minutes; never end your turn while it runs. It writes `autobuild/reports/<step id>.verify.json` (never edit it) and prints
  `Verify: exit 0 in <s> s (…)`: copy that line to the start of a line of your report. A code change after it makes it void; a change
  of a document does not.
- A run with a failing test is not `exit 0`. A failing test of this track is fixed at its cause. A test the track does not touch: run
  that file alone; when it passes alone, write it at the end of `autobuild/FINDINGS.md` (id `TADP-F<n>`, file, test, how many runs) and in
  the report, and run `save` again. A step never closes on a red run.
- A full run has the container to itself: no second test run, server or browser beside it.
- Long measures run through `node autobuild/steps/tadp-checks.mjs proof <name>`, which records a run with a hash of all code; on exactly
  the same code the gate takes the record.
- Never raise a limit, loosen, skip or remove a test, or add a retry or a timeout. A test ends in under 5 s.

**A reviewer never runs the full `pnpm verify`**, whatever its prompt says about keeping it passing: it runs the step's own checks and the
three `--only` phases. When it changed code, its report has the line `Changed after the full run:` naming every changed file by full
path; the gate then accepts the older run, and the next step's full run covers the change.

## 2. Reviews on Fable

Some briefs say `Review on Fable`. Fable never builds: the plan's `models` do not name it, so the tool prints `opus` for those reviews
and the orchestrator starts them on `fable` at `high` (`autobuild/PLAN_NOTES.md`, "Models"). For the reviewer of such a step:

- The review report has the line `Reviewed on: <the model you run on>`. The gate reads it.
- When you do not run on Fable (the account's Fable usage of the week is 70 % or more, or Fable is at its limit), also add one line at
  the end of `autobuild/FABLE_OWED.md`:
  `| TADP | <step id> | second look at <what the brief names> (review done on Opus at high) | git log --oneline --grep '^<step id>' |`.
  The review is done again on Fable after the reset, before the track closes.

## 3. Free steps and waiting steps

- The title and the first line of a brief say which it is. **Free**: it changes only `advertising/policies/`, `advertising/pace.ts`,
  `advertising/refresh-port.ts`, their tests and cases (all under `packages/server`), and in TADPS06a the lines for `@erp/ads-signals`. It
  uses only what `main` had on 22 December 2026. It imports nothing of `@erp/ads` or of TADS, and it never copies, stubs or guesses them:
  what will come from there is a plain input type of ours (`TADP-types.md`). The gate runs `free`.
- **After TADS**: it starts only when TADS is in `origin/main` and `main` is merged in here. The gate runs `needs`. The first of them,
  TADPS01, checks every name again and writes the differences to `docs/DECISIONS.md`, "TADP: names that differ from the spec": **read
  those lines before you use a name of `@erp/ads` or TADS**. The names in the waiting briefs were read from TADS's plan and TADK's
  branch on 22 December 2026; the merged code wins.
- **After TADS and the list for Q41.1320 from the chain session**: only TADPS11c. Part 39 (lead finding) will ask that the split uses the
  tenant's budget less lead finding's share. No other step reads the tenant's budget; Q41.1316 reads the account's limit.
- Never edited by any step: `packages/ads*/**`, `advertising/{transport,funds,planner,limits}/**`, `autobuild/specs/**`, `docs/design/**`,
  `docs/plan/**`, an applied migration of another track. A need there: `STATUS: BLOCKED` with the exact need.

## 4. Rules of the track

- **No call to an advertising platform, no real credential, nothing that spends money, no screen, no browser test, no feature key
  switched on, no deploy.**
- **Folder.** Paths without a folder are below `packages/server/src/advertising/`; tests below `packages/server/test/advertising/`.
- **Money** is whole minor units of the account's currency, a safe integer. What limits spending rounds against us: costs, floors and
  smallest budgets up, allowed budgets down. **A day** is `YYYY-MM-DD` in the account's zone. An instant is an ISO text in UTC.
- **Nothing here reads the machine's clock or chance.** `now` and `day` are inputs; in waiting steps they come from `adsNow()` of TADS.
- **The pace is constants** (Q41.1301): never a parameter of a rule, a rule set, a tenant's rule, a setting, a variable, a column or a
  procedure input. `pace.ts` is one text with TADA's spec: the signatures of Q41.1302 and their comments do not change. Whichever of
  the two tracks merges second takes the file from `main`.
- **Writes** (waiting steps) only through `commitChange` with audit row and event; the platform's own tables as the setting presets do
  it. Tenant rows only through `getTenantDb`. Ids from `newId()`. An id from outside is looked up in this tenant's rows before use.
- **Cases are the specification.** `test/advertising/policies/cases/*.json` were worked out by hand before the code. A step that has them
  under "Do not change" makes the code satisfy them. A case that contradicts the spec or `TADP-types.md`: `STATUS: BLOCKED`, with the
  case, the rule and your arithmetic.
- **Attack cases**: `cases/attacks.json` names the step that runs each. Yours:
  `grep -n '"step": "<step id>"' packages/server/test/advertising/policies/cases/attacks.json`. Each is run in a test as
  `attackCase('<id>')`, that literal form; the gate runs `attacks --step <step id>`.
- **Size**: aim at about 770 changed lines with tests, cases not counted. More is no failure: report it (`Size:`).
- **Use what exists** (builder rules 14 and 15): the brief names it; no new package. The words deal, contact, company are not allowed in
  `packages/*/src`.
- `docs/DECISIONS.md`: a choice of yours is one line `- <step id>: …` at the end, under `## Final build, track TADP` (add the heading once).
  Under `autobuild/` you write only your report, `FINDINGS.md`, and what section 2 says.
- A frozen file (`packages/*/test/contract/**`, `docs/contracts/**`) is not expected to change. If one must: `docs/HOWTO.md`, "How to
  change a frozen contract".

## 5. Database steps

- Read `docs/HOWTO.md`: "Add a migration", "Add a tenant table", "How to add a definer function", "Write a test that runs beside the whole
  suite". Test tenants: `createTestTenant`, `purgeTenant`, `withConn`, `grantTenantFeature` of `@erp/db/testing`; a test cleans what it
  made and counts only its own rows. A test that commits a change every tenant sees (rule set in use, the switch for all, due rows of
  others) runs in a scratch database made with `createFromScratchTemplate`.
- Until the track is merged, a mistake in our own migrations `4130` to `4139` is corrected in the file itself and the local databases are
  rebuilt (`tools/db/lib.mjs`, `databases`; `pnpm db:setup`; `pnpm db:migrate`; `pnpm db:migrate --target test`).
- Shared lists get our lines at the end of the list they belong to; nothing else there changes.

## 6. The report

Line 1 `STATUS: DONE` or `STATUS: BLOCKED`; each "Done when" item with command and result; `Verify: exit 0 in …`; `Rule 14:`;
`Deviations:`; `Provides:` (exported names with signatures, for the next builders); `Skipped:`.
