# TADIS05c · Origins: the landing address, the ad and its name

- Mark: after TADS. Requirements: Q41.1605, Q41.1606, Q41.1607, Q41.1608, Q41.1629. Print them whole: `node
  autobuild/steps/tadi-checks.mjs req Q41.1605 Q41.1606 Q41.1607 Q41.1608 Q41.1629`

## Outcome

`recordOrigin` exists as the spec declares it: from a landing address or from what a platform said it finds this tenant's own
ad, and what is not known yet is found within 7 days.

## Read

- autobuild/SPEC.md: Q41.1605 (the declaration word for word), Q41.1606 to Q41.1608, Q41.1629
- `packages/server/src/origins/*.ts`
- `packages/ads/src/landing.ts` (`parseLanding`, `ClickIdName`); `mirrorOf` and `adsBinding` of
  `packages/server/src/advertising/index.ts`
- `packages/server/test/advertising/leads/attacks/landing.json`
- docs/HOWTO.md: the place after "Book from code"

## Owns

- `packages/server/src/origins/record.ts`
- `packages/server/src/origins/unknown-ads.ts`
- `packages/server/src/origins/read.ts`
- `packages/server/src/origins/index.ts`
- `packages/server/src/index.ts`
- `packages/server/test/origins/record.test.ts`
- `packages/server/test/origins/unknown-ads.test.ts`
- `packages/server/test/origins/read.test.ts`
- `docs/HOWTO.md`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- `recordOrigin(tx, input: OriginInput)` with the declaration of Q41.1605, on top of `writeOrigin`: `parseLanding(landingUrl)`
  gives click ids, `utm`, platform, marker; `writeOrigin` cuts nothing and refuses with a `TypeError` what does not fit its
  column, so clean and cut what comes from an address first (`landingText` and `referrerHost` of `address.ts` do it for their
  two); a marker is looked up **in this tenant's own objects only**; one of nobody or of another tenant stays an unknown ad
  and is said nowhere.
- With `ad`: `ad.accountId` must be an account of this tenant, else `TypeError`. The platform's ids go to `external_ids`,
  whose members are `campaignId`, `adGroupId`, `adId`, as `write.ts` writes them (an id that is not known is left out); ours
  are found with the binding's `sameId` (Google's campaign id changes with the budget; the number before the first `~` stays).
  LinkedIn never gives the campaign: it is the parent of the ad group. TikTok's ad may be a creative: no exact match means no
  ad.
- **It hands `writeOrigin` the zone of the account it found (null when it cannot be read), so that the count of Q41.1629 falls
  out of the row for every source**: a website lead with a click id is counted like one of a form. No caller counts, and the
  declared answer `{ id, first, repeated }` stays as it is.
- `resolveUnknownAds(db, now)`: rows not older than 7 days whose ids of the platform are known and ours are not: looked up
  again in slices; when found, the row and its count in `ads_lead_days` move **in one transaction** (`moveCount`; it does not
  touch the row, so set `counted_day` when the day is another one). The hourly sweep calls it (TADIS14a).
- `originOf` fills `campaign`, `adGroup`, `ad` with the names of the copy. No answer gets a click id, a lead id or an account
  number.
- It needs no feature key and no advertising account.
- docs/HOWTO.md "Record where a record came from" (Q41.1608): make the record id first, create with a `commandId`, then
  `recordOrigin` in the caller's own `commitChange` with a stable `sourceKey`, on any retry do both again; a new source is one
  entry in `sources.json`; the event `advertising.lead.received` comes after the origin, `record.created` before it; who is
  expected: websites, chat, booking page (part 45), lead finding (part 39), inbox, imports. `packages/server/src/index.ts`
  exports `recordOrigin`, `setOriginConsent`, `originOf`, not `originsForResults`.

## Read from TADK's merged code (25 December 2026, main 8a8fd3a7b; it wins over what stands above)

- `parseLanding` already takes out control characters, cuts `utm` values to 500 characters and leaves out a click id that is longer: do not
  build that again. For an address of more than 8,192 **bytes** it gives nothing at all, so in case `landing-9` marker, click ids and
  `utm` are empty and `landing` alone is kept (`landingText` has no such limit). That meets the case as it is written; the test says so.
- **A marker is 12 characters of `[a-z2-7]`.** The `m-2222` of `landing-6` to `landing-11` is a name for one, not one: taken word for word
  it is never looked up and `landing-6` passes without proving anything. Give the ad of T2 a real marker, assert first that `parseLanding`
  finds it, and that the same address **does** find the ad in a change of T2. The frozen file stays as it is.
- `@erp/ads` is not yet a dependency of `packages/server` (`package.json` there, and `.dependency-cruiser.cjs`): TADS adds it; check.

## Rules that bind this step

- It needs TADK, TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI:
  names that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A
  behaviour that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS05c: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- `record.test.ts`: every kind of address, an address of 9 kB, a marker, a campaign and an account of another tenant, each
  platform's ids, a tenant without advertising; a website lead with a `gclid` and with a marker stands in `ads_lead_days` once
- `unknown-ads.test.ts`: found on day 6, not looked for on day 8; two runs at once move a count once; the sum over all rows
  never changes
- a second source of the test goes from the call to the reading
- these pass: `pnpm test packages/server/test/origins/record.test.ts packages/server/test/origins/unknown-ads.test.ts
  packages/server/test/origins/read.test.ts`
- `node autobuild/steps/tadi-checks.mjs needs tadk tads`, `node autobuild/steps/tadi-checks.mjs attacks TADIS05c`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS05c` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the full verify, **by the place you work in** (`git rev-parse --show-toplevel`). Below `/home/user/wt/` another step is built
  beside yours: do **not** run `pnpm verify`; leave your work uncommitted, write the line `Verify: joined run follows`, and the
  track session runs it once for the batch and puts its line in. In the main checkout: last and alone; first look that no other
  agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date
  +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' > .tmp/verify-TADIS05c.log 2>&1 &`. It takes 20 to 25 minutes,
  sometimes 32; wait in calls of under ten minutes and do not end your turn. The report gets the line `Verify: exit 0 (<seconds>
  s)` only when the log says so. A change of code after it: run it again. A red test outside this track: run it alone, write it
  into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a step never closes on a red run
- the report (`autobuild/reports/TADIS05c.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS05c 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- Who calls it for leads (TADIS12b); consent rules for sending results (TADC).

## Review

Can an address written by a stranger make a row name something of another tenant, or tell a caller whether it exists? The Fable
review of TADIS15b reads `read.ts` again.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
