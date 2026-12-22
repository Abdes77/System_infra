# TADIS06a · Rules of the platforms, and the fields of a lead

- Mark: free. Requirements: Q41.1601, Q41.1626. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1601 Q41.1626`

## Outcome

What differs between the platforms stands in one table and nowhere else, and the answers of a person become name, e-mail, phone,
place and message, with nothing lost.

## Read

- autobuild/SPEC.md: Q41.1601, Q41.1626
- `packages/server/src/inbox/leads-resolve.ts` lines 1 to 100 (`normalizeEmailKey`, `normalizePhoneKey`; `libphonenumber-js` is
  installed)
- `packages/server/test/advertising/leads/fixtures/read.ts` and one of its files

## Owns

- `packages/server/src/advertising/leads/rules.ts`
- `packages/server/src/advertising/leads/map-fields.ts`
- `packages/server/src/advertising/leads/field-names.json`
- `packages/server/test/advertising/leads/rules.test.ts`
- `packages/server/test/advertising/leads/map-fields.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `packages/server/test/advertising/leads/fixtures/meta.json`: frozen, the specification of this step.
- `packages/server/test/advertising/leads/fixtures/linkedin.json`: frozen, the specification of this step.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- `rules.ts`: `LEAD_RULES`, frozen data for `meta`, `google`, `linkedin`, `tiktok` with every row of the table of Q41.1601 as a
  member: `scope` (`page`, `account`), `readBy` (`form`, `account`), `keyWithAt`, `fromIs` (`instant`, `day`, `submission`,
  `filter`), `overlapMinutes`, `keptDays` with `keptConfirmed`, `sameCursor` (`error`, `wait`), `afterError` (`resume`,
  `restart`), `pollMinutes`, `bell` (`page`, `form`, null), `bellIdsEqual`, `pageToken`, `formsBy` (`api`,
  `api_without_message`, `hand`). `HOOKED = ['meta', 'google']`. `leadRule(platform: string)` answers null for a platform
  without lead forms (Microsoft, Amazon). `submissionKey(platform, at)`: LinkedIn `at` in milliseconds, else `''`. A platform is
  a plain string here: the type of the server core is not in `main`.
- **No other file names a platform in a condition.** `rules.test.ts` reads every `.ts` file below `advertising/leads/` and fails
  for a comparison or `case` with one of the six names outside `rules.ts`; it proves itself with a planted text.
- `map-fields.ts`: `mapLead(platform, fields, { country, unnamed })` → `{ name, email, phone, postalCode, city, message, left }`
  (differs from the spec by `unnamed`: the text of the catalog is not in `main`, so the caller gives it). Words as data in
  `field-names.json` with the list of Q41.1626 whole, English and Spanish column headers for TikTok too. Pure: no clock, no
  database.
- Compared without case, `_`, spaces, accents. Two fields of one meaning: the first readable one counts, the other goes to
  `left`. Reuse `normalizeEmailKey`; read phone numbers with `libphonenumber-js` and the given country; do not write a parser.
- The words "deal", "contact", "company" may not stand in a `.ts` file below `src` (`check:no-crm-code`): a question such as
  "Company name" belongs in the JSON file.

## Rules that bind this step

- **Free**: only what `main` has on 22 December 2026 (`7cdb2546`). Nothing of TADK, TADH or TADS is imported, queried, copied,
  stubbed or named, not even in a comment: no `@erp/ads`, no file of `advertising/` outside `leads/`, no table `ads_settings`,
  `ads_accounts`, `ads_objects`, `ads_routes`, `ads_due`, `ads_platforms`, no feature key `advertising.*`. A platform is a plain
  string. Write "our id of the account", "the copy of the platform".
- Every function that decides takes `now` as ISO text in UTC. No file below `advertising/` calls `Date.now()` or `new Date()`
  without an argument: after the merge the server core's clock test reads this folder.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS06a: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- every fixture of TADIS02b gives its `expect` exactly
- 2,000 generated leads (seeded): every value stands in the result or in `left`, and nothing throws
- the table is compared row by row with Q41.1601 as the test writes it down, not as the code does
- these pass: `pnpm test packages/server/test/advertising/leads/rules.test.ts
  packages/server/test/advertising/leads/map-fields.test.ts`
- `node autobuild/steps/tadi-checks.mjs free`, `node autobuild/steps/tadi-checks.mjs attacks TADIS06a`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS06a` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the full verify, **by the place you work in** (`git rev-parse --show-toplevel`). Below `/home/user/wt/` another step is built
  beside yours: do **not** run `pnpm verify`; leave your work uncommitted, write the line `Verify: joined run follows`, and the
  track session runs it once for the batch and puts its line in. In the main checkout: last and alone; first look that no other
  agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date
  +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' > .tmp/verify-TADIS06a.log 2>&1 &`. It takes 20 to 25 minutes,
  sometimes 32; wait in calls of under ten minutes and do not end your turn. The report gets the line `Verify: exit 0 (<seconds>
  s)` only when the log says so. A change of code after it: run it again. A red test outside this track: run it alone, write it
  into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a step never closes on a red run
- the report (`autobuild/reports/TADIS06a.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS06a 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- The country of the tenant (TADIS12b). Leads of Google and TikTok (TADIS06b). Reading and polling (TADIS11a).

## Review

Recompute five leads by hand. Is a value a person wrote ever dropped, cut or put into the wrong field?

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
