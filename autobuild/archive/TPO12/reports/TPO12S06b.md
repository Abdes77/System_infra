STATUS: DONE

# TPO12S06b: Every builder, foreign ids, broken answers

## Done when

**The gate's commands.** All run after the last edit (the first is the session's, see below):

- `node autobuild/steps/tpo12-checks.mjs step TPO12S06b`: `tpo12 step TPO12S06b: ok`
- `... kpi`: `TPO12-K1 recorded answers: 11 of 11 (100 %)`, `tpo12 kpi : ok`
- `... facts`: `tpo12 facts : ok`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `npx vitest run packages/posts-wire-google`: 16 files, 2,115 tests passed, 21 s (under 30 s).
- `... verified TPO12S06a2`: fails here, `autobuild/reports/TPO12S06a2.verify.md is missing`. The session writes that file; no builder may.

**What was built.** `test/whole.test.ts` (every builder, foreign ids, changes by hand, 128 combinations against `checkPost`, states, seams), `test/broken.test.ts` (2,000 answers for each of 9 readers, fixed seeds), additions to `look`, `change` and `wire` tests, `test/judged.ts` (`judged` moved out of `post.test.ts`, so there is no second copy).

**Repaired in `src`:**

- `errorOf(r, sent)`: a `sent` that is no object, a `DELETE` at no post of ours and a method that is none of the wire's are `unclear`, `unreadable`.
- `readLook`, `readPublish`, `readFacts`: a plan or channel without its account is `unclear`, not a throw. A look never reads an empty list as "not found" then.
- `linkOf`: the address that holds the code as a whole wins.
- Seams: `isJsonObject` stands once (`read.ts`, used by `errors.ts` and `accounts.ts`); `Code` and `Query` are no longer exported; the comment at `CODES` no longer speaks of later steps.

**Planted faults** (each in `src`, run, file restored; number of red tests and where):

| fault | red | fell in |
| --- | --- | --- |
| a post of another place believed | 11 | whole "look.one refuses a post of a foreign place"; broken "publish"; look "a post of another place" |
| another place believed by `readFacts` | 1 | broken "the facts" |
| `accountOf` pattern open at its end | 38 | whole "edit asks Google with our token alone"; account-of "PATCH of one post"; broken "accountOf" |
| `accountOf` believes the member `account` | 11 | whole "does not believe the member account or uploadOf"; account-of |
| Google's message put into a code | 8 | broken "the list of accounts" |
| `needs` not asked: `localPosts` | 2 | broken "the look by list" |
| `needs` not asked: a place's `title` | 2 | broken "the list of places" |
| `needs` not asked: `summary` at a change | 2 | broken "a change" |

**Mistakes that had stayed green**, each seen red once with its mistake planted:

| mistake | fell in |
| --- | --- |
| a page older than `sentAt` ends the list | look "tells a page wholly older than the sending" |
| a `PROCESSING` entry dropped; a `REJECTED` one | look "reads the state ... as working / refused" |
| `google.look`, `google.readLook` drop the step | wire "hands the step of a look" |
| `google.accounts`, `google.readAccounts` drop the page | wire "hands the page of the list of accounts" |
| `edit` trims; cuts at 1,500 | change "blanks at both ends and one of 1,501 signs" |
| the beginning of the sent words believed | change "a change is unclear" |
| any redeem address is a link | look "has no link for an offer whose address is 5" |
| `at` from `updateTime` | look "takes at from createTime" |
| wait lost in `errorOf(r, sent)`; in the readers | change and look "keeps the wait of an error" |
| `PATCH` at a foreign address done | change "when the request that was sent cannot be read" |
| code found only at the end | look "in the middle of an address" |
| only 100 entries | look "all of 101 entries" |
| a list believed by id | look "a list comes back" |
| an event's title as text | look "does not take the title of an event" |
| a page of 2 ends the list | look "a page of two entries" and "wholly older" |

Also red with their mistake planted: each of the three `errorOf` repairs, both account repairs, the whole-word preference, a member that uses `this`, an unused export. A token on a page of 2 and the older page are two tests.

## Q58

| id | proven by | left to the live check |
| --- | --- | --- |
| Q58.1201 facts | `recorded.test.ts`, mode `facts`, mode `step` (marks) | every question of the research page |
| Q58.1202 accounts | `accounts.test.ts` | which shared places the list names |
| Q58.1203 posts | `post.test.ts`; whole "say the same of all 128 combinations" | text lengths, picture formats, the offer button |
| Q58.1204 states, look | `look.test.ts`, `caller.test.ts`; whole "a state is read the same" | the order of the list, what an empty place answers |
| Q58.1205 change, delete | `change.test.ts`, `wire.test.ts` | what Google really answers to both |
| Q58.1206 no figures, comments | `wire.test.ts` "has exactly these members"; `post.test.ts` "know no comments and no figures" | nothing |
| Q58.1207 whose account, errors | `account-of.test.ts`, `errors.test.ts`, whole "ids of a foreign place" and "changed by hand", `broken.test.ts` | the shape of a quota of 0 and of a lost right |

## For the next tracks

For TPO1:
- The gate fills placeholders for Google in headers only, and for no network in a body: use `packages/egress`; test `{{secret:oauthAccessToken}}` in a post.
- `accountOf` compares no account: `parentExternalId` is stored with the channel from Google's own answer and never taken from a caller. A wrong one beside the right place passes (whole "the interface cannot tell"). It is null for the lists: send those only as built by `accounts()`.
- A place can come twice: keep the first. The list may be incomplete; an error ends the walk; stop after a fixed number of steps. `place_gone` while `facts` answers: walk `accounts` again.
- `not_verified` does not mean only the verification is missing. `facts` proves only that the place can be read now.
- Consent before every post or change; Google's content kept at most 30 days, unchanged; changes by our tool told within 48 hours; a leaving customer gets exclusive control within 7 business days.
- No customer applies for his own Google project; screens do not copy Business Profile; a demo account within 7 days; offer a quick stop; never resend by itself what Google refused or took away.
- No phone, email or handle in a text; hotels no offers; regulated goods not named; posts over 6 months are archived; fake test listings are suspended.

For TPO2:
- A `TypeError` of `prepare`/`publish` sent nothing ("refused"); `publish` may throw where `prepare` did not. After a 401 renew the token once; `later` without a wait uses your own pause.
- An offer's link code goes into `options.redeem_at`; without a code only the text finds a post. Same words twice, a picture without words (text `''`) or `at` null: a person decides. A `working` or `refused` candidate with our code is ours: never send again.
- A removal answered 404 is booked only after the list, read to its end, lacks the post. A look answered 404 is no leave to send again. `{}` is `unclear`: tell a person. Look after a change. Stop a token ring at a fixed number of steps.
- `link` null also means an address that cannot be read (no https, too long): no proof of a post without a link. The list tells posts of every age, so filter by `at`.
- After a place has moved one post has two names: compare posts by place and last id, not by the whole text.
- `look`, `edit` and `remove` throw for a stored id of another place; such a removal is done by hand. `look` throws, `readLook` never does.

For TPO9:
- `checkPost` lets an offer or event that is over pass: add an issue at `to`, measured at `ctx.at`.
- A link or `redeem_at` over 2,048 characters, or with a part-of-country flag, passes `checkPost` and is refused by the wire. It also takes the day `0000-01-01`.
- `google_business.json`: `pictures.formats` has no source; `pictures.max` should be `confirmed: false`; `once` and `comments` are true only as absence.
- `heading`, `code`, `terms` have no page for a length; `phoneInText` could also cover email addresses and handles; `edit: "text"` is our choice; hotels may not post offers.

## Review notes for the reader

Deviations:
- The brief asks, for every foreign id, "a TypeError, or a request that names our own place". That holds for a foreign post and a foreign parent. A builder knows the place from the channel alone, so a foreign `externalId` on a request without a post (`place`, the four `post.*`, `look.list`) names that foreign place. It never names ours, and the gate, which holds `accountOf` against the channel's id, refuses it. In `docs/DECISIONS.md`.
- `errorOf(r, sent)` still counts `GET` and `POST` as done: they are the wire's methods and their readers judge them.
- `isId` stays exported although only tests take it (`read.test.ts`, `recorded/run.test.ts`); removing it would have removed tests.
- `readFacts` reads the channel with `at` too; the brief named only `readLook` and `readPublish`.
- `autobuild/state.json` and `autobuild/reports/HANDOVER.md` show as changed; this step did not write them. A `.vitest/` folder my own reporter run made was removed again.
- No correction of `docs/research/posting-google.md` was needed; the run over recorded answers is unchanged.

Skipped: none (no live check belongs to this step).

Rule 14: nothing generic in this step.

Plan changes needed: none. The briefs of TPO12S07 and TPO12S08 were read against the code; the new behaviour of `errorOf(r, sent)` asks nothing else of the tool or the documents.
