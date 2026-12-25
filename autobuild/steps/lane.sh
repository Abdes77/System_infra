#!/bin/bash
# Lanes of track TADM: steps that do not touch the same files are built side by side, each in a git worktree
# with a PostgreSQL of its own (private mount and network namespace: the same port, socket and passwords inside).
#   lane.sh up <n>              make lane n at the current commit (worktree, packages, database, both migrations)
#   lane.sh reset <n>           put lane n on the main checkout's commit, with its database made anew from the seed (a database that has the old
#                               form of a corrected migration refuses the new one); refuses while it holds uncommitted work
#   lane.sh run <n> <cmd>...    a short run in lane n (waits while a full run goes; at most SLOTS at once)
#   lane.sh main <cmd>...       a short run in the main checkout, under the same lock
#   lane.sh full <cmd>...       a run that has the machine alone (the full pnpm verify), in the main checkout
#                               (a machine restart ends the namespaces and databases: "up" brings them back, the work in the lane stays)
#   lane.sh down <n>            stop the database of lane n and remove the worktree; refuses as reset does
set -uo pipefail
MAIN=$(cd "$(dirname "$(readlink -f "$0")")/../.." && pwd)
case "$MAIN" in */tadm-lanes/*) MAIN=${LANE_MAIN:-/home/user/System_infra} ;; esac
BASE=${LANE_BASE:-/var/tmp/tadm-lanes}
SLOTS=${LANE_SLOTS:-2}
L=$BASE/lock
mkdir -p "$L"
cmd=${1:-}; shift || true
ns() { nsenter --net="$BASE/$1.ns/net" --mount="$BASE/$1.ns/mnt" "${@:2}"; }
alive() { mountpoint -q "$BASE/$1.ns/mnt" 2>/dev/null; }
short() { # waits for a full run that goes or is due, then takes one of the slots
  while :; do
    while [ -e "$L/due" ] && kill -0 "$(cat "$L/due" 2>/dev/null)" 2>/dev/null; do sleep 2; done
    exec 8>"$L/machine"; flock -s 8
    for i in $(seq "$SLOTS"); do exec 9>"$L/slot$i"; if flock -n 9; then "$@"; return $?; fi; done
    exec 8>&-; sleep 2
  done
}
inlane() { ns "$1" sh -c 'cd "$1" && shift && exec "$@"' sh "$BASE/$1" "${@:2}"; }
start() { # the namespaces and the database of lane n
  local d=$BASE/$1.ns
  mkdir -p "$d" "$BASE/$1.pg" "$BASE/$1.run"
  mountpoint -q "$d" || { mount --bind "$d" "$d" && mount --make-private "$d"; }
  touch "$d/net" "$d/mnt"
  alive "$1" || unshare --net="$d/net" --mount="$d/mnt" true
  [ -e "$BASE/$1.pg/16" ] || cp -a /var/lib/postgresql/16.seed "$BASE/$1.pg/16"
  chown postgres:postgres "$BASE/$1.pg" "$BASE/$1.run"
  ns "$1" sh -c "ip link set lo up 2>/dev/null || ifconfig lo up 2>/dev/null || python3 -I -c '
import fcntl,socket,struct
s=socket.socket(); r=struct.pack(\"16sh\",b\"lo\",0); f=struct.unpack(\"16sh\",fcntl.ioctl(s,0x8913,r))[1]
fcntl.ioctl(s,0x8914,struct.pack(\"16sh\",b\"lo\",f|1))'
    mountpoint -q /var/lib/postgresql || mount --bind $BASE/$1.pg /var/lib/postgresql
    mountpoint -q /var/run/postgresql || mount --bind $BASE/$1.run /var/run/postgresql
    pg_isready -q || pg_ctlcluster 16 main start; pg_isready"
}
clean() { [ -z "$(git -C "$BASE/$1" status --porcelain 2>/dev/null)" ] || { echo "lane $1 holds uncommitted work"; exit 1; }; }
anew() { # the cluster of lane n goes and comes back from the seed; never a path outside $BASE/<n>.pg
  local c=$BASE/$1.pg/16 pid
  [[ $1 =~ ^[0-9]+$ && $BASE = /*/* ]] || { echo "lane \"$1\" is no number"; exit 1; }
  [ -e "$BASE/$1/.git" ] || { echo "lane $1 has no worktree: nothing was deleted"; exit 1; }
  [ -d /var/lib/postgresql/16.seed ] || { echo 'no seed cluster: nothing was deleted'; exit 1; }
  # Main's own cluster is mounted from elsewhere; a link here could lead to it.
  [ ! -L "$BASE" ] && [ ! -L "$BASE/$1.pg" ] && [ ! -L "$c" ] || { echo "$c is a link: nothing was deleted"; exit 1; }
  if alive "$1"; then ns "$1" pg_ctlcluster 16 main stop -m fast 2>/dev/null || true; fi
  # A pid file is left behind by a machine restart; only a process that lives stops us.
  if pid=$(head -1 "$c/main/postmaster.pid" 2>/dev/null) && kill -0 "$pid" 2>/dev/null; then echo "the database of lane $1 still runs: nothing was deleted"; exit 1; fi
  rm -rf --one-file-system -- "$c"
}
prepare() { cd "$BASE/$1" && pnpm install --frozen-lockfile --prefer-offline >/dev/null && cd "$MAIN" &&
  inlane "$1" sh -c 'pnpm db:setup && pnpm db:migrate --target test && pnpm db:migrate' 2>&1 | tail -3; }
case "$cmd" in
  up) n=$1; [ -d /var/lib/postgresql/16.seed ] || { echo 'no seed cluster: see the notes in TADM-contract.md section 3'; exit 1; }
      [ -d "$BASE/$n" ] || git -C "$MAIN" worktree add --detach "$BASE/$n" HEAD; start "$n" && prepare "$n" ;;
  reset) clean "$1"; anew "$1"; git -C "$BASE/$1" checkout -q --detach "$(git -C "$MAIN" rev-parse HEAD)" && start "$1" && prepare "$1" ;;
  run) n=$1; shift; short inlane "$n" "$@" ;;
  main) cd "$MAIN" && short "$@" ;;
  full) cd "$MAIN" || exit 1; exec 7>"$L/full"; flock 7; echo $$ > "$L/due"; trap 'rm -f "$L/due"' EXIT; exec 8>"$L/machine"; flock -x 8; "$@" ;;
  down) clean "$1"; ns "$1" pg_ctlcluster 16 main stop; umount "$BASE/$1.ns/mnt" "$BASE/$1.ns/net"; git -C "$MAIN" worktree remove "$BASE/$1" ;;
  *) grep '^#' "$0"; exit 2 ;;
esac
