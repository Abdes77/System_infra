# TADTS11 review · Lead forms and leads

## Problems found and changed

1. **Minor, correctness (fixed).** A zip whose list names one file but which holds two gave the leads of one and no error. Reproduced with a made-up zip: one lead came back, the other was gone. TikTok is not known to send such a zip. `src/leads.ts` now looks for another file behind the data of the first and answers `unknown`, `answer_unreadable`. Test: "is an error when its list names fewer files than it holds" in `test/leads-run.ts`, packed and stored, with the list naming the first or the second file. One line in `docs/DECISIONS.md`.
2. **Medium, for the caller (note added).** The files of the three regions are made one after the other. A lead can reach the first region after its file was made and still be older than a lead of the third. A caller that takes the time of the newest lead as its next `from` would never see it. `WIRE_NOTES.listLeads` now says that the next `from` must not be later than the start of this read. No code of this package can prevent it.
3. **Minor, not confirmed (recorded, not fixed).** If TikTok does not double a quote inside an answer, an answer in the last column that begins with a quote can take the rows after it into itself, up to a later answer that ends with a quote. Tried: three leads became one, without an error. The text is valid CSV, so it cannot be told from an answer with line breaks. A rule against answers that look like a row would let anyone block a form by typing one. It stands in `WIRE_NOTES.listLeads` and as a TADT-5 line in `docs/HUMAN_TODO.md`.

For the chain session: point 2 concerns TADI. Its next `from` is the start of the last complete read or earlier, with repeats dropped by lead id.

## Checked without a finding

- TikTok's pages 1820826387779586, 1739052936772610, 1739053563877378, 1806817505894402 and 1737586324313089, read again and compared with all 26 fixtures: paths, methods, parameters, status values, the sample file and the region header. What the pages do not say is marked `confirmed: false`. The return codes page (1737172488964097), named by `error-permission`, was not opened again.
- `lead-region.json` against the `zone.tab` of tzdata 2026f on this machine: 29 and 38 zones, none missing, none extra. Its currencies are those of Q41.917.
- Files that could read as fewer leads: an empty file, text or JSON errors, text after the rows, short and long rows, unreadable ids and times, other line breaks, false sizes in a zip (also `0xffffffff`) and a cut-off zip. Each is an error or comes back whole, except the case in point 3.
- Cursors, the three regions from New York and Stockholm, the waiting page, the unpacking limit, the 12,000 leads, and the marked address in broken files: the tests assert what the brief asks.
- No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row. No frozen contract file changed.

## Commands after the changes

- `pnpm --filter @erp/ads-wire-tiktok typecheck`, `pnpm exec biome check packages/ads-wire-tiktok`: exit 0.
- `pnpm test packages/ads-wire-tiktok`: 37 files, 1,777 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run, as the brief says for the reviewer. The builder's full run is older than these changes.
