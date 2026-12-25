# Review of TPO9S06b: The check

Four problems found, all fixed in the working tree with a test each. The new tests were run against the old source: 7 failed there; all pass now.

1. **Serious (security): a foreign address that begins with our host passed without any issue.** `https://ours.example.com-.evil.com/a`, `https://ours.example.comж.evil.com/a` and `https://ours.example.com．пример.com` gave no issue at all, also in words by AI and in automatic posts, because rule 1 ends the address after `.com` and only a full-width dot before an ASCII sign was looked at. For `%2eevil.com` only the rest was named. A browser reads each as another host. Now the host that `URL` reads is compared (`leadsOn` in `src/check/hosts.ts`), and the whole address is `link_foreign`: a warning in a person's own words, else an error, as for the other addresses rule 1 does not read. Six neighbours (comma, dash, full stop, a host below ours) have no issue.
2. **Medium: the time was not linear for a mail address with a long run of marks.** `normalize` ran on the found address: 90,000 marks took 2.8 s in one document. It now goes through `composed` of `src/text.ts`, exported within the package only: about 0.1 s. New time test, 8,000 against 80,000.
3. **Medium: mail addresses joined by a sign were not seen.** `a@evil.com/b@evil.com` gave no issue, because `mailsIn` leaves a run with two `@`. Each is now judged (`allMailsIn` in `src/check/words.ts`). The shared finder is unchanged.
4. **Small: our own mail address with an apostrophe (`o'neil@…`) was `contact_not_ours`.** The address is now compared as it stands first, then without the signs before it.

Two lines were added to `docs/DECISIONS.md`: one for 1; one for 3 and 4, which also records what the code already did, that `altMax` is not judged for a video.

Known, not changed:
- An address without `http(s)://` that goes on in another script (`ours.example.comж.evil.com`) is still not named; definition 2 ends it there.
- `link_missing` stays for a `link` that rule 1 does not read as one whole address (it ends in `)`), although `fitText` puts it into the text. That is definition 15 as written.
- `test/pure.test.ts` sees direct imports between the check and `src/stand-in/`, not those through a third file. No such file imports the check today, apart from the entry, which is refused.

Checked besides: each clause of the table of codes against the code and its case; `by: 'automatic'` with `confirmed` and `byPerson`; order and answers twice; `readInOrder`; piecewise NFC; 14 more worst texts of about 90,000 signs (each under 0.1 s after the fix); no placeholder, no copied file, no frozen contract file changed, no edit outside the step's paths.

Commands, all exit 0:
- `node autobuild/steps/tpo9-checks.mjs step TPO9S06b`: `tpo9 step TPO9S06b: ok`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- `npx vitest run packages/posts`: 14 files, 1,209 tests passed. Package tests: 7.1 s

Full `pnpm verify` was not run: the brief leaves it to TPO9S02 and TPO9S10.
