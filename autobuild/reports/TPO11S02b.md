STATUS: DONE

# TPO11S02b: The run over recorded answers

Verify: open, the session runs it on the final commit

## Done when

1. **`test/recorded/run.test.ts` proves the run on made-up keys.** `pnpm exec vitest run packages/posts-wire-linkedin/test/recorded/run.test.ts`: exit 0, `Tests 165 passed (165)`.
   - It passes when all is right, each with at least the KPI's number of cases: a request with a body, one with its id in a header, `video.part` (no token), `remove` (204), `image.upload` (201, a file), `video.finish` (200), a notice.
   - It fails for each fault, and the tests name the exact cases that fail. The faults the brief names are all there: 401, 403, 404, 409, 422 and 429 with an empty body, a cut one and no JSON, read as `later`/`sign_in`, `refused`, `not_found` and good, for six kinds of request; a good answer recorded with 503 (also 102, 304, 408); an empty `needs`; a missing, null or empty id read as good; a `video.finish` that believes half a body or no JSON, and one that refuses `{}`; a `remove` whose answer cannot be read.
   - Planted faults: 65 changes to `run.ts` by a script, one after the other. 60 made `run.test.ts` fail. For the other five I added tests (a member too much in a file, a header in capitals, two bodies, a second good answer misread) and removed one check that did nothing (`Number.isInteger` at `maxRequestBytes`). Those places were planted again: all noticed. `run.ts` was restored each time.
2. **The gate's commands.**
   - `node autobuild/steps/tpo11-checks.mjs step TPO11S02b`: exit 0, `tpo11 step TPO11S02b: ok`
   - `node tools/verify.mjs --only typecheck`: exit 0, `verify: ok`
   - `node tools/verify.mjs --only lint`: exit 0, `verify: ok`
   - `node tools/verify.mjs --only check`: exit 0, `check ok`, `selftest ok`
   - `pnpm test packages/posts-wire-linkedin`: exit 0, 6 files, 515 tests
3. **`kpi` prints `0 of 30`:** `node autobuild/steps/tpo11-checks.mjs kpi` prints `TPO11-K1 recorded answers: 0 of 30 (0 %)`. It says `failed`, as it does until all 30 keys are built. Trial with a temporary `remove` in `REQUESTS`: `1 of 30`; with its error file taken away, `[remove] has its files` was red and the line said `0 of 30`. The trial's files are removed.

## Deviations

None from the interfaces. Where the run is stricter than the brief's words (also in `docs/DECISIONS.md`):

- Refused in the files: unknown members and file names; `answer.json` without a 2xx, or with a body for `STATUS_ONLY`; a 4xx without a whole JSON object as body, recorded as good or as more than `unclear`.
- The cases 7 and 8 try every good answer, not `answer.json` alone. An empty body counts among "no JSON" for all but `video.finish`, so a `remove` that believes a 200 fails.
- Each path of `needs` gives three cases (removed, null, empty text); null is tried for a header too, as the brief says.
- In objects whose names are numbers (`results`) the unknown member at the head is `0`: JavaScript puts such names first, so another name would never be the first one.
- `maxRequestBytes` has no place in `request.json`; the run itself holds it to the bytes of `bodyOf` and to 6,291,456. `maxResponseBytes` is refused, for no brief uses it.
- A folder of `test/recorded/` must belong to a key in `REQUESTS`.

The run does not try an unexpected 2xx (202) for a request outside `STATUS_ONLY`, nor half a body beside a good header such as `x-restli-id`: the brief names neither. TPO11S03 (`readAnswer`) and TPO11S10 (`broken.test.ts`) can hold them.

Rule 14: nothing generic in this step. The form is that of our own `packages/posts-wire-meta/test/recorded` (track TPO10, c0ec6800d); no outside code was copied.

## Skipped

None. No request to LinkedIn was made.
