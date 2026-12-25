STATUS: DONE

`keysOf`, `allKeysOf` and `KEY_RULES` stand in `packages/finder/src/same.ts`, the frozen code of version 1 in `src/internal/keys.ts`, its lists (718 shared domains, 200 legal endings) in `src/data/key-rules-1.json`.

## Done when

- `node packages/finder/test/gate.mjs purity surface internal internal.node same same.node` -> `gate ok: purity surface internal internal.node same same.node` (exit 0).
  - `test/key-vectors-1.json`: 97 facts with their keys, written by hand from the rules, all right on the first run. They hold site and address on one domain, on two and on a shared one, provider mail domains, `co.uk`, umlaut domains, IP addresses, national numbers of the eight countries, full-width letters, endings at both ends and names that are only an ending.
  - `test/same-run.ts` (happy-dom and node): every kind missing; every shared domain with and without a subdomain; every ending at the end, the start, both, in the middle and alone; both version labels against the installed packages; two versions at once through a made-up version 2 (`keysOfVersions`, internal); a random test that nothing throws.
- `node tools/verify.mjs --only typecheck` -> exit 0
- `node tools/verify.mjs --only lint` -> exit 0
- `node tools/verify.mjs --only check` -> exit 0

As the track's rules say, `pnpm verify` and `pnpm test:e2e` were not run (TLFKS14 does).

Existing code (rule 14): the installed `tldts` and `libphonenumber-js` do the domain split and the telephone numbers; nothing else was searched, copied or added. The word lists were written by hand. The private suffixes in `tldts` were only used to check the group of domains under which names are sold; that check added `com.se`.

Deviations:
- `key-vectors-1.json` is an object with `vectors` and `lists`; `lists` is a hash of `key-rules-1.json`, printed by code (the vectors were not). TLFKS04b must bring it in line when it repairs a list: `fnv1a128Hex(canonicalJson(<the file>))`; the failing test shows the new value.

Skipped: none.

Decisions:
- TLFKS04a: the limit of the keys: `tldts` and `libphonenumber-js` bring their own lists, so an update of either may change old keys and old stops would not be found. Version 1 is bound to `tldts` 7.6.10 and `libphonenumber-js` 1.13.17; `test/same-run.ts` fails on any other installed version. The procedure (old library under an alias, a second version beside the first) stands over `KEY_RULES` in `packages/finder/src/same.ts`.
- TLFKS04a: the legal endings of version 1 are those of the eight open countries only. Dotted forms are listed as single letters (`a s`, `s a r l`), because every sign becomes a space; so a name of initials may lose some (`J.A.S. AB` gives `j`), the same way each time. The longest ending goes first, at the end before the start; what is left stays when it is itself an ending (`AS Oy` gives `as`). `Co`, `Company` and `& Co` count as endings; words for a foundation do not, nor does `Unlimited` alone.
- TLFKS04a: domains under which others sell names (`uk.com`, `co.no`, `com.se` and ten more) and hosting domains are in `sharedDomains` too: `tldts` in its default form takes them for the registered domain, so one stop would have hit every business there. `apple.com`, `google.*` and `bing.com` are in it as map sites.
- TLFKS04a: an address needs a domain with a dot, no sign that means something in a web address, no dot at its end and no IP address; `Anna <anna@firm.se>` gives no key. An unknown suffix gives the address key and no domain key. The telephone number and the postal code are read after NFKC (full-width signs), and `00` counts as `+` also behind words or a bracket (`Tel. (0046)`).
- TLFKS04a: `key-vectors-1.json` also holds a hash of `key-rules-1.json`, since vectors alone would not notice every change of a list. When TLFKS04b repairs a list it brings the hash in line; after the first use neither file changes.
