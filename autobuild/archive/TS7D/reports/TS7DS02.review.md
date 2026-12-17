# TS7DS02 review

## Problems found

1. **Tests did not check every non-ok result for leaks (minor; brief's test list).** The brief requires
   every non-ok result to be checked with `JSON.stringify`, so that no result holds the query (`?token=…`)
   or any part of the private key. `send.test.ts` did this only for 503, no-answer timeout, closed port and
   invalid URLs. The 401, stalled-answer timeout, 307 and over-cap answer cases had no query in their
   URL and no `clean()` check. Fixed: each of these now sends to a URL with `?token=<secret>` and calls
   `clean(result)`. The over-cap case now uses `toEqual` instead of `toMatchObject`, so the result can
   hold no extra field.
2. **The positive side of the `http:`-loopback rule was not tested (minor).** The tests only showed that
   non-loopback URLs are refused. Added one case: `https://127.0.0.1`, `http://localhost`, `http://LOCALHOST`,
   `http://region.localhost`, `http://127.0.0.2` and `http://[::1]` to a closed port all pass the URL check.
   They end as `network` or `timeout`, never `invalid_url`.

No change to `src/`: the code behaves as contract sections 8 to 11 require.

## Checked, no change needed

- `send.ts`:
  - `RangeError` comes before anything else and its message has no URL.
  - A URL with a user or password is refused. `http:` is allowed only for localhost, `*.localhost`,
    127/8 and `[::1]` (WHATWG URL normalises `127.1`, upper case and IPv6 brackets; I probed this).
  - A signed body over 1 MiB throws `RegionMessageError('too_large')` before `fetch`.
  - There is one `fetch` with `redirect: 'manual'` and one `AbortSignal.timeout`. The same signal covers
    `readLimited`, so a stalled body ends as `timeout`.
  - On a 3xx the body is cancelled. A probe showed a 302 is not followed.
  - An over-cap answer cancels the reader.
  - Caught errors are dropped, so a result never holds error text, the URL, a credential or the key.
  - A probe showed a truncated answer (socket destroyed mid-body) ends as `network`.
- `read.ts`: keeps at most `maxBytes + 1` bytes, returns `null` and cancels when larger, and gives empty
  bytes for a null body.
- `seen.ts`: there is no await between the check and the add, so `seen()` is atomic. The header states the
  store duties of section 11.
- `scripts/keygen.ts`:
  - Prints the two lines only on stdout and the secret reminder on stderr; stderr holds no key.
  - Usage or a bad kid gives exit 2 with empty stdout. Nothing is written to disk.
  - `main` runs only as the entry point. I checked this by hand with `pnpm -s regions:keygen`.
- The egress-allow entry matches contract section 8 word for word, and its reason is true. URLs come from
  the operator's environment in TS7E, and `@erp/egress` would refuse the loopback and own-domain hosts.
- Duplicates (rule 15):
  - `readLimited` exists elsewhere only as private functions in `@erp/server` (hooks.ts, pdf.ts, fx.ts),
    which `@erp/regions` may not import. `@erp/egress` exports no bounded reader.
  - No seen-id store exists on main.
  - The DECISIONS lines record all of this, so there is no MUST.
- Rule 14 and 7: no npm package was added, nothing was copied, and no THIRD_PARTY.md row is needed.
- Frozen files: the step changed no `packages/*/test/contract/**` or `docs/contracts/**` file, and none of
  its own "Do not change" files.

## Commands run after the fix

- `pnpm verify`: `verify: ok in 783.4 s`, exit 0.
- `time pnpm test packages/regions`: 7 files, 76 tests, real 2.4 s.
- `ts7d-checks.mjs send`, `keygen`, `rules --s02`, `allow` and `vector` print `ok`.
- `krg1 --seen` prints `KRG1: 60 of 60 …`.

Changed: packages/regions/test/send.test.ts
