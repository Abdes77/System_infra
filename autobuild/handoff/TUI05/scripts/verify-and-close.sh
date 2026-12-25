# verify-and-close.sh <name> <worktree> <Sxx=commit>...: full verify, then bring in, gate and push by itself; saves the result
S=/tmp/claude-0/s/916307151214/scratchpad; K=$1; W=$2; shift 2; cd $S/$W
[ -z "$(git status --short)" ] || { echo "dirty $W"; exit 1; }
rm -rf /tmp/tui05-iso-$K/dottmp/*; ids=(); for a in "$@"; do ids+=("${a%%=*}"); done; last=${ids[-1]}
nohup setsid bash autobuild/steps/tui05-iso.sh $K node autobuild/steps/tui05-checks.mjs verify "${@/#/TUI05}" > $S/$K.out 2>&1 &
L=/tmp/tui05-iso-$K/dottmp/TUI05$last-verify.log
until tail -n1 $L 2>/dev/null | grep -qE '^exit [0-9]+ in [0-9]+ s$'; do sleep 10; done
r=$(tail -n1 $L); echo "$r"; sed 's/\x1b\[[0-9;]*m//g' $L | grep -E "^ *FAIL|Test Files|  Tests " | sort -u | head -20
mkdir -p $S/proof/$K; cp /tmp/tui05-iso-$K/dottmp/TUI05S* $S/proof/$K/
[[ $r == "exit 0 in"* ]] || exit 1
sec=$(echo "$r" | awk '{print $4}'); n=$(sed 's/\x1b\[[0-9;]*m//g' $L | grep -E "^ +Tests " | grep -oE '[0-9]+ passed' | grep -oE '[0-9]+' | tail -1)
cd /home/user/System_infra
cd /home/user/System_infra; [ -z "$(git status --short)" ] || { echo "main checkout dirty"; exit 1; }
node autobuild/ab.mjs resume | head -c 60; export WHICH="$(IFS=,; echo "${ids[*]}")" MAINC=55ff2d86d PASSED=$(printf "%'d" $n)
bash $S/close.sh $W $sec $S/proof/$K "${ids[@]}"
