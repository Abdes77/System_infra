# Review: T15P, the start without STRIPE_TAX_API_KEY (23 December 2026)

One independent agent on Opus that saw only the diff aaacf4bb2..29184e453 (the change and its tests, not the merge). It read the code and ran no tests; `pnpm verify` ran beside it.

**Verdict: PASS**, no blocking defect.

1. No path calls Stripe without a key: `calculate`, `recordTransaction` and `reverseTransaction` check the key before any request, the line-item reads included. `taxProviderAdapter` has no product caller yet.
2. No fallback to the fake in production: `resolveChoice` throws on `fake` there, unset gives `stripe`, and the missing-key branch only logs and returns.
3. The other refusals are unchanged at all five entries: an unknown `TAX_PROVIDER`, `fake` in production, a malformed key.
4. No assertion was merely removed; each key refusal is inverted as the rule asks and made stricter. Note: `toContain('')` for the two hosted entries proves nothing by itself; the exit code and the variable name beside it carry those cases.
5. The line appears once per process and holds no value.

Findings, none above low:

- `autobuild/CHAIN_C.md` (the hold of pull request 90) and `autobuild/specs/T15P/SPEC.md` still tell the old rule. Left to the chain session.
- `docs/THREAT_MODEL.md` said "nothing is logged"; two old lines of `docs/DECISIONS.md` had no pointer to the new section. Both repaired after the review (words only).
- Before this change already: no spawned-process test covers `fake` in production (the function matrix does); `TAX_PROVIDER=fake` is accepted with a misspelt `APP_ENV` such as `prod` when `VERCEL_ENV` is not production. Not changed.
