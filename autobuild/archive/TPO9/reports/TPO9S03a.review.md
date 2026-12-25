# Review of TPO9S03a

Fixed:

1. **Serious: the search for addresses was not linear.** In `a.com:a.com:a.com...` every address read the rest of the text again to look for a user name with password. 200,000 signs took 8.0 s, 108 times as long as 20,000 (the brief allows 40). The run is now read once (`infoEndOf` in `src/finders.ts`): about 0.02 s. 400,000 random texts gave the same addresses before and after. Tests: the unit `a.com:` in the linear test, and "several addresses joined by a colon".
2. **Medium: a link could be dropped without a word.** For a link rule 1 does not read whole (`https://пример.рф/a`, `http://localhost:3000/a`, no `https://`), a longer address that begins with it (`.../abc`) counted as the link: it was not added and not in `leftOut`. It now has to stand by itself (`writtenIn` in `src/text.ts`). Test: "does not take a longer address for a link that rule 1 does not read whole".
3. **Small: `countText` for X built the emoji pattern anew for each part between addresses** (about 0.55 s for the same 200,000 signs, now about 0.03 s). With it the new linear test came near the 5 s timeout and failed twice while I worked; it now takes 0.5 s.

Not changed, because `TPO9-DEFINITIONS.md` fixes it and the pretended networks follow the same words. Found by comparing about 45 texts with `twitter-text` 3.1.0 in a scratch folder; the count is below X's, so at worst X refuses the post (one line added to `docs/DECISIONS.md`):

- `example.com.Then` (a space forgotten after the full stop): no address here, 23 at X. The likeliest one in real texts.
- `https://` with a host in Cyrillic or Chinese, `my_sub.example.com`, `x.com/@a.com` (read as a mail address): none here, 23 at X.
- Smaller: `https://john.info:pw@example.com`, `https://example.com_a`, `https://example.com#a`, `example.com:80`.
- Rule 4 refuses a hashtag after a mark, and U+FE0F after an emoji is one, so `❤️#love` holds no hashtag (from reading the rule, not run).
- "No user info" is applied to `name@` and `name:password@` only: in `https://ours.example.com+a@evil.com` the address found is `https://ours.example.com`, as at X. TPO9S06b (`link_foreign`) should know this.

Also read and found right: definitions 1 to 5, 8 to 10 and 15 against code and tests, `formOf`, `normalText`, `aiLineDue`, hashtags and the AI line in `fitText`, the exports, the changed expectations in `surface.test.ts` and `pure.test.ts` (the brief asks for both packages), catalog, pins and lockfile. No file was copied; no frozen contract file changed.

Commands, after the last change of code, all exit 0: `node autobuild/steps/tpo9-checks.mjs step TPO9S03a`; `pnpm install --frozen-lockfile`; `pnpm test packages/posts` (454 passed, twice); `pnpm test tools/checks` (420 passed); `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. No full `pnpm verify`, as the brief says.

Package tests: 2.7 s
