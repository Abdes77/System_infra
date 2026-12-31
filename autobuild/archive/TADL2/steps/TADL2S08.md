# TADL2S08 · [after TADM, TADR] The empty group, and what LinkedIn refuses to lower (money)

- **[after TADM, TADR]** Starts only when TADM (with TADS, TADK and TADH) and TADR are in `origin/main` and merged in
  here. **TADL2S05 corrects the names, files and commands below against the merged code first**; read its lines in
  docs/DECISIONS.md ("TADL2: names that differ from the specs").
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1590 Q41.1589 Q41.1508`

## Outcome

LinkedIn's own empty group no longer blocks an account and never hides money; a LinkedIn campaign started alone is
judged with its group's budget; a cut that LinkedIn refuses becomes a pause, whoever asked for it.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- `advertising/limits/guard-input.ts`, `changes/{outside,pause-job,refused}.ts`; `packages/ads/src/guard.ts` (`raises`,
  `isCostless`)
- `packages/server/test/advertising/sim/linkedin.ts`, `test/advertising/managed/sim/`
- packages/server/test/advertising/platforms/linkedin/speaker.ts (`SAME_REQUEST`, what `say` takes for `getObject`)

## Owns

- the lines for `linkedin` in `limits/guard-input.ts`, `changes/{outside,pause-job,refused}.ts`, and the call of
  `refused.ts` in `changes/apply-job.ts`
- the additions to the two simulated sides
- packages/server/test/advertising/platforms/linkedin/empty-group.test.ts, refused-cut.test.ts

## Do not change

- `packages/ads/**`; `claim.ts`, `record.ts`, `read-back.ts`, `structure.ts`
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

## Interfaces and what is settled

- A group is given without cost (`dailyMinor` 0, `lifetimeLeftMinor` 0) only when **all** of Q41.1590, 3 holds: not
  `ours`; a complete structure read shows nothing under it but `removed`; no create under it `ready`, `waiting`,
  `sending`, `unknown` or `applied` since that read was asked for. **A group of ours without a LinkedIn campaign is
  null, never 0.**
- `set_status` `active` of a LinkedIn campaign alone gives the guard the group's item with its real budget.
- `pause-job.ts`: a pause answered with class `invalid` is read back; `paused` (a draft too) is a confirmed pause,
  `active` is tried again. No other class, no other status.
- `refused.ts`, called from `apply-job.ts` (this step owns that line): a **lowering** change that ended `failed` with
  `FIELD_VALUE_TOO_LOW` or `CONDITIONAL_VALUE_TOO_LOW` pauses the campaign, **for every basis**: plan, staff, runner,
  policy. One test goes the whole way: basis `staff`, the error read by the real wire from the speaker's answer.
- The simulated LinkedIn gets the empty group of a new account; the managers' side a row of another member. Drafts and
  words stand since S07.
- Broken forms, each found: `empty_ours_costless`; a stale read taken as complete; a create in flight overlooked; the
  item without cost for a start alone.
- Our lines stand beside those of TADT2 in `guard-input.ts` when they are there: keep both, run its cases.

**Reading a pause back** (reviews of S09a; money): with a currency and digits that do not fit, the wire refuses `getObject` for a group and a LinkedIn campaign. So a pause, and a
`set_status` to `removed`, of these two is read back with `readState` (an ad with `getObject`), by a `readBack` of the step with the `expect` and `keep` of the lines "TADL2S09a" in
docs/DECISIONS.md. A case with a wrong pair: the pause goes out, is read back and is confirmed.
It holds for the read-back in `pause-job.ts` too.

## Done when

- `casesFor('TADL2S08')` pass, the case of Q41.1590, 3 (made, found empty, filled, start over the limit: refused) among
  them
- every other platform's guard input is the same as before (its fixtures)
- `pnpm test packages/server/test/advertising` passes; KAD2 and KAD3 pass in full
- each broken form is found
- the gate's `scope`, `report` (`Rule 14:`, `Provides:`, `Already there:`) and the three `--only` phases pass; last,
  builder only, the full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- Requests (S10, S11).

## Review

By an agent that did not see the work, Opus, high. Money. Look for a state in which something that can spend is given as
0, and one in which an empty account can never start.
