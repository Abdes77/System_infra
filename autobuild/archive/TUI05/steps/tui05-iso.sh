#!/bin/bash
# iso.sh <name> <command...>: runs a command on a private copy of the machine's shared things: own
# loopback (ports), own process list (servers end with the command), own PostgreSQL cluster, and a
# copy-on-write view of the repository at the same path (what it writes stays in the copy).
# Nothing of the repository's tests or configuration is changed. My own tool of track TUI05.
set -eu
name=$1; shift
export ISO_NAME=$name ISO_DIR=${TMPDIR:-/tmp}/tui05-iso-$name ISO_REPO=$(cd "$(dirname "$0")/../.." && pwd)
mkdir -p "$ISO_DIR"
exec unshare -n -m -p --fork --kill-child --mount-proc bash "$(dirname "$0")/tui05-iso-inner.sh" "$@"
