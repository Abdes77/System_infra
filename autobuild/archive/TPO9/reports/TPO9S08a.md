STATUS: DONE

`createPretendedNetwork` and `pretendedWire` are in `packages/posts/src/stand-in/` (entry `@erp/posts/stand-in`), the cases for every wire in `src/stand-in/contract.ts` (entry `@erp/posts/stand-in/contract`).

Done when:
- `test/stand-in/sending.test.ts` (843 tests, passed): the contract's cases for all seven networks and all 19 forms they take, once without delays and once with `worksForMs` and `listedAfterMs`; each of the ten faults at `publish` and at each call before it, with what stands there and what the wire says; the second publishing in its three ways and its defaults; a 408, a 302 and a 400 with a page are `unclear`. Two broken wires and a network that ignores faults are found by the cases, so they can fail.
- `test/stand-in/judge.test.ts` (132 tests, passed): the numbers of the rule files are written by hand, and a test compares that list with the files, so that none is left out. Each has a post exactly right and one beyond. The same for each refusal the brief names. `x-weights.json`: 112 texts, equal where `exact`, never less.
- Saved and loaded at every call it ends the same, and the same calls give the same bytes: `sending.test.ts`, "a restart and the same calls", for every network and form.
- The test of imports refuses a planted import of `src/text.ts`: `test/pure.test.ts` (67 tests, passed). `src/stand-in/` may import its own files, `src/rules/`, `limits.ts`, `time.ts`, and `doc.ts`, `rules.ts`, `wire.ts` as types alone; a second test follows the imports from both entries.
- Gate: `node autobuild/steps/tpo9-checks.mjs step TPO9S08a` -> "tpo9 step TPO9S08a: ok"; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> exit 0 each.

Package tests: 10.4 s (`pnpm exec vitest run packages/posts`, 17 files, 2240 passed). Full `pnpm verify` not run, as the brief says.

How each count of the judge was written (`src/stand-in/words.ts`, from `TPO9-DEFINITIONS.md` alone; `text.ts`, `finders.ts`, `files.ts`, `check*`, `kinds.ts`, `target.ts` and `slots.ts` were not opened, but for the import lines of `finders.ts` and `text.ts` that one search printed):
- Addresses: a scan from left to right; a host is a run of labels, cut back to its longest part with a last label of `tlds`; then port and tail, trimmed to an allowed last sign. First the certain ones, then mail addresses, then the doubtful ones outside both.
- Hashtags and mentions: one pattern each over the text; hits inside an address (mentions: or a mail address) do not count.
- Phone numbers: addresses and dates are blanked, then two patterns (`+`/`0` with 6 to 15 digits; 3-3-4).
- `utf16`: `length`. `codepoint`: the number of code points. `x_weighted`: NFC, 23 for a certain address, the larger of 23 and its length for a doubtful one, 2 for each hit of `emoji-regex`, else 1 or 2 by the four ranges.
- Numbers of files: width by height as a plain division (definition 11); definitions 12 and 13 as their formulas stand; each number against the smaller of the network's and `OUR_LIMITS`.
- Parts: `own` a multiple of `step` up to `most`; `in_last` equal parts from `least` to `most`, the last no smaller than the first.

Search (rule 14): nothing generic was implemented; the brief fixes the packages (`emoji-regex`, `tlds`, both installed). Nothing was copied.

Numbers of the rules that no network can reach today, because `OUR_LIMITS` is smaller: `pictures.bytes` of Facebook and Instagram, `video.bytes` of Instagram, `pictures.maxPixels` of LinkedIn. They are proven with a changed rule file; the real networks are tested at our own limit. `perDay.text` of Instagram cannot be met, as it takes no text alone.

Deviations:
- `SendMedia.codec?` is new and optional (`src/wire.ts`): the brief asks to refuse a codec, and no request could name one. No rule file lists codecs today.
- `StandingPost` is exported as a type beside the names of the brief, because `PretendedNetwork` answers with it.
- The entries' exports are held by `test/surface.test.ts` in lists of their own; `src/index.ts` exports nothing new, as the brief says of the entries.
- The pretended wire believes 401, 404 and 429 only with a code of the network in the body, as the text of `src/wire.ts` says of a 4xx; the samples in `test/walk/frame.ts` take them by status.
- `facts.postedToday` counts for good on top of what is posted, as the network has no clock to end that day.
- Not refused, as no rule or definition says so: a `to` before `from` at Google (the check refuses it). TPO9S09 may meet this as a difference.

Skipped: none.
