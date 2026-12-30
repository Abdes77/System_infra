#!/bin/bash
# in.sh <command>: runs it in /home/user/wt-verify with a PostgreSQL of its own (own network, own socket folder, own /tmp).
exec 9>/home/user/pg2/lock; flock -n 9 || { echo "pg2 in use"; exit 75; }
exec nice -n -10 unshare -n -m --propagation private bash -c '
python3 -I /home/user/pg2/lo.py || exit 71
mount -t tmpfs tmpfs /var/run/postgresql && chown postgres:postgres /var/run/postgresql && chmod 2775 /var/run/postgresql
mkdir -p /home/user/pg2/tmp && chmod 1777 /home/user/pg2/tmp && mount --bind /home/user/pg2/tmp /tmp
mount --bind /home/user/pg2/data /var/lib/postgresql/16/main
mount --bind /home/user/pg2/log /var/log/postgresql
rm -f /var/lib/postgresql/16/main/postmaster.pid
pg_ctlcluster 16 main start || exit 70
cd /home/user/wt-verify
bash -c "$1" 9>&-; c=$?
pg_ctlcluster 16 main stop -m fast
exit $c' _ "$1"
