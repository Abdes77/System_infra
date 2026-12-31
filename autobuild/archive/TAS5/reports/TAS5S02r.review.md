# Review of TAS5S02r

No changes needed.

I changed nothing under `packages/`, nor anywhere else but this report, so by the brief I did not run a second full
`pnpm verify`; the full run on this code is the builder's. No frozen contract file was changed by the step or by me.

## Run for this review

- `pnpm test` with the long list of the brief: exit 0, `Test Files 104 passed | 2 skipped (106)`, `Tests 1565 passed | 2 skipped (1567)`.
- The step's two test files alone: `Tests 31 passed (31)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm ai:catalogue`: exit 0, the working tree unchanged.
- Eight faults put into `build.ts` and `screen.ts` one at a time and put back (files compared byte for byte afterwards): one
  registry for both kinds of page, the tenant's features only, the added features for a page by id, no check of the root, both
  `pageId` and `page` allowed, a hidden measure in compact form, an empty total as 0, a link with its address. The tests caught
  all eight.

## Checked by reading

- **A page by id:** same lookup, registry and features as before; the two new blocks are unknown there, left out and counted.
- **A given page:** reads go through the person's own store and policy, with the same loader, scope, deadline and notices. The
  two added features only let the report blocks print; they give no right to data.
- **Hidden data:** a figure over a hidden field prints empty in both formats. A type or a filter the person may not use makes the
  store refuse, which prints the empty text and is counted.
- **Text:** no HTML, address or image reaches the document; nothing is calculated; line breaks of `heading` and `muted` are kept.
- **One Markdown reader:** `packages/config/src/markdown.ts` is byte for byte the old file of the text block, which now only
  re-exports it. No existing test was edited.
- **Scope, licences:** only paths the step owns, plus its line in `docs/DECISIONS.md`. No package added, no outside file copied.
- **Not measured again:** the client's bundle sizes; the numbers are the builder's.

## Known and left as it is (low)

- The Markdown reader needs quadratic time for a text of nothing but `[`: 550 ms for 20,000 characters here. Until now this ran
  only in the reader's own browser; with TAS5S03r it runs on the server, where the deadline does not interrupt it. The planned limit
  of a screen (32,768 bytes, `autobuild/steps/TAS5S10r.md`) keeps it to about a second for a screen. The brief asks for the reader to
  be moved as it is, and nothing calls it on the server yet, so I did not change it. **TAS5S03r must not take screens without that limit.**
- `{= a*b*c }` in the style `markdown` loses its stars, as on the screen; the builder's report says so.
