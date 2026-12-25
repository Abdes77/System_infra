STATUS: DONE

Verify: full `pnpm verify` not run, as the brief says (TPO9S02 and TPO9S10 run it). The gate's four commands were run.
Package tests: 6.6 s (`npx vitest run packages/posts`: 14 files, 1,196 tests passed, none skipped).

## Done when
- `test/check.test.ts` (166 tests): each case is a document with one fault, its whole answer (place, `over`, severity, `problem`) and a neighbour just inside that has no issue; all 23 codes and the clauses of the table; `link_foreign`, `contact_not_ours`, `phone_in_text`, `hidden_character`, `mention_not_allowed` each in an option and in an alternative text; one test reads `POST_ISSUE_CODES` and fails for a code without a case. Two cases show more than one code: a blank text with U+200B is `empty` and `hidden_character`; a link with user info is `link_not_allowed` and `link_foreign`. Passes.
- `fast-check`: any value alone, and in any of 19 places of a good document (also behind a getter or a prototype), without an exception and the same twice; proxies that throw or are revoked, a cycle, a sparse list, a class instance, a function, a symbol in each place; awkward texts with document and context unchanged. Passes.
- Time: 20,000 against 200,000 signs over four channels for 12 worst kinds (`@`, `#`, dots, addresses, mail addresses and more), at most 40 times with a floor of 1 ms. Passes. Joiners, other signs of three bytes and long runs of marks are measured with 8,000 against 80,000, because 200,000 of them are above the 262,144 bytes of `readDoc` and would only be `malformed`.
- A good document for all seven networks at once has no issue, by a person and automatic; the same with every file by AI and marked. Passes.
- `test/pure.test.ts` refuses planted imports between the check and `src/stand-in/`, both ways (10 plants). Passes.
- `node autobuild/steps/tpo9-checks.mjs step TPO9S06b` printed `tpo9 step TPO9S06b: ok`; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` each exit 0.

## Built
- `packages/posts/src/check.ts` (`checkPost`), helpers `src/check/{case,channel,choices,hosts,order,words}.ts`; exported in `src/index.ts` and `test/surface.test.ts`.
- `src/check/read-doc.ts`: `readInOrder` also tells the order of the channels, left-out ones included; `readDoc` answers as before.
- 12 lines in `docs/DECISIONS.md`.
- No package searched or added: the rules are those of this product; hosts are read by the web's own `URL`.

Deviations:
- `src/text.ts` was changed: runs of more than 256 marks are normalized in pieces. `normalize` takes time with the square of such a run (3 s for 100,000 marks), so the check would not have been linear.
- Stricter than the table in three places, each in `docs/DECISIONS.md`: what begins with `http(s)://` but is no address by definition 1 is judged as a doubtful address; a video of unknown length is refused where the account has a limit; an unreadable instant in `ctx` counts against the post.
- The purity rule also covers `finders.ts`, `text.ts` and `files.ts` (the check's side in the definitions), and refuses `src/index.ts` to `src/stand-in/`, since the entry hands on `checkPost`. For TPO9S08a: take types from `../doc.ts`, `../rules.ts` and `../wire.ts`, not from the entry.

Skipped: none.
