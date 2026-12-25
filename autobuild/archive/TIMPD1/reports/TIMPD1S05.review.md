# Review of TIMPD1S05 · Harden: independent review

Two problems found, both in `packages/server/src/intake/decide/keys.ts`, both repaired with a test that failed on the old code.

| # | Severity | Problem | Change | Test in `review.test.ts` |
| --- | --- | --- | --- | --- |
| 1 | medium | The step's repair for "a person stands after the `#`" only saw `#/…` and `#!…`. `https://a.com/#people/17` and `#people/18` (some sites write no `/` first), and `#person=17` and `#person=18`, still had one key: two people as one. | `PAGE_IN_FRAGMENT` also sees a `/` or `=` before any `?`. `#top`, `#x` and `#a?b=1` keep the key the cases of S01 give. | "a web address with a page after its # has none" |
| 2 | low | `http://...` had the key `...`, `https://---` the key `---` and `http://www...` the key `..`: signs for "nothing here", like the `http://www.` and `---` the step repaired. | No key for a host without a letter or a digit; this covers the old `www.` test. | "a web address without a name after www. has none" |

One `- TIMPD1S05: (review)` line was added to `docs/DECISIONS.md`, and `Verify time:` in the step's report was refreshed, as contract C1 asks of a reviewer who changed a file. No existing assertion was removed or loosened. No frozen contract file changed. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

For the chain session, not repaired:

- `https://example.com/#?id=17` and `https://example.com/team#anna` still have the key of the page without the fragment. A case of S01 ("a question mark in the fragment is no query") and D3 ask for that. Point 4 of the step's report covers the second one.
- `https://anna@example.com` and `https://bob@example.com` have one key, because a case of S01 leaves the user out. Somebody who types an e-mail address into a web address field gets this. D3's table does not mention the user.
- Reading `recordIds` can cost time: it is made at each read when several fields name records. Point 5 of the step's report tells TIMPD2.

What was checked:

- `matchRows` against a separate, literal version of contract C4 (throw-away test): 40,000 random inputs with 1 to 3 fields, 1 to 4 rows, up to 5 records, repeated ids and taken records. Every answer was equal, and each of the four kinds came more than 500 times.
- Telephone extensions: three numbers, each followed by `12` behind every character from U+0000 to U+30FF in six spellings, and behind U+FE00 to U+FFFE in one. No text with the extra digits had the key of the plain number.
- `fields.ts` and `compare.ts` (not changed by the step), and `gate.ts`, read against D5, 5.4, D13, corrections 1 to 5 and contract C4 and C5: no problem found.
- The trials: the 10 of `keys.ts` were run again after the repairs and 4 were added for them (results kept out of `TIMPD1S05.trials.json`); all 14 were caught. The other 32 were not run again; their files did not change.

Commands after the repairs:

- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 each.
- `pnpm test packages/server/test/intake/decide`: 9 files, 531 tests passed.
- The first eight of the step's nine gate commands: exit 0 each. The ninth is typecheck, lint and check, run as above.
- Full `pnpm verify` with the commands of contract C1: exit 0 in 1708 s, one run, no red test. The copy and the exit file are newer than every file of the track.
