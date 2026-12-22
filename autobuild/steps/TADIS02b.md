# TADIS02b · Leads of Meta and LinkedIn, and what must come out of them

- Mark: free. Requirements: Q41.1660. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1660`

## Outcome

For Meta and LinkedIn there are leads as their wires hand them over, each with the record values that must come out, written
before the code that maps them.

## Read

- autobuild/SPEC.md: "What the wires give", Q41.1626, Q41.1660
- `packages/ads-wire-meta/test/fixtures/listLeads/`, `packages/ads-wire-linkedin/test/fixtures/listLeads/` and the function
  `readLead` in both `src/leads.ts` (what a `WireLead` holds)
- `packages/server/src/inbox/leads-resolve.ts`, `normalizeEmailKey` and `normalizePhoneKey`

## Owns

- `packages/server/test/advertising/leads/fixtures/*`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- Files `meta.json`, `linkedin.json`: `{ platform, cases: [{ id, title, source, country, lead, expect }] }`. `lead` has exactly
  the members of `WireLead` (id, formId, at, campaignId, adGroupId, adId, fields, clickId, test). `expect` is `{ name, email,
  phone, postalCode, city, message, left }`, null where there is nothing. `source` names the wire fixture the shape was taken
  from with its vendor page and the date read there; a shape no wire fixture has names the vendor page you read yourself and the
  date (CHAIN_E difference 7).
- At least 14 cases a platform: Meta with all six questions, with the constant label `Message`, with several answers joined by a
  comma, an unanswered question, a question of the tenant's own; LinkedIn with names (`full_name` already joined), with only
  `question_<id>` (one e-mail address, one phone number, two addresses, none), a test lead, one lead id twice with another `at`.
  Both: no name, a number with `+`, with `00`, in national form with and without a known country, one that cannot be read, an
  address that is no e-mail, a name that is a formula, 60 fields, a value of 3,000 characters, control characters.
- The rules that decide `expect`: names of questions are compared without case, `_` and spaces; when no field is known by name,
  a single value that is an e-mail address is the e-mail and a single value that is a phone number the phone; a phone number is
  stored as `+<digits>`; what cannot be read goes to `left` with its question, and **nothing a person wrote is dropped**;
  without a name it is the e-mail, else the phone, else the text `Unnamed` which the test passes in.
- `fixtures.test.ts`: every case has a source with page and date, `lead` has the members of `WireLead` and no other, every value
  of `lead.fields` stands somewhere in `expect` (literally; for the phone by its digits without `+`, `00` and the national `0`;
  joined names word by word), ids are unique. `expect` holds long values and control characters **unchanged**: cutting and
  cleaning happen when a lead is stored (TADIS10b). `read.ts` exports `leadFixtures(platform)`.

## Rules that bind this step

- **Free**: only what `main` has on 22 December 2026 (`7cdb2546`). Nothing of TADK, TADH or TADS is imported, queried, copied,
  stubbed or named, not even in a comment: no `@erp/ads`, no file of `advertising/` outside `leads/`, no table `ads_settings`,
  `ads_accounts`, `ads_objects`, `ads_routes`, `ads_due`, `ads_platforms`, no feature key `advertising.*`. A platform is a plain
  string. Write "our id of the account", "the copy of the platform".
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS02b: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- `fixtures.test.ts` passes; no person, address or number in the files is real (`example.com`, `example.test`, `+1 202 555
  01xx`)
- these pass: `pnpm test packages/server/test/advertising/leads/fixtures/fixtures.test.ts`
- `node autobuild/steps/tadi-checks.mjs free`, `node autobuild/steps/tadi-checks.mjs scope TADIS02b` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- no full `pnpm verify` in this step, whatever builder rule 7 says: the full run of the next step covers it
- the report (`autobuild/reports/TADIS02b.md`) also has `Rule 14:`, `Provides:`, `Sources:`, each at the start of a line with
  its text on that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file
  that "Owns" does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS02b --no-verify 'Rule 14:' 'Provides:'
  'Sources:'` finds nothing missing

## Out of scope

- Google and TikTok: their wires are not in `main` (TADIS06b). The simulated platform (TADIS02c). The mapping itself (TADIS06a).

## Review

Work out `expect` for eight cases by hand from Q41.1626 before you look at it.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
