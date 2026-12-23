# usage: SIDE_PORT=5435 . $(git rev-parse --show-toplevel)/autobuild/side/env.sh
: "${SIDE_PORT:?set SIDE_PORT}"; export SIDE_PORT PGPORT=$SIDE_PORT
export NODE_OPTIONS="--require=$(git rev-parse --show-toplevel)/autobuild/side/port.cjs"
