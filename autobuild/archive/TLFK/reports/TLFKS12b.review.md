# TLFKS12b · review

Changed: `packages/finder/src/letter.ts`, `packages/finder/src/data/letter-words.json`, `packages/finder/test/letter-run.ts`, one line at the end of `docs/DECISIONS.md`. Every behavioural fix has a test, except the run time (6), which was only measured.

## Problems found and fixed

1. **High, link to a foreign site passed.** `https://<own domain>／@other.org/` (full-width slash U+FF0F, also `？` U+FF1F) was read after folding as a page of the tenant; a browser goes to `other.org`. A user name in a link is now also looked for in the text as written. `other。org` (ideographic full stop) counts as a bare host name.
2. **Medium, full-width signs passed.** `Ｒｅ: …` was no false reply and `［Name］` no placeholder. Both are read folded now.
3. **Medium, greeted persons not found.** `Hi June,` / `Dear April,` / `Hej August,` (the months were on the list of general words), `Hi *Siobhan*,` (also in quotes or brackets), `Hi, Anna and team`, `Bonjour chère madame,`, and `Thanks, Siobhan!`.
4. **Medium, a common harmless sentence refused.** `Svara direkt på det här brevet` ("answer this letter directly") was `pressure`. It is allowed now; `svara direkt` alone stays refused.
5. **Low, greetings of nobody refused.** `Dear Sirs,`, `Dear Business Owner,`, `Bonjour Messieurs,`, `Hei siellä,` ("there", which the brief names).
6. **Low, run time grew with the square of the length.** 30,000 times `A, ` took 16 s (the builder's report says one to two seconds); now 1.7 s. No size limit was added. The other repeated pieces tried take up to about 4 s on this busy machine.

## Checked, no change needed

- `test/letters-good.ts`: the change of hosts from `.example` to `.example.com` is needed. `sameOwnDomain` accepts only endings on the public list, so no link on `.example` could ever pass. Nothing else in the file changed.
- No frozen file was changed. `letter-claims.ts` was not touched. Nothing was copied, no dependency was added, no secret.
- `letter.ts` exports only `checkLetter`; the order of the type and "every problem once" are tested for every letter; wrong shapes give `length`.
- The tests assert exact lists, and nothing is mocked. The counts of the brief hold (more than 30 letters a language, every problem in every language, both edges, own subdomain, two problems at once).

## Known limits, left as they are

- An unknown first name at the very start of a sentence (`Siobhan, what do you think?`) is not found: it looks like `Dessutom, …`. The builder's decision line says how names are found.
- `sensitive` refuses some harmless pairs (`your race day`, `deres tro på kvalitet`). It errs on the side of refusing.
- A web address spelled out in words (`evil dot org`) and Word's `«Name»` are not found.

## Commands

- `node packages/finder/test/gate.mjs purity surface internal internal.node letter letter.node letter-claims letter-claims.node`: `gate ok`, exit 0
- `node tools/verify.mjs --only typecheck`: exit 0; `--only lint`: exit 0; `--only check`: `check ok`, exit 0
- `pnpm verify` and `pnpm test:e2e` were not run, as the brief says (TLFKS14 does).

Decisions:
- TLFKS12b: (review) `April`, `May`, `June` and `August` after a greeting word are people; `Dear Sirs`, `Bonjour Messieurs` and `Dear Business Owner` greet nobody. `svara direkt på` ("answer this letter directly") is no pressure. A link with a user name is looked for before and after full-width signs are folded, since a browser does not read `／` as a slash.
