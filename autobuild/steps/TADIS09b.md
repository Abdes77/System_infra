# TADIS09b · Forms at the platform, and scopes

- Mark: after TADS. Requirements: Q41.1612. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1612`

## Outcome

Every Page and account whose leads we read has one scope with one reading account, and every form there is known, and read only
when it is surely this tenant's.

## Read

- autobuild/SPEC.md: Q41.1601, Q41.1602, Q41.1612, Q41.1622 point 3
- `packages/server/src/advertising/leads/{rules,form-steps,page-proof,reads}.ts`
- `packages/server/src/advertising/sync/pages.ts` (`readPages`), `core/{send,needs}.ts`, `accounts/routes.ts` (`withRoute`)
- `packages/server/test/advertising/leads/attacks/moves.json`

## Owns

- `packages/db/src/platform-lock.ts`, `packages/db/src/index.ts`, `packages/db/test/platform-lock.test.ts` (built by TADIS21; only to mend)
- `packages/db/test/write-path/exports.test.ts` (the two lines of TADIS21 in its lists)
- `packages/server/src/page-fields-lock.ts`, `packages/server/test/page-fields-lock.test.ts`,
  `packages/server/test/page-fields-lock.child.ts` (the same)
- `packages/server/src/advertising/leads/forms.ts`
- `packages/server/src/advertising/leads/scopes.ts`
- `packages/server/test/advertising/leads/forms.test.ts`
- `packages/server/test/advertising/leads/scopes.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- `scopes.ts`: `seedScopes(db, now)`: per platform one row per Page (Meta) or account (the others); `held_from` =
  `ads_route_since`; the reading account: **a connected one first**, because its own sign-in reads the Page; when that closes or
  loses access the other takes over, a managed one only with a proof. The receipts' key does not change by it.
- `forms.ts`: `discoverForms(db, scope, now)`: `listLeadForms`, all pages, at Meta with the Page's token (`{ pageId }`); at
  the first read of a scope, every 6 hours, and before a read a bell caused that found none of its ids. The `name` of a form
  is cut to 200 characters: the column takes no more. `subscribeLeads` through `callWire` once per Page and again after 30
  days.
- **Which forms are read.** `reading` begins true only for a form that is **ours** (its marker is that of a row this tenant's
  own plan made) and, outside Meta, for every form of a **managed** account. Every other begins false, with the need
  `confirm_forms`. A marker in a form's name proves nothing by itself: the row must be there.
- `setFormReading(db, actor, { formId, reading, by, now })`. **Whatever makes a form readable, a person, a marker found by
  discovery, or the read-back, calls `rereadFromHold` in the same transaction**: the next read of that form or account begins
  at `held_from` again, also when one is running right now. The call comes after the form's row was written: `storePage` locks
  in this order too. `setFormReading` writes who and when.
- The route `form` is claimed only so that the ownership check of the server core knows the id; it proves nothing. Held by
  another tenant although this one holds the Page: the form waits, alarm `lead_foreign`, tried again hourly.
- A form found with our marker goes through `linkForm`; when a change waits for it (`form`), that change becomes `ready`.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS09b: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Subscribing a Page (chain session, 25 December 2026; it wins over what stands above)

Never the bare `subscribeLeads`. Under `withPageFieldsLock` (`packages/server/src/page-fields-lock.ts`, TADIS21): read the Page's
fields with the Page's token, hand them to the binding's `leads.subscription`, `confirm()`, then send what it answers within 60
seconds of the read, or nothing, or raise the need `lead_subscription`. `busy`: try again at the next run. An unclear reading: nothing
is sent, polled every 5 minutes, read again after a day. Test: a Page with `messages` and `feed` keeps both. It waits for TADS's 07b and TADF2's S04h, both in `main`.

## Done when

- `forms.test.ts`: an agency's Page with forms of three clients; a stranger's form with a copied marker; a renamed form; a form
  confirmed on day 9: its leads since `held_from` are read; a list that breaks off marks nothing as gone; a form confirmed while
  its account is being read, before the last page: its earlier leads arrive
- `scopes.test.ts`: a managed and a connected account on one Page; the connected one closes, with and without a proof for the
  other; two accounts at LinkedIn
- the attack cases of this step
- these pass: `pnpm test packages/server/test/advertising/leads/forms.test.ts
  packages/server/test/advertising/leads/scopes.test.ts`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs attacks TADIS09b`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS09b` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- **last and alone**, the full verify: first look that no other agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait
  until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' >
  .tmp/verify-TADIS09b.log 2>&1 &`. It takes 20 to 25 minutes, sometimes 32; wait in calls of under ten minutes and do not end
  your turn. The report gets the line `Verify: exit 0 (<seconds> s)` only when the log says so. A change of code after it: run
  it again. A red test outside this track: run it alone, write it into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a
  step never closes on a red run
- the report (`autobuild/reports/TADIS09b.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS09b 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- Asking for leads (TADIS11b). The procedures (TADIS15a, TADIS15b).

## Review

Find a form of somebody else that becomes `reading` true without a person. The Fable review of TADIS10c reads both files again.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
