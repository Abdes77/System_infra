No changes needed.

What I checked:
- Contract: `packages/server/src/health/readiness.ts` matches the brief's interface exactly. That covers `READINESS_CODES` and its order, `ReadinessFacts`, `ReadinessLimits`, `READINESS_LIMITS` (600/50), `ReadinessVerdict`, `readinessVerdict(facts, limits?)`, `READINESS_CACHE_MS = 15_000` and `createReadinessCache<T>`. The file has no import, no I/O and no clock of its own.
- Rules: each code comes only from its own fact. A `null` fact gives no code. Comparisons are strict, so 600 s and 50 jobs pass. Codes are filtered in the order of `READINESS_CODES`, and `ready` is `codes.length === 0`.
- Cache, compared with the source (`apps/web/src/server/health/readiness.ts`):
  - a pending evaluation is returned even after `ttlMs` and even when the clock goes backwards;
  - a settled evaluation is reused only when `0 <= now - at < ttlMs`;
  - a rejected evaluation is cleared only if it is still the current entry;
  - the internal `.then` handles the rejection, so there is no unhandled-rejection leak.
- Tests (`packages/server/test/health/readiness.test.ts`) cover every brief item, and none is a no-op:
  - all good gives ready, and each code has its own failing case;
  - the edges (600/601, 50/51), `null` facts, every code in order, and explicit limits;
  - the ported burst case, which also shows a rejection is not kept;
  - no second evaluation while one is pending, and a clock going backwards evaluates again.
  The rejection test proves the entry is cleared, not just expired: the clock does not move between the rejection and the next call.
- No duplicate implementation: nothing else in `packages/` or `apps/` does readiness. The only other match, `server-admin/src/restore/neon.ts`, uses the word for something unrelated.
- Licences and records: both `THIRD_PARTY.md` rows are present with the source paths, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1, "owner's own code" and the changes. The `DECISIONS.md` line was added at the end. No frozen contract file was changed.
- Commands, all exit 0:
  - all six step checks in `autobuild/plan.json`: the vitest file with 15 tests, the `tsx --eval` check 2 (which the builder had not run), the no-import check, the owned-files check, the `THIRD_PARTY` rows and `pnpm check:licences`;
  - `pnpm verify`: "verify: ok in 793.1 s".

Minor, not changed: the builder's report says check 2 was not run. I ran it and it passes.
