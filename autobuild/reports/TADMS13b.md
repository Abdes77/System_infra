STATUS: DONE

# TADMS13b: Which accounts to open: the rules

All commands ran in lane 9 (`autobuild/steps/lane.sh run 9 ...`). No full run and no `save`: the orchestrator makes them at the join.

## Done when

- All twelve tenants of `choice.json`, with and without a provider, unchanged: `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/choose-rules.test.ts` -> 42 tests passed (after the review), `tadm-checks tests: ok`. The `next` entries run too (27 answers), comparing the choice, the states by platform and `passedOverAt`.
- Both passed over and nothing else open: the same file, "Google and Microsoft are all that can be opened": both in `open`, the same answer now, an hour and 30 days later, before and after it is carried out; one account at the end (the other request is in `leave` and `mayStillSend` is false).
- Properties (six, written anew in the review; 3000 drawn tenants each, `fc.assert` awaited): the same file, "any tenant": carried out, the same answer comes again with nothing to begin or to leave; `leave` is exactly the `ready` requests nobody asked for while `filled` >= `places`, so never an account that is `made` or `open`; what is begun or may be sent is always free, not barred and of a tenant that is `starting` or `on`.
- `node autobuild/steps/tadm-checks.mjs free` -> ok; `contract` -> ok; `scope TADMS13b` -> ok.
- `autobuild/steps/phases.sh` -> `typecheck: exit 0`, `lint: exit 0`, `check: exit 0`.

Rule 14: no new package (`fast-check` is already there) and no copied code; `DAY_MS` and `millis` come from `managed/look-times.ts`, the platforms from `managed/rules.ts`. No search: this is the product's own rule.

Provides: `packages/server/src/advertising/managed/choose-rules.ts` (types `ChoiceRequest`, `ChoiceInput`, `PlatformState`, `Choice` as in contract section 7)
- `platformStates(input: ChoiceInput): { states: PlatformState[]; passedOverAt: Partial<Record<ManagedPlatform, string | null>> }`: `states` in the order of `PLATFORM_RULES`; `id` is `''` at `not_possible`; `passedOverAt` names each platform whose request is `waiting` or `ready` or still has a stamp.
- `accountsToOpen(input: ChoiceInput): Choice`
- `mayStillSend(input: ChoiceInput, platform: ManagedPlatform): boolean`: true only for a `ready` request of a tenant that is `starting` or `on`, on a platform that `canOpen`, is not barred and has no open or connected account; then `wantedBy` `asked` always, else `filled` < `places`. False says "not now" and ends no request: only `leave` does.

For TADMS13c, what the rules expect of the facts: `canOpen` is false with `barred_at` or a connected account; `managedAccountId` is set for an open managed account, also while its request is `leaving` if it still counts as ready; `wanted` is null with `noAnswerSince` null only when no provider is registered; `passedOverAt` is written back as returned.

Deviations: `nothingToOpen` goes beyond the words of Q41.1217 point 4 in two cases (third line for docs/DECISIONS.md). The case that stood here (a second call that counts one place fewer) was a fault and is mended in the review.

Also changed: none.

Lines for docs/DECISIONS.md:
- TADMS13b: when Google and Microsoft are all that can be opened and both waited too long, "both passed over" is judged from each one's own wait before the correction "none counts as passed over": `states` show neither, `passedOverAt` is null for both, `open` is both, Google first. With one place only one account is made; reading it the other way would let a paying tenant wait for Google alone.
- TADMS13b: `passed_over_at` is an answer of the rules and never one of their facts: whether a request waited too long follows from its present reason and `waitingSince` alone. It is set to `now` the first time and kept while that reason lasts; a new reason starts a new wait, as Q41.1217 says ("until its own reason has ended"). The correction "none counts" clears it for the platforms that can be opened only.
- TADMS13b: `nothingToOpen` is true when a tenant that is `starting` or `on` has no account, nothing is begun, and no request can still become an account or has a task that somebody can do. So it is also said when `only` or the provider's list names nothing that can be opened (`open` still names it, as point 4 words it), and when all that is left are requests in `waiting` or `ready` on platforms that cannot be opened and that nobody has a task for (reason `shut`): Q41.1217 says "no request is open", but its purpose is that no tenant pays and waits unseen. Nothing is said while a provider has answered null for under 24 hours or the tenant is `off` or `stopping`.
- TADMS13b: `mayStillSend` is false, also for a request that was asked for, when the tenant is neither `starting` nor `on`, or the platform cannot be opened, is barred or has an account of the tenant: no reason of Q41.1220 names a connected account, so without this the claim could open a second account beside it.
- TADMS13b: a request is begun only for a platform of the answer that `canOpen`, has no open managed account and is not barred; `open` is empty while a provider has answered null for under 24 hours; `id` of a `not_possible` platform is `''`.

Lines for autobuild/FINDINGS.md: none.

Skipped: none.

Verify: exit 0 in 1612 s (1575 test files, 60172 tests)
