STATUS: DONE

TPO11S12a "A small LinkedIn in front of the pretended network, and the shared cases". New in `packages/posts-wire-linkedin/test/`: `contract.test.ts` (238 tests), `rest/front.test.ts` (132), `rest/named.test.ts` (5), and the small LinkedIn in `rest/` (`front`, `asked`, `restli`, `little`, `turn`, `answers`, `uploads`, `posts`, `beside`, `ids`; `names` and `named` are the wrapper, `stage` the stage). `src` is unchanged.

Verify: open, the session runs it on the final commit

## Done when

| Command | Exit |
| --- | --- |
| `node autobuild/steps/tpo11-checks.mjs step TPO11S12a` | 0 |
| `node autobuild/steps/tpo11-checks.mjs kpi` | 0, `TPO11-K1 recorded answers: 30 of 30 (100 %)` |
| `nice -n 19 pnpm test packages/posts-wire-linkedin` | 0, 24 files, 4,290 tests, 14 s |
| `nice -n 19 pnpm typecheck` | 0 |
| `nice -n 19 pnpm lint` | 0 |
| `node tools/checks/{layout,pins,licences,imports,no-eval,literal-text,no-crm-code,claude-md}.mjs` | 0 each |
| `node autobuild/steps/tpo11-checks.mjs closed TPO11S10` | **1, "the full verify is still going"** at my last try |

**Not run:** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The full run of TPO11S10 is going, so typecheck, lint and the checks ran in the light form of `TPO11-COMMON.md` section 4. The gate runs the whole `check` and has to wait for that run.

**1. `wireCases` pass.** 220 cases, 218 run, all pass. Left out, by their full names, held by a test that allows no third:

| Left out | Reason | Our own case |
| --- | --- | --- |
| `text: a removed post is gone, and a second removal does not find it` | LinkedIn answers the second removal with 204 again | "a removed post is gone, and a second removal answers as the first"; and a removal of what never stood there is `refused` |
| `video: sign_in at each call before it` | a part carries no token, so its 401 is an address that ended | "a dead sign-in at each call of a video": the three parts say `not_found`, `upload_gone` and the video begins anew; start, end and state say `sign_in`; one post stands each time |

`text: every account is found, on all pages` is among those that run.

**2. Planted faults.** Each put into `src` alone, then `contract.test.ts` and `test/rest` run, then restored (a sum over `src` was the same before and after, and `git diff` shows no change there).

| Fault | Fell | For example |
| --- | --- | --- |
| a missing id read as `refused` | 8 | `text: unreadable_after at the sending`, `text: answers that say nothing` |
| `PUBLISH_REQUESTED` read as public | 6 | "not yet, then refused, and never published", every form |
| a 201 read as `published` | 17 | every case of ours that sends a post; no shared case, for the contract allows both answers |
| a picture left out | 2 | `pictures: the files arrive` |
| the last byte of a part (every part; the last part alone) | 29, 29 | `video: goes out once and is found` |
| a finish that believes half a body | 1 | `video: unreadable_after at each call before it` |

Seven more were tried and fell: the alternative text of a video dropped (1), pictures in another order (2), the thumbnail of a link dropped (1), a failed post read as not yet (6), the second page of a look left out (1), a part with the token (29), marks of parts in another order (29).

**3. Faults of `src` found: none.** Nothing was repaired, so there is no new recorded answer. The 218 cases passed as soon as the front and the wrapper were right.

## How strict the small LinkedIn is

`rest/front.test.ts` asks it without the wire, by hand. It refuses: a missing or old version, a missing protocol or token, a key not encoded whole, an unknown or double parameter; a picture without the token and a part with it; a part one byte short or of another place; an end with marks missing or in another order; unprotected signs in `little` text. It answers all of `test/calls.ts` but the uploads, and every recorded request that is no upload; uploads are tried on their own.

**Kinder than LinkedIn's pages, knowingly:**
- The same words twice are two posts, for `the same sending twice` asks for that. The 422 for a duplicate is an option (`refusesDuplicates`) with one case.
- A page of a list always holds as many entries as asked for while there are some; LinkedIn says that it can hold fewer.
- Comments come newest first; no page of LinkedIn's promises an order.
- It reads size, format and length of a file from the stage, for no byte is moved. So these tests do not prove that the bytes themselves are right.

**Stricter, or not said by any page:** a post with a picture that is not yet `AVAILABLE` is refused; parts of a video have to come in order.

**The wrapper** turns the eleven made-up names of the shared cases and nothing else. `rest/named.test.ts` calls every member of the wire with and without it and compares requests and answers; a new member of the wire makes it fail.

Deviations:
- The brief has the wrapper turn the network's `post-1` and `comment-2` too. Here the front itself speaks URNs outward, in `standing` and `comment` as well. A table filled as posts are made failed: the shared cases use the wire of one stage before the network of another.
- `test/pure.test.ts` lets no test file set a member `skip`, so the front keeps it as `ahead`. The guard is untouched.
- A post with one picture reads its author back in the older form with the same number, as the sample of the images page does; the brief said "as the account asked for". The wire takes it.

For TPO9: no fault of the pretended network was found. Two remarks on the shared cases, neither blocks anything:
- `commentCases` and the cases of `edit` and `remove` take the wire from one `stage()` and the network from another, so a stage whose wire remembers ids fails. Nothing in `contract.ts` says so.
- `picture: the link arrives` compares the link and not the picture: a wire that drops the thumbnail passes it. Our own case finds it.

Rule 14: nothing generic in this step. The readers of Rest.li addresses and of `little` text are written here because the brief asks for a second, independent reading; no package reads either (`TPO11-COMMON.md`, section 1).

Skipped: none. Nothing was sent to LinkedIn.

Plan changes needed:
- TPO11S12b: `stageOf(options, wire)` of `test/rest/stage.ts` makes the stage; ids outside of the front are URNs. `failsAfterMs`, `refusesDuplicates` and `accounts` (for a second token, "without the right to it") are options. The files a plan names have to stand in `files`. A test may not write a member `skip` (`pure.test.ts`): put the fault directly before its call, The front has no `save`, `load`, `editComment` or `endSignIn`: a kill is of our side alone.
- TPO11S11a, TPO11S11b, TPO11S13: none.
