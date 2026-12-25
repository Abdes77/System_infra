# TLFKS04b · Review

All 200 pairs were read by hand against Q39.103 and the rules in TLFKS04a, then run against `keysOf` once with and once without
the list of shared domains. No fault in `src`; nothing there was changed. Problems, all in `packages/finder/test/same-pairs.jsonl`:

1. **Medium: eight pairs proved nothing.** "`info@` at one free-mail host" had two different hosts in all eight countries
   (`info@gmail.com` and `info@yahoo.ie`), so the answer was `false` even with an empty list of shared domains. Now `info@` and another
   general address at the same host, listed in `sharedDomains`: `false` only because of the list.
2. **Medium: the same fault in "GB two entries of one directory"** (yell.com against checkatrade.com). Now both on yell.com; the
   other pair is renamed "of one directory of trades".
3. **Low: `by` was not proven to be the first equal kind**, since no pair had two equal kinds. "US two numbers one digit apart" (a
   repeat of the FI pair) became "US a new site with the old telephone and name": telephone and name equal, `by` is `p`.
4. **Low: a real domain.** `räksmörgås.se`, well known from examples of umlaut domains, became an invented one, with its ASCII form.
5. **Low: a wrong name.** "US same telephone and address on a free host" has two different telephones; it now says so.

Counts now: 200 pairs, 94 not the same (the builder's report says 95), 25 for each country. Without the list of shared domains 58
pairs change their answer (49 before); the six pairs with a site that stay `false` either way are about different own domains, as meant.

Decisions:
- TLFKS04b: (review) `info@` at one free-mail host is a pair of `info@` and another general address at the same host, not the same: two different hosts would give `false` without any list of shared domains. The very same free-mail address stays the same business (`e`).

Left as it is: some FI and NO numbers are made up without a range kept for fiction that I could confirm, so one may belong to somebody.
They are only read by the test.

## Done when, after the changes

- `node packages/finder/test/gate.mjs purity surface internal internal.node same-pairs same-pairs.node same same.node`: exit 0, `gate ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

`pnpm verify` and `pnpm test:e2e` were not run (rule of this track). No file was copied from elsewhere, no frozen file was changed.
