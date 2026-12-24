# TADMS13b, review: which accounts to open, the rules

No migration. No frozen contract file changed.

Changed in the lane before the full run: `packages/server/src/advertising/managed/choose-rules.ts`, `packages/server/test/advertising/managed/choose-rules.test.ts`

In `autobuild/reports/TADMS13b.md` the sentences these changes made false are corrected (properties, `mayStillSend`, Deviations, two lines for DECISIONS; one line added).

## Found and mended

1. **High. `mayStillSend` said yes where nothing may be opened.** Run on the builder's code, each answered `true`: a tenant `off` and one `stopping` (request by choice and asked for); a platform with `canOpen` false; a barred request; Google with the tenant's own connected account and two places wanted. The last one is the worst: no reason of Q41.1220 names a connected account, so the claim's other tests would not have stopped a second Google account. Now it is false unless the tenant is `starting` or `on` and the platform can be opened, is not barred and has no account of the tenant. `begin` uses the same test (`isFree`).
2. **Medium. The case under "Deviations" is real, and wider than reported: no `ready` request is needed.** Cause: `passedOverAt`, an answer, was also a fact of the next call, and it outlived the reason it was for.
   - Google stamped 20 h ago for `slot`, now waiting 1 h for `funds`; Microsoft waiting 48 h for `slot`; nothing else can be opened. Call 1: `open` both, `places` 2, both stamps cleared. Call 2, nothing changed: `open` Google, `places` 1, Microsoft stamped.
   - The harm: the same with TikTok connected and a `ready` LinkedIn request by choice on a platform that is shut for a moment. Call 1: 2 places, 1 filled, `leave` empty. Call 2: 1 place, 1 filled, `leave` LinkedIn. A request ended because the rules were asked twice. It opens no second account.
   - It also went against Q41.1217: passed over lasts "until its own reason has ended", and the reason had ended.
   - Mended: whether a request waited too long follows from its present reason and `waitingSince` only, so the stamp cannot move an answer. It keeps its first time, unless it is from an earlier reason.
3. **Medium. A tenant could wait for ever and nobody was told.** Google's request waits with the reason `shut` for 2,000 h, nobody has a task for that, no platform can be opened: `nothingToOpen` was false, because a request "is open". The same with `only` Google. Now a request in `waiting` or `ready` on a platform that cannot be opened, with nobody's task, no longer counts as something coming. This goes beyond the spec's words "no request is open", for its stated purpose; it is in the lines for DECISIONS of the builder's report.
4. **Medium. The property tests avoided the hard inputs.** They drew a `ready` request only on a platform that can be opened, never a barred one, and a connected account only where no request stood; `fc.option` with `freq: 4` set `only` in about four of five tenants, so the provider's list and the way without one were seldom drawn. Fault 1 was not covered and fault 2 was left out by the generator. Now any facts are drawn together, `only` in one of five, and there are six properties: the same answer again after it is carried out; what `leave` holds, exactly; what may be begun or sent; without a provider Google or Microsoft by choice only as the first account; states and choice agree; who is told.

## Judged and left

- **Both opened when both were passed over.** Sound. Both are in `open` only while both requests are `waiting`. As soon as one is `ready` it is not passed over, so the answer is one platform and 1 place, and `filled` must be 0 for it to go. When both become `ready` in the same moment the first claim fills the place and the other gets false and is in `leave`. The fourth property holds this for any tenant.
- **`made` or `open` in `leave`:** cannot happen; only `ready` is ever listed.
- **A request that ends and begins without end:** `leave` needs `filled` >= `places`, `begin` needs `filled` < `places`, on the same facts.
- `platformStates` and `accountsToOpen` use one reading of "passed over". A platform in `open` may be `not_possible` in three cases, all by the spec's words: `only`, the provider's list, both passed over.

## Checked

- `node autobuild/steps/tadm-checks.mjs free`, `contract`, `scope TADMS13b`, `report TADMS13b 'Rule 14:' 'Provides:'`: exit 0.
- `node autobuild/steps/tadm-checks.mjs tests` with `choose-rules.test.ts` (42 tests), `expected/expected.test.ts` and `rules.test.ts`: exit 0. `expected` is untouched; the 27 answers of `choice.json` hold.
- `autobuild/steps/phases.sh`: typecheck, lint and check exit 0. `tsc` over the test file: no error in it (three in `expected/read.ts`, because that call had no Node types).
- The six properties once with 60,000 tenants each: passed (a temporary copy, removed).
- 23 planted versions of the rules, one after another, each undone: the builder's code (10 tests fail) and 22 single faults. All were caught, 17 of the 22 also by a property. Only written cases catch the other five: an old stamp kept, the stamp always `now`, both judged after the correction, `unknown` not filling a place, a connected account not filling one.

Not checked: the full `pnpm verify` (the orchestrator's), and anything through the database or the job (TADMS13c, TADMS14). No other code uses these rules yet.

Lines for docs/DECISIONS.md: none beyond those in the builder's report, as corrected there.

Lines for autobuild/FINDINGS.md:
- TADMS13b (review): by Q41.1217 point 5 a tenant whose budget says `only` LinkedIn, or whose provider wants Meta alone, while its Google account is `open`, has 1 place and 1 filled: the wanted account is never begun, and nothing says so, because an account is there. The rules follow the spec. Either staff ask for it (`wantAccount`), or the spec has to say that somebody is told.

For later steps:
- TADMS14: `mayStillSend` false means "not now". Test the reasons of Q41.1220 first and give the request its reason; end it (`left`) only when `accountsToOpen` names it in `leave`. Otherwise a request that was asked for is lost while its platform is shut.
- TADMS13c: `quota` lasts 24 hours, and passed over begins at 24 hours. When the job first moves such a request to `ready`, sends it and gets `quota` again, `reason_since` is new each day and the platform is never passed over, so the tenant waits for ever at a full platform. Ask `platformStates` and `accountsToOpen`, and write what they begin, before the reason `quota` is ended.
- TADMS13c: never change `reason_since` while the reason stays the same; the 24 hours and 7 days are counted from it alone now. `passed_over_at` is only written back and shown.
- TADMS13c: `nothingToOpen` can be true while a request stands in `waiting` with the reason `shut`; the task and the need are put then too.
