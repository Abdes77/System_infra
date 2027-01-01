# Closing of the first part of TUI02

## Now (chain F, 1 January 2027, 10:25 UTC; wins over everything below)

- **Both parts are in `main`**: the first since a41261b5da (bundle 23), S13d's documents and chain E's second part since 954aa3f539 (bundle 24; the second part's run is in `autobuild/archive/TUI02`).
- **Open: the closing of the first part.** In this order, because S13d's gate asks that nothing of the second part is in the code (`absent`), which is no longer so once `main` is merged:
  1. GitHub's run of this branch, without `main` merged in, is green. GitHub runs a pull request as joined with `main`, so its jobs have the 40 minutes and hold the second part too.
  2. S13d's last gate, unchanged, on this branch.
  3. Merge `main`, then `archive-first-part.sh` beside this file, `frozen.mjs --reviewed`, one commit, push; the head goes to the chain session.
