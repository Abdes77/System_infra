# TADL2S06 · [after TADM, TADR] Registration and readiness

- **[after TADM, TADR]** Starts only when TADM (with TADS, TADK and TADH) and TADR are in `origin/main` and merged in
  here. **TADL2S05 corrects the names, files and commands below against the merged code first**; read its lines in
  docs/DECISIONS.md ("TADL2: names that differ from the specs").
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1501 Q41.1502 Q41.1508 Q41.1512 Q41.1595`

## Outcome

LinkedIn is a registered binding in local environments and nowhere else; staff code can ask how ready it is; no file of
the binding can send.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- `advertising/platforms/index.ts`, `platforms/live-file.ts`, `advertising/binding.ts`, `core/steps.ts` (`isRaising`,
  `assertOrder`)
- packages/server/src/advertising/platforms/linkedin/*.ts, live.json; TADR's sample in
  `test/advertising/platforms/shared/sample/`

## Owns

- packages/server/src/advertising/platforms/linkedin/index.ts;
  packages/server/test/advertising/platforms/linkedin/registration.test.ts; one line in `advertising/platforms/index.ts`

## Do not change

- TADR's files beyond that line; `capacity/defaults.ts` (S20)
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

## Interfaces and what is settled

- `binding` is frozen, with the values of Q41.1501 (`linkedin_ads`, `advertising.linkedin`, `pollMinutes` 10,
  `waitMinutesAfterClick` 0, `figureDays` 30) and `onError` = `verdictOf` of S06a with the arguments of the contract. No
  `prepare`, `joins`, `sameId`, `namesAlways`, `checksBeforeStart`, `capAvailable`; a test says so.
- **`nextStep` gives the pause in its final form at once**: `set_status` `paused` of a group, a LinkedIn campaign or an
  ad is one step `set_status`, `after: 'repeat'`, no read before it. **Every other action is `refuse('not_supported')`
  until S10 and S11**: never the core's default, which would send LinkedIn's end day the old way and start a group
  alone.
- `raising.ts` against TADS: `isRaising` and our list agree for every operation; the named difference is `open_group`.
- Readiness: `registered`, `liveCheck: 'never'`, every point open, `hardLimit: false`.

The binding is not registered for managed accounts without the rule "United States only" of S10 (board order 513): until S10 is built, creates of a managed row are refused. A test holds it.

TADR's plan (25 December 2026): the entry in `platforms/index.ts` is `{ binding, live, raising, isUsPlace, start?, hardLimit? }`; `kit.ts` hands over `entry`; a binding never calls
`registerAdsBinding` itself. `isUsPlace` (rule in S10) is built here, because the entry needs it. Compare with the merged code.

## Done when

- each value of Q41.1501 compared with the wire, the features and `LEAD_RULES` when it is there
- not registered with `APP_ENV` of each hosted environment; registered locally; `everPassed` stays false
- `moneyFactsHold` is false as soon as one money point is not `confirmed`
- the import rules of Q41.1508, 1 hold for our folder
- a pause of each of the three kinds leaves as one request; every other action kind ends `failed`, `not_supported`, and
  nothing is sent
- `pnpm test packages/server/test/advertising/platforms/linkedin` passes
- the gate's `scope`, `report` (`Rule 14:`, `Provides:`) and the three `--only` phases pass; last, builder only, the
  full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- The order of every other request (S10, S11).

## Review

By an agent that did not see the work, Opus, high. Can LinkedIn become reachable outside a local environment by any
setting, file or key? Try each.
