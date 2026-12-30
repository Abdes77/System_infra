# TPO11S12b, review

Verify: open, the session runs it on the final commit

Two problems found and repaired, one risk written down. The step holds what it claims: 0 doubled posts.

## Found and changed

| # | How serious | What | Repair |
| --- | --- | --- | --- |
| 1 | middle | **The histories did not see several wrong cells of the table of errors.** The troubles knew 500 alone of the 5xx and only empty bodies of the 4xx. With 503 or 408 read as `later` (the caller sends again, so a post is doubled), or 302, 412 to 415 or an unreadable 400 read as `refused` (a post that stands there is called refused), `pretended.test.ts` stayed green. With any 2xx read as a removal done, a page of a proxy made a standing post count as gone; green too. `src` was right in all of them, and other tests of the package held it. | `test/pretended.test.ts`: 36 more answers (`SAYS_NOTHING`: 408, 412 to 415, 502 to 504 in LinkedIn's form; 200, 302, 400, 401, 403, 404, 409, 422, 429, 503 with an HTML page; each before and after the act) at the sending, a change, a removal and an answer to a comment; 6 more (`NAMELESS`: a success without a usable id, or 202) at the sending. All five forms. 750 tests more. |
| 2 | small | `src/look.ts`, new in this step: the pattern `/\?.*=$/` walks back from every `?`. A text of 100,000 `?` before an address took 5 seconds, and the file promises to walk no text again and again. LinkedIn's limit for a text keeps real posts far below that. | Two plain looks at the text with the same meaning. One long text more in `test/look.test.ts`; with the old pattern that test falls. |

Also one line at the end of `docs/DECISIONS.md`. No protected path and no frozen contract file was changed, by the step or by me. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## A risk for the full run, not repaired

In my first run of the package, beside the full verify of TPO11S12a (load about 17 on 4 processors), one test fell: `pure.test.ts`, "every test file runs on node, whole and once". The package took 59 s. The same files passed in every later run, so I take it for the limit of 5 s; I did not keep the message. The test takes 1.4 to 3.6 s here, because `tokens` in `packages/ads-signals/test/source-tokens.ts` counts the lines from the beginning of the file for every token. `pretended.test.ts` is now the slowest file for it, about a sixth of the time. Both files are protected, so I left them. If this test alone is red in a full run, look here first; the repair is to count lines once per file, in chain F's package.

## Does the caller do what design section 6 says, or something kinder?

Read against the design, line by line. I found nothing kinder:

- It writes `sending` down before the call, and a kill in between ends in looking, never in sending.
- It sends again after `later`, `sign_in` and `not_found` alone, at most 5 times. `not_found` is the harsher reading of a point the design leaves open.
- An error in answer to a look is no move, by the id and by the list. `settle` of `lost.ts` alone says what counts as found, and that file is unchanged.
- The gate before a sending always says yes, the harder case.
- Its first look comes a minute after the sending although the server would notice a kill only after two. That finds nothing the sender would miss.
- Each history has one kill, as the brief asks. Two kills in one history are not tried.

## My own histories, each with one wrong cell

| Cell planted | Before my tests | With them |
| --- | --- | --- |
| 503 to a post as `later` | 0 fell | 40; `words: a readable 503, after the act` |
| 408 to a post as `later` | 0 | 20 |
| 413 and 415 to a post as `refused` | 0 | 80 |
| an unreadable 400 as `refused` | 0 | 40 |
| 302 as `refused` | 0 | 40 |
| 412 and 414 as `refused` | 0 | 80 |
| any 2xx to a removal as done | 0 | 5 |

The first two end in a doubled post, the next four in a wrong `refused`, the last in a post wrongly believed gone.

## Other trials

Run with `pretended.test.ts` alone, as the builder left it.

| Planted | Fell |
| --- | --- |
| 404 to a post as `not_found` | 23, the builder's number |
| 201 without an id as `refused` | 11 |
| 422 to an answer as `refused` | 10 |
| 409 to an answer as `later` | 10 |
| the author never compared | 20 |
| the list ends at its first page | 38 |
| the address within an address: rule of the query's value gone | 4 |
| the same: rule of the plain signs gone | 0 here, 2 in `look.test.ts` |
| a failed post read as `not_yet` | 5 |
| the old pattern of finding 2 | 0 here, 1 in `look.test.ts` (tried on the final tests) |

Every trial was restored; `diff -r` against a copy of `src` shows no difference.

## Checked besides

- The count: a scratch counter gives 17,092 runs of the caller. That is the builder's 16,342 and my 750. The counter is removed.
- The two ways a hashtag is given back agree with the grammar on `docs/research/posting-linkedin.md`.
- No recorded file was changed by the step. No new operation, so no caller to follow.
- No second copy: the hostile texts, `settle`, `Sending` and `FAULTS` are used, not written again. The signs of an address in `look.ts` were there twice before, and a test holds them together.

Read: the brief, `TPO11-COMMON.md`, design part 58 section 6, the diff, `src/{errors,look,post,change,wire}.ts`, parts of `src/{comments,picture}.ts`, `test/lost.ts`, `test/rest/{stage,front,posts,turn,answers}.ts`, `packages/posts/src/stand-in/sending.ts`, parts of `packages/posts/src/{wire,finders}.ts`. No page of LinkedIn's was opened: the step changed no fact.

## Commands, on the final state

| Command | Exit |
| --- | --- |
| `node autobuild/steps/tpo11-checks.mjs step TPO11S12b` | 0 |
| `node autobuild/steps/tpo11-checks.mjs kpi` | 0 |
| `nice -n 19 pnpm typecheck` | 0 |
| `nice -n 19 pnpm lint` | 0 |
| `node tools/checks/{layout,pins,licences,imports,no-eval,literal-text,no-crm-code,claude-md}.mjs` | 0 each |
| `nice -n 19 pnpm test packages/posts-wire-linkedin` | 0, 25 files, 5,794 tests, 37 s beside the full run of TPO11S12a |

**Not run:** `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`. The full run of TPO11S12a was still going (`closed TPO11S12a` ends with 1 for that reason), so the light form of `TPO11-COMMON.md` section 4 stands in their place. The gate has to wait for that run.

Plan changes needed: none
