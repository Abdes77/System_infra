# TLFKS04a: review

Version 1 is not in use yet, so its code, lists and vectors were corrected in place. After the first use none of them may change.

## Found and changed

1. **Medium: a text that is no address gave an address key.** `anna@firm.se;`, `anna@firm.se)`, `anna@firm.se,` and `anna@firm.se-` gave `1:e:anna@firm.se;` and so on, a key nothing else ever equals, and it could be the first key, which identifies the prospect. The brief says: not an address, no key. The host must now be a host name in ASCII form (`HOST_V1` in `src/internal/keys.ts`). Three vectors added.
2. **Medium: shared domains were missing.** Each miss makes all customers of one provider the same business, so one "no" stops them all. `pagesperso-orange.fr` was in the reviewed `shared-hosts.json` and not in version 1. 41 domains added (718 to 759): personal sites of Orange, mail domains of providers in the open countries (`mchsi.com`, `talk21.com`, `telusplanet.net`, `bellnet.ca`, `nextgentel.no` and others), two site builders, five booking services that small businesses give as their site (`calendly.com`, `as.me` and others). They were added from knowledge, not from a published list. Two vectors added; the test over all shared domains covers each new one.
3. **Low: the name was not folded as `foldText` does.** `ŉ` became U+02BC and `n`, and U+02BC counts as a letter. The reviewed `foldText` replaces apostrophes before and after NFKC; the frozen copy now does too. All Unicode characters were compared once between the two by script: the only differences left come from the removal of endings. One vector added.
4. **Low: dotted endings were missing** beside their plain form: `l l l p`, `s c p`, `s c m`, `s c a`, `g i e`, `c i o`, `p b c`, `o y j` (200 to 208). One vector added. `h b` and `k b` were left out, since they are initials more often.
5. **Low: the test of version 1 hung on `src/internal/words.ts`.** `same-run.ts` compared the endings with `foldText`, so a later repair there could fail the test of a frozen version. That line is gone. What it proved is still proved by the case `named(ending, ending)`: an ending alone must come back exactly as listed, by the code of version 1 itself.

`lists` in `key-vectors-1.json` is the new hash of the list file. One line `TLFKS04a: (review)` was added to `docs/DECISIONS.md`.

## Checked, nothing to change

- The frozen code does not hang on TLFKS01b: `keys.ts` imports only `tldts`, `libphonenumber-js` and types; `same.ts` reads `key-rules-1.json`, never `shared-hosts.json`. The test still uses `canonicalJson` and `fnv1a128Hex`, for the hash of the list.
- Interfaces, order of the keys, default rules, `allKeysOf`, both version labels, the procedure over `KEY_RULES`, two versions at once, no export beyond the three names.
- About 60 odd web addresses, addresses, numbers and names tried by hand. The patterns are linear in the length of the text.
- No copied file, no secret, no stub, nothing under `packages/server`, no frozen contract file changed.

## Limits left as they are

- Two telephone numbers in one field, or an extension in words the library does not know (`anknytning 5`), give no telephone key.
- Host names and Unicode forms also come from the runtime (`URL`, `normalize`), which the two version labels do not cover. The umlaut and full-width vectors would show a change for those cases.

## Commands

Run one after another on the final code:

- `node packages/finder/test/gate.mjs purity surface internal internal.node same same.node`: `gate ok`, exit 0
- `node tools/verify.mjs --only typecheck`: exit 0
- `node tools/verify.mjs --only lint`: exit 0 (run twice, both exit 0; warnings and infos only)
- `node tools/verify.mjs --only check`: exit 0

`pnpm verify` and `pnpm test:e2e` were not run, as the brief says.

Decisions:
- the line `TLFKS04a: (review)` at the end of the TLFKS04a lines in `docs/DECISIONS.md`.
