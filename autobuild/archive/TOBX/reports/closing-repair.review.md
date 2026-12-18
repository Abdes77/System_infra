# TOBX closing repair (a1bbaec): independent review

Reviewer: an agent that did not see the work (docs/REQUIREMENTS.md section 12; this code is on the
request path in front of every tenant's open routes). The decided design in docs/DECISIONS.md
(track TOBX and the "TOBX closing repair:" lines) was not re-opened.

## Verdict

The repair is correct. I found one defect of the same kind it fixed and one wrong document row.
I fixed both in the working tree. Nothing is committed.

## Findings

1. **Minor, fixed: `CLIENT_IP_HEADER=forwarded` let the client choose its key.** The repair
   refuses `x-forwarded-for` as the edge header, because its first entry is the client's. RFC
   7239's `forwarded` header has the same property: proxies append `for=...` to it.
   - Before: with `CLIENT_IP_HEADER=forwarded`, `clientIp` took `split(',')[0]`, which is a
     `for=<anything>` entry the client sent. That is a fresh limiter key on every request.
   - The source's schema accepts the name, so this is reachable through configuration alone.
   - Fix: `APPENDED_HEADERS` (`x-forwarded-for`, `forwarded`) in `edgeHeader`
     (`packages/server/src/middleware/client-ip.ts:22-26`, `:42-44`). Any case and surrounding
     spaces are refused too, as before.
   - Test: "ignores CLIENT_IP_HEADER forwarded, whose first entry the client writes as well"
     (`packages/server/test/request-path/client-ip.test.ts:117-137`). It covers the environment
     and the option, two different spoofed entries giving one address, and a name that merely
     contains the word still being honoured. It failed on a1bbaec ("1 failed | 9 passed") and
     passes with the fix.
2. **Documentation, fixed: the `THIRD_PARTY.md` row of `middleware/client-ip.ts` contradicted
   itself.** It began "Behaviour unchanged" and then listed the behaviour changes. It now reads
   "Behaviour as the source's, except as follows", and names `forwarded`. The test-file row adds
   the `forwarded` case.
3. **Cosmetic, fixed:** the doc comment of `routeLimiter` had one line past the 100-column width
   the commit added (`packages/server/src/middleware/route-limiter.ts:177-182`). I rewrapped it,
   with the same words.

### Checked and correct (no change)

- **Hop bound and nearest entry.**
  - `boundedHops` accepts whole numbers from 1 to 5 only. NaN, 2.5, 0, -1, 6 and 1e20 give 1.
  - The environment value must match `/^[1-5]$/` after trim.
  - Index: `chain.length < hops` gives `chain[length-1]` (the nearest); otherwise
    `chain[length-hops]`. No index can fall left of what the trusted hops wrote, or outside the
    array.
  - This matches the source schema (`z.coerce.number().int().min(1).max(5)`) and the source's
    own test ("the nearest one"). Refusing `05` is stricter than the source, and safe.
- **Header-name validation.**
  - The source's `/^[a-z0-9-]{2,64}$/i` is applied after lower-casing, so nothing that reaches
    `Headers.get` can make it throw.
  - The option goes through the same check as the environment.
- **IPv6 parser (`ipv6Groups`, `addressKey`).**
  - I fuzzed it with 400,000 inputs, 176,179 of them valid IPv6, in random compressed and
    uncompressed forms, upper case, leading zeros, dotted tails and mapped forms, plus random
    garbage and mutations. The reference was Node's `net.isIPv6` plus a /64 computed from WHATWG
    URL canonicalisation.
  - Result: no throw, and no mismatch on any valid address.
  - Edge cases:
    - `::` → `0:0:0:0::/64`; `::1` → same; `1::` → `1:0:0:0::/64`.
    - `1:2:3:4:5:6:7:8` → `1:2:3:4::/64`.
    - Nine groups, two `::`, `:::`, a stray leading or trailing `:`, five-digit groups, non-hex,
      `1.2.3.4::` and `2001:db8::1.2.3.4.5`: not IPv6, so the raw value is kept.
    - `%eth0` and brackets are removed; `0001` → `1`.
    - `::1.2.3.4` and `::ffff:0:1.2.3.4` → `0:0:0:0::/64`.
  - A client can only get a coarser key (shared with others), never a finer one. The address
    text is written by the proxy, not chosen by the client.
  - One divergence: dotted tails with leading-zero octets (`::ffff:027.82.108.184`) are accepted
    and read as decimal. Node rejects them. This merges forms, so it cannot split a /64.
  - Cost is linear: 100,000-character inputs of `:` or `1:` took under 8 ms. Every regex is
    anchored with single character classes, and `clientIp` cuts at 64 characters before this
    runs anyway.
- **IPv4 and IPv4-mapped.**
  - Plain IPv4 is unchanged.
  - `::ffff:a.b.c.d` and `::ffff:XXXX:YYYY` give `a.b.c.d` and share its count (route test
    "fresh IPv6 addresses inside one /64…").
  - This is as recorded.
- **Eviction.**
  - I ran a property check: 60 `maxKeys` values from 1 to 60, 50 random workloads each, 2,000
    hits per workload, with time moving. `size() <= maxKeys` held after every hit, and nothing
    threw.
  - Prune runs only for a new key on a full map, and leaves `pruneTo = maxKeys - ceil(maxKeys/10)`
    keys. So each O(n) scan pays for at least a tenth of `maxKeys` new keys: amortised O(1).
  - A map full of live refused keys still admits and counts a new key ("legit" got count 1, then
    2). The last loop drops the oldest keys of any kind, so there is no starvation.
  - Expired windows are dropped first, then keys under the limit, then any key.
  - 400,000 hits on a refused-heavy map with `maxKeys` 10,000 took 90 ms.
- **Unchanged parts.** The limits (`OPEN_ROUTE_LIMITS`), the mounting order, `tooManyRequests`
  and the 429 bytes are unchanged: a1bbaec touches only the two middleware files, docs and tests.
  No other code reads `clientIp`, `TRUSTED_PROXY_HOPS` or `CLIENT_IP_HEADER`.
- **Tests.**
  - The test hunks of a1bbaec only add cases. The one changed loop gains bad values `6`, `10`
    and `99999999999999999999`.
  - The two source cases are present unchanged.
  - The new cases would fail on the pre-repair code: hops 6 gave the leftmost entry, and the
    header `cf connecting ip` threw. The scan count is checked exactly (`scans === 100`).
- **BUILD_REPORT readings.**
  - `docs/acceptance/suites.json` at 6dd8651 holds exactly the readings the report now gives:
    - verify: pass, 795.5 s, at 17:36:13Z;
    - test:e2e: pass, 184 passed and 0 failed, 1957.3 s, at 18:08:51Z;
    - check:selftest: pass, 12.7 s, at 18:09:03Z;
    - kpi:k1: at 18:10:24Z.
  - The times chain as one sequential gate run.
  - Verify started at 17:22:59, after 5e72599 (TOBXS04 review, 17:19). TOBXS05 changed only
    reports, state and suites, so the run measured the committed code.
- **THIRD_PARTY rows.** The route-limiter rows and the test rows are true, apart from finding 2.

### Notes, no change

- **Invalid `maxKeys`.** A `maxKeys` of 0 or below keeps 1 key, and NaN keeps keys without
  bound. This is a code-only option: no caller passes it, and no environment value reaches it.
  It carries over from the TOBXS02 port.
- **Address with a port.** An address written with a port (`[2001:db8::1]:443`,
  `1.2.3.4:5678`, as some hosts such as Azure App Service append) is kept raw, port included.
  Behind such a proxy, each connection would get its own key. Vercel and Render, the hosts in
  docs/ACCOUNTS.md, write bare addresses. IPv4 is recorded as kept "as it was", so I did not
  extend it.
- **Hop count on a direct hit.** A `TRUSTED_PROXY_HOPS` value above the real chain on a direct
  hit, where the platform appends rather than overwrites, still lets the client's entry count.
  That is inherent to a configured hop count and is the decided design.
- **Bounded memory.** A client with more /64s than `maxKeys` can cycle them so that evicted keys
  start again. Any bounded map allows this; the database counters stay the deployment-wide
  limit.

## Commands run

- `git show a1bbaec` (all files); `git show 6dd8651:docs/acceptance/suites.json`;
  `git log` for commit times.
- A fuzz script for `addressKey` against `node:net` `isIPv6` and URL canonicalisation (400,000
  inputs): 0 throws, 0 mismatches.
- A property script for `createMemoryRateLimiter` (bound, starvation, cost): 0 failures.
- `pnpm exec vitest run packages/server/test/request-path/client-ip.test.ts` with a1bbaec's
  `client-ip.ts`: the new case failed (1 failed, 9 passed), as expected.
- `pnpm test packages/server/test/request-path`: 10 files, 102 tests passed.
- `pnpm verify`: exit 0 (`verify: ok in 799.5 s`; 894 test files passed, 17 skipped; 32,502 tests passed, 30 skipped).

## Changed sensitive files

Changed sensitive files: `packages/server/src/middleware/client-ip.ts`. This is the request
path in front of the open routes, and this review is its independent review.

Other files changed:

- `packages/server/src/middleware/route-limiter.ts` (comment only)
- `packages/server/test/request-path/client-ip.test.ts` (one case added)
- `.env.example`
- `docs/RUNBOOK.md`
- `THIRD_PARTY.md`
- `docs/DECISIONS.md` (two "TOBX closing repair (review):" lines)
- this report

No change to `test/contract`, `tools/contract-*.json`, `docs/contracts` or `e2e/`.
