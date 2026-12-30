# TPO11S11a: The live tool: nothing stays on the page

## Gate

`node tools/db/ensure.mjs && node autobuild/steps/tpo11-checks.mjs live TPO11S11a` (it runs `tools/posts/test/live-linkedin.test.ts`; tests under `tools/` need the local database to run at all), `node autobuild/steps/tpo11-checks.mjs step TPO11S10`, then as `TPO11-COMMON.md` section 4 (typecheck, lint, check; first of all `… closed TPO11S12b`).

The `step` command here is that of TPO11S10: the package itself must still be whole.

## Outcome

`tools/posts/live-linkedin.mjs` can go the wire's way against a page of our own, once LinkedIn has approved our app (12.TPO-8 of `docs/HUMAN_TODO.md`), and leaves nothing there that it does not name. This step builds what keeps the page clean and secrets unprinted, with one post of words; TPO11S11b adds the other forms and the questions. It is proven with made-up answers only. **Nothing is ever sent to LinkedIn by you.**

## Read

- `autobuild/steps/TPO11-COMMON.md`
- `docs/research/posting-linkedin.md`, the head of "For the live check", and "Limits" under "Common to every request"
- `packages/posts-wire-linkedin/src/{index,wire,look}.ts`; `packages/posts/src/wire.ts`; `packages/posts/test/walk/run.ts` (how a caller goes)
- `tools/posts/live-google.mjs` and `tools/posts/test/live-google.test.ts` (track TPO12, in `main`): the form of the tool and of its made-up network. Change nothing in them; where they and this brief differ (arguments, variables, order, calls), this brief holds

## Owns

`tools/posts/live-linkedin.mjs`, `tools/posts/test/live-linkedin.test.ts`; `docs/DECISIONS.md` (one line).

## Do not change

- The paths under `protect` of this step. A fault of the wire you find: report it under `Deviations:`; do not repair it here unless a test of the tool cannot pass without.

## Interfaces

- It imports the wire by its path, `../../packages/posts-wire-linkedin/src/index.ts`: the root package names no workspace package.
- `export async function liveCheck({ send, env, args, now, sleep, say, code, stop }): Promise<number>`: the exit code. `code` (the run's code) and `stop` (an `AbortSignal`) come in as in `live-google.mjs`, so that a test can name the one and give the other; `now()` answers a `Date`. `send(request)` is the only way out; the file's own `send` uses `fetch`, puts in the token, cuts a `bodyOf` out of the file, 60 seconds, no redirect, and only hosts of the wire. The file does something by itself only when it is the program started.
- Variables: `POSTS_LIVE_LINKEDIN_ORGANIZATION_ID`, `POSTS_LIVE_LINKEDIN_TOKEN`, `POSTS_LIVE_LINKEDIN_PICTURE` (path of a JPEG), `POSTS_LIVE_LINKEDIN_VIDEO` (path of an MP4 of 5 to 20 MB). They are of this tool, not of the app: they stand in its head comment, not in `.env.example`.
- Without `--yes` it lists what it would do and what is missing, sends nothing, and ends with 0. **It sends only with `--yes=<number>` equal to `POSTS_LIVE_LINKEDIN_ORGANIZATION_ID` and with `--part=1` or `--part=2`**; with a bare `--yes`, another number, no part or something missing it ends with 2 before anything is sent.
- **First the page.** `accounts` to its end and `facts` of it: when the organisation is not in the list, is `blocked`, or one of the two cannot be read, it ends with 2 before anything is made; else it prints the organisation's number and page name (the only name it ever prints).
- **Before every request** it asks `linkedin.accountOf`: that must be the organisation given, or null for `accounts`, an upload, and the tool's own requests, which stand by name in one table and whose `author`, `actor` or `owner` the tool compares itself. A post is changed, answered or deleted only when its id came from an answer to this run or its text holds the run's code.
- **The run's code.** Every text, a changed one too, begins with `Test, please ignore` and carries a code of this run. The code is printed before the first post is sent, with the sentence that a post holding it may be deleted by hand.
- **The end**, also after an error: the tool reads the organisation's posts back to the start of the run (`look` with `externalId` null and `sentAt` the start), remembers each with this run's code in whatever state, and deletes it with those it knows. An entry without the code is never touched. **After the last delete it reads the list again, at once and after 60 seconds, and deletes what still shows the code.** Exit code 1, with a line that names the code and the ids known, when an entry with the code is still there, the list cannot be read, a delete was refused, or a request that makes a post had no readable refusal and no id, and no list ever showed its post ("a post may still appear").
- **Ctrl-C and SIGTERM** do not cut a request that is under way: its answer is awaited (60 seconds at most), nothing new is made, and the end begins. The program ties them to `stop` with `tieToStop` of `live-google.mjs`, imported and not written again (a closed output and SIGHUP stop it too).
- **The calls.** An app in development has 100 a day for a member. The tool counts every call to `api.linkedin.com` and always keeps enough for the end: two deletes for each post made and ten for the lists. When the next step would go below that, it makes nothing more and begins the end. After a post it looks at once and then at most five times, 30 seconds apart. At a 429 it makes nothing more; a delete refused by 429 is tried again after 60 seconds, three times, then printed with its id.
- **Nothing printed** holds a token, an upload address, a person's name or a text of LinkedIn's (but the page name above). `send` turns whatever `fetch` throws into "no answer" and hands on neither its message nor its cause nor the request; the program catches everything else at its top and prints one fixed sentence and a code of ours, never `error.message`, a stack or a body.
- The way of this step, `walkPart`: a post of words, looked at by its id and found in the list, its text changed, then the end. TPO11S11b puts its ways and questions in at one place, a list of steps that each say how many calls they need at most.
- Its head comment names what must be true before a run: LinkedIn's approval of our app, a page of our own without followers, a sign-in of its administrator; and the two parts, each on a day of its own.

## Done when

- `tools/posts/test/live-linkedin.test.ts`, at least 22 tests with a made-up `send`:
  - a whole good run; nothing sent without `--yes`, with a bare one, with another number, without a part, with a missing variable; the organisation not in the list, blocked, a list that cannot be read: exit 2 and nothing made; a request that names another organisation is never sent;
  - a failure in the middle and still all deleted; a delete that is refused; a delete answered by 204 while the post still stands; a lost answer that a look finds; a publish without an answer whose post shows only in the second list after the deletes; one that never shows (exit 1, the code printed); a post without the run's code left alone; Ctrl-C while a publish is under way;
  - a 429 in the middle; a `send` that allows exactly 100 calls and then answers 429 for ever: everything is deleted;
  - the planted token, address and name in no line, also from a `send` that throws an error whose message, `cause` and `stack` hold them, at each kind of request, and from one thrown outside `send`.
- `node tools/posts/live-linkedin.mjs` without variables prints the plan and exits 0 here.
- The report says `Skipped: the live run (docs/HUMAN_TODO.md, 12.TPO-8)`.
- The gate's commands exit 0, and the report has its line `Verify: open, the session runs it on the final commit`. A fact that is missing on the research page goes into the report; the page is not changed here.

## Out of scope

The questions, comments and the other forms (TPO11S11b); running it; other networks.

## Review

As `TPO11-COMMON.md` section 5 (its item 3: the tool is a caller; follow each member it uses). Above all: a way in which a post stays on the page unnoticed, in which something is sent without the page's number, and in which a secret is printed. Never run it with `--yes`.
