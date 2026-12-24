# usage: SIDE_PORT=5435 . $(git rev-parse --show-toplevel)/autobuild/side/env.sh
: "${SIDE_PORT:?set SIDE_PORT}"; export SIDE_PORT PGPORT=$SIDE_PORT
case " ${NODE_OPTIONS:-} " in *port.cjs*) ;; *) export NODE_OPTIONS="${NODE_OPTIONS:-} --require=$(git rev-parse --show-toplevel)/autobuild/side/port.cjs";; esac
