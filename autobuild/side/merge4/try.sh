#!/usr/bin/env bash
# rehearsal only: throws away the disposable worktree's state and repeats the merge there. usage: try.sh [<ours> <theirs>] [--no-install]
set -eu
S=/tmp/claude-0/s/794011199913/scratchpad; W=$S/t15i-side-01a
O=${1:-f0f58effb}; T=${2:-a36d9255c}
[ "$(git -C "$W" rev-parse --show-toplevel)" = "$W" ] || exit 9
git -C "$W" reset -q --hard; git -C "$W" clean -qfd; git -C "$W" checkout -q --detach "$O"
set +e; bash $S/merge4/repeat.sh $W $O $T ${3:-} > $S/merge4/run1.log 2>&1; c=$?
cp $S/merge3/env.test.5436 $W/.env.test
sed -n '/Automatic merge failed/,$p' $S/merge4/run1.log | cut -c1-300; echo exit $c
