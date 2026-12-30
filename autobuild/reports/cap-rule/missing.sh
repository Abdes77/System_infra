# The runs of the cap models on contract section 12 (final proof, 30 December 2026). BASE=<first seed> bash missing.sh <folder for the outputs> <part>
# Parts: rule-mine | rule-critic-1 | rule-critic-2 | control | plants-mine | plants-critic-1 | plants-critic-2 | plants-critic-3. At most three model processes at once, so at most three parts side by side.
# A lock of its own for each part (LOCK=<file> for another, e.g. the machine's). The rule's runs are bounded by time (MSR), the planted faults by a number of seeds: "control" runs the rule on those very seeds.
# What must be 0: every kind but those that begin with "info", in the rule's runs and in the control. A planted fault must give at least one kind, in at least one model.
O=${1:-/tmp/cap-out}; PART=${2:-rule-mine}; B=${BASE:-700000001}; mkdir -p "$O"; O=$(cd "$O" && pwd); cd "$(dirname "$0")"; N="flock ${LOCK:-$O/.lock-$PART} nice -n 10 node"
marks(){ node -e 'const m=require("fs").readFileSync(0,"utf8").match(/\{.*\}/);const s=JSON.parse(m?m[0]:"{\"NO OUTPUT\":{\"n\":1}}");console.log(Object.entries(s).filter(([k])=>!k.startsWith("info")).map(([k,v])=>`${k}: ${v.n}`).join("; "))'; }
names(){ grep -o "P('[a-z0-9]*')" "$1" | sort -u | sed "s/P('//;s/')//"; }
critic(){ local i=$1; shift; for m in "$@"; do K=1 X=marks SEEDS=1 MS=${MSR:-60000} $N critic6.mjs 1000000 $m $((B+10000000+i*100000)) > "$O/$i-critic-$m.txt" 2>&1; i=$((i+1)); done; }
# sets of the critic's planted faults: mode:runs:offset. A fault that needs a rare case goes to its own set first
CS="all:250:1 all,unseen,facts,burst,steady:400:2 all,persons,burst,late:400:3 all,lost,persons,slow:1000:4 all,busy,facts,burst:700:5 norefund,falls,steady:800:6"
own(){ case $1 in livewaits) echo all,small,slow:3000:11;; shutlast) echo norefundnoanew,many,held,busy:2500:12;; nonewday) echo norefundnoanew,many,held,slow:2500:13;; placesonce) echo all,many,persons,falls:2000:14;; refusedwaits) echo norefundnoanew,busy,lost,persons:1500:15;;
  shutalone|other) echo norefundnoanew,held,busy,burst:2500:16;; topforgotten) echo all,sunk,facts,late,slow:600:17;; stepforgets) echo all,lost,burst:700:18;; goneforgotten|rowslow|wasonce) echo all,lost,persons,slow:1000:4;; oldunread|worksnow) echo all,busy,facts,burst:700:5;; esac; }
MS_="40000:40000000 110000:41000000 300000:43000000"
onec(){ IFS=: read -r cm cn co <<< "$2"; cs=$((B+20000000+co*100000)); o=$(MS=1500000 $N critic6.mjs $cn $cm $cs $1 2>&1); m=$(echo "$o" | sed -n 2p | marks); }
onem(){ o=$(MS=1500000 $N mine6.mjs ${2%:*} $((B+${2#*:})) $1 2>&1); m=$(echo "$o" | head -1 | marks); }
plantsc(){ for p in $(names critic6.mjs | awk "NR%3==$1"); do for x in $(own $p) $CS; do onec $p $x; [ -n "$m" ] && break; done; echo "$p | $cn runs $cm from $cs | ${m:-NOT FOUND}"; done; }
case $PART in
rule-mine) i=1; for x in "0 120000" "2000000 120000" "4000000 120000" "6000000 300000"; do set -- $x; X=1 SEEDS=1 MS=$2 $N mine6.mjs 60000000 $((B+$1)) > "$O/$i-mine.txt" 2>&1; i=$((i+1)); done;;
rule-critic-1) critic 11 all norefund norefundnoanew all,steady all,slow all,steady,slow all,persons all,falls,slow all,facts all,persons,falls,facts,steady,slow norefund,steady norefund,falls,slow norefundnoanew,steady,slow all,unseen all,busy,persons,late all,busy,facts,burst all,many,persons,slow all,small,slow;;
rule-critic-2) critic 31 all,burst,late all,unseen,facts,burst,steady all,persons,burst,late all,persons,unseen,facts,burst,late,slow all,falls,unseen,burst,steady,slow all,sunk,steady all,sunk,persons,facts,burst,slow all,lost,burst,late all,lost,persons,facts,steady norefund,lost,persons,unseen,slow norefund,sunk,facts,burst norefund,steady,late norefundnoanew,burst,late norefundnoanew,lost,late all,busy,unseen,slow norefund,busy,falls,steady all,persons,held,busy norefundnoanew,many,held,burst;;
control) { for x in $CS $(for p in livewaits shutlast nonewday placesonce refusedwaits other topforgotten stepforgets; do own $p; done); do onec rule $x; echo "the rule | $cn runs $cm from $cs | ${m:-0}"; done; for x in $MS_; do onem rule $x; echo "the rule | ${x%:*} days from $((B+${x#*:})) | ${m:-0}"; done; } > "$O/50-control.txt";;
plants-mine) for p in $(names mine6.mjs); do for x in $MS_; do onem $p $x; [ -n "$m" ] && break; done; echo "$p | ${x%:*} days from $((B+${x#*:})) | ${m:-NOT FOUND}"; done > "$O/51-mine-plants.txt";;
plants-critic-1) plantsc 0 > "$O/52-critic-plants.txt";;
plants-critic-2) plantsc 1 > "$O/53-critic-plants.txt";;
plants-critic-3) plantsc 2 > "$O/54-critic-plants.txt";;
esac
