# TPO9: the types of `@erp/posts`

The files themselves stand in `autobuild/steps/tpo9-src/` (`src/{rules,doc,states,plan,wire,limits}.ts`, `test/walk/`, `test/x-weights.json`). They compile under the base options, pass biome, and the 105 tests of `test/walk/walk.test.ts` pass; the plan ran them in a copy of the repository. TPO9S01 copies them; after that **the code in `packages/posts` is the truth**.

## Where the types differ from the letter of design 7.1 and 7.2, and why

Each line goes into `docs/DECISIONS.md` in TPO9S01 (`- TPO9S01, type T1: ...`), shortened if you like.

| # | Design says | Built | Reason |
| --- | --- | --- | --- |
| T1 | `once` is one value per network | `once: ByForm<OnceWay>`, by `PostForm` (`text`, `picture`, `pictures`, `video`) | A post on a Facebook Page is `look`, a Reel `two_step` (design 6, TPO10) |
| T2 | `link` is one value | `link: ByForm<LinkWay>` | At LinkedIn and Facebook the link field and several pictures or a video exclude each other; then the link stands in the text, or `link_code` could not be found again |
| T3 | `perDay: number` | `perDay: ByForm<number or null>` and `perDayOf` | 30 a day are Reels only; most pages name none; YouTube's 100 are for our whole app |
| T4 | numbers of `pictures` and `video` always there | `number or null`, null = the pages name none; more members (`minBytes`, `minHeight`, `maxPixels`, `altMax`, `oneRatio`, `by`, `parts`, proportions of a video) | design 3.1 has these facts and no place for them; a made-up number would look like a fact |
| T5 | `bytes` up to 10 MB beside a gate of 6,291,456 | `bytes` stays the network's number; `OUR_LIMITS` holds ours, and the smaller of both counts | design 7.2 "Size and time" |
| T6 | | `linkTitle` in `ChannelRules` and `PostChannel` | LinkedIn takes no address without our own title (L1), and somebody has to write and check it |
| T7 | `about: 'company'` | `about: 'business'` | the check `no-crm-code` refuses the word in `packages/*/src`, and it is not weakened |
| T8 | `choices` with a list of answers | `type`, `max`, `when` besides | Google's offer and event need text and dates, asked only for that topic (TPO12) |
| T9 | `read…` answers the value | `WireAnswer<value>`, as in the packages `ads-wire-*` | a 200 that cannot be read must be sayable without an exception; it is `unclear` |
| T10 | `readPublish(r)` answers an id | `(r, t, done)`; `published` or `accepted` | a Reel and a video are known by `done`; TikTok, Google and LinkedIn may take a post and publish it later. `accepted` moves the target to `unsure`; its id goes into `SendPlan.externalId`, and the look asks for it directly |
| T11 | a look is one request with four answers | `look(t, done, step)`; also `draft_gone`, `refused`, `more`; a candidate has a `state` | Instagram's container says PUBLISHED without the id, which stands in a second list; LinkedIn's `PUBLISH_FAILED` and Google's `REJECTED` stand in lists beside public posts |
| T12 | `published` always has an id | in a look it may be null | TikTok and Instagram can say "public" without naming the post. **For TPO2: once `isPublic` was true the target ends as `published`, also without an id; neither the second step nor *send it again* is offered** |
| T13 | `edit(id)`, `remove(id)`, `figures.request(ids)`, readers with the answer alone | the account comes first; a reader gets what was asked (`page`, `post`, `under`, `since`) | LinkedIn's figures need the organisation; Google's search goes from account to account, and an answer does not say which one it belongs to |
| T14 | `accountOf` finds the account in the request | `WireRequest.account` where address and body name none | X, TikTok, YouTube and Instagram's object ids name no account; the transport still compares it with the channel |
| T15 | bytes in the body | `bodyOf: MediaPart`, read by the sender | a pure wire and a job's payload hold no 25 MB; without `bodyOf`, `uploadOf`, `account` the request is the one of `ads-wire-*`, so TPO1's transport takes it |
| T16 | upload addresses in `prepared` | a member of their own, `Prepared.addresses` | the keeper seals exactly this one and empties it at the end |
| T17 | "no other address is on it" (an upload) | Facebook's Reel carries our own signed address in the header `file_url` | that is how Facebook fetches (F4). For TPO1: allowed when it is `SendMedia.url` of the same plan; it is in no log |
| T18 | `FitResult { text, cut }` | also `leftOut`, `length`, `over`; `cut` is true only when a part was left out | "it never cuts a text" (Q58.904) |
| T19 | twenty codes of an issue | also `malformed`, `empty`, `link_missing` | `checkPost` throws for no input, so it must be able to name the first two; a link that belongs into the text and is not there could not be found again |
| T20 | | `wishes` in `PostChannel` | the user's choice "crop or ground" (7.5) belongs to what he releases, so it is in the version and its hash |
| T21 | target table of design 5 | twelve more arrows, see TPO9S04 | sections 6 and 7.7 need them |
| T22 | a plan's `hours` | one window of wall time, `from` and `to` | nothing in the design asks for several |

`errorOf` answers null for a success; it also judges the answers of `edit`, `remove` and `hide`, which have no reader. Which token a call gets is the transport's matter: the Page's for a channel, the person's for `accounts` and `granted`.

## What the reviewer of TPO9S01 walks through

The one independent walk: each row against design 3.1, 6, 7.2 and the specs of the wire tracks, with the sample that uses it. A repair now is cheap and later it is not.

| Type | Members that carry it | Asked by | Walked through with |
| --- | --- | --- | --- |
| `WireRequest` | those of `ads-wire-*`; `bodyOf`, `uploadOf`, `account` | 7.2, TPO1 Q58.106 | all; `bodyOf` LinkedIn, X, YouTube, TikTok; `account` X, YouTube, TikTok, Instagram |
| `WireResponse`, `WireAnswer`, `WireError` | `status`, `headers`, `body`; `class`, `code`, `retryAfterMs` | 7.2 `errorOf`, 6 "A retry without looking" | all; `location` and 308 at YouTube, `x-restli-id` at LinkedIn; LinkedIn's `etag` of a video part goes into `values` |
| `WireAccount`, `FoundAccount`, `AccountFacts`, `WirePage` | `externalId`, `parentExternalId`, `facts`, `network`, `blocked` | 7.3, 4 (5802 `facts`) | Facebook with Instagram, Google (two accounts, places in pages), TikTok (what it may), X (paying) |
| `SendPlan`, `SendMedia` | `text`, `title`, `link`, `externalId`, `linkCode`, `media[].url`, `options`, `now`, `sentAt` | 6, 7.2 | Instagram and Google by address, LinkedIn article, Google offer, TikTok visibility |
| `Prepared`, `WireWait` | `values`, `draftId`, `addresses`, `keptUntil`; `ms`, `most` | 6 step 2, 7.2 "An upload to an address" | Instagram container and row, Facebook photos kept 24 h and Reel, LinkedIn image and video, YouTube session, TikTok `publish_id` |
| `PublishAnswer`, `LookAnswer`, `LookPost` | `published`, `accepted`; `not_yet`, `not_public`, `draft_gone`, `refused`, `more`, `candidates` | 6 "What counts as found" | Instagram in two looks, Facebook feed, LinkedIn `PUBLISH_REQUESTED`, Google `PROCESSING`, TikTok state, X after the key |
| `CommentWire`, `FoundComment`, `CommentNotice` | `hook`, `list`, `notices`, `one`, `answer`, `hide`, `names`, `fields` | 7.8, TPO6 | Facebook and Instagram webhook, LinkedIn list, notice and name apart, YouTube list |
| `FigureKey`, `FigureRow` | `value: null` is "not given" | 7.9 | Facebook, Instagram, LinkedIn (a post missing in the answer) |
| `ChannelRules` and its parts, `PostChoice`, `PostForm` | `ByForm`, `parts`, `linkTitle`, `sources` | 3.1, 7.1 | all seven columns of design 3.1 |
| `PostKind`, `PostAsk`, `KindIssue`, `LanguageMap` | as design 7.1 | 7.1, 7.7 | an offer, a review |
| `PostDoc`, `PostIssue`, `PostIssueCode`, `CheckContext`, `MediaFacts`, `Shape`, `FitParts`, `FitResult` | see the files | 4, 7.1, 7.5 | a post on all seven at once |
| `TargetState`, `TargetMove`, `PostState`, `PlanDoc` | see the files; the arrows are in the brief of TPO9S04 | 5, 7.7, 4 (5835) | the three ways of section 6 on paper |
