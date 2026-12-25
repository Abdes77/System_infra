# Review of TPO9S01: Types and the package

The package, the fence and the wiring are right. The independent walk of the type table found four holes in the wire types that would have become breaking changes, and five samples that showed wire tracks something wrong. All are repaired in `packages/posts`, each with a sample and a test. No frozen contract file changed.

## Problems found and changed

| # | How serious | Problem | Change |
| --- | --- | --- | --- |
| 1 | must | `LookPost.ours` ("written by our app") could not be filled. Facebook's feed names the app by its id, and a pure wire does not know ours; the sample compared with a made-up constant. The reader of the Page's webhook fields had the same hole: the answer is a list of apps | `SendPlan.appId`; `CommentWire.fields.read(r, appId)` |
| 2 | must | `edit`, `remove`, `hide` and `fields.write` have no reader and are judged by `errorOf(r)`, which did not know what was asked. An unreadable 200 after a removal would count as removed while the post still stands | `errorOf(r, sent?)`; with `sent`, a 2xx that does not say what its page says is `unclear` |
| 3 | must | `CommentWire.names` was one request for all refs. At LinkedIn persons and organisations stand in two collections | `names` works in steps (`page`, `WirePage<{ ref, name }>`) |
| 4 | must | TPO12 Q58.1202 asks for places "with name and address"; `FoundAccount` had no member for the address, so two places of one name looked alike | `FoundAccount.detail` |
| 5 | should | Facebook sample: a look went on with `paging.next`, a whole address that holds the access token; it would have become a stored step | only the cursor is taken, escaped |
| 6 | should | LinkedIn sample: `accountOf` ignored a foreign `account` beside another author, against its own contract | throws a TypeError; tested for four networks |
| 7 | should | YouTube sample: making the video public sent `status` without `containsSyntheticMedia`. As I know the interface, a member left out of an updated part is deleted, and the mark for AI with it; TPO16 has to confirm it on the page | the mark is sent again |
| 8 | should | Google sample: `EVENT` missing, the button to call left out when there is no link, dates as text, no address to redeem at | all four added (Q58.1203) |
| 9 | minor | The form of a `date` answer and the way `linkTitle.max` and `altMax` are counted stood nowhere | said in the comments: YYYY-MM-DD, UTF-16 |
| 10 | minor | The head of `pure.test.ts` promises "no locale", but `toLocaleString` and its four sisters passed | refused, two cases added |
| 11 | should | No sample existed for comments, figures, account facts, rules, kinds, documents or plans, though the table names some | `test/walk/beside.ts`, `test/walk/beside.test.ts` |

`docs/DECISIONS.md` has five new lines at its end (types T23 to T26 and the forms of answers), with what TPO1, TPO2 and TPO6 have to do.

## The walk, row by row

Each against design 3.1, 6 and 7 and the specs of TPO10, TPO11 and TPO12. "Holds" means the wire can be written without a later breaking change.

| Type | Result | Sample |
| --- | --- | --- |
| [x] `WireRequest` | holds | all; `bodyOf` LinkedIn, X, YouTube, TikTok; `account` X, YouTube, TikTok, Instagram |
| [x] `WireResponse`, `WireAnswer`, `WireError` | holds after 2 | all; YouTube 308 and `location`, LinkedIn `x-restli-id`; removal in `beside.test.ts`. LinkedIn's `etag` of a video part: on paper, `headers` into `values` |
| [x] `WireAccount`, `FoundAccount`, `AccountFacts`, `WirePage` | holds after 4 | Google accounts in pages and namesakes; TikTok facts. Instagram joined to a Page and X paying: on paper |
| [x] `SendPlan`, `SendMedia` | holds after 1 | LinkedIn article, Google offer, event and call button, TikTok visibility, Facebook feed |
| [x] `Prepared`, `WireWait` | holds | Instagram row, Facebook photos and Reel, LinkedIn image, YouTube session, TikTok `publish_id`. LinkedIn video: on paper |
| [x] `PublishAnswer`, `LookAnswer`, `LookPost` | holds after 1 | Instagram in two looks, Facebook feed, LinkedIn's three states, Google, TikTok without an id, X |
| [x] `CommentWire`, `FoundComment`, `CommentNotice` | holds after 1, 2, 3 | Facebook webhook, answer, hide, fields; LinkedIn list, notices, names. Instagram webhook and YouTube list: on paper |
| [x] `FigureKey`, `FigureRow` | holds | Facebook (null is not given), LinkedIn (a missing post is 0). Facebook posts and Reels have different addresses for figures; `most: 1` covers that |
| [x] `ChannelRules` and its parts, `PostChoice`, `PostForm` | holds after 9 | LinkedIn's column as a value; the other six on paper against design 3.1 and the table of TPO9S02, which builds all seven |
| [x] `PostKind`, `PostAsk`, `KindIssue`, `LanguageMap` | holds | an offer; a review on paper |
| [x] `PostDoc`, `PostIssue`, `CheckContext`, `MediaFacts`, `Shape`, `FitParts`, `FitResult` | holds | a post on all seven and what a check is told; issue, shape and fit types on paper against TPO9S03a, S03b and S06b |
| [x] `TargetState`, `TargetMove`, `PostState`, `PlanDoc` | holds | a plan; the three ways of section 6 on paper against the table of TPO9S04 |

LinkedIn's page on notifications was read again: the end of the time range is optional, so `notices` needs no clock. YouTube's page counts 5,000 characters, so `CountWay` needs no bytes. Meta's page on `subscribed_apps` says "a list of Application nodes" and not whether other apps are in it; the change is right either way.

## Also checked

- `src/` and `test/walk/` were unchanged copies of `autobuild/steps/tpo9-src`; that folder now differs from the package, which is the truth from here on.
- Exports, `package.json`, both `tsconfig`, the four entries in `.dependency-cruiser.cjs` and the one in `tools/checks/layout.mjs` are as the brief says; the shared lists have added lines only.
- Planted imports, tried again and taken out: `node:fs` refused by `posts-core`, `@erp/db` by `not-allowed:posts->db`, all three by `pure.test.ts`.
- No copied file from elsewhere, so no row in `THIRD_PARTY.md`; no secret; no stub of a later step.

## Commands after the changes

- `pnpm install --frozen-lockfile`: exit 0
- `node autobuild/steps/tpo9-checks.mjs step TPO9S01`: "tpo9 step TPO9S01: ok"
- `pnpm test tools/checks`: 420 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `pnpm exec vitest run packages/posts`: 4 files, 183 tests passed

Package tests: 0.4 s

No full `pnpm verify`: the brief leaves it to TPO9S02 and TPO9S10.

## For later steps

- The new members of `SendPlan` and `FoundAccount` are required. The hand-written plan in the gate of TPO9S08a has no `appId`; that is harmless, since a missing one only means "not known".
- The samples are short forms written from the documentation, not recorded answers. Each wire track still reads its pages in full.
