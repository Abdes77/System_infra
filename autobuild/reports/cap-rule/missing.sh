# The runs of the cap models on contract section 12 (seventh round). At most two model processes at once: call `rule-mine` and `rule-critic`
# (or `plants-mine` and `plants-critic`) side by side, nothing else. bash missing.sh <folder for the outputs> <part>
# A lock of its own for each part (LOCK=<file> for another, e.g. the machine's). Every run is bounded by time (MS); its first line says how much it saw.
# What must be 0: every kind but those that begin with "info". A planted fault must give at least one kind.
O=${1:-/tmp/cap-out}; PART=${2:-rule-mine}; mkdir -p "$O"; O=$(cd "$O" && pwd); cd "$(dirname "$0")"; N="flock ${LOCK:-$O/.lock-$PART} nice -n 10 node"
marks(){ node -e 'const m=require("fs").readFileSync(0,"utf8").match(/\{.*\}/);const s=JSON.parse(m?m[0]:"{}");console.log(Object.entries(s).filter(([k])=>!k.startsWith("info")).map(([k,v])=>`${k}: ${v.n}`).join("; "))'; }
names(){ grep -o "P('[a-z0-9]*')" "$1" | sort -u | sed "s/P('//;s/')//"; }
case $PART in
rule-mine) i=1; for x in "2000001 120000" "5000001 120000" "9000001 120000" "20000001 400000"; do set -- $x; X=1 MS=$2 $N mine6.mjs 60000000 $1 > "$O/$i-mine.txt"; i=$((i+1)); done;;
rule-critic) i=11; for x in "all 100001" "all 200001" "norefund 300001" "norefundnoanew 400001" "all,steady 600001" "all,slow 700001" "all,steady,slow 800001" "all,persons 900001" "all,falls,slow 1000001" \
  "all,facts 11000001" "all,persons,falls,facts,steady,slow 12000001" "norefund,steady 13000001" "norefund,falls,slow 14000001" "norefundnoanew,steady,slow 15000001"; do set -- $x; K=1 X=marks MS=120000 $N critic6.mjs 1000000 $1 $2 > "$O/$i-critic-$1.txt"; i=$((i+1)); done;;
plants-mine) for p in $(names mine6.mjs); do for x in "500001 10000" "700001 30000" "30000001 90000"; do set -- $x; o=$(MS=$2 $N mine6.mjs 60000000 $1 $p 2>&1); m=$(echo "$o" | head -1 | marks); [ -n "$m" ] && break; done
  echo "$p | $(echo "$o" | head -1 | grep -oE '[0-9]+ days from [0-9]+') | ${m:-NOT FOUND}"; done > "$O/8-mine-plants.txt";;
plants-critic) for p in $(names critic6.mjs); do for x in "all 9001 15000" "all,falls,slow 19001 25000" "all,persons,steady 29001 25000" "all,facts 39001 25000" "all,steady,slow 49001 25000" "norefund,falls,steady 59001 25000" "all,persons 69001 120000" "all,steady 2500001 240000"; do set -- $x
  o=$(MS=$3 $N critic6.mjs 1000000 $1 $2 $p 2>&1); m=$(echo "$o" | sed -n 2p | marks); [ -n "$m" ] && break; done; echo "$p | $(echo "$o" | head -1 | grep -oE '[0-9]+ runs') $1 from $2 | ${m:-NOT FOUND}"; done > "$O/9-critic-plants.txt";;
esac
