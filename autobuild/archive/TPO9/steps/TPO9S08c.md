# TPO9S08c · Two additions the first wire track asked for

## Outcome

`rulesOf('instagram').pictures.altMax` is 1,000, so `checkPost` names a longer alternative text before a wire
has to cut one. A wire can name further ids of one post, so that a comment on a Reel can be tied to its target.
Everything written against the types before this step still compiles and passes unchanged.

## Read

- `packages/posts/src/rules/instagram.json`, and in `linkedin.json` how `pictures.altMax` and its source are written
- `packages/posts/test/rules.test.ts` (expected rules, `SOURCES`, `READ_LATER`)
- `packages/posts/src/wire.ts`: `PublishAnswer`, `LookAnswer`
- `packages/posts/src/stand-in/` (built by TPO9S08a and TPO9S08b): only how it judges `altMax`

## Owns

- `packages/posts/src/rules/instagram.json`, `packages/posts/src/wire.ts` (the lines named below only)
- the tests of `packages/posts/test/` these two need, except `test/walk/`
- lines at the end of `docs/DECISIONS.md`, each beginning `- TPO9S08c: `

## Do not change

`packages/posts/test/walk/` (it proves that the change is additive), `autobuild/steps/tpo9-checks.mjs`,
`autobuild/steps/tpo9-src`, every other rule value, `docs/design`, `CLAUDE.md`.

## Interfaces

1. `pictures.altMax: 1000` in `instagram.json`, with a source entry of the page I2
   (`https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media`),
   `read` `2026-12-24`, `confirmed: true`, `what` `pictures.altMax`. The page's words, read on that day:
   "Alternative text, up to 1000 character, for an image." and "Only supported on a single image or image media in
   a carousel." and "Reels and stories are not supported." Raise `rev` if the files' own rule asks for it.
2. An optional member `otherIds?: readonly string[]` on both forms of `PublishAnswer` and on the `published` form of
   `LookAnswer`. Its comment: further ids of the same post at this network, for finding its comments; absent means none
   named; never a second post. Why: Facebook's Reel finish can answer `video_id` and `post_id`
   (developers.facebook.com/docs/graph-api/reference/page/video_reels, as track TPO10 read it), and comment notices name
   the post by `post_id`.

If an alternative text is judged for a video, look whether the check or the pretended network would now refuse one at
Instagram because of `altMax`; both must treat it alike. Report what you found; change neither side's rule here.

## Done when

- A test: at Instagram an alternative text of 1,000 signs passes and 1,001 gives `too_long` with the place of the
  medium, counted in UTF-16 as the type says; the pretended network accepts the first and refuses the second.
- A type test or a compiled sample outside `test/walk/`: answers with and without `otherIds` are both valid.
- `node autobuild/steps/tpo9-checks.mjs step TPO9S08b`, and `node tools/verify.mjs --only typecheck`, `--only lint`,
  `--only check` exit 0. No full `pnpm verify` in this step.
- `docs/DECISIONS.md`: one line for each of the two, with the reason, and for TPO2 and TPO6 that `otherIds` is stored with
  the target and matched beside `externalId`.

## Out of scope

Anything a wire does with these; KPO3 (TPO9S09).
