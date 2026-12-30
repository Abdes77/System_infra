# mainmerge.sh: merges origin/main into the worktree; documents keep both sides, anything else in conflict is left and named
T='
Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_016VpDmp58cV4L5Xu48h17sJ'
M=$(git rev-parse --short origin/main); git merge --no-commit --no-ff origin/main 2>&1 | grep CONFLICT
for f in $(git diff --name-only --diff-filter=U); do case $f in autobuild/FINDINGS.md|docs/DECISIONS.md|docs/KPI_LOG.md|docs/HUMAN_TODO.md|docs/ARCHITECTURE.md|docs/HOWTO.md) python3 .tmp/tas1/both.py $f theirs; git add $f;; autobuild/kpi.json|packages/i18n/locales/*.json) node .tmp/tas1/jmerge.mjs $f; git add $f;; *) echo "BY HAND $f";; esac; done
for f in plan.json state.json SPEC.md PLAN_REVIEW.md; do test -e autobuild/$f || echo "MISSING autobuild/$f"; done; git diff --cached --stat origin/main -- autobuild/archive | tail -1
[ -z "$(git diff --name-only --diff-filter=U)" ] || exit 1
timeout 90 pnpm install --frozen-lockfile 2>&1 | tail -1; pnpm -s contract:record | head -3; pnpm i18n:test-language >/dev/null 2>&1; git add -A; git commit -qm "Merge main $M
$T"; git log -1 --format='%h %p'; pnpm -s db:setup | tail -1; pnpm -s db:migrate 2>&1 | tail -1; pnpm -s db:migrate --target test 2>&1 | tail -1
for k in typecheck lint check; do (s=$SECONDS; timeout 500 node tools/verify.mjs --only $k > .tmp/tas1/$k.log 2>&1; echo "$k exit $? $((SECONDS-s))s") & done; wait 2>/dev/null; grep -hE 'check failed|error TS' .tmp/tas1/check.log .tmp/tas1/typecheck.log | head; git status --short | head -3
