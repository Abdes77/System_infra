#!/bin/bash
# Moves the closed first part of TUI02 to autobuild/archive/TUI02A. Run at the root of a clean checkout of the track's branch, main merged in.
set -e
A=autobuild/archive/TUI02A; M=$(git rev-parse origin/main)
[ -e $A ] && { echo "$A is there already"; exit 1; }
mkdir -p $A/steps $A/reports
# The run's own files: a copy of ours goes to the archive, main's stay in their place.
for f in plan.json state.json SPEC.md PLAN_REVIEW.md; do cp autobuild/$f $A/$f; git checkout -q $M -- autobuild/$f; done
# Briefs and reports of the first part. Design, checks, condition brief and the second part's briefs stay for chain E.
for f in $(git ls-files autobuild/steps | grep -E '/TUI02S(0[0-9]|1[0345])[a-z0-9]*\.md$'); do git mv $f $A/steps/; done
for f in $(git ls-files autobuild/reports | grep -E '/TUI02(S(0[0-9]|1[0345])|merge|-merge|F[23]\.|-order)[^/]*$'); do git mv $f $A/reports/; done
git add -A $A autobuild
sed -i 's#autobuild/reports/TUI02S13c\.#autobuild/archive/TUI02A/reports/TUI02S13c.#g' docs/BUILD_REPORT.md
git add docs/BUILD_REPORT.md
