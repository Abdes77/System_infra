# Fable reviews owed (one list for the whole build)

The owner decided on 9 December 2026 (docs/DECISIONS.md) that Fable reviews wait for the very
end. Every review that would have run on Fable is listed here; the reviews the rules require
before a merge were done on Opus at high effort by an agent that did not see the work. The Fable
pass over this list runs only when the owner says so. Each track adds its lines at closing.

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| T10P | T10PS03 | second look at the isolation review (done on Opus at the Fable limit) | `autobuild/archive/T10P/FABLE_OWED.md` |
| T10P | T10PS09 | second look at the isolation review (done on Opus at the Fable limit) | `autobuild/archive/T10P/FABLE_OWED.md` |
| T04 | T04S15 | second look (review done on Opus at the Fable limit) | `autobuild/archive/T04/FABLE_OWED.md` |
| T04 | T04S16 | second look (review done on Opus at the Fable limit) | `autobuild/archive/T04/FABLE_OWED.md` |
| T04 | T04S17 | second look (review done on Opus at the Fable limit) | `autobuild/archive/T04/FABLE_OWED.md` |
| T15V | T15VS01 | review of the shared vendor request (network boundary carrying the access point's key), done on Opus at high | commits `2658350058d1`, `d636cf7e` |
| T15V | T15VS01 (review repair) | independent review of the `closureMove` delete rewrite in `packages/permissions/src/server/org.ts` (permissions area), done on Opus at high: approve | `d636cf7e`; `autobuild/reviews/T15VS01-org-closure.independent-review.md` |
| T15V | T15VS04 | review of the Storecove access-point adapter (handles the API key), done on Opus at high | commits `16b2d0ed52a3`, review commit of T15VS04 |
| T15V | T15VS05 | review of the access-point stand-in tests and the key-leak proof, done on Opus at high | commits `029705199ead`, review commit of T15VS05 |
| T15V | T15VS07 | review of the harden step of both adapters (network boundary carrying the key), done on Opus at high | commits `6f5bce906b90`, review commit of T15VS07 |
