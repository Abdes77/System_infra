# TAS5S17r · review

I read each sentence of the new sections against the code it speaks of (`packages/server/src/share/*`, the procedures, the two jobs,
`print/load.ts` and `print/build.ts`, `packages/jobs/src/run.ts` and `account.ts`, the mail, the assistant's rows, the client pages and the
form), and looked up each test title the threat model quotes. All problems were in the text. Only documents were changed.

## Found and corrected

Medium (a reader would have been told something wrong):

1. `docs/ARCHITECTURE.md`, the job: the text read as if every failed question ended a share `rights_changed`. Only another
   `permissionsVersion` does. Taken back or expired ends `done`; every other no ends `failed` with a code (`share/send.ts`, `standingNow`).
   The question is also asked at the start of a run, not only before each claim.
2. `docs/THREAT_MODEL.md`, SH-16: "`unconfirmed` and not sent again". The job does try again, with the same key and message id; only
   without an answer to the last attempt does the address end `unconfirmed`.
3. `docs/HOWTO.md`, point 3: "A link goes out as it is", with no word of the question before each recipient. Whoever adds a channel could have
   left out the checks of membership, taking back, account and features for links. Now named, with `ask` as the example.
4. `docs/ARCHITECTURE.md`, the copy: it said every place where the paper says less is named on the paper. The missing column sums of a board
   (F-TAS5-8) and a record written during a long read (F-TAS5-9) are not, and F-TAS5-7 is about report pages, not copies.

Low:

5. `docs/ARCHITECTURE.md`, what a viewer gets: `dropText` was named and not explained, so "who sees what" was not answered. Added what goes,
   with clause 5.8, and that the title and the sender's name are shown to every viewer.
6. `docs/ARCHITECTURE.md`, the tables: "opened" is noted once a day for each person, not once, and never for the owner.
7. `docs/THREAT_MODEL.md`, SH-15: "none lost" was too much. An address nobody can confirm after 23 hours or 8 tries ends `unconfirmed`.
8. `docs/THREAT_MODEL.md`, SH-18: the 30 days do not hold in a closed account (TAS5-merge3-L1). Added, with the test that compares the
   export's columns with the database (`packages/server/test/export/export-secrets.test.ts`).
9. `docs/THREAT_MODEL.md`, SH-9: the test named does not hold what `safeNext` refuses; its own head points to `next-path.test.ts`. Added.
10. `docs/DECISIONS.md`, the step's line on `not_sent`: it said the sender sees "which address was held", which is the reason they are never
    told. It now says what shows: which address belongs to no member.

## Checked and left

- `docs/HUMAN_TODO.md`: three items, each with "Confirm:", and no table of screens. No route or page calls the assistant's `runAction` yet, so
  "the app cannot yet begin a share" is true.
- The decisions the brief lists and this step did not write (second table, queue `bulk`, a web address in a note, clause 5.8) are there from
  earlier steps.
- Every backticked name in the four new sections was looked for in the repository. Not found literally: `/shared/<uuid>` (a pattern),
  `<ShareScreen screen={screen} />` (JSX) and `TAS5-3` (an item of `docs/HUMAN_TODO.md`, where it stands).
- The step changed no code, no protected path and no frozen contract file. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## What I ran, after the corrections

- The seven checks of TAS5S17r from `autobuild/plan.json`: all exit 0. Among them `packages/api-contract/test/contract.test.ts`
  (19 of 19 passed) and `node tools/verify.mjs --only check` (`verify: ok in 82.3 s`).
- Not run: the full `pnpm verify` (the brief says it is not needed, no code changed), and the share tests the documents name: I read
  titles and code, and ran none of them.
- `autobuild/state.json` shows as modified; it was so before I began and I did not touch it. PostgreSQL was already running and is left so.
