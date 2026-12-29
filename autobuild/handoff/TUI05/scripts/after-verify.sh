# after-verify.sh <name> <worktree> <Sxx>...: waits for the full verify, then brings in, gates and pushes by itself
# PID = the unshare process of the run
S=/tmp/claude-0/s/853202466120/scratchpad; K=$1; W=$2; shift 2
L=/tmp/tui05-iso-$K/dottmp/TUI05${@: -1}-verify.log; F=/tmp/tui05-iso-$K/dottmp/TUI05$1-verify.log
alive(){ [ -d /proc/$PID ]; }
until tail -n1 $L 2>/dev/null | grep -qE '^exit [0-9]+ in [0-9]+ s$'; do
  alive || { sleep 15; tail -n1 $L 2>/dev/null | grep -qE '^exit [0-9]+ in' && break; echo "verify is gone without an end"; tail -5 $F; exit 1; }
  sleep 10
done
sleep 5; r=$(tail -n1 $L); echo "$r"; sed 's/\x1b\[[0-9;]*m//g' $L | grep -E "^ *FAIL|Test Files|  Tests |verify: FAILED" | sort -u | head -20
mkdir -p $S/proof/$K; cp /tmp/tui05-iso-$K/dottmp/TUI05S* $S/proof/$K/
[[ $r == "exit 0 in"* ]] || exit 1
sec=$(echo "$r" | awk '{print $4}'); n=$(sed 's/\x1b\[[0-9;]*m//g' $L | grep -E "^ +Tests " | grep -oE '[0-9]+ passed' | grep -oE '[0-9]+' | tail -1)
cd /home/user/System_infra; [ -z "$(git status --short)" ] || { echo "main checkout dirty"; git status --short; exit 1; }
node autobuild/ab.mjs resume | head -c 60; export WHICH="$(IFS=,; echo "$*")" MAINC=5067f0a71 PASSED=$(printf "%'d" $n)
bash $S/close.sh $W $sec $S/proof/$K "$@"
