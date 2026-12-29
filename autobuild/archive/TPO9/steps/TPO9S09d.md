# TPO9S09d · Two of LinkedIn's lengths, read at the source

## Outcome

`rulesOf('linkedin')` holds the lengths LinkedIn's own pages state for the title of a link and for alternative texts, so
that no post passes our check and is then refused by LinkedIn for its length. The step ends with one full `pnpm verify`.

A session that builds the LinkedIn wire (TPO11) reported, as a claim to check and not as a fact:
the title of a link has to be under 400 characters (so 399 at most; the file has no maximum), and the alternative text of
an article's picture under 4,086 (so 4,085; the file says 4,086).

## Read

- LinkedIn's pages, yourself, today: the ones `packages/posts/src/rules/linkedin.json` names, and its pages of the Posts,
  Articles, Images and MultiImage APIs on learn.microsoft.com. Quote in the report the words that give each number,
  with the address and the day. Look for **each** field apart: title of an article, alternative text of an article's
  picture, of a single picture, of a picture among several. "Up to" and "under" are not the same number.
- `packages/posts/src/rules/linkedin.json`, `src/rules.ts`, `src/rules/schema.ts`, `src/check/channel.ts`, `src/check.ts` (how `altMax`
  and `linkTitle.max` are judged), `src/stand-in/judge.ts`, `test/rules.test.ts` (expected rules, `SOURCES`, `READ_LATER`)
- the lines of `docs/DECISIONS.md` that begin `- TPO9`

## Owns

- `packages/posts/src/rules/linkedin.json`; the tests of `packages/posts/test/` these values need
- `tools/kpi/posts/` and `tools/kpi/test/posts.test.ts` only where a new number has to be met by the generator
- lines at the end of `docs/DECISIONS.md`, each beginning `- TPO9S09d: `

## Do not change

`packages/posts/test/walk/`, every other rule value, `docs/design`, `CLAUDE.md`, any limit or timeout.

## How

- Take what the page says. If it says otherwise than the claim, or gives different numbers to fields that share one member
  here, follow the page: with one member for several fields the smallest number wins (a post too long by one sign for one
  of them must not go out), and `note` of the source says which field has which. No new member unless the page
  makes it necessary, and then only by addition. If the page cannot be reached, change nothing and say so.
- Raise `rev` if the file's own rule asks for it; `read` and `confirmed` of the source entries are true to what you did.
- Correct one thing in writing: a line of this track in `docs/DECISIONS.md` (or in its briefs) says that the full
  `pnpm verify` runs in TPO9S02 and TPO9S10 only. Add one new line, changing none: from this step on, by `CLAUDE.md` ("Run
  `pnpm verify` before you report a step"), it runs in every remaining step (TPO9S09d, TPO9S10, the closing); full runs with
  exit 0 before were at TPO9S02 and in the reviews of TPO9S03b, TPO9S06a and TPO9S09; the steps between were
  covered by the next of these runs (the review of TPO9S09c ran it too; read its report).

## Done when

- A test: at LinkedIn a link title of the greatest length passes and one sign more gives `too_long` with the place
  `link_title`; the same for the alternative text at the place of the medium; the pretended network accepts the first
  and refuses the second. Red before the change where the value changed.
- `node autobuild/steps/tpo9-checks.mjs step TPO9S08b`, `node autobuild/steps/tpo9-checks.mjs plants`,
  `node tools/kpi/posts.mjs --only KPO3 --gate` (also `--seed 7`), `pnpm test tools/kpi/test/posts.test.ts`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0.
- **Last, one full `pnpm verify` to its end** (about 35 minutes), after which only your report changes. Beside it start no
  other test and no other `tools/verify.mjs`:

      pg_ctlcluster 16 main start; mkdir -p .tmp; (S=$(date +%s); pnpm verify > .tmp/tpo9-verify.log 2>&1; echo "exit $? in $(($(date +%s) - S)) s" >> .tmp/tpo9-verify.log) &
      timeout 540 sh -c 'until tail -1 .tmp/tpo9-verify.log | grep -q "^exit "; do sleep 10; done'    # repeat until it returns 0

  Report line, at the start of a line: `Verify: exit <code> in <n> s`, with the counts of files and tests. If it fails at a test this
  step does not touch: run that one test file alone, write both results exactly so, and do not call the full run passed.
  The reviewer does not repeat it unless the review changes code.

## Out of scope

Any wire; other networks; `packages/ads-text`.
