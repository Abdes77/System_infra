# The runs of the cap models, one at a time under the machine's lock, about a minute each.
# bash missing.sh <folder for the outputs>. What must be 0: every kind of "more than there is", "a sign and no pause",
# "repeat writes", "though nothing changed", "WITHOUT EITHER", "shut".
O=${1:-/tmp/cap-out}; mkdir -p "$O"; O=$(cd "$O" && pwd); cd "$(dirname "$0")"; L="flock /home/user/System_infra/.tmp/machine.lock nice -n 19"
X=1 $L node mine5.mjs 60000000 2000001 > "$O/1-mine.txt"
X=1 $L node mine5.mjs 60000000 5000001 > "$O/2-mine.txt"
X=1 $L node mine5.mjs 60000000 9000001 > "$O/3-mine.txt"
K=1 X=" " $L node critic5.mjs 60000 all 100001 > "$O/4-critic-all.txt"
K=1 X=" " $L node critic5.mjs 60000 all 200001 > "$O/5-critic-all.txt"
K=1 X=" " $L node critic5.mjs 60000 norefund 300001 > "$O/6-critic-norefund.txt"
K=1 X=" " $L node critic5.mjs 60000 norefundnoanew 400001 > "$O/7-critic-calm.txt"
for p in $(grep -o "P('[a-z0-9]*')" mine5.mjs | sort -u | tr -d "P()'"); do $L node mine5.mjs 100000 500001 $p; done > "$O/8-mine-plants.txt"
for p in '' $(grep -o "P('[a-z0-9]*')" critic5.mjs | sort -u | tr -d "P()'"); do echo "== ${p:-the rule}"; K=1 $L node critic5.mjs 900 all 9001 $p | head -5; done > "$O/9-critic-plants.txt"
